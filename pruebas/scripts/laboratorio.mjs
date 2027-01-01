// Laboratorio: copia local de una app con Supabase, lista para recorrerla con usuarios inventados.
// Solo acepta una base local; nunca toca la base real ni internet.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { iniciar } from './servidor.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PUERTO = +(process.env.PUERTO || 4400);
export const URL_APP = `http://127.0.0.1:${PUERTO}`;

// raiz: carpeta de la app. sqlExtra: archivo con tablas que existen en Supabase pero no en el repo.
export async function montar({ raiz, sqlExtra, soloBase = false }) {
  const host = process.env.PGHOST || '127.0.0.1';
  if (!['127.0.0.1', 'localhost'].includes(host) && !host.startsWith('/')) throw new Error('Estas pruebas solo corren contra una base local.');
  const www = ['www/browser', 'www', 'dist', 'out'].map((d) => path.join(raiz, d)).find((d) => fs.existsSync(path.join(d, 'index.html')));
  if (!www && !soloBase) throw new Error('Falta compilar la app.');

  // Base nueva en cada corrida
  const conexion = { host, port: +(process.env.PGPORT || 5432), user: process.env.PGUSER || 'postgres', password: process.env.PGPASSWORD };
  const base = `laboratorio_pruebas_${PUERTO}`; // una por puerto: dos recorridos pueden correr a la vez
  const admin = new pg.Client({ ...conexion, database: 'postgres' });
  await admin.connect();
  await admin.query(`drop database if exists ${base} with (force)`);
  await admin.query(`create database ${base}`);
  await admin.query(`alter database ${base} set search_path = public, extensions`);
  await admin.end();
  const pool = new pg.Pool({ ...conexion, database: base });
  await pool.query(fs.readFileSync(path.join(AQUI, 'base.sql'), 'utf8'));
  if (sqlExtra && fs.existsSync(sqlExtra)) await pool.query(fs.readFileSync(sqlExtra, 'utf8'));
  const avisos = [];
  const esquema = path.join(raiz, 'supabase/schema.sql');
  if (fs.existsSync(esquema)) avisos.push(...(await cargarEsquema(pool, fs.readFileSync(esquema, 'utf8'))));
  const migraciones = path.join(raiz, 'supabase/migrations');
  if (fs.existsSync(migraciones))
    for (const f of fs.readdirSync(migraciones).filter((f) => f.endsWith('.sql')).sort())
      await pool.query(fs.readFileSync(path.join(migraciones, f), 'utf8')).catch((e) => { throw new Error(`Falló la migración ${f}: ${e.message}`); });

  const servidor = soloBase ? null : await iniciar(pool, www, PUERTO, cabeceras(raiz));
  const resultados = [];
  const anotar = (nombre, bien, nota = '') => {
    resultados.push({ nombre, bien: !!bien, nota });
    console.log(`${bien ? '✓' : '✗'} ${nombre}${nota && !bien ? ' — ' + nota : ''}`);
  };
  return {
    pool, avisos, resultados, anotar,
    clave: crypto.randomBytes(12).toString('base64url'),
    async paso(nombre, fn) {
      try { const r = await fn(); anotar(nombre, r, 'no pasó lo esperado'); return r; }
      catch (e) { anotar(nombre, false, e.message.split('\n')[0]); return false; }
    },
    // Consulta la base como lo haría la app con la sesión de esa persona (respeta RLS).
    async api(token, metodo, ruta, cuerpo) {
      const r = await fetch(`${URL_APP}/sb/rest/v1/${ruta}`, {
        method: metodo, body: cuerpo && JSON.stringify(cuerpo),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', prefer: 'return=representation' },
      });
      const t = await r.text();
      return { ok: r.ok, datos: t ? JSON.parse(t) : null };
    },
    async cerrar() {
      servidor?.close();
      servidor?.closeAllConnections?.();
      await pool.end();
    },
    resumen() {
      const mal = resultados.filter((r) => !r.bien);
      const titulo = mal.length ? `Hay ${mal.length} por corregir de ${resultados.length} pruebas` : `Las ${resultados.length} pruebas pasaron`;
      const texto = [`## ${titulo}`, '', ...resultados.map((r) => `- ${r.bien ? '✅' : '❌'} ${r.nombre}${r.bien ? '' : ` (${r.nota})`}`)];
      if (avisos.length) texto.push('', '### Avisos de `schema.sql` (no detienen la prueba)', '', ...avisos.map((a) => `- ${a}`));
      if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, texto.join('\n') + '\n');
      console.log(`\n${titulo}${avisos.length ? `\nAvisos de schema.sql:\n  ${avisos.join('\n  ')}` : ''}`);
      return mal.length ? 1 : 0;
    },
  };
}

// Las mismas cabeceras de seguridad que pone Vercel, para notar si alguna rompe la app.
function cabeceras(raiz) {
  const f = path.join(raiz, 'vercel.json');
  const reglas = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).headers || [] : [];
  return Object.fromEntries(reglas.filter((r) => r.source === '/(.*)').flatMap((r) => r.headers.map((h) => [h.key, h.value])));
}

export const hasta = async (fn, ms = 7000) => {
  for (const fin = Date.now() + ms; Date.now() < fin; await new Promise((r) => setTimeout(r, 150))) {
    const v = await fn().catch(() => false);
    if (v) return v;
  }
  return false;
};

// Algunos schema.sql usan tablas antes de crearlas: se corre instrucción por instrucción, en varias vueltas.
async function cargarEsquema(pool, sql) {
  let pendientes = dividir(sql);
  for (let antes = Infinity; pendientes.length && pendientes.length < antes; ) {
    antes = pendientes.length;
    const fallan = [];
    for (const p of pendientes) await pool.query(p.sql).catch((e) => fallan.push({ sql: p.sql, error: e.message }));
    pendientes = fallan;
  }
  return pendientes.map((p) => `${p.error} → ${p.sql.replace(/--.*$/gm, '').trim().split('\n')[0].slice(0, 90)}`);
}
function dividir(sql) {
  const partes = [];
  let actual = '', i = 0;
  while (i < sql.length) {
    const resto = sql.slice(i);
    const m = resto.match(/^(--[^\n]*|'(?:[^']|'')*'|(\$\w*\$)[\s\S]*?\2)/);
    if (m) { actual += m[0]; i += m[0].length; continue; }
    if (sql[i] === ';') { if (actual.replace(/--[^\n]*/g, '').trim()) partes.push({ sql: actual }); actual = ''; } else actual += sql[i];
    i++;
  }
  if (actual.replace(/--[^\n]*/g, '').trim()) partes.push({ sql: actual });
  return partes;
}
