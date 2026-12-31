-- Protege las tablas de tasas y crea dos tablas que la app usa y faltaban.
-- Se puede correr más de una vez. No borra datos.
BEGIN;

-- ---------- 1. Tasas: con sesión se leen, desde la app nadie las modifica ----------
-- El proceso que las actualiza debe usar la clave service_role; con la clave
-- anon dejaría de poder escribir.

ALTER TABLE IF EXISTS cetes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow authenticated users to read cetes" ON cetes;
CREATE POLICY "Allow authenticated users to read cetes" ON cetes
  FOR SELECT TO authenticated USING (true);

ALTER TABLE IF EXISTS sofipos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow authenticated users to read sofipos" ON sofipos;
CREATE POLICY "Allow authenticated users to read sofipos" ON sofipos
  FOR SELECT TO authenticated USING (true);

ALTER TABLE IF EXISTS sofipo_plazos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow authenticated users to read sofipo_plazos" ON sofipo_plazos;
CREATE POLICY "Allow authenticated users to read sofipo_plazos" ON sofipo_plazos
  FOR SELECT TO authenticated USING (true);

ALTER TABLE IF EXISTS fondos_etfs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow authenticated users to read fondos_etfs" ON fondos_etfs;
CREATE POLICY "Allow authenticated users to read fondos_etfs" ON fondos_etfs
  FOR SELECT TO authenticated USING (true);

-- ---------- 2. Metas a corto plazo ----------
CREATE TABLE IF NOT EXISTS short_term_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  target_amount DECIMAL(12,2) NOT NULL,
  current_amount DECIMAL(12,2) DEFAULT 0,
  deadline DATE NOT NULL,
  monthly_contribution DECIMAL(12,2) DEFAULT 0,
  color TEXT DEFAULT '#06b6d4',
  icon TEXT DEFAULT 'sparkles-outline',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE short_term_goals ENABLE ROW LEVEL SECURITY;

-- Policies for short_term_goals
DROP POLICY IF EXISTS "Users can view own short term goals" ON short_term_goals;
CREATE POLICY "Users can view own short term goals" ON short_term_goals
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own short term goals" ON short_term_goals;
CREATE POLICY "Users can insert own short term goals" ON short_term_goals
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own short term goals" ON short_term_goals;
CREATE POLICY "Users can update own short term goals" ON short_term_goals
  FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own short term goals" ON short_term_goals;
CREATE POLICY "Users can delete own short term goals" ON short_term_goals
  FOR DELETE USING (auth.uid() = user_id);

-- Index for faster queries
CREATE INDEX IF NOT EXISTS idx_short_term_goals_user_id ON short_term_goals(user_id);
CREATE INDEX IF NOT EXISTS idx_short_term_goals_deadline ON short_term_goals(deadline);

-- ---------- 3. Gastos cancelables (Plan B) ----------
CREATE TABLE IF NOT EXISTS cancellable_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  monthly_cost DECIMAL(12,2) NOT NULL,
  category TEXT CHECK (category IN ('subscription', 'membership', 'service', 'insurance', 'other')) NOT NULL,
  priority TEXT CHECK (priority IN ('immediate', 'wait_1_month', 'wait_3_months', 'last_resort')) NOT NULL,
  cancellation_instructions TEXT,
  contact_info TEXT,
  notes TEXT,
  renewal_date DATE,
  renewal_frequency TEXT CHECK (renewal_frequency IN ('monthly', 'quarterly', 'biannual', 'annual')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE cancellable_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own cancellable expenses" ON cancellable_expenses;
CREATE POLICY "Users can manage own cancellable expenses" ON cancellable_expenses
  FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_cancellable_expenses_user_id ON cancellable_expenses(user_id);

COMMIT;

-- ---------- Comprobación ----------
SELECT t AS tabla,
  CASE
    WHEN c.oid IS NULL THEN 'FALTA'
    WHEN NOT c.relrowsecurity THEN 'SIN PROTECCIÓN'
    ELSE 'OK'
  END AS resultado
FROM unnest(ARRAY[
  'cetes', 'sofipos', 'sofipo_plazos', 'fondos_etfs', 'short_term_goals', 'cancellable_expenses'
]) AS t
LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t);
