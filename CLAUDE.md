# Finanzarte

Finanzas personales y en pareja para México. Ionic 8 + Angular 21, Supabase y Vercel.
Los textos de la app y los reportes van en español neutro. Este repositorio es público.

## Comandos

```bash
npm ci
npm start              # desarrollo (antes, copia environment.example.ts a environment.ts)
npm run build          # compila en www/
```

Probar todo en una copia local, con usuarios inventados:

```bash
SUPABASE_URL=/sb SUPABASE_ANON_KEY=solo-pruebas POSTHOG_KEY=solo-pruebas node scripts/generate-env.js  # reemplaza environment*.ts
npm run build
bash pruebas/scripts/preparar.sh /tmp/lab
source /tmp/lab/entorno.sh
(cd /tmp/lab && node apps/finanzarte.mjs "$OLDPWD")      # capturas en /tmp/lab/capturas
(cd /tmp/lab && node apps/quincena.mjs "$OLDPWD")        # "Disponible" hasta el próximo pago, a solas y en pareja
(cd /tmp/lab && node apps/recibos.mjs "$OLDPWD")         # recibos de nómina inventados, XML y PDF
(cd /tmp/lab && node apps/actualizar.mjs "$OLDPWD")      # publica versiones seguidas y revisa que la app se actualice sola
(cd /tmp/lab && node apps/accesibilidad.mjs "$OLDPWD")   # contraste, nombres y botones de 44 px
bash pruebas/scripts/preparar.sh /tmp/lab apagar
```

`preparar.sh` copia `pruebas/` al laboratorio: córrelo de nuevo si cambias una prueba.
GitHub Actions corre lo mismo en cada push (`.github/workflows/pruebas.yml`).

## Estructura

- `src/app/features/`: pantallas (tablero, gastos, ahorros, sueldo, ajustes, acceso).
- `src/app/core/services/`: datos y cálculos. Hogar y gastos compartidos: `household.service.ts`. Impuestos: `tax-calculation.service.ts`.
- `src/app/core/services/paycheck.service.ts` y `features/paycheck/`: "Disponible" hasta el próximo pago (semana, quincena o mes), después de los pagos y de lo que cada meta aparta al mes, saldo mensual con la pareja y las tres preguntas de quien empieza. No pide datos en cada pago.
- `features/paycheck/pay-schedule.page.ts` (`/como-te-pagan/:id`): el único lugar para cambiar el sueldo desde el inicio. Los otros ingresos se editan en Presupuesto; `salariesOf` decide cuál es cuál.
- `features/paycheck/payslip.ts` y `payslip-reader.ts`: leen recibos de nómina (XML del SAT o PDF con texto) en el teléfono; el archivo no se envía ni se guarda, solo la fecha y el monto al confirmar. pdf.js se descarga de `assets/pdfjs/` solo al subir un PDF. Prueba solo con recibos inventados.
- `models/pay-history.model.ts`, `pay-history.service.ts` y `features/paycheck/pay-history.component.ts`: fecha y monto de cada pago confirmado (`pay_records`). Se calcula con el menor de los últimos 3 (4 por semana), cada quincena con las de su mitad; el promedio solo informa. Cambiar el sueldo a mano deja de contar lo anterior (`pay_history_from`).
- `features/paycheck/emergency-share.component.ts`: la persona elige qué porcentaje de lo que queda va a Emergencia (`emergency_monthly_pct`; vacío es sin elegir, 0 es nada) y se resta de "Disponible" como una meta.
- `src/app/core/services/app-update.service.ts`: el teléfono guarda la app completa; esto busca la versión nueva al abrir y al volver, y recarga sola si nadie la está usando. Si hay algo escrito, muestra "Actualizar".
- `src/app/core/services/analytics.service.ts`: lo único que se mide (PostHog), 7 eventos. Sin `POSTHOG_KEY` no envía nada.
- `supabase/schema.sql` y `supabase/migrations/`: la base. Se aplican a mano en Supabase.
- `pruebas/apps/finanzarte.mjs`: el recorrido. `pruebas/apps/accesibilidad.mjs`: accesibilidad, tamaño de botones y textos encimados o cortados por pantalla, también con letra grande a 320 px. `pruebas/scripts/`: el laboratorio, que imita solo una parte de Supabase.

## Reglas

- Prueba cada cambio sin que te lo pidan. Si el recorrido no lo cubre, agrega una prueba.
- Si una prueba falla, corrige la causa. Nunca la quites ni la aflojes.
- Puedes crear ramas, abrir pull requests y corregir fallas por tu cuenta.
- Pregunta antes de unir a `main` (se publica solo), tocar la base real, publicar, pagar o invitar personas.
- Nunca uses llaves, cuentas ni datos reales en las pruebas ni en el repositorio.
- Toda tabla nueva lleva RLS. Lo personal no lo ve la pareja; lo del hogar no lo ve nadie de fuera.
- A PostHog nunca van montos, nombres, correos ni nombres de gastos. Medir algo nuevo exige actualizar el aviso de privacidad.
- Antes de borrar, confirma con `ConfirmDeleteService`. Editar y borrar usan `.row-action` (44 px, separados).
- Cada pantalla debe funcionar al recargarla o abrirla por dirección directa.
- Reporta corto: si se puede usar, qué falla y un solo paso siguiente.
