// Revisa accesibilidad (WCAG 2.1 AA, con axe) y tamaño de botones en cada pantalla, con datos inventados.
// Uso: node accesibilidad.mjs CARPETA_DE_LA_APP
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { montar, hasta, URL_APP } from '../scripts/laboratorio.mjs';

const MINIMO = 44; // px por lado: lo que un dedo alcanza sin fallar
const SEPARACION = 8; // px entre editar y borrar
const AXE = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'); // se evalúa: la app no admite scripts ajenos
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FOTOS = path.join(process.env.CAPTURAS || path.join(process.cwd(), 'capturas'), 'accesibilidad');
fs.rmSync(FOTOS, { recursive: true, force: true });
fs.mkdirSync(FOTOS, { recursive: true });

const lab = await montar({ raiz: path.resolve(process.argv[2] || '.'), sqlExtra: path.join(AQUI, 'finanzarte.sql') });
const { pool, anotar, paso, clave } = lab;
const navegador = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });

async function abrirNavegador() {
  // 360 px: el ancho de teléfono más común, y el que más aprieta los botones.
  const ctx = await navegador.newContext({ viewport: { width: 360, height: 800 }, locale: 'es-MX', reducedMotion: 'reduce' });
  await ctx.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  return p;
}
const abrir = async (p, ruta) => { await p.goto(URL_APP + ruta); await p.waitForLoadState('networkidle'); await p.waitForTimeout(500); };
async function registrar(p, nombre, correo) {
  await abrir(p, '/auth/register');
  for (const [c, v] of [['fullName', nombre], ['email', correo], ['password', clave], ['confirmPassword', clave]])
    await p.locator(`ion-input[formcontrolname="${c}"] input`).first().fill(v);
  await p.locator('ion-button.submit-button').click();
  return hasta(async () => (await pool.query('select id from auth.users where email = $1', [correo])).rows[0]?.id);
}

// Botones visibles más chicos que MINIMO, y pares editar/borrar demasiado juntos.
const medir = (p) => p.evaluate(([minimo, separacion]) => {
  const pagina = [...document.querySelectorAll('ion-router-outlet > .ion-page:not(.ion-page-hidden)')].pop() || document.body;
  const zonas = [pagina, ...document.querySelectorAll('ion-alert')];
  const nombre = (e) => (e.getAttribute('aria-label') || e.innerText || e.shadowRoot?.querySelector('[aria-label]')?.getAttribute('aria-label') || e.className || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  const caja = (e) => e.getBoundingClientRect();
  const visibles = (sel) => zonas.flatMap((z) => [...z.querySelectorAll(sel)]).filter((e) => caja(e).width && getComputedStyle(e).visibility !== 'hidden');
  const chicos = visibles('button, ion-button, ion-fab-button, ion-segment-button, ion-back-button, [role="button"], select')
    .filter((e) => !e.closest('ion-select, ion-input'))
    .filter((e) => Math.round(caja(e).width) < minimo || Math.round(caja(e).height) < minimo)
    .map((e) => `"${nombre(e)}" ${Math.round(caja(e).width)}×${Math.round(caja(e).height)}`);
  const juntos = visibles('.row-action.danger').flatMap((borrar) => {
    const editar = borrar.previousElementSibling;
    return editar && caja(borrar).left - caja(editar).right < separacion ? [`"${nombre(editar)}" y "${nombre(borrar)}"`] : [];
  });
  // Una tarjeta puede recortar lo que se sale, y entonces la página no se ve más ancha.
  const fuera = visibles('p, h1, h2, h3, span, strong, a, button, ion-button').filter((e) => caja(e).right > innerWidth + 1).map((e) => `"${nombre(e)}"`);
  return { fuera: [...new Set(fuera)], chicos: [...new Set(chicos)], juntos, ancho: pagina.querySelector('ion-content')?.shadowRoot?.querySelector('main')?.scrollWidth || 0 };
}, [MINIMO, SEPARACION]);

async function revisar(p, pantalla) {
  await p.mouse.move(0, 0); // en el teléfono no hay puntero encima de nada
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(FOTOS, pantalla.toLowerCase().replace(/[^a-z0-9áéíóú]+/g, '-') + '.png') });
  const { chicos, juntos, ancho, fuera } = await medir(p);
  anotar(`${pantalla}: botones de al menos ${MINIMO} px`, !chicos.length, chicos.join(', '));
  if (juntos.length) anotar(`${pantalla}: editar y borrar separados`, false, juntos.join(', '));
  if (fuera.length) anotar(`${pantalla}: nada se sale de la pantalla`, false, fuera.join(', '));
  if (ancho > 360) anotar(`${pantalla}: cabe en 360 px de ancho`, false, `mide ${ancho} px`);
  if (!(await p.evaluate(() => 'axe' in window))) await p.evaluate(AXE);
  const fallas = await p.evaluate(async () => {
    const r = await window.axe.run({ exclude: ['.ion-page-hidden'] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 40).map((n) => {
      const d = n.any[0]?.data;
      return n.target.flat().pop() + (d?.contrastRatio ? ` ${d.fgColor} en ${d.bgColor} = ${d.contrastRatio}` : '');
    }).join('; ')}`);
  });
  anotar(`${pantalla}: accesibilidad`, !fallas.length, fallas.join('\n    '));
}

try {
  const publico = await abrirNavegador();
  const p = await abrirNavegador();
  const otra = await abrirNavegador();
  let ana, beto;
  await paso('Datos de prueba listos', async () => {
    [ana, beto] = await Promise.all([registrar(p, 'Ana Prueba', 'ana@prueba.test'), registrar(otra, 'Beto Prueba', 'beto@prueba.test')]);
    const q = (sql, v) => pool.query(sql, v);
    const hogar = (await q(`insert into households (name, created_by) values ('Casa de prueba', $1) returning id`, [ana])).rows[0].id;
    await q(`insert into household_members (household_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')`, [hogar, ana, beto]);
    await q(`insert into income_sources (user_id, name, amount, frequency) values ($1, 'Sueldo', 30000, 'monthly'), ($2, 'Sueldo', 20000, 'monthly')`, [ana, beto]);
    const g = (await q(`insert into expenses (user_id, name, amount, type, category) values
      ($1, 'Renta del departamento', 10000, 'fixed', 'rent'), ($1, 'Gimnasio', 500, 'fixed', 'health'), ($1, 'Salidas', 1200, 'variable', 'entertainment'), ($2, 'Luz', 1000, 'fixed', 'utilities')
      returning id, name, user_id`, [ana, beto])).rows;
    for (const e of g.filter((e) => ['Renta del departamento', 'Luz'].includes(e.name)))
      await q('insert into shared_expenses (household_id, expense_id, user_id) values ($1, $2, $3)', [hogar, e.id, e.user_id]);
    await q(`insert into debts (user_id, name, debt_type, current_balance, initial_balance, minimum_payment, interest_rate, is_paid_off) values
      ($1, 'Tarjeta azul', 'credit_card', 8000, 9000, 800, 45, false), ($1, 'Préstamo viejo', 'personal_loan', 0, 3000, 300, 20, true)`, [ana]);
    await q(`insert into short_term_goals (user_id, name, target_amount, current_amount, deadline) values ($1, 'Vacaciones', 12000, 3000, current_date + 200)`, [ana]);
    await q(`insert into cancellable_expenses (user_id, name, monthly_cost, category, priority) values ($1, 'Series', 199, 'subscription', 'immediate')`, [ana]);
    await q(`insert into investments (user_id, name, type, initial_amount, current_amount, expected_return) values ($1, 'Fondo índice', 'etf', 5000, 5400, 9)`, [ana]);
    const sofipo = (await q(`insert into sofipos (nombre, gat_nominal, gat_real) values ('Caja Prueba', 12, 8) returning id`)).rows[0].id;
    await q(`insert into sofipo_plazos (sofipo_id, plazo, tasa) values ($1, 0, 12)`, [sofipo]);
    await q(`insert into emergency_sofipo_allocations (user_id, sofipo_id, sofipo_name, amount, term_days, rate) values ($1, $2, 'Caja Prueba', 3000, 0, 12)`, [ana, sofipo]);
    await q(`insert into emergency_cetes_allocation (user_id, amount, term_days, rate) values ($1, 4000, 28, 9.5)`, [ana]);
    const meta = (await q(`insert into savings_goals (user_id, name, target_amount, current_amount, deadline) values ($1, 'Enganche', 50000, 9000, current_date + 400) returning id`, [ana])).rows[0].id;
    await q(`insert into savings_goals (user_id, household_id, name, target_amount, current_amount, color) values ($1, $2, 'Viaje', 20000, 5000, '#f59e0b')`, [ana, hogar]);
    await q(`insert into savings_deposits (goal_id, user_id, amount, note) values ($1, $2, 9000, 'Aguinaldo')`, [meta, ana]);
    ana = { id: ana, meta, renta: g.find((e) => e.name.startsWith('Renta')).id };
    return true;
  });
  await otra.close();

  const nueva = await abrirNavegador();
  await registrar(nueva, 'Sol Prueba', 'sol@prueba.test');
  await abrir(nueva, '/dashboard');
  await nueva.waitForURL((u) => u.pathname === '/quincena');
  const pulsar = (nombre) => nueva.locator('app-first-steps').getByRole('button', { name: nombre }).click();
  await revisar(nueva, 'Preguntas 1');
  const recibo = (texto) => nueva.locator('app-first-steps input[type=file]').setInputFiles({ name: 'recibo.xml', mimeType: 'text/xml', buffer: Buffer.from(texto) });
  await recibo('<factura/>');
  await nueva.getByRole('alert').waitFor();
  await revisar(nueva, 'Archivo que no es un recibo');
  await recibo(`<n:Nomina xmlns:n="http://www.sat.gob.mx/nomina12" TipoNomina="O" FechaPago="2027-01-15" TotalPercepciones="7500"><n:Receptor PeriodicidadPago="04"/></n:Nomina>`);
  await nueva.getByRole('button', { name: 'Sí, es correcto' }).waitFor();
  await revisar(nueva, 'Confirmar el recibo');
  await pulsar('Corregir');
  await pulsar('Atrás');
  await pulsar('Cada quincena');
  await pulsar('Dos montos distintos');
  await pulsar('Seguir'); // sin monto: muestra el error
  await revisar(nueva, 'Preguntas 2');
  await nueva.locator('input[name=amount]').fill('12000');
  await nueva.locator('input[name=monthEnd]').fill('10000');
  await pulsar('Seguir');
  await pulsar('Renta');
  await revisar(nueva, 'Preguntas 3');
  await nueva.locator('app-first-steps').getByRole('button', { name: 'Ver cuánto puedo gastar' }).click();
  await nueva.locator('.free-amount').waitFor();
  await revisar(nueva, 'Puedes gastar');
  await nueva.getByLabel('Cambiar lo que cobras').click();
  await nueva.getByRole('button', { name: 'Cambiar cómo cobro siempre' }).click();
  await revisar(nueva, 'Cambiar cada cuánto cobra');
  await nueva.getByRole('button', { name: 'Cada semana' }).click();
  await revisar(nueva, 'Cobro semanal');
  await abrir(nueva, '/dashboard');
  await nueva.getByLabel('Editar Sueldo').click();
  await revisar(nueva, 'Inicio con dos montos');
  await nueva.close();

  for (const [pantalla, ruta] of [['Entrar', '/auth/login'], ['Registro', '/auth/register']]) { await abrir(publico, ruta); await revisar(publico, pantalla); }
  await publico.close();

  await abrir(p, '/dashboard');
  for (const s of await p.locator('.expense-section-hdr').all()) await s.click();
  await p.getByLabel('Borrar Gimnasio').click();
  await p.locator('ion-alert').waitFor();
  await revisar(p, 'Confirmar antes de borrar');
  await p.locator('ion-alert button', { hasText: 'Cancelar' }).click();
  await p.locator('ion-alert').waitFor({ state: 'detached' });
  await revisar(p, 'Presupuesto');
  for (const nombre of ['Agregar ingreso', 'Agregar gasto', 'Editar Sueldo', 'Editar Gimnasio']) await p.getByLabel(nombre, { exact: true }).click();
  await revisar(p, 'Presupuesto con formularios');
  await abrir(p, '/dashboard');
  await p.locator('.toggle-btn', { hasText: 'Hogar' }).click();
  await p.locator('.hh-partner-toggle').click();
  await revisar(p, 'Presupuesto del hogar');
  // Por pestaña: lo que hay que abrir primero, y los botones que muestran formularios.
  const pestanas = {
    Deudas: [['.debt-row >> nth=0', '.toggle-paid'], ['Agregar deuda']],
    Emergencia: [['.tips-header'], ['Agregar SOFIPO', 'Editar CETES', 'Agregar efectivo físico']],
    Ahorros: [['.tips-header', '.help-toggle'], ['Agregar meta', 'Editar Vacaciones']],
    Inversiones: [[], ['Agregar inversión', 'Editar Fondo índice']],
    Retiro: [[], []],
  };
  for (const [t, [abrirAntes, formularios]] of Object.entries(pestanas)) {
    await p.locator('.nav-tab', { hasText: t }).click();
    for (const s of abrirAntes) await p.locator(s).click();
    await revisar(p, t);
    for (const nombre of formularios) { const b = p.getByLabel(nombre, { exact: true }); if (await b.isEnabled()) await b.click(); }
    if (formularios.length) await revisar(p, `${t} con formularios`);
    if (t === 'Emergencia') {
      await p.locator('.sub-tab', { hasText: 'Plan B' }).click();
      await p.getByLabel('Agregar gasto cancelable').click();
      await revisar(p, 'Plan B');
    }
  }
  for (const [pantalla, ruta] of [['Gastos', '/expenses'], ['Editar gasto', `/expenses/edit/${ana.renta}`], ['Metas', '/savings'],
    ['Detalle de meta', `/savings/${ana.meta}`], ['Nueva meta', '/savings/add'], ['Sueldo', '/salary'], ['Configuración', '/settings']]) {
    await abrir(p, ruta);
    await revisar(p, pantalla);
  }
  const abrirQuincena = async () => {
    await abrir(p, '/quincena');
    await p.getByLabel('Cambiar lo que cobras').click();
    await p.getByRole('button', { name: 'Ver por qué' }).click();
    await p.getByLabel('Cambiar cómo se paga Renta').click();
    await p.locator('app-paycheck').getByRole('button', { name: 'Falta un gasto' }).click();
  };
  await abrirQuincena();
  await revisar(p, 'Quincena con formularios');
  await p.emulateMedia({ colorScheme: 'dark' });
  await abrirQuincena();
  await revisar(p, 'Quincena en modo oscuro');
  for (const [pantalla, ruta] of [['Presupuesto', '/dashboard'], ['Gastos', '/expenses'], ['Editar gasto', `/expenses/edit/${ana.renta}`], ['Metas', '/savings'],
    ['Detalle de meta', `/savings/${ana.meta}`], ['Sueldo', '/salary'], ['Configuración', '/settings']]) {
    await abrir(p, ruta);
    await revisar(p, `${pantalla} en modo oscuro`);
  }
} finally {
  await navegador.close();
  await lab.cerrar();
}
process.exit(lab.resumen());
