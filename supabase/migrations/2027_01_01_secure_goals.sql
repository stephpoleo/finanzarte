-- Protege metas de ahorro, depósitos y cuentas. No borra datos de nadie.
-- Se puede correr más de una vez. Si algo falla, no se aplica nada.
-- Al final muestra una tabla de comprobación.
BEGIN;

-- Las reglas se suman entre sí: se quitan todas las de estas dos tablas,
-- aunque tengan otro nombre, y se crean de nuevo abajo.
DO $$
DECLARE p RECORD;
BEGIN
  FOR p IN
    SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN ('savings_goals', 'savings_deposits')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

ALTER TABLE savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE savings_deposits ENABLE ROW LEVEL SECURITY;

-- ---------- 1. Metas: solo propias o del hogar propio ----------
CREATE POLICY "Users can view own savings goals" ON savings_goals
  FOR SELECT TO authenticated USING (
    auth.uid() = user_id
    OR household_id = get_user_household_id(auth.uid())
  );

CREATE POLICY "Users can insert own savings goals" ON savings_goals
  FOR INSERT TO authenticated WITH CHECK (
    auth.uid() = user_id
    AND (household_id IS NULL OR household_id = get_user_household_id(auth.uid()))
  );

CREATE POLICY "Users can update own savings goals" ON savings_goals
  FOR UPDATE TO authenticated USING (
    auth.uid() = user_id
    OR household_id = get_user_household_id(auth.uid())
  ) WITH CHECK (
    (auth.uid() = user_id AND household_id IS NULL)
    OR household_id = get_user_household_id(auth.uid())
  );

CREATE POLICY "Users can delete own savings goals" ON savings_goals
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Una meta nunca cambia de dueño.
CREATE OR REPLACE FUNCTION keep_goal_owner()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Una meta no puede cambiar de dueño';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = '';

DROP TRIGGER IF EXISTS on_goal_owner_change ON savings_goals;
CREATE TRIGGER on_goal_owner_change
  BEFORE UPDATE ON savings_goals
  FOR EACH ROW EXECUTE FUNCTION keep_goal_owner();

-- ---------- 2. Depósitos: solo en metas que la persona puede ver ----------
-- La subconsulta respeta las reglas de savings_goals.
CREATE POLICY "Users can view own deposits" ON savings_deposits
  FOR SELECT TO authenticated USING (
    auth.uid() = user_id
    OR goal_id IN (
      SELECT id FROM savings_goals
      WHERE household_id = get_user_household_id(auth.uid())
    )
  );

CREATE POLICY "Users can insert own deposits" ON savings_deposits
  FOR INSERT TO authenticated WITH CHECK (
    auth.uid() = user_id AND goal_id IN (SELECT id FROM savings_goals)
  );

CREATE POLICY "Users can update own deposits" ON savings_deposits
  FOR UPDATE TO authenticated USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id AND goal_id IN (SELECT id FROM savings_goals)
  );

CREATE POLICY "Users can delete own deposits" ON savings_deposits
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ---------- 3. Nadie puede averiguar si un correo tiene cuenta ----------
-- La app ya no usa esta función: las invitaciones se reconocen por correo.
DO $$
BEGIN
  IF to_regprocedure('public.get_user_id_by_email(text)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.get_user_id_by_email(TEXT) FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- ---------- 4. Funciones con permisos elevados: ruta de búsqueda fija ----------
DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS firma FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', f.firma);
  END LOOP;
END $$;

-- ---------- 5. Metas que ya apuntaban a un hogar ajeno ----------
-- La meta se conserva y queda como personal de quien la creó.
UPDATE savings_goals g SET household_id = NULL
WHERE g.household_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM household_members hm
  WHERE hm.household_id = g.household_id AND hm.user_id = g.user_id
);

COMMIT;

-- ---------- Comprobación: solo lee configuración, no datos de personas ----------
SELECT * FROM (
  SELECT 1 AS orden, 'Reglas de metas y depósitos' AS revision,
    CASE WHEN COUNT(*) = 8 THEN 'OK' ELSE 'REVISAR: ' || COUNT(*) || ' de 8' END AS resultado
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename IN ('savings_goals', 'savings_deposits')
  UNION ALL
  SELECT 2, 'Tablas sin protección',
    COALESCE('REVISAR: ' || string_agg(relname, ', ' ORDER BY relname), 'OK')
  FROM pg_class
  WHERE relkind IN ('r', 'p') AND relnamespace = 'public'::regnamespace AND NOT relrowsecurity
  UNION ALL
  SELECT 3, 'Reglas abiertas a cualquiera',
    COALESCE('REVISAR: ' || string_agg(tablename || ' (' || policyname || ')', ', ' ORDER BY tablename), 'OK')
  FROM pg_policies
  WHERE schemaname = 'public'
    AND (btrim(COALESCE(qual, ''), '() ') = 'true' OR btrim(COALESCE(with_check, ''), '() ') = 'true')
    AND NOT (cmd = 'SELECT' AND tablename IN ('cetes', 'sofipos', 'sofipo_plazos', 'fondos_etfs'))
  UNION ALL
  SELECT 4, 'Vistas que se saltan permisos',
    COALESCE('REVISAR: ' || string_agg(relname, ', ' ORDER BY relname), 'OK')
  FROM pg_class
  WHERE relkind IN ('v', 'm') AND relnamespace = 'public'::regnamespace
    AND relname NOT IN ('latest_cetes_rates', 'sofipos_with_best_rate')
    AND NOT COALESCE(reloptions::text ~* 'security_invoker=(true|on|1)', false)
  UNION ALL
  SELECT 5, 'Funciones elevadas desconocidas',
    COALESCE('REVISAR: ' || string_agg(proname, ', ' ORDER BY proname), 'OK')
  FROM pg_proc p
  WHERE pronamespace = 'public'::regnamespace AND prosecdef
    AND prorettype <> 'trigger'::regtype
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND proname NOT IN ('get_user_household_id', 'can_claim_household', 'owns_expense',
      'get_household_income_summary', 'accept_household_invitation', 'delete_my_account')
  UNION ALL
  SELECT 6, 'Buscar cuentas por correo',
    CASE WHEN EXISTS (
      SELECT 1 FROM pg_proc p
      WHERE pronamespace = 'public'::regnamespace AND proname = 'get_user_id_by_email'
        AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    ) THEN 'REVISAR: sigue abierta' ELSE 'OK' END
) c ORDER BY orden;
