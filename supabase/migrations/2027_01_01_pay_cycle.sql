-- Cuánto puedes gastar hasta tu próximo pago. Solo agrega columnas y tablas: no cambia ni borra datos.
-- Se puede correr más de una vez. Si algo falla, no se aplica nada.
-- Correr antes de publicar la app. Al final muestra una tabla de comprobación.
BEGIN;

-- ---------- 1. En qué quincena se paga cada gasto ----------
-- Para quien cobra por quincena. 'first': del 1 al 15. 'second': del 16 al fin de mes. 'both': la mitad en cada una.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS pay_period TEXT NOT NULL DEFAULT 'both'
  CHECK (pay_period IN ('first', 'second', 'both'));

-- ---------- 2. Quién paga un gasto compartido ----------
-- Lo paga quien lo anotó, salvo que esa misma persona marque que lo paga su pareja.
ALTER TABLE shared_expenses ADD COLUMN IF NOT EXISTS paid_by_partner BOOLEAN NOT NULL DEFAULT false;

DROP POLICY IF EXISTS "Users can choose who pays own shared expenses" ON shared_expenses;
CREATE POLICY "Users can choose who pays own shared expenses" ON shared_expenses
  FOR UPDATE TO authenticated USING (
    user_id = auth.uid() AND household_id = get_user_household_id(auth.uid())
  );
REVOKE UPDATE ON shared_expenses FROM anon, authenticated;
GRANT UPDATE (paid_by_partner) ON shared_expenses TO authenticated;

-- ---------- 3. Cómo cobra cada persona: se guarda una vez ----------
-- month_end_amount: solo si los dos pagos del mes son distintos. Entonces amount
-- es el del día 15 y este, el de fin de mes.
ALTER TABLE income_sources ADD COLUMN IF NOT EXISTS month_end_amount DECIMAL(12,2)
  CHECK (month_end_amount >= 0);
-- Cambia en cada pago: amount es lo mínimo que suele cobrar.
ALTER TABLE income_sources ADD COLUMN IF NOT EXISTS is_variable BOOLEAN NOT NULL DEFAULT false;
-- Día de pago de quien cobra por semana: 0 es domingo, 5 es viernes.
ALTER TABLE income_sources ADD COLUMN IF NOT EXISTS pay_weekday SMALLINT NOT NULL DEFAULT 5
  CHECK (pay_weekday BETWEEN 0 AND 6);

-- Igual que toMonthlyAmount en la app.
CREATE OR REPLACE FUNCTION get_household_income_summary(p_household_id UUID)
RETURNS TABLE(user_id UUID, full_name TEXT, total_income DECIMAL) AS $$
BEGIN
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
    COALESCE(SUM(
      CASE WHEN i.frequency = 'biweekly' AND i.month_end_amount IS NOT NULL
        THEN i.amount + i.month_end_amount
        ELSE public.monthly_income_amount(i.amount, i.frequency)
      END
    ), 0) AS total_income
  FROM public.household_members hm
  LEFT JOIN public.profiles p ON p.id = hm.user_id
  LEFT JOIN public.income_sources i ON i.user_id = hm.user_id
  WHERE hm.household_id = p_household_id
  GROUP BY hm.user_id, p.full_name;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

-- Un pago que fue distinto, por ejemplo por un bono. Es opcional y personal.
CREATE TABLE IF NOT EXISTS pay_corrections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('monthly', 'biweekly', 'weekly')),
  period_start DATE NOT NULL,
  amount DECIMAL(12,2) NOT NULL CHECK (amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, frequency, period_start)
);

ALTER TABLE pay_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pay_corrections FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON pay_corrections TO authenticated;

DROP POLICY IF EXISTS "Users can manage own pay corrections" ON pay_corrections;
CREATE POLICY "Users can manage own pay corrections" ON pay_corrections
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ---------- 4. "Ya le pasé": solo lo ven quien pasa y quien recibe ----------
CREATE TABLE IF NOT EXISTS household_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID REFERENCES households(id) ON DELETE CASCADE NOT NULL,
  -- Por mes, para que cuadre aunque cada quien cobre en fechas distintas
  month DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
  from_user UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  to_user UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (from_user <> to_user)
);

ALTER TABLE household_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON household_transfers FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON household_transfers TO authenticated;
CREATE INDEX IF NOT EXISTS idx_household_transfers_household_month
  ON household_transfers(household_id, month);

DROP POLICY IF EXISTS "Both people can view their transfers" ON household_transfers;
CREATE POLICY "Both people can view their transfers" ON household_transfers
  FOR SELECT TO authenticated USING (
    auth.uid() IN (from_user, to_user)
    AND household_id = get_user_household_id(auth.uid())
  );

-- La subconsulta respeta las reglas de household_members: solo ve el hogar propio.
DROP POLICY IF EXISTS "Users can record transfers they made" ON household_transfers;
CREATE POLICY "Users can record transfers they made" ON household_transfers
  FOR INSERT TO authenticated WITH CHECK (
    from_user = auth.uid()
    AND household_id = get_user_household_id(auth.uid())
    AND to_user IN (SELECT user_id FROM household_members)
  );

DROP POLICY IF EXISTS "Users can undo transfers they made" ON household_transfers;
CREATE POLICY "Users can undo transfers they made" ON household_transfers
  FOR DELETE TO authenticated USING (
    from_user = auth.uid() AND household_id = get_user_household_id(auth.uid())
  );

COMMIT;

-- ---------- Comprobación: solo lee configuración, no datos de personas ----------
SELECT * FROM (
  SELECT 1 AS orden, 'Columnas nuevas' AS revision,
    CASE WHEN COUNT(*) = 5 THEN 'OK' ELSE 'REVISAR: ' || COUNT(*) || ' de 5' END AS resultado
  FROM information_schema.columns
  WHERE table_schema = 'public' AND (table_name, column_name) IN
    (('expenses', 'pay_period'), ('shared_expenses', 'paid_by_partner'),
     ('income_sources', 'month_end_amount'), ('income_sources', 'is_variable'), ('income_sources', 'pay_weekday'))
  UNION ALL
  SELECT 2, 'Tablas nuevas protegidas',
    CASE WHEN COUNT(*) = 2 THEN 'OK' ELSE 'REVISAR: ' || COUNT(*) || ' de 2' END
  FROM pg_class
  WHERE relnamespace = 'public'::regnamespace AND relrowsecurity
    AND relname IN ('pay_corrections', 'household_transfers')
  UNION ALL
  SELECT 3, 'Reglas nuevas',
    CASE WHEN COUNT(*) = 5 THEN 'OK' ELSE 'REVISAR: ' || COUNT(*) || ' de 5' END
  FROM pg_policies
  WHERE schemaname = 'public' AND (
    tablename IN ('pay_corrections', 'household_transfers')
    OR (tablename = 'shared_expenses' AND cmd = 'UPDATE')
  )
) c ORDER BY orden;
