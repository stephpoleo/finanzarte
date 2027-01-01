-- Corte de quincena. Solo agrega columnas y tablas: no cambia ni borra datos.
-- Se puede correr más de una vez. Si algo falla, no se aplica nada.
-- Correr antes de publicar la app. Al final muestra una tabla de comprobación.
BEGIN;

-- ---------- 1. En qué quincena se paga cada gasto ----------
-- 'first': del 1 al 15. 'second': del 16 al fin de mes. 'both': la mitad en cada una.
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

-- ---------- 3. Cortes: personales, la pareja no los ve ----------
CREATE TABLE IF NOT EXISTS paycheck_closings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  period_start DATE NOT NULL CHECK (EXTRACT(DAY FROM period_start) IN (1, 16)),
  income DECIMAL(12,2) NOT NULL CHECK (income >= 0),
  committed DECIMAL(12,2) NOT NULL CHECK (committed >= 0),
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, period_start)
);

ALTER TABLE paycheck_closings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON paycheck_closings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON paycheck_closings TO authenticated;

DROP POLICY IF EXISTS "Users can manage own paycheck closings" ON paycheck_closings;
CREATE POLICY "Users can manage own paycheck closings" ON paycheck_closings
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ---------- 4. "Ya le pasé": solo lo ven quien pasa y quien recibe ----------
CREATE TABLE IF NOT EXISTS household_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID REFERENCES households(id) ON DELETE CASCADE NOT NULL,
  period_start DATE NOT NULL CHECK (EXTRACT(DAY FROM period_start) IN (1, 16)),
  from_user UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  to_user UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (from_user <> to_user)
);

ALTER TABLE household_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON household_transfers FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON household_transfers TO authenticated;
CREATE INDEX IF NOT EXISTS idx_household_transfers_household_period
  ON household_transfers(household_id, period_start);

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
    CASE WHEN COUNT(*) = 2 THEN 'OK' ELSE 'REVISAR: ' || COUNT(*) || ' de 2' END AS resultado
  FROM information_schema.columns
  WHERE table_schema = 'public' AND (table_name, column_name) IN
    (('expenses', 'pay_period'), ('shared_expenses', 'paid_by_partner'))
  UNION ALL
  SELECT 2, 'Tablas nuevas protegidas',
    CASE WHEN COUNT(*) = 2 THEN 'OK' ELSE 'REVISAR: ' || COUNT(*) || ' de 2' END
  FROM pg_class
  WHERE relnamespace = 'public'::regnamespace AND relrowsecurity
    AND relname IN ('paycheck_closings', 'household_transfers')
  UNION ALL
  SELECT 3, 'Reglas nuevas',
    CASE WHEN COUNT(*) = 5 THEN 'OK' ELSE 'REVISAR: ' || COUNT(*) || ' de 5' END
  FROM pg_policies
  WHERE schemaname = 'public' AND (
    tablename IN ('paycheck_closings', 'household_transfers')
    OR (tablename = 'shared_expenses' AND cmd = 'UPDATE')
  )
) c ORDER BY orden;
