// Recorre "Disponible hasta tu próximo pago": por semana, quincena o mes, a solas y en pareja. Uso: node quincena.mjs CARPETA_DE_LA_APP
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
    libre: (monto) => hasta(async () => (await pagina.locator('.free-amount').innerText()) === monto),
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
  const ingreso = async (q) => (await filas('select frequency, amount, month_end_amount, is_variable, pay_weekday from income_sources where user_id = $1', [q.id])).map((i) => Object.values(i).join(' ')).join();
  await paso('Con las respuestas ya se ve cuánto queda, sin pareja', async () => {
    await sol.boton('Cada quincena').click();
    await sol.boton('Dos montos distintos').click();
    await sol.pagina.locator('input[name=amount]').fill('12,000');
    await sol.pagina.locator('input[name=monthEnd]').fill('10000');
    await sol.boton('Seguir').click();
    for (const [nombre, monto] of [['Gimnasio', '500'], ['Renta', '8000']]) {
      await sol.pagina.locator('input[name=name]').fill(nombre);
      await sol.pagina.locator('input[name=amount]').fill(monto);
      if (nombre === 'Renta') break; // escrito sin tocar "Agregar gasto": también debe contar
      await sol.boton('Agregar gasto').click();
      await sol.pagina.locator('li', { hasText: nombre }).waitFor();
    }
    await sol.boton('Ver cuánto me queda').click();
    if (!(await sol.libre('$5,750.00'))) return false;
    const gastos = (await filas('select name, amount, category, pay_period from expenses where user_id = $1 order by name', [sol.id])).map((g) => Object.values(g).join(' ')).join();
    // Del 1 al 15 se vive del pago de fin de mes: 10,000 menos la mitad de 8,500
    return (await ingreso(sol)) === 'biweekly 12000 10000 false 5' && gastos === 'Gimnasio 500 other both,Renta 8000 rent both'
      && (await sol.ve('Es opcional')) && !(await sol.pagina.innerText()).includes('Entre ustedes');
  });
  await paso('Al volver, el número ya está ahí, también en el inicio', async () => {
    await sol.abrir('/quincena');
    if (!(await sol.libre('$5,750.00')) || !(await sol.ve('Tu quincena')) || !(await sol.ve('el viernes 15 de enero'))) return false;
    await sol.foto('2-quincena');
    await sol.abrir('/dashboard');
    const entrada = sol.p.locator('.paycheck-entry');
    const texto = await entrada.innerText();
    await sol.foto('5-inicio');
    await entrada.click();
    return texto.includes('Disponible') && !texto.includes('ahorro') && texto.includes('$5,750.00') && sol.libre('$5,750.00');
  });
  await paso('Lo que sobra al mes se llama igual en todo el inicio y en Emergencia', async () => {
    await sol.abrir('/dashboard');
    const banner = await sol.p.locator('.savings-banner').innerText();
    const grafica = await sol.p.locator('.legend-row', { hasText: 'Te queda al mes' }).innerText();
    const reparto = await sol.p.locator('.alloc-total').innerText();
    const inicio = await sol.p.locator('app-presupuesto-tab').innerText();
    await sol.p.locator('.nav-tab', { hasText: 'Emergencia' }).click();
    const emergencia = await sol.p.locator('app-emergencia-tab').innerText();
    await sol.p.locator('.nav-tab', { hasText: 'Ahorros' }).click();
    const ahorros = await sol.p.locator('app-ahorros-tab').innerText();
    await sol.p.locator('.nav-tab', { hasText: 'Retiro' }).click();
    const retiro = await sol.p.locator('app-retiro-tab').innerText();
    await sol.abrir('/quincena');
    // Quien empieza en "Tu quincena" no ha tocado Presupuesto: las demás pestañas ya deben saber sus gastos
    if (!emergencia.includes('gastos mensuales de $8,500.00') || emergencia.includes('alcanzado') || !ahorros.includes('$8,500.00') || retiro.includes('en camino a')) return false;
    return [banner, grafica, reparto].every((t) => t.includes('Te queda al mes') && t.includes('$13,500.00'))
      && emergencia.includes('De lo que te queda') && !/disponible/i.test(inicio + emergencia);
  });
  const verPorQue = async (q) => { await q.boton('Ver por qué').click(); await q.ve('Apartamos'); };
  await paso('Mover un gasto a la otra quincena cambia solo ese', async () => {
    await verPorQue(sol);
    await sol.boton('Cambiar cómo se paga Renta').click();
    await sol.boton('Del 16 al fin').click();
    if (!(await sol.libre('$9,750.00'))) return false;
    return (await filas('select name, pay_period from expenses where user_id = $1 order by name', [sol.id])).map((x) => Object.values(x).join(' ')).join() === 'Gimnasio both,Renta second';
  });
  await paso('Corregir un pago vale solo esa vez y se puede quitar', async () => {
    const corregir = async (monto) => {
      await sol.boton('Cambiar lo que cobras').click();
      await sol.pagina.locator('input[name=income]').fill(monto);
      await sol.boton('Usar solo esta vez').click();
    };
    await corregir('200');
    if (!(await sol.libre('$50.00')) || !(await sol.ve('Te faltan'))) return false;
    await corregir('11000');
    await sol.libre('$10,750.00');
    await sol.abrir('/quincena');
    if (!(await sol.libre('$10,750.00')) || !(await sol.ve('Esta vez cobraste'))) return false;
    await sol.dia('2027-01-15');
    await sol.abrir('/quincena');
    if (!(await sol.libre('$3,750.00'))) return false; // 12,000 menos la renta y medio gimnasio
    await sol.dia('2027-01-05');
    await sol.abrir('/quincena');
    await sol.boton('Cambiar lo que cobras').click();
    await sol.boton('Volver a $10,000.00').click();
    return (await sol.libre('$9,750.00')) && (await ingreso(sol)) === 'biweekly 12000 10000 false 5' && !(await filas('select 1 from pay_corrections')).length;
  });
  // ---------- Ahorro primero. Hasta aquí quedan $9,750 por quincena: 10,000 menos medio gimnasio ----------
  const metas = async () => (await filas(`select name || ' ' || coalesce(monthly_target, 0) as m from savings_goals where user_id = $1
    union all select name || ' ' || monthly_contribution from short_term_goals where user_id = $1 order by 1`, [sol.id])).map((x) => x.m.replace(/\.00$/, '')).join();
  const apartar = async (meta, monto) => {
    await sol.boton('Cambiar cuánto apartas para ' + meta).click();
    await sol.pagina.locator('input[name=saving]').fill(monto);
    await sol.boton('Guardar').click();
    await sol.pagina.locator('input[name=saving]').waitFor({ state: 'detached' });
  };
  await paso('Sin metas, invita a ahorrar; al crear una, la resta y vuelve con el número nuevo', async () => {
    await sol.foto('6-sin-meta');
    await sol.boton('¿Quieres ahorrar una parte?').click();
    await sol.p.waitForURL((u) => u.pathname === '/savings/add');
    const campo = (n) => sol.p.locator('app-goal-form ion-item', { hasText: n }).locator('input').first();
    await campo('Nombre de la meta').fill('Viaje');
    await campo('Monto objetivo').fill('12000');
    await campo('¿Cuánto al mes?').fill('1000');
    await sol.p.locator('app-goal-form ion-button.save-button').click();
    await sol.p.waitForURL((u) => u.pathname === '/quincena');
    return (await sol.libre('$9,250.00')) && (await sol.ve('Ya restamos $500.00 para tu ahorro')) && !(await sol.pagina.innerText()).includes('¿Quieres ahorrar')
      && (await metas()) === 'Viaje 1000';
  });
  await paso('El inicio muestra lo mismo, y "Te queda al mes" aclara que es antes de ahorrar', async () => {
    await sol.abrir('/dashboard');
    const entrada = await sol.p.locator('.paycheck-entry').innerText();
    const banner = await sol.p.locator('.savings-banner').innerText();
    await sol.foto('7-inicio-con-ahorro');
    await sol.abrir('/quincena');
    return entrada.includes('$9,250.00') && entrada.includes('Ya restamos $500.00 para tu ahorro') && banner.includes('$13,500.00') && banner.includes('antes de ahorrar');
  });
  // ---------- Fondo de emergencia: un porcentaje de lo que queda. Quedan 13,500 al mes y 1,000 ya son para el viaje ----------
  const reparte = sol.p.locator('app-emergency-share');
  const pct = async () => (await filas('select emergency_monthly_pct as p from user_settings where user_id = $1', [sol.id]))[0]?.p;
  const enPestanas = async () => {
    await sol.abrir('/dashboard');
    const caja = (clase) => sol.p.locator('.alloc-section-box.' + clase).innerText();
    const t = { emergencia: await caja('emergency'), ahorros: await caja('goals') };
    await sol.p.locator('.savings-allocation-card').screenshot({ path: path.join(FOTOS, '7b-reparto.png') });
    await sol.p.locator('.nav-tab', { hasText: 'Ahorros' }).click();
    t.pestana = await sol.p.locator('app-ahorros-tab .hero-card').innerText();
    await sol.p.locator('.nav-tab', { hasText: 'Emergencia' }).click();
    t.elegir = await reparte.innerText();
    return t;
  };
  const elegir = async (opcion, dice) => { await reparte.getByRole('button', { name: opcion, exact: true }).click(); return hasta(async () => (await reparte.innerText()).includes(dice)); };
  await paso('Mientras no elige, Emergencia no resta nada ni le sugiere el 100%', async () => {
    const t = await enPestanas();
    return t.emergencia.includes('Elige cuánto apartar') && t.emergencia.includes('$0.00') && t.ahorros.includes('Ya apartas $1,000.00 para tus metas') && /\$13,500\.00\s*$/.test(t.ahorros.trim())
      && t.pestana.includes('$13,500.00/mes') && t.elegir.includes('De lo que te queda al mes después de tus metas, $12,500.00') && t.elegir.includes('Aún no eliges') && !Object.values(t).join().includes('100%');
  });
  await paso('Elegir un porcentaje lo resta de "Disponible" y se ve igual en todas las pestañas', async () => {
    if (!(await elegir('20%', 'Apartas $2,500.00 al mes'))) return false;
    await sol.foto('17-emergencia');
    const t = await enPestanas();
    await sol.abrir('/quincena');
    // 9,250 menos la mitad de 2,500
    if (!(await sol.libre('$8,000.00')) || !(await sol.ve('Ya restamos $1,750.00 para tu ahorro'))) return false;
    await verPorQue(sol);
    const lista = await sol.pagina.locator('.savings-list').innerText();
    await sol.foto('18-disponible-con-emergencia');
    return (await pct()) === 20 && t.emergencia.includes('20% de lo que te queda después de tus metas') && t.emergencia.includes('$2,500.00') && /\$11,000\.00\s*$/.test(t.ahorros.trim())
      && t.pestana.includes('$11,000.00/mes') && /Fondo de emergencia\s+20% de lo que te queda, \$2,500\.00 al mes\. La mitad en cada quincena\s+\$1,250\.00/.test(lista);
  });
  await paso('Ahí mismo se cambia por otro porcentaje, y no acepta uno imposible', async () => {
    await sol.boton('Cambiar cuánto apartas para Fondo de emergencia').click();
    await reparte.getByRole('button', { name: 'Otro' }).click();
    const otro = async (n) => { await reparte.locator('input').fill(n); await reparte.getByRole('button', { name: 'Guardar' }).click(); };
    for (const n of ['150', '-5', '7.5', '']) {
      await otro(n);
      if (!(await sol.ve('número entero del 0 al 100')) || (await pct()) !== 20) return false;
    }
    await otro('8');
    return (await sol.libre('$8,750.00')) && (await pct()) === 8 && (await reparte.getByRole('button', { name: '8%', exact: true }).getAttribute('aria-pressed')) === 'true';
  });
  await paso('Con el fondo completo deja de restar, y si falta poco resta solo lo que falta', async () => {
    const fondo = (monto) => pool.query('update user_settings set emergency_current_savings = $2 where user_id = $1', [sol.id, monto]);
    await fondo(203900); // la última meta son 24 meses de 8,500
    await sol.abrir('/quincena');
    const casi = await sol.libre('$9,200.00');
    await fondo(204000);
    const t = await enPestanas();
    await sol.abrir('/quincena');
    const completo = (await sol.libre('$9,250.00')) && t.emergencia.includes('Meta alcanzada') && t.elegir.includes('Ya no restamos nada') && !(await sol.pagina.innerText()).includes('emergencia');
    await fondo(0);
    return casi && completo;
  });
  await paso('Quien no quiere apartar nada elige "Nada" y la app no insiste', async () => {
    const t = await enPestanas();
    if (!t.elegir.includes('Apartas $1,000.00') || !(await elegir('Nada', 'No apartas nada para tu fondo'))) return false;
    await sol.abrir('/quincena');
    return (await pct()) === 0 && (await sol.libre('$9,250.00')) && !(await sol.pagina.innerText()).includes('emergencia');
  });
  await paso('A quien ya ahorra y no ha elegido, "Disponible" se lo ofrece una vez y ahí mismo', async () => {
    await pool.query('update user_settings set emergency_monthly_pct = null where user_id = $1', [sol.id]);
    await sol.abrir('/quincena');
    await sol.boton('¿Apartas algo para emergencias?').click();
    await sol.p.route('**/rest/v1/user_settings**', (r) => r.abort());
    const falla = (await elegir('10%', 'No se pudo guardar')) && (await pct()) === null;
    await sol.p.unroute('**/rest/v1/user_settings**');
    await elegir('10%', 'Apartas $1,250.00 al mes');
    const bien = await sol.libre('$8,625.00');
    await elegir('Nada', 'No apartas nada');
    return falla && bien && (await sol.libre('$9,250.00'));
  });
  await paso('Una meta a corto plazo también cuenta, y se cambia cuánto se aparta ahí mismo', async () => {
    await pool.query(`insert into short_term_goals (user_id, name, target_amount, current_amount, deadline, monthly_contribution) values ($1, 'Laptop', 9000, 0, '2027-09-30', 1500)`, [sol.id]);
    await sol.abrir('/quincena');
    if (!(await sol.libre('$8,500.00'))) return false;
    await verPorQue(sol);
    const detalle = await sol.ve('Apartamos $1,250.00 para tu ahorro') && /Laptop\s+\$1,500\.00 al mes\. La mitad en cada quincena\s+\$750\.00/.test(await sol.pagina.locator('.savings-list').innerText());
    await sol.foto('8-por-que-con-ahorro');
    await apartar('Laptop', '500');
    return detalle && (await sol.libre('$9,000.00')) && (await metas()) === 'Laptop 500,Viaje 1000';
  });
  await paso('En Ahorros, cambiar la fecha de la meta ajusta lo que se aparta; lo escrito a mano se respeta', async () => {
    const editar = async (cambios) => {
      await sol.abrir('/dashboard');
      await sol.p.locator('.nav-tab', { hasText: 'Ahorros' }).click();
      await sol.p.getByLabel('Editar Laptop').click();
      for (const [campo, valor] of cambios) await sol.p.locator('.goal-edit-form').getByLabel(campo, { exact: true }).fill(valor);
      await sol.p.locator('.goal-edit-form').getByLabel('Guardar').click();
      await sol.p.locator('.goal-edit-form').waitFor({ state: 'detached' });
      return metas();
    };
    const porFecha = await editar([['Fecha', '2027-10-31']]); // 9,000 entre 9 meses
    const aMano = await editar([['Fecha', '2027-09-30'], ['Apartar al mes', '500']]);
    return porFecha === 'Laptop 1000,Viaje 1000' && aMano === 'Laptop 500,Viaje 1000';
  });
  await paso('Una meta cumplida ya no resta, y a una casi lista solo se le resta lo que falta', async () => {
    await pool.query(`update short_term_goals set current_amount = 9000 where user_id = $1`, [sol.id]);
    await pool.query(`update savings_goals set current_amount = 11800 where user_id = $1`, [sol.id]);
    await sol.abrir('/quincena');
    const bien = await sol.libre('$9,650.00'); // faltan 200: la mitad en cada quincena
    await verPorQue(sol);
    const lista = await sol.pagina.locator('.savings-list').innerText();
    await pool.query(`update savings_goals set current_amount = 0 where user_id = $1`, [sol.id]);
    return bien && lista.includes('Viaje') && !lista.includes('Laptop');
  });
  await paso('Un ahorro que ya está anotado como gasto no se resta dos veces', async () => {
    const anotado = (await filas(`insert into expenses (user_id, name, amount, type, category) values ($1, 'Ahorro', 600, 'fixed', 'other') returning id`, [sol.id]))[0].id;
    await sol.abrir('/quincena');
    // Del gasto salen 300 y de la meta solo los 200 que faltan
    const parte = (await sol.libre('$9,250.00')) && (await sol.ve('Ya restamos $200.00 para tu ahorro'));
    await pool.query(`update expenses set name = ' viáje ', amount = 1400 where id = $1`, [anotado]);
    await sol.abrir('/quincena');
    const todo = await sol.libre('$9,050.00'); // el gasto cubre la meta completa
    await verPorQue(sol);
    const aviso = await sol.ve('Ya anotaste $1,400.00 de ahorro al mes en tus gastos');
    await pool.query('delete from expenses where id = $1', [anotado]);
    return parte && todo && aviso;
  });
  await paso('Si no alcanza, distingue entre los pagos y el ahorro', async () => {
    const pago = (monto) => api(sol.token, 'POST', 'pay_corrections', { user_id: sol.id, frequency: 'biweekly', period_start: '2027-01-01', amount: monto });
    await pago(450);
    await sol.abrir('/quincena');
    const soloAhorro = (await sol.libre('$0.00')) && (await sol.ve('Tus pagos están cubiertos. Para tu ahorro alcanzan $200.00 de $500.00.')) && !(await sol.pagina.innerText()).includes('Te faltan');
    await sol.foto('9-no-alcanza-el-ahorro');
    await sol.abrir('/dashboard');
    const inicio = (await sol.p.locator('.paycheck-entry').innerText()).includes('No alcanza para todo tu ahorro');
    await pool.query('update pay_corrections set amount = 200 where user_id = $1', [sol.id]);
    await sol.abrir('/quincena');
    const pagos = (await sol.libre('$50.00')) && (await sol.ve('Te faltan')) && (await sol.ve('Esta vez no alcanza para tu ahorro'));
    await pool.query('delete from pay_corrections where user_id = $1', [sol.id]);
    return soloAhorro && inicio && pagos;
  });
  await paso('Dejar de apartar vuelve al número completo y ofrece ponerle un monto', async () => {
    await sol.abrir('/quincena');
    await verPorQue(sol);
    await apartar('Viaje', '0');
    if (!(await sol.libre('$9,750.00')) || (await metas()) !== 'Laptop 500,Viaje 0') return false;
    await sol.boton('¿Cuánto quieres ahorrar al mes?').click();
    return sol.pagina.locator('input[name=saving]').isVisible();
  });
  await pool.query('delete from savings_goals where user_id = $1', [sol.id]);
  await pool.query('delete from short_term_goals where user_id = $1', [sol.id]);
  await sol.abrir('/quincena');

  const cobrar = async (frecuencia, tipo, monto, dia) => {
    await sol.boton('Cambiar lo que cobras').click();
    await sol.boton('Cambiar cómo cobro siempre').click();
    await sol.boton(frecuencia).click();
    await sol.boton(tipo).click();
    await sol.pagina.locator('input[name=amount]').fill(monto);
    if (dia) await sol.boton(dia).click();
    await sol.boton('Guardar').click();
  };
  const hastaCuando = async (dia, texto) => { await sol.dia(dia); await sol.abrir('/quincena'); return sol.ve(texto); };
  await paso('El día de pago empieza la quincena que sigue, también si se adelanta al viernes', async () =>
    (await hastaCuando('2027-01-14', 'el viernes 15 de enero')) && (await hastaCuando('2027-01-15', 'el viernes 29 de enero'))
    && (await hastaCuando('2027-01-28', 'el viernes 29 de enero')) && (await hastaCuando('2027-01-29', 'el lunes 15 de febrero'))
    && hastaCuando('2027-12-31', 'el viernes 14 de enero'));
  await paso('Por semana y con pagos que cambian, calcula con el mínimo', async () => {
    await hastaCuando('2027-01-05', 'Tu quincena');
    await cobrar('Cada semana', 'Cambia cada vez', '3000', 'Jueves');
    // 8,500 al mes entre 4.33 semanas son 1,963.05
    if (!(await sol.libre('$1,036.95')) || !(await sol.ve('Cobras al menos')) || !(await sol.ve('Tu semana'))) return false;
    await sol.foto('3-semana');
    return (await ingreso(sol)) === 'weekly 3000  true 4' && (await hastaCuando('2027-01-06', 'el jueves 7 de enero')) && hastaCuando('2027-01-07', 'el jueves 14 de enero');
  });
  await paso('Al mes, cuenta el mes completo', async () => {
    await hastaCuando('2027-01-05', 'Tu semana');
    await cobrar('Una vez al mes', 'Siempre lo mismo', '24000');
    return (await sol.libre('$15,500.00')) && (await sol.ve('Tu mes')) && (await sol.ve('Para todo enero'))
      && (await ingreso(sol)) === 'monthly 24000  false 4' && (await hastaCuando('2027-01-29', 'Para todo febrero'));
  });

  // ---------- Un solo lugar para cambiar el sueldo ----------
  const sueldo = sol.p.locator('app-pay-schedule-page');
  const tarjetaIngresos = sol.p.locator('.income-card');
  const ingresos = async () => (await filas(`select name || ' ' || frequency || ' ' || amount as i from income_sources where user_id = $1 order by 1`, [sol.id])).map((x) => x.i.replace(/\.00$/, '')).join();
  const tarjetaDice = (t) => hasta(async () => (await tarjetaIngresos.innerText()).includes(t));
  const enSueldo = async (t) => {
    const esta = await hasta(async () => (await sueldo.innerText()).includes(t));
    await sol.p.waitForTimeout(500); // que termine de entrar la pantalla
    return esta && !(await tarjetaIngresos.locator('input:visible').count());
  };
  const aMano = async (frecuencia, monto) => {
    await sueldo.getByRole('button', { name: frecuencia }).click();
    await sueldo.locator('input[name=amount]').fill(monto);
  };
  await paso('El lápiz del sueldo abre "¿Cómo te pagan?", y volver no cambia nada', async () => {
    await sol.dia('2027-01-05');
    await sol.abrir('/dashboard');
    await tarjetaIngresos.getByLabel('Editar Sueldo').click();
    if (!(await enSueldo('Sueldo, hoy: $24,000.00 al mes')) || !(await sueldo.getByRole('button', { name: 'Usar mi recibo de nómina' }).isVisible())) return false;
    await sol.foto('11-cambiar-sueldo');
    await sueldo.getByRole('button', { name: 'Cancelar' }).click();
    await sueldo.waitFor({ state: 'detached' });
    return (await ingresos()) === 'Sueldo monthly 24000' && tarjetaDice('$24,000.00/mes');
  });
  await paso('Esa pantalla sirve al recargarla; lo guardado se ve en el inicio y en lo que usan las demás pestañas', async () => {
    await tarjetaIngresos.getByLabel('Editar Sueldo').click();
    await enSueldo('hoy');
    await sol.p.reload();
    if (!(await enSueldo('Sueldo, hoy: $24,000.00 al mes'))) return false;
    await aMano('Cada quincena', '13000');
    await sueldo.locator('input[name=name]').fill('Salario');
    await sueldo.getByRole('button', { name: 'Guardar' }).click();
    await sueldo.waitFor({ state: 'detached' }); // el inicio ya dice el monto nuevo antes de que esta pantalla termine de irse
    if (!(await tarjetaDice('$13,000.00/quincena')) || (await ingresos()) !== 'Salario biweekly 13000') return false;
    await tarjetaIngresos.getByLabel('Editar Salario').click();
    await enSueldo('hoy');
    await aMano('Cada quincena', '12500');
    await sueldo.getByRole('button', { name: 'Guardar' }).click();
    await sueldo.waitFor({ state: 'detached' }); // el inicio ya dice el monto nuevo antes de que esta pantalla termine de irse
    return (await tarjetaDice('$12,500.00/quincena')) && hasta(async () =>
      Number((await filas('select emergency_monthly_income as m from user_settings where user_id = $1', [sol.id]))[0]?.m) === 25000);
  });
  await paso('Los otros ingresos se agregan y cambian en el inicio, aunque sean mayores que el sueldo', async () => {
    await tarjetaIngresos.getByLabel('Agregar ingreso').click();
    if ((await tarjetaIngresos.innerText()).includes('Agregar mi sueldo')) return false;
    await tarjetaIngresos.getByLabel('Nombre').fill('Renta del local');
    await tarjetaIngresos.getByLabel('Monto').fill('30000');
    await tarjetaIngresos.getByRole('button', { name: 'Agregar', exact: true }).click();
    await tarjetaDice('Renta del local');
    await tarjetaIngresos.getByLabel('Editar Renta del local').click();
    await tarjetaIngresos.getByLabel('Monto').fill('31000');
    await tarjetaIngresos.getByLabel('Guardar').click();
    if (!(await hasta(async () => (await ingresos()) === 'Renta del local monthly 31000,Salario biweekly 12500')) || new URL(sol.p.url()).pathname !== '/dashboard') return false;
    if (!(await hasta(async () => (await sol.p.locator('.paycheck-entry').innerText()).includes('el viernes 15 de enero')))) return false;
    await sol.foto('12-varios-ingresos');
    await sol.abrir('/quincena');
    // El sueldo marca la quincena: 12,500 más la mitad de la renta, menos medio gimnasio
    if (!(await sol.libre('$27,750.00')) || !(await sol.ve('Tu quincena')) || !(await sol.ve('Incluye $15,500.00, la parte de tus otros ingresos'))) return false;
    await sol.foto('15-sueldo-y-renta');
    await sol.boton('Cambiar lo que cobras').click();
    await sol.boton('Cambiar cómo cobro siempre').click();
    return sol.ve('Salario, hoy: $12,500.00 cada quincena'); // un recibo nunca cambia la renta
  });
  await paso('Un sueldo no se agrega ni se cambia en el inicio, tampoco escribiendo su nombre', async () => {
    const antes = await ingresos();
    const soloSeguir = async (texto) => (await tarjetaDice(texto)) && !(await tarjetaIngresos.getByLabel('Monto').count())
      && !(await tarjetaIngresos.getByRole('button', { name: /^(Agregar|Guardar)$/ }).count());
    await sol.abrir('/dashboard');
    await tarjetaIngresos.getByLabel('Agregar ingreso').click();
    await tarjetaIngresos.getByLabel('Monto').fill('7000');
    await tarjetaIngresos.getByLabel('Nombre').fill('Nómina 2');
    if (!(await soloSeguir('Ya tienes tu sueldo: Salario'))) return false;
    await sol.foto('16-otro-sueldo');
    await tarjetaIngresos.getByRole('button', { name: 'Seguir' }).click();
    if (!(await enSueldo('¿Cómo te pagan?')) || (await ingresos()) !== antes) return false;
    await aMano('Una vez al mes', '5000');
    await sueldo.getByRole('button', { name: 'Guardar' }).click();
    if (!(await tarjetaDice('Nómina 2')) || (await ingresos()) !== 'Nómina 2 monthly 5000,' + antes) return false;
    await pool.query(`delete from income_sources where user_id = $1 and name = 'Nómina 2'`, [sol.id]);
    // Cambiarle el nombre a la renta la lleva a la misma pantalla, sin guardar nada antes
    await sol.abrir('/dashboard');
    await tarjetaIngresos.getByLabel('Editar Renta del local').click();
    await tarjetaIngresos.getByLabel('Nombre').fill('Sueldo B');
    if (!(await soloSeguir('Un sueldo se cambia en su propia pantalla'))) return false;
    await tarjetaIngresos.getByRole('button', { name: 'Seguir' }).click();
    if (!(await enSueldo('Renta del local, hoy: $31,000.00'))) return false;
    await sueldo.getByRole('button', { name: 'Una vez al mes' }).click();
    const nombre = await sueldo.locator('input[name=name]').inputValue();
    await sol.abrir('/dashboard');
    return nombre === 'Sueldo B' && (await ingresos()) === antes;
  });
  await paso('Con una renta y sin sueldo, se puede agregar el sueldo sin tocar la renta', async () => {
    await pool.query(`delete from income_sources where user_id = $1 and name = 'Salario'`, [sol.id]);
    await sol.abrir('/dashboard');
    await tarjetaIngresos.getByLabel('Agregar ingreso').click();
    await sol.foto('13-otro-ingreso');
    await tarjetaIngresos.getByRole('button', { name: 'Agregar mi sueldo' }).click();
    await enSueldo('¿Cómo te pagan?');
    if (/hoy:|Pregunta/.test(await sueldo.innerText())) return false;
    await aMano('Una vez al mes', '20000');
    await sueldo.getByRole('button', { name: 'Guardar' }).click();
    return (await tarjetaDice('$51,000.00')) && (await ingresos()) === 'Renta del local monthly 31000,Sueldo monthly 20000';
  });
  await paso('Sin ingresos, el inicio ofrece agregar el sueldo; un ingreso borrado no se convierte en otro', async () => {
    const [{ id }] = await filas(`select id from income_sources where user_id = $1 and name = 'Sueldo'`, [sol.id]);
    await pool.query('delete from income_sources where user_id = $1', [sol.id]);
    await sol.abrir('/como-te-pagan/' + id);
    if (!(await hasta(async () => new URL(sol.p.url()).pathname === '/dashboard')) || !(await tarjetaDice('Con tu recibo de nómina o a mano'))) return false;
    await sol.p.waitForTimeout(500);
    await sol.foto('14-sin-ingresos');
    await tarjetaIngresos.getByRole('button', { name: 'Agregar mi sueldo' }).click();
    return (await sol.ve('Pregunta 1 de 3')) && (await sol.ve('Usar mi recibo de nómina'));
  });

  // ---------- En pareja ----------
  await api(ana.token, 'POST', 'income_sources', { user_id: ana.id, name: 'Sueldo', amount: 30000, frequency: 'monthly' });
  await api(beto.token, 'POST', 'income_sources', { user_id: beto.id, name: 'Sueldo', amount: 11000, month_end_amount: 9000, frequency: 'biweekly' });
  const hogar = (await filas(`insert into households (name, created_by) values ('Casa de prueba', $1) returning id`, [ana.id]))[0].id;
  await pool.query(`insert into household_members (household_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')`, [hogar, ana.id, beto.id]);
  const g = await filas(`insert into expenses (user_id, name, amount, type, category, pay_period) values
    ($1, 'Renta', 10000, 'fixed', 'rent', 'first'), ($1, 'Regalo', 500, 'fixed', 'other', 'both'), ($2, 'Luz', 1000, 'fixed', 'utilities', 'both') returning id, name, user_id`, [ana.id, beto.id]);
  const gasto = (n) => g.find((x) => x.name === n);
  for (const x of [gasto('Renta'), gasto('Luz')]) await pool.query('insert into shared_expenses (household_id, expense_id, user_id) values ($1, $2, $3)', [hogar, x.id, x.user_id]);
  await pool.query(`insert into debts (user_id, name, debt_type, current_balance, initial_balance, minimum_payment, interest_rate) values ($1, 'Tarjeta', 'credit_card', 8000, 9000, 800, 45)`, [ana.id]);
  const saldo = async (q, texto, monto) => { await q.abrir('/quincena'); return hasta(async () => { const t = await q.tarjeta('Entre ustedes').innerText(); return t.includes(texto) && t.includes(monto); }); };

  // Ana cobra 30,000 al mes y Beto 20,000 en dos pagos distintos. De 11,000 compartidos, a Ana le tocan 6,600 y paga 10,000.
  await paso('Aunque cobren distinto, ambos ven el mismo monto del mes', async () => {
    const bien = (await saldo(ana, 'Beto te pasa este mes', '$3,400.00')) && (await saldo(beto, 'le pasas a Ana', '$3,400.00'));
    await ana.foto('4-ana'); await verPorQue(beto); await beto.foto('4-beto');
    return bien;
  });
  // Ana, por mes: 30,000 menos 6,600, 500 del regalo y 800 de la deuda. Beto, por quincena: 9,000 menos 4,000 de renta y 200 de luz.
  await paso('Lo disponible ya descuenta lo compartido, lo personal y las deudas', async () => (await ana.libre('$22,100.00')) && beto.libre('$4,800.00'));
  await paso('El ahorro en pareja se reparte como los gastos, y el personal no lo ve la pareja', async () => {
    await pool.query(`insert into savings_goals (user_id, household_id, name, target_amount, monthly_target) values ($1, $2, 'Casa nueva', 50000, 1000)`, [ana.id, hogar]);
    await pool.query(`insert into savings_goals (user_id, name, target_amount, monthly_target) values ($1, 'Sorpresa', 5000, 300)`, [ana.id]);
    await ana.abrir('/quincena'); await beto.abrir('/quincena');
    // De 1,000 a Ana le tocan 600 y a Beto 400, la mitad en cada quincena
    const bien = (await ana.libre('$21,200.00')) && (await beto.libre('$4,600.00'));
    await verPorQue(beto);
    const deBeto = await beto.pagina.innerText();
    await beto.foto('10-ahorro-en-pareja');
    await pool.query('delete from savings_goals');
    await ana.abrir('/quincena');
    return bien && deBeto.includes('Casa nueva') && !deBeto.includes('Sorpresa') && ana.libre('$22,100.00');
  });
  await paso('Cambiar quién paga un gasto voltea el saldo para los dos', async () => {
    await verPorQue(ana);
    await ana.boton('Cambiar cómo se paga Renta').click();
    const quien = (n) => ana.pagina.locator('.item-edit').getByRole('button', { name: n, exact: true }).click();
    await quien('Beto');
    const bien = (await ana.ve('le pasas a Beto')) && (await saldo(beto, 'Ana te pasa este mes', '$6,600.00'));
    const marcados = await filas('select expense_id from shared_expenses where paid_by_partner');
    await quien('Yo');
    await ana.ve('Beto te pasa');
    return bien && marcados.length === 1 && marcados[0].expense_id === gasto('Renta').id && saldo(ana, 'Beto te pasa', '$3,400.00');
  });
  await paso('"Ya le pasé" se guarda una sola vez aunque se toque dos, y ambos quedan a mano', async () => {
    await saldo(beto, 'le pasas a Ana', '$3,400.00');
    await beto.boton('Ya le pasé').first().dblclick();
    await beto.ve('Están a mano');
    const t = await filas('select month, from_user, to_user, amount from household_transfers');
    return t.length === 1 && Object.values(t[0]).join() === ['2027-01-01', beto.id, ana.id, 3400].join() && saldo(ana, 'Están a mano', 'Beto marcó que ya te pasó $3,400.00');
  });
  await paso('Si después cambia un gasto, solo se pide la diferencia', async () => {
    await api(ana.token, 'PATCH', 'expenses?id=eq.' + gasto('Renta').id, { amount: 8000 });
    // Compartido 9,000: a Beto le tocaban 3,600, pagó 1,000 de luz y pasó 3,400.
    return (await saldo(ana, 'le pasas a Beto', '$800.00')) && saldo(beto, 'Ana te pasa', '$800.00');
  });
  await paso('"Ya le pasé" se puede deshacer', async () => {
    await beto.boton('Deshacer').click();
    return (await beto.ve('$2,600.00')) && !(await filas('select id from household_transfers')).length;
  });
  await paso('Privacidad: corregir un pago es personal y los pagos no salen de la pareja', async () => {
    await api(ana.token, 'POST', 'pay_corrections', { user_id: ana.id, frequency: 'monthly', period_start: '2027-02-01', amount: 1 });
    await beto.boton('Ya le pasé').click(); await beto.ve('Están a mano');
    const lee = async (q, tabla) => (await api(q.token, 'GET', tabla + '?select=*')).datos.length;
    return (await lee(ana, 'pay_corrections')) === 1 && (await lee(beto, 'pay_corrections')) === 0 && (await lee(sol, 'household_transfers')) === 0
      && (await lee(ana, 'household_transfers')) === 1 && (await lee(beto, 'debts')) === 0;
  });
  await paso('Privacidad: los pagos guardados y el porcentaje no los ve ni los toca nadie más', async () => {
    const [deAna] = await filas('select id from income_sources where user_id = $1', [ana.id]);
    const [deBeto] = await filas('select id from income_sources where user_id = $1', [beto.id]);
    const pago = (usuario, ingreso, dia) => ({ user_id: usuario.id, income_source_id: ingreso.id, frequency: 'monthly', pay_date: `2026-12-${dia}`, amount: 30000 });
    if (!(await api(ana.token, 'POST', 'pay_records', pago(ana, deAna, 31))).ok) return false;
    await pool.query('update user_settings set emergency_monthly_pct = 20 where user_id = $1', [ana.id]);
    for (const q of [beto, sol]) {
      const otros = [await api(q.token, 'GET', 'pay_records?select=*'), await api(q.token, 'GET', 'user_settings?select=*&user_id=eq.' + ana.id)];
      if (otros.some((o) => o.datos.length)) return false;
      if ((await api(q.token, 'POST', 'pay_records', pago(ana, deAna, 15))).ok) return false; // a nombre de otra persona
      if ((await api(q.token, 'POST', 'pay_records', pago(q, deAna, 16))).ok) return false; // en el ingreso de otra persona
      await api(q.token, 'PATCH', 'pay_records?user_id=eq.' + ana.id, { amount: 1 });
      await api(q.token, 'DELETE', 'pay_records?user_id=eq.' + ana.id);
      await api(q.token, 'PATCH', 'user_settings?user_id=eq.' + ana.id, { emergency_monthly_pct: 99 });
    }
    const mudar = await api(ana.token, 'PATCH', 'pay_records?user_id=eq.' + ana.id, { income_source_id: deBeto.id });
    const sinEntrar = await api('solo-pruebas', 'GET', 'pay_records?select=*');
    const quedan = (await filas('select user_id, amount::float as amount from pay_records')).map((x) => Object.values(x).join()).join('|');
    const [{ p }] = await filas('select emergency_monthly_pct as p from user_settings where user_id = $1', [ana.id]);
    await pool.query('update user_settings set emergency_monthly_pct = null where user_id = $1', [ana.id]);
    return !mudar.ok && !(sinEntrar.ok && sinEntrar.datos.length) && quedan === ana.id + ',30000' && p === 20;
  });
  await paso('Privacidad: nadie marca pagos ni cambia gastos a nombre de otra persona', async () => {
    const pago = (de, a, h = hogar) => ({ household_id: h, month: '2027-01-01', from_user: de.id, to_user: a.id, amount: 5 });
    const intentos = [
      await api(ana.token, 'POST', 'household_transfers', pago(beto, ana)),
      await api(ana.token, 'POST', 'household_transfers', pago(ana, sol)),
      await api(sol.token, 'POST', 'household_transfers', pago(sol, ana)),
      await api(sol.token, 'POST', 'pay_corrections', { user_id: ana.id, frequency: 'monthly', period_start: '2027-02-01', amount: 1 }),
    ];
    await api(ana.token, 'DELETE', 'household_transfers?from_user=eq.' + beto.id);
    for (const q of [beto, sol]) await api(q.token, 'PATCH', 'shared_expenses?expense_id=eq.' + gasto('Renta').id, { paid_by_partner: true });
    await api(beto.token, 'PATCH', 'expenses?id=eq.' + gasto('Renta').id, { pay_period: 'second' });
    const mudar = await api(beto.token, 'PATCH', 'shared_expenses?expense_id=eq.' + gasto('Luz').id, { user_id: ana.id });
    return intentos.every((i) => !i.ok) && !mudar.ok && (await filas('select amount from household_transfers')).map((t) => t.amount).join() === '2600'
      && !(await filas('select 1 from shared_expenses where paid_by_partner')).length
      && (await filas('select pay_period from expenses where id = $1', [gasto('Renta').id]))[0].pay_period === 'first';
  });
  const gastoDelInicio = async () => {
    await ana.abrir('/dashboard');
    return ana.p.locator('.expense-card .expense-amount').innerText();
  };
  await paso('En pareja, Emergencia calcula con el mismo gasto que muestra el inicio', async () => {
    const gastos = await gastoDelInicio();
    await ana.p.locator('.nav-tab', { hasText: 'Emergencia' }).click();
    return /\d{3}/.test(gastos) && (await ana.p.locator('app-emergencia-tab').innerText()).includes('gastos mensuales de ' + gastos.trim());
  });
  await paso('Si falta un dato por cargar, no muestra cuentas a medias', async () => {
    await ana.p.route('**/rest/v1/shared_expenses**', (r) => r.abort());
    await ana.abrir('/quincena');
    const bien = (await ana.ve('No pudimos cargar tus cuentas')) && !(await ana.pagina.innerText()).includes('$');
    await ana.p.unroute('**/rest/v1/shared_expenses**');
    await ana.boton('Reintentar').click();
    await ana.ve('Entre ustedes');
    await ana.p.route('**/rest/v1/short_term_goals**', (r) => r.abort());
    await ana.abrir('/quincena');
    const sinMetas = (await ana.ve('No pudimos cargar tus cuentas')) && !(await ana.pagina.innerText()).includes('$');
    await ana.p.unroute('**/rest/v1/short_term_goals**');
    await ana.boton('Reintentar').click();
    await ana.ve('Entre ustedes');
    await ana.p.route('**/rest/v1/user_settings**', (r) => r.abort());
    await ana.abrir('/quincena');
    const sinAjustes = (await ana.ve('No pudimos cargar tus cuentas')) && !(await ana.pagina.innerText()).includes('$');
    await ana.p.unroute('**/rest/v1/user_settings**');
    await ana.boton('Reintentar').click();
    return bien && sinMetas && sinAjustes && ana.ve('Entre ustedes');
  });
  await paso('Sin pareja, lo que estaba compartido vuelve a tocarle completo', async () => {
    await api(beto.token, 'DELETE', 'household_members?user_id=eq.' + beto.id);
    await ana.abrir('/quincena');
    // 30,000 menos 8,000 de renta, 500 del regalo y 800 de la deuda
    if (!(await ana.libre('$20,700.00')) || (await ana.pagina.innerText()).includes('Entre ustedes')) return false;
    // Tampoco con 50/50: no hay con quién dividirlo
    await pool.query(`update households set expense_split_mode = '50-50' where id = $1`, [hogar]);
    return (await gastoDelInicio()).includes('9,300.00');
  });
  anotar('La app no lanzó errores internos', !erroresJs.length, erroresJs.join(' | '));
} finally {
  await navegador.close();
  await lab.cerrar();
}
process.exit(lab.resumen());
