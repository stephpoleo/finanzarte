// Recorre Finanzarte como lo haría una pareja. Uso: node finanzarte.mjs CARPETA_DE_LA_APP
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { montar, hasta, URL_APP } from '../scripts/laboratorio.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(process.argv[2] || '.');
const FOTOS = process.env.CAPTURAS || path.join(process.cwd(), 'capturas');
fs.rmSync(FOTOS, { recursive: true, force: true });
fs.mkdirSync(FOTOS, { recursive: true });

const lab = await montar({ raiz: RAIZ, sqlExtra: path.join(AQUI, 'finanzarte.sql') });
const { pool, api, paso, anotar, clave: CLAVE } = lab;
const navegador = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
const erroresJs = [];
const todos = []; // lo que la app intenta enviar a PostHog; nunca sale de aquí
let sinPostHog = false, fallidos = 0;

// Sin service worker: sus peticiones se saltan los filtros de red de abajo.
async function persona(nombre, correo) {
  const ctx = await navegador.newContext({ viewport: { width: 412, height: 1300 }, locale: 'es-MX', serviceWorkers: 'block' });
  await ctx.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());
  await ctx.route('https://us.i.posthog.com/**', (r) => {
    if (sinPostHog) { fallidos++; return r.abort(); }
    if (r.request().method() === 'POST') todos.push({ quien: nombre, url: r.request().url(), cuerpo: r.request().postData() });
    return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{}' });
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => erroresJs.push(`${nombre}: ${e.message.slice(0, 150)}`));
  p.on('console', (m) => { if (/content security policy/i.test(m.text())) erroresJs.push(`${nombre}: ${m.text().slice(0, 200)}`); });
  const texto = () => p.innerText('body');
  const yo = {
    nombre, correo, p, texto,
    ve: (t, ms) => hasta(async () => (await texto()).includes(t), ms),
    abrir: async (ruta) => { await p.goto(URL_APP + ruta); await p.waitForLoadState('networkidle'); await p.waitForTimeout(500); },
    ir: async (ruta) => { await p.evaluate((r) => { history.pushState({}, '', r); dispatchEvent(new PopStateEvent('popstate')); }, ruta); await p.waitForTimeout(900); },
    foto: (n) => p.screenshot({ path: path.join(FOTOS, n + '.png') }),
    marcar: (clase) => p.locator('ion-checkbox.' + clase).last().click({ position: { x: 12, y: 20 } }),
    async registrar({ medir = true } = {}) {
      await yo.abrir('/auth/register');
      for (const [c, v] of [['fullName', nombre], ['email', correo], ['password', CLAVE], ['confirmPassword', CLAVE]])
        await p.locator(`ion-input[formcontrolname="${c}"] input`).first().fill(v);
      await yo.marcar('consent-required');
      if (medir) await yo.marcar('consent-measuring');
      await p.locator('ion-button.submit-button').click();
      const s = await hasta(() => p.evaluate(() => { for (const k in localStorage) if (k.includes('auth-token')) return JSON.parse(localStorage[k]); }));
      yo.token = s?.access_token; yo.id = s?.user?.id;
      // Al entrar por primera vez, el inicio lleva a las tres preguntas de la quincena.
      await yo.abrir('/dashboard');
      await p.waitForURL((u) => u.pathname === '/quincena');
      await yo.abrir('/dashboard');
      return yo.token && p.url().includes('/dashboard');
    },
    async gasto(nombreGasto, monto, compartido) {
      await yo.abrir('/dashboard'); await yo.ir('/expenses/add');
      const f = p.locator('app-expense-form').last();
      await f.locator('ion-input[type="text"] input').fill(nombreGasto);
      await f.locator('ion-input[type="number"] input').fill(String(monto));
      await f.locator('ion-radio[value="fixed"]').click();
      await f.locator('ion-select').click();
      await p.locator('ion-alert .alert-radio-button').first().click();
      await p.locator('ion-alert .alert-button-group button').last().click();
      await p.locator('ion-alert').waitFor({ state: 'detached' });
      if (compartido) await f.locator('ion-toggle').click();
      await f.locator('ion-toolbar ion-button').last().click();
      // Al terminar de guardar (y de compartir), la app vuelve sola a la lista.
      await p.waitForURL((u) => u.pathname === '/expenses');
      return (await api(yo.token, 'GET', 'expenses?select=*')).datos.some((g) => g.name === nombreGasto);
    },
    async miParte() {
      await yo.abrir('/dashboard');
      await p.locator('.toggle-btn', { hasText: 'Hogar' }).click();
      return hasta(async () => (await texto()).split('\n').find((l) => l.includes('Mi parte')));
    },
  };
  return yo;
}

// ---------- El recorrido ----------
try {
  const ana = await persona('Ana Prueba', 'ana@prueba.test');
  const beto = await persona('Beto Prueba', 'beto@prueba.test');
  const extra = await persona('Extra Prueba', 'extra@prueba.test');

  await paso('Registro: sin aceptar el aviso no se puede crear la cuenta, y nada viene marcado', async () => {
    await ana.abrir('/auth/register');
    const marcadas = await ana.p.locator('ion-checkbox').evaluateAll((l) => l.map((c) => c.checked));
    for (const [c, v] of [['fullName', 'Ana'], ['email', 'ana@prueba.test'], ['password', CLAVE], ['confirmPassword', CLAVE]])
      await ana.p.locator(`ion-input[formcontrolname="${c}"] input`).first().fill(v);
    const boton = ana.p.locator('ion-button.submit-button');
    const apagado = () => boton.evaluate((b) => b.disabled);
    await ana.foto('0-registro');
    const antes = await apagado();
    await ana.marcar('consent-measuring');
    const soloMedir = await apagado();
    await ana.marcar('consent-required');
    return marcadas.join() === 'false,false' && antes && soloMedir && hasta(async () => !(await apagado()));
  });
  await paso('Registro: leer el aviso y volver no borra lo escrito', async () => {
    await ana.p.locator('app-consent-fields a').click();
    if (!(await ana.ve('Aviso de privacidad integral'))) return false;
    await ana.foto('0-aviso');
    await ana.p.locator('app-privacy-notice ion-back-button').click();
    await ana.p.waitForURL((u) => u.pathname === '/auth/register');
    return (await ana.p.locator('ion-input[formcontrolname="email"] input').first().inputValue()) === 'ana@prueba.test'
      && ana.p.locator('ion-checkbox.consent-required').evaluate((c) => c.checked);
  });
  await paso('Aviso: se abre por dirección directa sin iniciar sesión', async () => {
    await ana.abrir('/privacidad');
    return ana.ve('Secretaría Anticorrupción y Buen Gobierno');
  });

  await paso('Tres personas se registran y entran', async () => (await ana.registrar()) && (await beto.registrar()) && (await extra.registrar()));

  await paso('Sueldo: MX$25,000 retiene MX$3,451.65 de ISR (tarifa 2027)', async () => {
    await extra.abrir('/salary');
    await extra.p.locator('ion-input input').first().fill('25000');
    await extra.p.locator('ion-input input').first().press('Tab');
    const calcular = extra.p.locator('ion-button', { hasText: /calcular/i });
    if (await calcular.count()) await calcular.first().click();
    return extra.ve('3,451.65');
  });

  await paso('Ana crea un hogar', async () => {
    await ana.abrir('/settings');
    await ana.p.locator('ion-button', { hasText: 'Crear hogar' }).click();
    await ana.p.locator('ion-alert input').fill('Casa de prueba');
    await ana.p.locator('ion-alert button').last().click();
    return ana.ve('Casa de prueba');
  });
  await paso('Ana invita a Beto, aunque escriba su correo con mayúsculas', async () => {
    await ana.p.locator('.invite-input input').fill('Beto@Prueba.test');
    await ana.p.locator('.invite-form ion-button').click();
    return hasta(async () => (await api(beto.token, 'GET', 'household_invitations?select=*')).datos.length === 1);
  });
  await paso('El tablero avisa a Beto que tiene una invitación', async () => {
    await beto.abrir('/dashboard');
    return hasta(async () => /invit/i.test(await beto.texto()), 4000);
  });
  await beto.foto('1-tablero-con-invitacion');
  await paso('Beto acepta la invitación', async () => {
    await beto.abrir('/settings');
    await beto.p.locator('.invitation-actions ion-button').first().click();
    return hasta(async () => (await api(beto.token, 'GET', 'household_members?select=*')).datos.length === 2);
  });
  await paso('Cada quien ve el nombre de su pareja', async () => {
    const ve = async (yo, otro) => { await yo.abrir('/dashboard'); await yo.p.locator('.settings-btn').click(); return hasta(async () => (await yo.p.locator('.partner-row').innerText()).includes(otro), 4000); };
    return (await ve(ana, 'Beto')) && (await ve(beto, 'Ana'));
  });
  await beto.foto('2-nombre-de-la-pareja');
  await paso('Recargar Ajustes conserva el hogar', async () => {
    await beto.abrir('/settings');
    return beto.ve('Casa de prueba', 4000);
  });
  await beto.foto('3-ajustes-recargado');

  await api(ana.token, 'POST', 'income_sources', { user_id: ana.id, name: 'Sueldo', amount: 30000, frequency: 'monthly' });
  await api(beto.token, 'POST', 'income_sources', { user_id: beto.id, name: 'Sueldo', amount: 20000, frequency: 'monthly' });
  const gastos = async () => (await pool.query(`select e.id, e.name, e.user_id, s.id is not null as compartido
    from expenses e left join shared_expenses s on s.expense_id = e.id order by e.name`)).rows;
  const compartidos = async () => (await gastos()).filter((g) => g.compartido).map((g) => g.name).join(', ');
  await paso('Ana y Beto registran gastos', async () =>
    (await ana.gasto('Regalo sorpresa', 500, false)) && (await ana.gasto('Renta', 10000, true)) && (await beto.gasto('Luz', 1000, true)));
  const quedo = await compartidos();
  anotar('Al marcar un gasto como compartido, se comparte ese y no otro', quedo === 'Luz, Renta', `se marcaron Luz y Renta; quedaron compartidos: ${quedo || 'ninguno'}`);
  await ana.gasto('Dulces', 50, false).catch(() => {});
  const despues = await compartidos();
  anotar('Agregar un gasto personal no cambia los compartidos', despues === quedo, `antes: ${quedo || 'ninguno'}; después: ${despues || 'ninguno'}`);
  // Deja los datos correctos para que un fallo de arriba no arrastre a las pruebas que siguen.
  const hogarId = (await api(ana.token, 'GET', 'households?select=*')).datos[0].id;
  await pool.query(`delete from expenses where name = 'Dulces'`);
  await pool.query('delete from shared_expenses');
  for (const g of await gastos())
    if (g.name !== 'Regalo sorpresa') await pool.query('insert into shared_expenses (household_id, expense_id, user_id) values ($1, $2, $3)', [hogarId, g.id, g.user_id]);

  // Abrir por dirección directa equivale a recargar la página en esa pantalla.
  await paso('Recargar al editar un gasto conserva sus datos', async () => {
    const renta = (await gastos()).find((g) => g.name === 'Renta');
    await ana.abrir('/expenses/edit/' + renta.id);
    const f = ana.p.locator('app-expense-form').last();
    await ana.foto('4-editar-recargado');
    return (await f.locator('ion-input[type="text"] input').inputValue()) === 'Renta'
      && (await f.locator('ion-input[type="number"] input').inputValue()) === '10000'
      && (await f.locator('ion-toggle').evaluate((t) => t.checked));
  });
  await paso('Guardar esa edición cambia solo el monto y sigue compartido', async () => {
    const f = ana.p.locator('app-expense-form').last();
    await f.locator('ion-input[type="number"] input').fill('12000');
    await f.locator('ion-toolbar ion-button').last().click();
    await ana.p.waitForURL((u) => u.pathname === '/expenses');
    const filas = (await pool.query('select name, amount, type from expenses order by name')).rows;
    return filas.map((g) => `${g.name} ${g.amount} ${g.type}`).join() === 'Luz 1000 fixed,Regalo sorpresa 500 fixed,Renta 12000 fixed'
      && (await compartidos()) === 'Luz, Renta';
  });
  await pool.query(`update expenses set amount = 10000 where name = 'Renta'`);
  // Llega desde el tablero, con los datos ya en memoria.
  const cambiarCompartido = async (nombreGasto) => {
    const g = (await gastos()).find((x) => x.name === nombreGasto);
    await ana.abrir('/dashboard');
    await ana.ir('/expenses/edit/' + g.id);
    const f = ana.p.locator('app-expense-form').last();
    await f.locator('ion-toggle').click();
    await f.locator('ion-toolbar ion-button').last().click();
    await ana.p.waitForURL((u) => u.pathname === '/expenses');
    return compartidos();
  };
  await paso('Al editar y dejar de compartir, cambia solo ese gasto', async () => (await cambiarCompartido('Renta')) === 'Luz');
  await paso('Al editar y compartir, cambia solo ese gasto', async () => (await cambiarCompartido('Renta')) === 'Luz, Renta');
  await paso('Recargar al agregar un gasto permite marcarlo como compartido', async () => {
    await ana.abrir('/expenses/add');
    return hasta(() => ana.p.locator('app-expense-form ion-toggle').last().isVisible(), 4000);
  });

  // 500 personales + 60% de 11,000 compartidos. Las listas suman 10,500 con precios completos.
  await paso('El inicio explica por qué el total no es la suma de las listas', async () => {
    await ana.abrir('/dashboard');
    await ana.ve('Tu parte de lo compartido');
    const total = await ana.p.locator('.expense-card .expense-amount').innerText();
    const desglose = await ana.p.locator('.expense-breakdown').innerText();
    await ana.p.locator('.expense-section-hdr', { hasText: 'Gastos Fijos' }).click();
    await ana.foto('5-desglose-de-gastos');
    const fijos = await ana.p.locator('.expense-section-hdr', { hasText: 'Gastos Fijos' }).innerText();
    return total.includes('7,100') && ['$500', '6,600', '60% de', '11,000', 'no coinciden'].every((t) => desglose.includes(t))
      && fijos.includes('10,500') && (await ana.ve('Te toca $6,000'));
  });
  await paso('Borrar un gasto pide confirmación, y cancelar lo conserva', async () => {
    await pool.query(`insert into expenses (user_id, name, amount, type, category) values ($1, 'Por borrar', 10, 'fixed', 'other')`, [ana.id]);
    const existe = async () => (await gastos()).some((g) => g.name === 'Por borrar');
    await ana.abrir('/dashboard');
    await ana.p.locator('.expense-section-hdr', { hasText: 'Gastos Fijos' }).click();
    const responder = async (texto) => {
      await ana.p.getByLabel('Borrar Por borrar').click();
      await ana.p.locator('ion-alert button', { hasText: texto }).click();
      await ana.p.locator('ion-alert').waitFor({ state: 'detached' });
    };
    await responder('Cancelar');
    await ana.p.waitForTimeout(500);
    if (!(await existe())) return false;
    await responder('Borrar');
    return hasta(async () => !(await existe()));
  });
  // Gastos y Metas se abren con los botones del inicio, no escribiendo la dirección.
  const fila = (nombre) => ana.p.locator('app-expenses li', { hasText: nombre });
  await paso('Del inicio se llega a Gastos, que muestra el total y lo que te toca', async () => {
    await ana.abrir('/dashboard');
    await ana.p.locator('a', { hasText: 'Ver todos mis gastos' }).click();
    await ana.p.waitForURL((u) => u.pathname === '/expenses');
    await hasta(async () => (await ana.p.locator('app-expenses .card-note').count()) > 0);
    await ana.p.waitForTimeout(600);
    await ana.foto('7-gastos');
    const t = await ana.p.locator('app-expenses .page-card').innerText();
    return ['10,500', '6,500', 'Te toca $6,000'].every((x) => t.includes(x));
  });
  await paso('Recargar Gastos conserva lo que te toca', async () => {
    await ana.abrir('/expenses');
    return ana.ve('Te toca $6,000');
  });
  await paso('En Gastos, dejar de compartir y volver a compartir cambia solo ese gasto', async () => {
    const boton = ana.p.getByLabel('Compartir Renta con tu pareja');
    await boton.click();
    if (!(await hasta(async () => (await compartidos()) === 'Luz'))) return false;
    await boton.click();
    return hasta(async () => (await compartidos()) === 'Luz, Renta');
  });
  await paso('En Gastos, borrar pide confirmación y el inicio queda al día', async () => {
    await pool.query(`insert into expenses (user_id, name, amount, type, category) values ($1, 'Por borrar', 900, 'fixed', 'other')`, [ana.id]);
    const guardado = async () => Number((await pool.query(`select emergency_monthly_expenses e from user_settings where user_id = $1`, [ana.id])).rows[0]?.e);
    await ana.abrir('/dashboard');
    await ana.ve('8,000');
    await ana.p.locator('a', { hasText: 'Ver todos mis gastos' }).click();
    await ana.p.getByLabel('Borrar Por borrar').click();
    await ana.p.locator('ion-alert button', { hasText: 'Cancelar' }).click();
    await ana.p.locator('ion-alert').waitFor({ state: 'detached' });
    if (!(await fila('Por borrar').count())) return false;
    await ana.p.getByLabel('Borrar Por borrar').click();
    await ana.p.locator('ion-alert button', { hasText: 'Borrar' }).click();
    await fila('Por borrar').waitFor({ state: 'detached' });
    await ana.p.locator('app-expenses').getByLabel('Volver al inicio').click();
    await ana.p.waitForURL((u) => u.pathname === '/dashboard');
    return (await hasta(async () => (await ana.p.locator('.expense-card .expense-amount').innerText()).includes('7,100')))
      && hasta(async () => (await guardado()) === 7100);
  });
  await paso('Del inicio se llega a Metas, y una meta en pareja la ven los dos', async () => {
    await ana.abrir('/dashboard');
    await ana.p.locator('.nav-tab', { hasText: 'Ahorros' }).click();
    await ana.p.locator('a.goals-link').click();
    await ana.p.waitForURL((u) => u.pathname === '/savings');
    await ana.p.getByRole('button', { name: 'Crear meta en pareja' }).click();
    await ana.p.waitForURL((u) => u.pathname === '/savings/add');
    await ana.p.reload(); // recargar aquí no debe volverla personal
    await ana.p.waitForLoadState('networkidle');
    const f = ana.p.locator('app-goal-form').last();
    await f.locator('ion-input[type="text"] input').fill('Viaje a la playa');
    await f.locator('ion-input[type="number"] input').first().fill('20000');
    await f.locator('ion-toolbar ion-button').last().click();
    if (!(await hasta(async () => (await pool.query(`select 1 from savings_goals where name = 'Viaje a la playa' and household_id = $1`, [hogarId])).rows.length === 1))) return false;
    await api(ana.token, 'POST', 'savings_goals', { user_id: ana.id, name: 'Sorpresa de Ana', target_amount: 1000 });
    await beto.abrir('/savings');
    const veBeto = await beto.ve('Viaje a la playa');
    await beto.foto('8-metas');
    await ana.abrir('/savings');
    return veBeto && !(await beto.texto()).includes('Sorpresa de Ana') && (await ana.ve('Viaje a la playa')) && (await ana.ve('Sorpresa de Ana'));
  });
  await paso('Reparto proporcional: 6,600 y 4,400', async () => (await ana.miParte()).includes('6,600') && (await beto.miParte()).includes('4,400'));
  await ana.foto('6-reparto');
  await paso('Reparto 50/50: 5,500 para cada quien', async () => {
    await ana.p.getByText('50/50', { exact: true }).first().click();
    await ana.ve('5,500');
    return (await ana.miParte()).includes('5,500') && (await beto.miParte()).includes('5,500');
  });

  const nombres = async (yo) => (await api(yo.token, 'GET', 'expenses?select=*')).datos.map((g) => g.name).sort().join();
  await paso('Privacidad: Beto no puede leer el gasto personal de Ana', async () => (await nombres(beto)) === 'Luz,Renta');
  await paso('Privacidad: Beto no puede cambiar ni borrar gastos de Ana', async () => {
    const renta = (await api(ana.token, 'GET', 'expenses?select=*&name=eq.Renta')).datos[0];
    await api(beto.token, 'PATCH', 'expenses?id=eq.' + renta.id, { amount: 1 });
    await api(beto.token, 'DELETE', 'expenses?id=eq.' + renta.id);
    return (await api(ana.token, 'GET', 'expenses?select=*&name=eq.Renta')).datos[0]?.amount === 10000;
  });
  await paso('Privacidad: una extraña no ve nada ni puede entrar al hogar', async () => {
    const hogar = (await api(ana.token, 'GET', 'households?select=*')).datos[0].id;
    for (const t of ['expenses', 'households', 'household_members', 'shared_expenses', 'income_sources', 'household_invitations'])
      if ((await api(extra.token, 'GET', t + '?select=*')).datos.length) return false;
    const entra = await api(extra.token, 'POST', 'household_members', { household_id: hogar, user_id: extra.id, role: 'member' });
    const resumen = await api(extra.token, 'POST', 'rpc/get_household_income_summary', { p_household_id: hogar });
    return !entra.ok && !resumen.ok;
  });
  const saldo = async (id) => (await pool.query('select current_amount from savings_goals where id = $1', [id])).rows[0].current_amount;
  const crearMeta = async (yo, hogar) => (await api(yo.token, 'POST', 'savings_goals', { user_id: yo.id, name: 'Viaje', target_amount: 1000, household_id: hogar })).datos;
  await paso('Metas: la pareja aporta a la meta común, pero no se queda con ella', async () => {
    const [meta] = await crearMeta(ana, hogarId);
    await api(beto.token, 'POST', 'savings_deposits', { goal_id: meta.id, user_id: beto.id, amount: 50 });
    await api(beto.token, 'PATCH', 'savings_goals?id=eq.' + meta.id, { user_id: beto.id, household_id: null });
    const fila = (await pool.query('select * from savings_goals where id = $1', [meta.id])).rows[0];
    return fila.current_amount === 50 && fila.user_id === ana.id && fila.household_id === hogarId;
  });
  await paso('Metas: una extraña no cambia saldos ni mete metas en otro hogar', async () => {
    const [meta] = await crearMeta(ana, null);
    const [suya] = await crearMeta(extra, null);
    await api(extra.token, 'POST', 'savings_deposits', { goal_id: meta.id, user_id: extra.id, amount: -40 });
    const [deposito] = (await api(extra.token, 'POST', 'savings_deposits', { goal_id: suya.id, user_id: extra.id, amount: 30 })).datos;
    await api(extra.token, 'PATCH', 'savings_deposits?id=eq.' + deposito.id, { goal_id: meta.id });
    await api(extra.token, 'DELETE', 'savings_deposits?id=eq.' + deposito.id);
    const intrusa = await api(extra.token, 'POST', 'savings_goals', { user_id: extra.id, name: 'Intrusa', target_amount: 1, household_id: hogarId });
    return (await saldo(meta.id)) === 0 && !intrusa.ok;
  });
  await paso('Nadie puede averiguar si un correo tiene cuenta', async () =>
    !(await api(extra.token, 'POST', 'rpc/get_user_id_by_email', { p_email: 'ana@prueba.test' })).ok);
  await paso('Al salir del hogar, ambos dejan de ver los gastos del otro', async () => {
    await beto.abrir('/dashboard');
    await beto.p.locator('.settings-btn').click();
    await beto.p.locator('ion-button', { hasText: 'Salir del hogar' }).click();
    await beto.p.locator('ion-alert button').last().click();
    return hasta(async () => (await nombres(beto)) === 'Luz' && (await nombres(ana)) === 'Regalo sorpresa,Renta');
  });
  const cuenta = (quien) => {
    const n = {};
    for (const m of todos) if (m.quien === quien.nombre) { const e = JSON.parse(m.cuerpo).event; n[e] = (n[e] || 0) + 1; }
    return Object.keys(n).sort().map((e) => `${e}:${n[e]}`).join(' ');
  };
  // Ana comparte Renta al crearla, al editarla y desde la lista de Gastos.
  const esperado = [
    [ana, 'gasto_compartido:3 hogar_creado:1 invitacion_enviada:1 primer_gasto:1 registro:1'],
    [beto, 'gasto_compartido:1 invitacion_aceptada:1 primer_gasto:1 registro:1'],
    [extra, 'registro:1'],
  ];
  anotar('Medición: cada acción se cuenta una vez, sin regresos en la primera semana', esperado.every(([q, e]) => cuenta(q) === e),
    esperado.map(([q]) => `${q.nombre}: ${cuenta(q)}`).join(' | '));
  await paso('Medición: volver a los 15 días cuenta un solo regreso, aunque el primer intento sea sin conexión', async () => {
    await extra.p.goto('about:blank');
    await extra.p.clock.setFixedTime(Date.now() + 15 * 864e5);
    sinPostHog = true;
    await extra.abrir('/dashboard');
    if (!(await hasta(async () => fallidos > 0))) return false;
    sinPostHog = false;
    const antes = todos.length;
    await extra.abrir('/dashboard');
    await hasta(async () => todos.length > antes);
    await extra.abrir('/expenses');
    await extra.p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await extra.p.waitForTimeout(500);
    const e = todos.slice(antes).map((m) => JSON.parse(m.cuerpo));
    return e.length === 1 && e[0].event === 'regreso_semanal' && e[0].properties.semana === 2;
  });
  anotar('Medición: solo viajan los campos permitidos', todos.length && todos.every(({ cuerpo, url }) => {
    const c = JSON.parse(cuerpo), { semana, hogar, ...resto } = c.properties;
    return url === 'https://us.i.posthog.com/i/v0/e/'
      && Object.keys(c).sort().join() === 'api_key,distinct_id,event,properties'
      && [ana.id, beto.id, extra.id].includes(c.distinct_id)
      && JSON.stringify(resto) === '{"$process_person_profile":false,"$geoip_disable":true}'
      && (/hogar|invitacion|compartido/.test(c.event) ? hogar === hogarId : hogar === undefined)
      && (c.event === 'regreso_semanal' ? Number.isInteger(semana) : semana === undefined);
  }), todos.map((m) => m.cuerpo).join(' '));

  // ---------- Permisos y cuenta ----------
  const meta = async (yo) => (await pool.query('select raw_user_meta_data m from auth.users where id = $1', [yo.id])).rows[0]?.m;
  const vieja = await persona('Vieja Prueba', 'vieja@prueba.test');
  await paso('Una cuenta anterior al aviso debe aceptarlo antes de seguir, y vuelve a donde iba', async () => {
    if (!(await vieja.registrar({ medir: false }))) return false;
    await pool.query(`update auth.users set raw_user_meta_data = '{"full_name":"Vieja Prueba"}' where id = $1`, [vieja.id]);
    await vieja.p.evaluate(() => localStorage.clear());
    await vieja.abrir('/auth/login');
    await vieja.p.locator('ion-input[type="email"] input').fill(vieja.correo);
    await vieja.p.locator('ion-input[type="password"] input').fill(CLAVE);
    await vieja.p.locator('ion-button.submit-button, ion-button[type="submit"]').first().click();
    if (!(await vieja.ve('Tu privacidad en Finanzarte'))) return false;
    await vieja.abrir('/savings');
    await vieja.foto('6-aceptar-aviso');
    if (new URL(vieja.p.url()).pathname !== '/aceptar-aviso') return false;
    await vieja.marcar('consent-required');
    await vieja.p.locator('ion-button.continue-button').click();
    await vieja.p.waitForURL((u) => u.pathname === '/savings');
    const m = await meta(vieja);
    await vieja.abrir('/expenses');
    return m.full_name === 'Vieja Prueba' && m.aviso_version && m.aviso_aceptado_en && m.medicion === false
      && new URL(vieja.p.url()).pathname === '/expenses';
  });
  const medidos = (yo) => todos.filter((m) => m.quien === yo.nombre).length;
  const interruptor = async (yo, enciende) => {
    await yo.abrir('/settings');
    const t = yo.p.locator('ion-toggle.measuring-toggle');
    if ((await t.evaluate((x) => x.checked)) === enciende) return false;
    await t.click();
    return hasta(async () => (await meta(yo)).medicion === enciende);
  };
  await paso('Medición: quien no la acepta no envía nada', async () => (await vieja.gasto('Café', 40, false)) && !medidos(vieja));
  await paso('Medición: al apagarla en Ajustes deja de enviar, también al recargar, y se puede volver a encender', async () => {
    const antes = medidos(beto);
    if (!(await interruptor(beto, false))) return false;
    await beto.foto('7-privacidad-en-ajustes');
    await beto.abrir('/settings');
    await beto.p.locator('ion-button', { hasText: 'Crear hogar' }).click();
    await beto.p.locator('ion-alert input').fill('Casa de Beto');
    await beto.p.locator('ion-alert button').last().click();
    if (!(await beto.ve('Casa de Beto')) || medidos(beto) !== antes) return false;
    return interruptor(beto, true);
  });
  await paso('Medición: el regreso lleva el código del hogar', async () => {
    const antes = todos.length;
    await beto.p.goto('about:blank');
    await beto.p.clock.setFixedTime(Date.now() + 8 * 864e5);
    await beto.abrir('/dashboard');
    await hasta(async () => todos.length > antes);
    const suyo = (await api(beto.token, 'GET', 'household_members?select=*')).datos[0].household_id;
    const e = JSON.parse(todos[antes]?.cuerpo || '{}');
    return todos.length === antes + 1 && e.event === 'regreso_semanal' && e.properties.hogar === suyo;
  });

  // Vieja entra al hogar de Beto, con un gasto y una meta compartidos, y luego elimina su cuenta.
  await paso('Eliminar cuenta: borra todo lo suyo y no toca lo de su pareja', async () => {
    const hogar = (await api(beto.token, 'GET', 'household_members?select=*')).datos[0].household_id;
    await pool.query("insert into household_members (household_id, user_id, role) values ($1, $2, 'member')", [hogar, vieja.id]);
    await pool.query("insert into household_invitations (household_id, invited_by, invited_email) values ($1, $2, 'vieja@prueba.test')", [hogar, beto.id]);
    const gasto = (await pool.query('select id from expenses where user_id = $1', [vieja.id])).rows[0].id;
    await pool.query('insert into shared_expenses (household_id, expense_id, user_id) values ($1, $2, $3)', [hogar, gasto, vieja.id]);
    const metaDe = async (yo) => (await pool.query("insert into savings_goals (user_id, name, target_amount, household_id) values ($1, 'Viaje', 1000, $2) returning id", [yo.id, hogar])).rows[0].id;
    const suya = await metaDe(vieja), deBeto = await metaDe(beto);
    for (const g of [suya, deBeto]) await pool.query('insert into savings_deposits (goal_id, user_id, amount) values ($1, $2, 10)', [g, beto.id]);
    await pool.query('insert into savings_deposits (goal_id, user_id, amount) values ($1, $2, 5)', [deBeto, vieja.id]);
    await api(vieja.token, 'POST', 'income_sources', { user_id: vieja.id, name: 'Sueldo', amount: 1, frequency: 'monthly' });
    const ahora = new Date().toISOString().slice(0, 7) + '-01';
    await pool.query("insert into pay_corrections (user_id, frequency, period_start, amount) values ($1, 'monthly', $2, 7)", [vieja.id, ahora]);
    for (const [de, a] of [[vieja, beto], [beto, vieja]])
      await pool.query('insert into household_transfers (household_id, month, from_user, to_user, amount) values ($1, $2, $3, $4, 3)', [hogar, ahora, de.id, a.id]);
    const resto = async () => (await pool.query(`select (select count(*)::int from auth.users) u, (select count(*)::int from expenses where user_id <> $1) g,
      (select count(*)::int from income_sources where user_id <> $1) i`, [vieja.id])).rows[0];
    const lasMetas = async () => (await pool.query('select id, household_id h, current_amount m from savings_goals order by id')).rows;
    const antes = await resto();
    // Queda todo igual, menos la meta de Vieja y los 5 que aportó a la de Beto.
    const metasEsperadas = (await lasMetas()).filter((m) => m.id !== suya).map((m) => (m.id === deBeto ? { ...m, m: m.m - 5 } : m));

    await vieja.abrir('/settings');
    await vieja.p.locator('.delete-account').click();
    await vieja.p.locator('ion-alert input').fill('no');
    await vieja.p.locator('ion-alert button', { hasText: 'Eliminar' }).last().click();
    await vieja.p.waitForTimeout(400);
    if (!(await meta(vieja))) throw new Error('se borró sin escribir la palabra');
    await vieja.foto('8-eliminar-cuenta');
    await vieja.p.locator('ion-alert input').fill('eliminar');
    await vieja.p.locator('ion-alert button', { hasText: 'Eliminar' }).last().click();
    if (!(await vieja.ve('Tu cuenta se eliminó'))) throw new Error('no avisó: ' + (await vieja.p.locator('ion-alert').allInnerTexts()).join(' / '));
    await vieja.p.locator('ion-alert button', { hasText: 'Entendido' }).click();
    await vieja.p.waitForURL((u) => u.pathname === '/auth/login');
    const enTelefono = await vieja.p.evaluate((id) => Object.entries(localStorage).filter((x) => x.join().includes(id)).map(([c]) => c), vieja.id);
    if (enTelefono.length) throw new Error(`quedó en el teléfono: ${enTelefono}`);

    // Busca su id y su correo en todas las columnas de todas las tablas.
    const { rows: tablas } = await pool.query("select relname t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'");
    for (const { t } of tablas) {
      const { rows } = await pool.query(`select count(*)::int n from public."${t}" x where x::text ilike any($1)`, [[`%${vieja.id}%`, `%${vieja.correo}%`]]);
      if (rows[0].n) throw new Error(`quedaron datos en ${t}`);
    }
    const despues = await resto();
    const metas = await lasMetas();
    const quedan = (await api(beto.token, 'GET', 'household_members?select=*')).datos.length;
    if (despues.u !== antes.u - 1 || despues.g !== antes.g || despues.i !== antes.i || quedan !== 1
      || JSON.stringify(metas) !== JSON.stringify(metasEsperadas))
      throw new Error(JSON.stringify({ antes, despues, quedan, metas, metasEsperadas }));
    return true;
  });
  await paso('Eliminar cuenta: sin sesión no se puede', async () => {
    const r = await fetch(`${URL_APP}/sb/rest/v1/rpc/delete_my_account`, { method: 'POST', body: '{}' });
    return !r.ok;
  });
  await paso('Eliminar cuenta: si el servidor falla, avisa y no borra', async () => {
    await extra.p.route('**/rpc/delete_my_account', (r) => r.abort());
    await extra.abrir('/settings');
    await extra.p.locator('.delete-account').click();
    await extra.p.locator('ion-alert input').fill('ELIMINAR');
    await extra.p.locator('ion-alert button', { hasText: 'Eliminar' }).last().click();
    return (await extra.ve('No pudimos eliminar tu cuenta')) && !!(await meta(extra));
  });
  await paso('Cerrar sesión, aun sin conexión, no deja nada de la persona en el teléfono', async () => {
    await ana.abrir('/settings');
    await ana.p.evaluate(() => { window.memoriaAnterior = true; });
    await ana.p.route('**/auth/v1/logout**', (r) => r.abort());
    await ana.p.getByText('Cerrar Sesión').last().click();
    await ana.p.locator('ion-alert button').last().click();
    await ana.p.waitForURL((u) => u.pathname === '/auth/login');
    const queda = () => ana.p.evaluate(() => !!window.memoriaAnterior || Object.keys(localStorage).some((k) => k.includes('auth-token')));
    if (!(await hasta(async () => !(await queda())))) return false;
    await ana.abrir('/dashboard');
    return hasta(async () => ana.p.url().includes('/auth/login'));
  });
  await paso('La app pone sus cabeceras de seguridad', async () => {
    const c = (await fetch(URL_APP + '/')).headers;
    return /script-src 'self'(;|$)/.test(c.get('content-security-policy')) && c.get('x-frame-options') === 'DENY';
  });
  anotar('La app no lanzó errores internos', !erroresJs.length, erroresJs.join(' | '));
} finally {
  await navegador.close();
  await lab.cerrar();
}
process.exit(lab.resumen());
