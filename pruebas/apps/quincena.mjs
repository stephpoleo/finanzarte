// Recorre el corte de quincena, a solas y en pareja. Uso: node quincena.mjs CARPETA_DE_LA_APP
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { montar, hasta, URL_APP } from '../scripts/laboratorio.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FOTOS = path.join(process.env.CAPTURAS || path.join(process.cwd(), 'capturas'), 'quincena');
fs.rmSync(FOTOS, { recursive: true, force: true });
fs.mkdirSync(FOTOS, { recursive: true });

const lab = await montar({ raiz: path.resolve(process.argv[2] || '.'), sqlExtra: path.join(AQUI, 'finanzarte.sql') });
const { pool, api, paso, anotar, clave } = lab;
const navegador = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
const erroresJs = [];

async function persona(nombre, correo) {
  const ctx = await navegador.newContext({ viewport: { width: 390, height: 1500 }, locale: 'es-MX', timezoneId: 'America/Mexico_City', serviceWorkers: 'block' });
  await ctx.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => erroresJs.push(`${nombre}: ${e.message.slice(0, 150)}`));
  const pagina = p.locator('app-paycheck');
  const yo = {
    p, pagina,
    // Fecha de México, a mediodía
    dia: (fecha) => p.clock.setFixedTime(new Date(fecha + 'T18:00:00Z')),
    abrir: async (ruta) => { await p.goto(URL_APP + ruta); await p.waitForLoadState('networkidle'); await p.waitForTimeout(300); },
    ve: (t, ms) => hasta(async () => (await pagina.innerText()).includes(t), ms),
    tarjeta: (titulo) => pagina.locator('section', { has: p.locator('h2', { hasText: titulo }) }),
    libre: (monto) => hasta(async () => (await pagina.locator('.result .card-amount').innerText()) === monto),
    boton: (nombreBoton) => pagina.getByRole('button', { name: nombreBoton }),
    foto: (n) => p.screenshot({ path: path.join(FOTOS, n + '.png') }),
    async registrar() {
      await yo.abrir('/auth/register');
      for (const [c, v] of [['fullName', nombre], ['email', correo], ['password', clave], ['confirmPassword', clave]])
        await p.locator(`ion-input[formcontrolname="${c}"] input`).first().fill(v);
      await p.locator('ion-button.submit-button').click();
      const s = await hasta(() => p.evaluate(() => { for (const k in localStorage) if (k.includes('auth-token')) return JSON.parse(localStorage[k]); }));
      yo.token = s?.access_token; yo.id = s?.user?.id;
      await yo.abrir('/dashboard');
      return hasta(async () => new URL(p.url()).pathname === '/quincena');
    },
  };
  return yo;
}
const filas = async (sql, v) => (await pool.query(sql, v)).rows;

try {
  const sol = await persona('Sol Prueba', 'sol@prueba.test');
  const ana = await persona('Ana Prueba', 'ana@prueba.test');
  const beto = await persona('Beto Prueba', 'beto@prueba.test');
  for (const q of [sol, ana, beto]) await q.dia('2027-01-05');

  // ---------- A solas ----------
  await paso('Al entrar por primera vez, el inicio lleva a las tres preguntas', async () =>
    (await Promise.all([sol, ana, beto].map((q) => q.registrar()))).every(Boolean) && sol.ve('¿Cada cuándo te pagan?'));
  await paso('Las respuestas dan el primer corte, sin pareja', async () => {
    await sol.boton('Cada quincena').click();
    await sol.pagina.locator('input[name=income]').fill('12,000');
    await sol.boton('Seguir').click();
    const agregar = async (nombre, monto, cuando) => {
      await sol.pagina.locator('input[name=name]').fill(nombre);
      await sol.pagina.locator('input[name=amount]').fill(monto);
      await sol.boton(cuando).click();
      await sol.boton('Agregar gasto').click();
      await sol.pagina.locator('li', { hasText: nombre }).waitFor();
    };
    await agregar('Gimnasio', '500', 'Mitad y mitad');
    await agregar('Renta', '8000', 'Del 1 al 15');
    await sol.foto('1-preguntas');
    await sol.boton('Ver mi quincena').click();
    const ingreso = await filas('select name, amount, frequency from income_sources where user_id = $1', [sol.id]);
    const gastos = (await filas('select name, amount, category, pay_period from expenses where user_id = $1 order by name', [sol.id])).map((g) => Object.values(g).join(' ')).join();
    return JSON.stringify(ingreso) === '[{"name":"Sueldo","amount":12000,"frequency":"biweekly"}]'
      && gastos === 'Gimnasio 500 other both,Renta 8000 rent first'
      && (await sol.libre('$3,750.00')) && (await sol.ve('Es opcional')) && !(await sol.pagina.innerText()).includes('Entre ustedes');
  });
  const cortes = (q) => filas('select period_start, income, committed from paycheck_closings where user_id = $1 order by 1', [q.id]).then((f) => f.map((c) => Object.values(c).join(' ')).join());
  await paso('"Listo" guarda el corte, y recargar lo conserva', async () => {
    await sol.boton('Listo').click();
    if (!(await sol.ve('Corte listo'))) return false;
    await sol.abrir('/quincena');
    await sol.foto('2-a-solas');
    return (await cortes(sol)) === '2027-01-01 12000 8250' && (await sol.ve('Corte listo')) && sol.ve('viernes, 15 de enero');
  });
  await paso('Mover un gasto a la otra quincena cambia solo ese, y el corte pide actualizarse', async () => {
    await sol.boton('Cambiar cuándo se paga Renta').click();
    await sol.tarjeta('Te toca pagar').getByRole('button', { name: 'Del 16 al fin' }).click();
    if (!(await sol.libre('$11,750.00'))) return false;
    await sol.boton('Actualizar corte').click();
    await sol.ve('Corte listo');
    const g = (await filas('select name, pay_period from expenses where user_id = $1 order by name', [sol.id])).map((x) => Object.values(x).join(' ')).join();
    return g === 'Gimnasio both,Renta second' && (await cortes(sol)) === '2027-01-01 12000 250';
  });
  await paso('La quincena que sigue se cierra aparte, y avisa si no alcanza', async () => {
    await sol.boton('Del 16 al 31 de enero').click();
    if (!(await sol.libre('$3,750.00'))) return false;
    await sol.tarjeta('¿Cuánto te entró?').locator('input').fill('5000');
    await sol.tarjeta('¿Cuánto te entró?').locator('input').blur();
    if (!(await sol.ve('Te faltan')) || !(await sol.libre('$3,250.00'))) return false;
    await sol.boton('Listo').click();
    await sol.ve('Corte listo');
    return (await cortes(sol)) === '2027-01-01 12000 250,2027-01-16 5000 8250';
  });
  await paso('El día de pago abre la quincena que empieza, también si se adelanta al viernes', async () => {
    const abre = async (dia, quincena) => {
      await sol.dia(dia);
      await sol.abrir('/quincena');
      return hasta(async () => (await sol.pagina.locator('.segmented button.active').first().innerText()) === quincena);
    };
    return (await abre('2027-01-14', 'Del 1 al 15 de enero')) && (await abre('2027-01-15', 'Del 16 al 31 de enero'))
      && (await abre('2027-01-28', 'Del 16 al 31 de enero')) && (await abre('2027-01-29', 'Del 1 al 15 de febrero'))
      && (await abre('2027-12-31', 'Del 1 al 15 de enero'));
  });
  await paso('El inicio lleva al corte y las preguntas no se repiten', async () => {
    await sol.dia('2027-01-05');
    await sol.abrir('/dashboard');
    const entrada = sol.p.locator('.paycheck-entry');
    const texto = await entrada.innerText();
    await entrada.click();
    return texto.includes('Del 1 al 15 de enero. Corte listo.') && sol.ve('Te queda libre');
  });

  // ---------- En pareja ----------
  await api(ana.token, 'POST', 'income_sources', { user_id: ana.id, name: 'Sueldo', amount: 30000, frequency: 'monthly' });
  await api(beto.token, 'POST', 'income_sources', { user_id: beto.id, name: 'Sueldo', amount: 20000, frequency: 'monthly' });
  const hogar = (await filas(`insert into households (name, created_by) values ('Casa de prueba', $1) returning id`, [ana.id]))[0].id;
  await pool.query(`insert into household_members (household_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')`, [hogar, ana.id, beto.id]);
  const g = await filas(`insert into expenses (user_id, name, amount, type, category, pay_period) values
    ($1, 'Renta', 10000, 'fixed', 'rent', 'first'), ($1, 'Regalo', 500, 'fixed', 'other', 'both'), ($2, 'Luz', 1000, 'fixed', 'utilities', 'both') returning id, name, user_id`, [ana.id, beto.id]);
  const gasto = (n) => g.find((x) => x.name === n);
  for (const x of [gasto('Renta'), gasto('Luz')]) await pool.query('insert into shared_expenses (household_id, expense_id, user_id) values ($1, $2, $3)', [hogar, x.id, x.user_id]);
  await pool.query(`insert into debts (user_id, name, debt_type, current_balance, initial_balance, minimum_payment, interest_rate) values ($1, 'Tarjeta', 'credit_card', 8000, 9000, 800, 45)`, [ana.id]);
  const saldo = async (q, texto, monto) => { await q.abrir('/quincena'); return hasta(async () => { const t = await q.tarjeta('Entre ustedes').innerText(); return t.includes(texto) && t.includes(monto); }); };

  // Compartido: 10,000 + 500. Ana gana 60%: le tocan 6,300 y paga 10,000.
  await paso('Cada quien ve el mismo monto, desde su lado', async () => {
    const bien = (await saldo(ana, 'Beto te pasa esta quincena', '$3,700.00')) && (await saldo(beto, 'le pasas a Ana', '$3,700.00'));
    await ana.foto('3-ana'); await beto.foto('4-beto');
    return bien;
  });
  // Entran 15,000: menos 6,300 compartidos, 250 del regalo y 400 de la deuda.
  await paso('Lo que queda libre ya descuenta lo compartido, lo personal y las deudas', async () => (await ana.libre('$8,050.00')) && beto.libre('$5,800.00'));
  await paso('Cambiar quién paga un gasto voltea el saldo para los dos', async () => {
    await ana.boton('Cambiar cuándo se paga Renta').click();
    const quien = (n) => ana.tarjeta('Te toca pagar').getByRole('button', { name: n, exact: true }).click();
    await quien('Beto');
    const bien = (await ana.ve('le pasas a Beto')) && (await saldo(beto, 'Ana te pasa esta quincena', '$6,300.00'));
    const marcados = await filas('select expense_id from shared_expenses where paid_by_partner');
    await quien('Yo');
    await ana.ve('Beto te pasa');
    return bien && marcados.length === 1 && marcados[0].expense_id === gasto('Renta').id && saldo(ana, 'Beto te pasa', '$3,700.00');
  });
  await paso('"Ya le pasé" se guarda una sola vez aunque se toque dos, y ambos quedan a mano', async () => {
    await saldo(beto, 'le pasas a Ana', '$3,700.00');
    await beto.boton('Ya le pasé').first().dblclick();
    await beto.ve('Están a mano');
    const t = await filas('select period_start, from_user, to_user, amount from household_transfers');
    return t.length === 1 && Object.values(t[0]).join() === ['2027-01-01', beto.id, ana.id, 3700].join() && saldo(ana, 'Están a mano', 'Beto marcó que ya te pasó $3,700.00');
  });
  await paso('Si después cambia un gasto, solo se pide la diferencia', async () => {
    await ana.boton('Cambiar cuándo se paga Renta').click();
    await ana.tarjeta('Te toca pagar').getByRole('button', { name: 'Mitad y mitad' }).click();
    // Compartido 5,500: a Beto le tocaban 2,200, pagó 500 de luz y pasó 3,700.
    return (await ana.ve('$2,000.00')) && (await ana.ve('le pasas a Beto')) && saldo(beto, 'Ana te pasa', '$2,000.00');
  });
  await paso('"Ya le pasé" se puede deshacer', async () => {
    await beto.boton('Deshacer').click();
    return (await beto.ve('$1,700.00')) && !(await filas('select id from household_transfers')).length;
  });
  await paso('Privacidad: el corte es personal y los pagos no salen de la pareja', async () => {
    await ana.boton('Listo').click(); await ana.ve('Corte listo');
    await beto.boton('Ya le pasé').click(); await beto.ve('Están a mano');
    const lee = async (q, tabla) => (await api(q.token, 'GET', tabla + '?select=*')).datos.length;
    return (await lee(ana, 'paycheck_closings')) === 1 && (await lee(beto, 'paycheck_closings')) === 0 && (await lee(sol, 'household_transfers')) === 0
      && (await lee(ana, 'household_transfers')) === 1 && (await lee(beto, 'debts')) === 0;
  });
  await paso('Privacidad: nadie marca pagos ni cambia gastos a nombre de otra persona', async () => {
    const pago = (de, a, h = hogar) => ({ household_id: h, period_start: '2027-01-01', from_user: de.id, to_user: a.id, amount: 5 });
    const intentos = [
      await api(ana.token, 'POST', 'household_transfers', pago(beto, ana)),
      await api(ana.token, 'POST', 'household_transfers', pago(ana, sol)),
      await api(sol.token, 'POST', 'household_transfers', pago(sol, ana)),
      await api(sol.token, 'POST', 'paycheck_closings', { user_id: ana.id, period_start: '2027-02-01', income: 1, committed: 1 }),
    ];
    await api(ana.token, 'DELETE', 'household_transfers?from_user=eq.' + beto.id);
    for (const q of [beto, sol]) await api(q.token, 'PATCH', 'shared_expenses?expense_id=eq.' + gasto('Renta').id, { paid_by_partner: true });
    await api(beto.token, 'PATCH', 'expenses?id=eq.' + gasto('Renta').id, { pay_period: 'second' });
    const mudar = await api(beto.token, 'PATCH', 'shared_expenses?expense_id=eq.' + gasto('Luz').id, { user_id: ana.id });
    return intentos.every((i) => !i.ok) && !mudar.ok && (await filas('select amount from household_transfers')).map((t) => t.amount).join() === '1700'
      && !(await filas('select 1 from shared_expenses where paid_by_partner')).length
      && (await filas('select pay_period from expenses where id = $1', [gasto('Renta').id]))[0].pay_period === 'both';
  });
  await paso('Si falta un dato por cargar, no muestra cuentas a medias', async () => {
    await ana.p.route('**/rest/v1/shared_expenses**', (r) => r.abort());
    await ana.abrir('/quincena');
    const bien = (await ana.ve('No pudimos cargar tu quincena')) && !(await ana.pagina.innerText()).includes('$');
    await ana.p.unroute('**/rest/v1/shared_expenses**');
    await ana.boton('Reintentar').click();
    return bien && ana.ve('Entre ustedes');
  });
  await paso('Sin pareja, lo que estaba compartido vuelve a tocarle completo', async () => {
    await api(beto.token, 'DELETE', 'household_members?user_id=eq.' + beto.id);
    await ana.abrir('/quincena');
    // 15,000 menos 5,000 de media renta, 250 del regalo y 400 de la deuda
    return (await ana.libre('$9,350.00')) && !(await ana.pagina.innerText()).includes('Entre ustedes');
  });
  anotar('La app no lanzó errores internos', !erroresJs.length, erroresJs.join(' | '));
} finally {
  await navegador.close();
  await lab.cerrar();
}
process.exit(lab.resumen());
