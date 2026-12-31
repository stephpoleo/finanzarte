-- Cierra accesos indebidos a los hogares y corrige invitaciones, reparto e
-- ingreso mensual. Se puede correr más de una vez. Requiere Postgres 15+.
-- Crea lo que falte, así que sirve aunque schema.sql se haya aplicado a medias.
-- Al final muestra una tabla de comprobación.
-- Todo va en una transacción: si algo falla, no se aplica nada.
BEGIN;

-- ---------- 0. Piezas que podrían faltar ----------
CREATE TABLE IF NOT EXISTS households (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT DEFAULT 'Mi Hogar',
  expense_split_mode TEXT CHECK (expense_split_mode IN ('proportional', '50-50')) DEFAULT 'proportional',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE households ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS household_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID REFERENCES households(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role TEXT CHECK (role IN ('owner', 'member')) DEFAULT 'member',
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(household_id, user_id),
  UNIQUE(user_id) -- a user can only be in one household
);

ALTER TABLE household_members ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_household_members_user_id ON household_members(user_id);
CREATE INDEX IF NOT EXISTS idx_household_members_household_id ON household_members(household_id);

CREATE TABLE IF NOT EXISTS household_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID REFERENCES households(id) ON DELETE CASCADE NOT NULL,
  invited_by UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  invited_email TEXT NOT NULL,
  invited_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')) DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  responded_at TIMESTAMPTZ,
  UNIQUE(household_id, invited_email)
);

ALTER TABLE household_invitations ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_household_invitations_email ON household_invitations(invited_email);
CREATE INDEX IF NOT EXISTS idx_household_invitations_household_id ON household_invitations(household_id);

CREATE TABLE IF NOT EXISTS shared_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID REFERENCES households(id) ON DELETE CASCADE NOT NULL,
  expense_id UUID REFERENCES expenses(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(expense_id)
);

ALTER TABLE shared_expenses ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_shared_expenses_household_id ON shared_expenses(household_id);
CREATE INDEX IF NOT EXISTS idx_shared_expenses_expense_id ON shared_expenses(expense_id);

ALTER TABLE income_sources ADD COLUMN IF NOT EXISTS frequency TEXT
  CHECK (frequency IN ('monthly', 'biweekly', 'weekly', 'annual')) DEFAULT 'monthly';
ALTER TABLE IF EXISTS savings_goals ADD COLUMN IF NOT EXISTS household_id UUID
  REFERENCES households(id) ON DELETE SET NULL;

-- Las reglas se suman entre sí: una vieja con otro nombre dejaría el hueco
-- abierto. Se quitan todas las de estas tablas y se crean de nuevo abajo.
DO $$
DECLARE p RECORD;
BEGIN
  FOR p IN
    SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN
      ('households', 'household_members', 'household_invitations', 'shared_expenses')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

-- Quita cualquier versión anterior, aunque tenga otros parámetros.
DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN
    SELECT oid::regprocedure AS firma FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND proname IN
      ('get_user_id_by_email', 'accept_household_invitation', 'get_household_income_summary')
  LOOP
    EXECUTE format('DROP FUNCTION %s', f.firma);
  END LOOP;
END $$;

-- ---------- 1. Vistas y función de resumen: respetar la RLS de las tablas ----------
DO $$
DECLARE v TEXT;
BEGIN
  FOREACH v IN ARRAY ARRAY[
    'user_expense_totals', 'user_income_totals', 'savings_goal_progress',
    'user_investment_summary', 'user_portfolio_risk', 'emergency_fund_distribution'
  ] LOOP
    EXECUTE format('ALTER VIEW IF EXISTS public.%I SET (security_invoker = true)', v);
  END LOOP;
END $$;

DO $$
BEGIN
  IF to_regprocedure('public.get_available_savings(uuid)') IS NOT NULL THEN
    ALTER FUNCTION public.get_available_savings(UUID) SECURITY INVOKER;
  END IF;
END $$;

-- ---------- 2. Funciones auxiliares ----------
-- Solo responde por el usuario que llama; antes revelaba el hogar de cualquiera.
CREATE OR REPLACE FUNCTION get_user_household_id(p_user_id UUID)
RETURNS UUID AS $$
  SELECT household_id FROM public.household_members
  WHERE user_id = p_user_id AND user_id = auth.uid() LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '';

-- Quien crea un hogar puede ocuparlo solo mientras esté vacío.
CREATE OR REPLACE FUNCTION can_claim_household(p_household_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.households h
    WHERE h.id = p_household_id AND h.created_by = auth.uid()
  ) AND NOT EXISTS (
    SELECT 1 FROM public.household_members hm WHERE hm.household_id = p_household_id
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '';

CREATE OR REPLACE FUNCTION owns_expense(p_expense_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.expenses e WHERE e.id = p_expense_id AND e.user_id = auth.uid()
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '';

-- Mismos multiplicadores que INCOME_FREQUENCIES en la app.
CREATE OR REPLACE FUNCTION monthly_income_amount(p_amount DECIMAL, p_frequency TEXT)
RETURNS DECIMAL AS $$
  SELECT CASE p_frequency
    WHEN 'biweekly' THEN p_amount * 2
    WHEN 'weekly' THEN p_amount * 4.33
    WHEN 'annual' THEN p_amount / 12
    ELSE p_amount
  END;
$$ LANGUAGE sql IMMUTABLE SET search_path = '';

-- Buscar cuentas por correo deja de estar abierto a quien no inició sesión.
CREATE OR REPLACE FUNCTION get_user_id_by_email(p_email TEXT)
RETURNS UUID AS $$
  SELECT id FROM auth.users WHERE email = lower(trim(p_email)) LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER STABLE;
REVOKE EXECUTE ON FUNCTION get_user_id_by_email(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_user_id_by_email(TEXT) TO authenticated;

-- ---------- 3. Hogares y miembros ----------
DROP POLICY IF EXISTS "Household members can view" ON households;
CREATE POLICY "Household members can view" ON households
  FOR SELECT USING (
    id = get_user_household_id(auth.uid())
    OR created_by = auth.uid()
  );

DROP POLICY IF EXISTS "Members can view household members" ON household_members;
CREATE POLICY "Members can view household members" ON household_members
  FOR SELECT USING (
    household_id = get_user_household_id(auth.uid())
  );

DROP POLICY IF EXISTS "Users can delete own membership" ON household_members;
CREATE POLICY "Users can delete own membership" ON household_members
  FOR DELETE USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Authenticated users can create households" ON households;
CREATE POLICY "Authenticated users can create households" ON households
  FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid());

-- Ambos miembros pueden cambiar el reparto, pero solo estas columnas.
DROP POLICY IF EXISTS "Household owner can update" ON households;
DROP POLICY IF EXISTS "Household members can update" ON households;
CREATE POLICY "Household members can update" ON households
  FOR UPDATE USING (id = get_user_household_id(auth.uid()));
REVOKE UPDATE ON households FROM anon, authenticated;
GRANT UPDATE (name, expense_split_mode, updated_at) ON households TO authenticated;

DROP POLICY IF EXISTS "Household owner can delete" ON households;
CREATE POLICY "Household owner can delete" ON households
  FOR DELETE USING (can_claim_household(id));

DROP POLICY IF EXISTS "Users can insert own membership" ON household_members;
CREATE POLICY "Users can insert own membership" ON household_members
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid() AND can_claim_household(household_id)
  );

-- Al salir se deja de compartir, y un hogar vacío se elimina.
CREATE OR REPLACE FUNCTION cleanup_after_member_leaves()
RETURNS TRIGGER AS $$
BEGIN
  DELETE FROM public.shared_expenses
  WHERE household_id = OLD.household_id AND user_id = OLD.user_id;

  IF to_regclass('public.savings_goals') IS NOT NULL THEN
    UPDATE public.savings_goals SET household_id = NULL
    WHERE household_id = OLD.household_id AND user_id = OLD.user_id;
  END IF;

  DELETE FROM public.households h
  WHERE h.id = OLD.household_id
    AND NOT EXISTS (
      SELECT 1 FROM public.household_members hm WHERE hm.household_id = h.id
    );
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

DROP TRIGGER IF EXISTS on_household_member_removed ON household_members;
CREATE TRIGGER on_household_member_removed
  AFTER DELETE ON household_members
  FOR EACH ROW EXECUTE FUNCTION cleanup_after_member_leaves();

-- ---------- 4. Gastos compartidos: solo los propios y en el hogar propio ----------
DROP POLICY IF EXISTS "Household members can view shared expenses" ON shared_expenses;
CREATE POLICY "Household members can view shared expenses" ON shared_expenses
  FOR SELECT USING (
    household_id = get_user_household_id(auth.uid())
  );

DROP POLICY IF EXISTS "Users can unmark own shared expenses" ON shared_expenses;
CREATE POLICY "Users can unmark own shared expenses" ON shared_expenses
  FOR DELETE USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Partner can view shared expenses" ON expenses;
CREATE POLICY "Partner can view shared expenses" ON expenses
  FOR SELECT USING (
    id IN (
      SELECT se.expense_id FROM shared_expenses se
      WHERE se.household_id = get_user_household_id(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users can mark own expenses as shared" ON shared_expenses;
CREATE POLICY "Users can mark own expenses as shared" ON shared_expenses
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND household_id = get_user_household_id(auth.uid())
    AND owns_expense(expense_id)
  );

-- ---------- 5. Invitaciones ----------
-- Se reconocen también por correo, para quien se registra después de ser invitado.
DROP POLICY IF EXISTS "Invited users can view invitations" ON household_invitations;
CREATE POLICY "Invited users can view invitations" ON household_invitations
  FOR SELECT TO authenticated USING (
    invited_user_id = auth.uid()
    OR lower(invited_email) = lower(auth.jwt() ->> 'email')
  );

DROP POLICY IF EXISTS "Creators can view own invitations" ON household_invitations;
CREATE POLICY "Creators can view own invitations" ON household_invitations
  FOR SELECT USING (invited_by = auth.uid());

DROP POLICY IF EXISTS "Members can create invitations" ON household_invitations;
CREATE POLICY "Members can create invitations" ON household_invitations
  FOR INSERT TO authenticated WITH CHECK (
    invited_by = auth.uid()
    AND household_id = get_user_household_id(auth.uid())
  );

DROP POLICY IF EXISTS "Creators can cancel invitations" ON household_invitations;
CREATE POLICY "Creators can cancel invitations" ON household_invitations
  FOR UPDATE TO authenticated USING (
    invited_by = auth.uid() AND household_id = get_user_household_id(auth.uid())
  ) WITH CHECK (status IN ('pending', 'cancelled'));

DROP POLICY IF EXISTS "Invited users can respond to invitations" ON household_invitations;
CREATE POLICY "Invited users can respond to invitations" ON household_invitations
  FOR UPDATE TO authenticated USING (
    status = 'pending'
    AND (
      invited_user_id = auth.uid()
      OR lower(invited_email) = lower(auth.jwt() ->> 'email')
    )
  ) WITH CHECK (status = 'declined');

-- Nadie puede cambiar a qué hogar o a quién apunta una invitación ya creada.
REVOKE UPDATE ON household_invitations FROM anon, authenticated;
GRANT UPDATE (status, responded_at) ON household_invitations TO authenticated;

-- p_user_id se conserva por compatibilidad, pero manda la sesión.
CREATE OR REPLACE FUNCTION accept_household_invitation(p_invitation_id UUID, p_user_id UUID)
RETURNS VOID AS $$
DECLARE
  v_invitation public.household_invitations%ROWTYPE;
  v_member_count INTEGER;
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Inicia sesión para aceptar la invitación';
  END IF;

  SELECT * INTO v_invitation
  FROM public.household_invitations
  WHERE id = p_invitation_id
    AND status = 'pending'
    AND (
      invited_user_id = auth.uid()
      OR lower(invited_email) = lower(auth.jwt() ->> 'email')
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La invitación no existe o ya fue respondida';
  END IF;

  IF EXISTS (SELECT 1 FROM public.household_members WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Ya perteneces a un hogar';
  END IF;

  -- Bloquea el hogar para que dos personas no entren a la vez.
  PERFORM 1 FROM public.households WHERE id = v_invitation.household_id FOR UPDATE;
  SELECT COUNT(*) INTO v_member_count
  FROM public.household_members WHERE household_id = v_invitation.household_id;

  IF v_member_count >= 2 THEN
    RAISE EXCEPTION 'Este hogar ya tiene dos personas';
  END IF;

  INSERT INTO public.household_members (household_id, user_id, role)
  VALUES (v_invitation.household_id, auth.uid(), 'member');

  UPDATE public.household_invitations
  SET status = 'accepted', responded_at = NOW(), invited_user_id = auth.uid()
  WHERE id = p_invitation_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

-- ---------- 6. Ingreso mensual del hogar según la frecuencia ----------
CREATE OR REPLACE FUNCTION get_household_income_summary(p_household_id UUID)
RETURNS TABLE(user_id UUID, full_name TEXT, total_income DECIMAL) AS $$
BEGIN
  -- Validate caller is a member of this household
  IF NOT EXISTS (
    SELECT 1 FROM public.household_members hm
    WHERE hm.household_id = p_household_id AND hm.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Not a member of this household';
  END IF;

  RETURN QUERY
  SELECT
    hm.user_id,
    COALESCE(p.full_name, 'Sin nombre') AS full_name,
    COALESCE(SUM(public.monthly_income_amount(i.amount, i.frequency)), 0) AS total_income
  FROM public.household_members hm
  LEFT JOIN public.profiles p ON p.id = hm.user_id
  LEFT JOIN public.income_sources i ON i.user_id = hm.user_id
  WHERE hm.household_id = p_household_id
  GROUP BY hm.user_id, p.full_name;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

-- ---------- 7. Datos que ya quedaron abiertos ----------
-- Quita solo la marca de "compartido" de quien ya salió; el gasto se conserva.
DELETE FROM shared_expenses se
WHERE NOT EXISTS (
  SELECT 1 FROM household_members hm
  WHERE hm.household_id = se.household_id AND hm.user_id = se.user_id
);

COMMIT;

-- ---------- Comprobación: solo lee configuración, no datos de personas ----------
SELECT * FROM (
  SELECT 1 AS orden, 'Reglas de hogares' AS revision,
    CASE WHEN COUNT(*) = 15 THEN 'OK' ELSE 'REVISAR: ' || COUNT(*) || ' de 15' END AS resultado
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename IN
    ('households', 'household_members', 'household_invitations', 'shared_expenses')
  UNION ALL
  SELECT 2, 'Tablas sin protección',
    COALESCE('REVISAR: ' || string_agg(relname, ', ' ORDER BY relname), 'OK')
  FROM pg_class
  WHERE relkind IN ('r', 'p') AND relnamespace = 'public'::regnamespace AND NOT relrowsecurity
  UNION ALL
  SELECT 3, 'Vistas que se saltan permisos',
    COALESCE('REVISAR: ' || string_agg(relname, ', ' ORDER BY relname), 'OK')
  FROM pg_class
  WHERE relkind = 'v' AND relnamespace = 'public'::regnamespace
    AND relname NOT IN ('latest_cetes_rates', 'sofipos_with_best_rate')
    AND NOT COALESCE(reloptions::text ~* 'security_invoker=(true|on|1)', false)
  UNION ALL
  SELECT 4, 'Tablas que la app necesita',
    COALESCE('FALTAN: ' || string_agg(t, ', ' ORDER BY t), 'OK')
  FROM unnest(ARRAY[
    'profiles', 'income_sources', 'expenses', 'debts', 'savings_goals', 'savings_deposits',
    'short_term_goals', 'investments', 'user_settings', 'cancellable_expenses',
    'emergency_sofipo_allocations', 'emergency_cetes_allocation',
    'cetes', 'sofipos', 'sofipo_plazos', 'fondos_etfs'
  ]) AS t
  WHERE to_regclass('public.' || t) IS NULL
) c ORDER BY orden;
