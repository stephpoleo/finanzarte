// Comprueba que la base de una app se puede crear desde cero y que sus tablas están protegidas.
// Uso: node scripts/revisar-base.mjs CARPETA_DE_LA_APP [tablas-extra.sql]
import { montar } from './laboratorio.mjs';
const lab = await montar({ raiz: process.argv[2], sqlExtra: process.argv[3], soloBase: true });
const { rows } = await lab.pool.query(`select c.relname as tabla, c.relrowsecurity as rls,
  (select count(*)::int from pg_policy p where p.polrelid = c.oid) as reglas
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`);
lab.anotar(`La base se crea desde cero (${rows.length} tablas)`, rows.length && !lab.avisos.length, `${lab.avisos.length} instrucciones fallan`);
const abiertas = rows.filter((t) => !t.rls).map((t) => t.tabla);
lab.anotar('Todas las tablas tienen RLS activado', !abiertas.length, `sin RLS: ${abiertas.join(', ')}`);
await lab.cerrar();
process.exit(lab.resumen());
