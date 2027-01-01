-- Historial de pagos y parte para el fondo de emergencia. Solo agrega: no cambia ni borra datos.
-- Se puede correr más de una vez. Si algo falla, no se aplica nada.
-- Correr antes de publicar la app. Al final muestra una tabla de comprobación.
BEGIN;

-- ---------- 1. Cada pago confirmado: solo fecha y monto ----------
-- Solo lo ve su dueño. Se borra con el ingreso o con la cuenta.
CREATE TABLE IF NOT EXISTS pay_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  income_source_id UUID REFERENCES income_sources(id) ON DELETE CASCADE NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('monthly', 'biweekly', 'weekly')),
  pay_date DATE NOT NULL,
  amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(income_source_id, pay_date)
);

ALTER TABLE pay_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pay_records FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON pay_records TO authenticated;
CREATE INDEX IF NOT EXISTS idx_pay_records_user_date ON pay_records(user_id, pay_date DESC);

DROP POLICY IF EXISTS "Users can manage own pay records" ON pay_records;
CREATE POLICY "Users can manage own pay records" ON pay_records
  FOR ALL TO authenticated USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND income_source_id IN (SELECT i.id FROM income_sources i WHERE i.user_id = auth.uid())
  );

-- Al cambiar el sueldo a mano, los pagos anteriores a esta fecha dejan de contar.
ALTER TABLE income_sources ADD COLUMN IF NOT EXISTS pay_history_from DATE;

-- ---------- 2. Qué porcentaje de lo que queda va al fondo de emergencia ----------
-- Vacío: aún no elige. 0: eligió no apartar.
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS emergency_monthly_pct SMALLINT
  CHECK (emergency_monthly_pct BETWEEN 0 AND 100);

COMMIT;

-- ---------- Comprobación: solo lee configuración, no datos de personas ----------
SELECT * FROM (
  SELECT 1 AS orden, 'Columnas nuevas' AS revision,
    CASE WHEN COUNT(*) = 2 THEN 'OK' ELSE 'REVISAR: ' || COUNT(*) || ' de 2' END AS resultado
  FROM information_schema.columns
  WHERE table_schema = 'public' AND (table_name, column_name) IN
    (('income_sources', 'pay_history_from'), ('user_settings', 'emergency_monthly_pct'))
  UNION ALL
  SELECT 2, 'Tabla nueva protegida',
    CASE WHEN COUNT(*) = 1 THEN 'OK' ELSE 'REVISAR' END
  FROM pg_class
  WHERE relnamespace = 'public'::regnamespace AND relrowsecurity AND relname = 'pay_records'
  UNION ALL
  SELECT 3, 'Regla nueva',
    CASE WHEN COUNT(*) = 1 THEN 'OK' ELSE 'REVISAR' END
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'pay_records'
) c ORDER BY orden;
