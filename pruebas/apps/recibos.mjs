// Carga recibos de nómina INVENTADOS, en XML y PDF, y comprueba qué entiende la app. Uso: node recibos.mjs CARPETA_DE_LA_APP
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { montar, hasta, URL_APP } from '../scripts/laboratorio.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FOTOS = path.join(process.env.CAPTURAS || path.join(process.cwd(), 'capturas'), 'recibos');
fs.rmSync(FOTOS, { recursive: true, force: true });
fs.mkdirSync(FOTOS, { recursive: true });

const lab = await montar({ raiz: path.resolve(process.argv[2] || '.'), sqlExtra: path.join(AQUI, 'finanzarte.sql') });
const { pool, paso, anotar, clave } = lab;
const navegador = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });

// ---------- Recibos inventados ----------
const archivo = (name, cuerpo, mimeType = 'application/octet-stream') => ({ name, mimeType, buffer: Buffer.from(cuerpo) });
const xml = ({ pago = '2027-01-15', periodo = '04', tipo = 'O', total = 9000, menos = 1500, otros = 0, rfc = 'XAXX010101000', vales = 0, quitaVales = false, clave = '001' } = {}) =>
  archivo('recibo.xml', `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:nomina12="http://www.sat.gob.mx/nomina12" Version="4.0" TipoDeComprobante="N">
  <cfdi:Emisor Rfc="${rfc}" Nombre="EMPRESA INVENTADA"/><cfdi:Receptor Rfc="XAXX010101000" Nombre="PERSONA SECRETA"/>
  <cfdi:Complemento><nomina12:Nomina Version="1.2" TipoNomina="${tipo}" FechaPago="${pago}" FechaInicialPago="${pago}" FechaFinalPago="${pago}" NumDiasPagados="15"
    TotalPercepciones="${total + vales}" TotalDeducciones="${menos + (quitaVales ? vales : 0)}"${otros ? ` TotalOtrosPagos="${otros}"` : ''}>
    <nomina12:Emisor RegistroPatronal="INVENTADO"/><nomina12:Receptor Curp="XEXX010101HNEXXXA4" PeriodicidadPago="${periodo}"/>
    <nomina12:Percepciones><nomina12:Percepcion TipoPercepcion="${clave}" Concepto="Sueldo" ImporteGravado="${total}" ImporteExento="0"/>
      ${vales ? `<nomina12:Percepcion TipoPercepcion="029" Concepto="Vales" ImporteGravado="0" ImporteExento="${vales}"/>` : ''}</nomina12:Percepciones>
    <nomina12:Deducciones><nomina12:Deduccion TipoDeduccion="002" Importe="${menos}"/>${quitaVales ? `<nomina12:Deduccion TipoDeduccion="004" Importe="${vales}"/>` : ''}</nomina12:Deducciones>
  </nomina12:Nomina></cfdi:Complemento></cfdi:Comprobante>`);

const imprenta = await (await navegador.newContext()).newPage();
async function pdf(html) {
  await imprenta.setContent(`<style>body{font:12px sans-serif}table{width:100%;border-collapse:collapse}td,th{padding:4px;text-align:left}.d{text-align:right}</style>${html}`);
  return { name: 'recibo.pdf', mimeType: 'application/pdf', buffer: await imprenta.pdf({ format: 'Letter' }) };
}
const conceptos = `<table><tr><th>Percepciones</th><th class=d>Importe</th><th>Deducciones</th><th class=d>Importe</th></tr>
  <tr><td>001 Sueldo</td><td class=d>$9,000.00</td><td>002 ISR</td><td class=d>$1,100.00</td></tr><tr><td></td><td></td><td>001 IMSS</td><td class=d>$400.00</td></tr></table>`;
const PDF = {
  // Etiqueta y valor en el mismo renglón
  renglones: await pdf(`<h1>Recibo de Nómina</h1><table><tr><td>Periodicidad de pago: 04 - Quincenal</td><td>Fecha de pago: 15/01/2027</td></tr><tr><td>Salario diario integrado: $640.00</td><td>Sueldo mensual: $18,000.00</td></tr></table>
    ${conceptos}<table><tr><td>Total percepciones</td><td class=d>$</td><td class=d>9,000.00</td></tr><tr><td>Total deducciones</td><td class=d>$</td><td class=d>1,500.00</td></tr><tr><td><b>Neto a pagar</b></td><td class=d>$</td><td class=d>7,500.00</td></tr></table>`),
  // Títulos arriba y valores abajo, por semana, con la fecha escrita y sin decir "semanal"
  columnas: await pdf(`<h1>NÓMINA</h1><table><tr><th>Periodo</th><th>Fecha de pago</th></tr><tr><td>Del 04/ene/2027 al 10/ene/2027</td><td>7 de enero de 2027</td></tr></table>${conceptos}
    <table><tr><th class=d>Total de percepciones</th><th class=d>Total de deducciones</th><th class=d>Sueldo neto</th></tr><tr><td class=d>3,100.00</td><td class=d>300.50</td><td class=d>2,799.50</td></tr></table>`),
  // El neto solo dice "Total": se acepta porque la resta cuadra
  sinEtiqueta: await pdf(`<h1>Recibo de nómina</h1><p>Frecuencia de pago: Mensual</p>${conceptos}<p>Total percepciones: $21,000.00</p><p>Total deducciones: $3,000.00</p><p>Total: $18,000.00</p>`),
  sinRitmo: await pdf(`<h1>Recibo de nómina</h1>${conceptos}<p>Neto a recibir $7,500.00</p>`),
  sinMonto: await pdf(`<h1>Recibo de nómina</h1><p>Periodicidad: Quincenal</p>${conceptos}<p>Total percepciones: $9,000.00</p><p>Total deducciones: $1,500.00</p>`),
  sinDia: await pdf(`<h1>Recibo de nómina semanal</h1>${conceptos}<p>Neto pagado: $2,800.00</p>`),
  // "Neto a / pagar" en dos renglones con la cifra en medio, y espacios dentro de otras cifras
  partido: await pdf(`<style>p{position:absolute;margin:0;white-space:nowrap;font-size:8px}</style>${[
    [40, 40, 'Nombre: PERSONA INVENTADA'], [40, 60, 'Tipo de nómina: O'], [380, 60, 'Forma de pago: Transferencia'],
    [40, 75, 'Periodo de pago: 2027-01-01 al 2027-01-15'], [380, 75, 'Fecha de pago: 2027-01-15'], [40, 90, 'SD: 600.00'], [380, 90, 'Periodicidad de pago: Quincenal'],
    [190, 120, 'Percepciones'], [540, 120, 'Deducciones'], [110, 140, 'P001'], [180, 140, '001 Sueldo'], [350, 140, '9, 000.00'], [500, 140, 'ISR'], [700, 140, '1, 500.00'],
    [124, 160, 'Total percepciones'], [355, 160, '9, 000.00'], [497, 160, 'Total deducciones'], [704, 160, '1, 500.00'],
    [56, 180, 'Importe'], [116, 184, 'SIETE MIL QUINIENTOS PESOS'], [504, 180, 'Neto a'], [626, 186, '$ 7,500.00'], [62, 192, 'letra'], [116, 194, '00/100 M.N.'], [505, 192, 'pagar'],
    [40, 230, 'Texto legal inventado que también menciona el pago neto, las percepciones y las deducciones.'],
  ].map(([x, y, t]) => `<p style="left:${x}px;top:${y}px">${t}</p>`).join('')}`),
  // Cifras con espacio y sin "neto": cuadra la resta
  espacios: await pdf(`<h1>Recibo de nómina</h1><p>Periodicidad: Quincenal</p>${conceptos}<p>Total percepciones: $9, 000.00</p><p>Total deducciones: $1, 500.00</p><p>Total: $7, 500.00</p>`),
  extra: await pdf(`<h1>Recibo de nómina</h1><p>Tipo de nómina: E - Extraordinaria</p>${conceptos}<p>Neto a pagar: $12,000.00</p>`),
  banco: await pdf(`<h1>Estado de cuenta</h1><p>15/01/2027 Depósito de nómina $7,500.00</p><p>Saldo neto $9,100.00</p>`),
  imagen: await pdf('<svg width=200 height=200><rect width=200 height=200 /></svg>'),
};

const peticiones = [];
const erroresJs = [];
try {
  const ctx = await navegador.newContext({ viewport: { width: 390, height: 900 }, locale: 'es-MX', timezoneId: 'America/Mexico_City', serviceWorkers: 'block' });
  await ctx.route((u) => u.hostname !== '127.0.0.1', (r) => { peticiones.push(r.request().url()); return r.abort(); });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => erroresJs.push(e.message.slice(0, 150)));
  p.on('request', (r) => peticiones.push(`${r.method()} ${new URL(r.url()).pathname}`));
  const pagina = p.locator('app-pay-schedule');
  const boton = (name) => pagina.getByRole('button', { name });
  const abrir = async (ruta) => { await p.goto(URL_APP + ruta); await p.waitForLoadState('networkidle'); };
  const ve = (t) => hasta(async () => (await pagina.innerText()).replace(/\s+/g, ' ').includes(t), 4000);
  const subir = (...archivos) => pagina.locator('input[type=file]').setInputFiles(archivos);
  const foto = (n) => p.screenshot({ path: path.join(FOTOS, n + '.png') });
  const ingresos = async () => (await pool.query('select frequency, amount, month_end_amount, is_variable, pay_weekday from income_sources')).rows.map((i) => Object.values(i).join(' ')).join();
  // Sube, comprueba la pregunta y regresa al principio sin guardar
  const entiende = (nombre, archivos, pregunta, nota) => paso(nombre, async () => {
    await subir(...[archivos].flat());
    const bien = (await ve(pregunta + ', ¿es correcto?')) && (!nota || (await ve(nota))) && !(await ingresos());
    if (!bien) console.log('   Dijo:', (await pagina.innerText()).replace(/\s+/g, ' ').slice(0, 220));
    await boton('Corregir').click();
    await boton('Atrás').click();
    return bien && ve('¿Cada cuándo te pagan?');
  });
  const avisa = (nombre, archivos, aviso) => paso(nombre, async () => {
    await subir(...[archivos].flat());
    const bien = (await hasta(async () => (await pagina.getByRole('alert').innerText()).includes(aviso), 4000)) && (await boton('Cada quincena').isVisible());
    if (!bien) console.log('   Dijo:', (await pagina.innerText()).replace(/\s+/g, ' ').slice(0, 220));
    return bien && !(await ingresos());
  });

  await paso('Quien empieza ve la opción de usar su recibo', async () => {
    await abrir('/auth/register');
    for (const [c, v] of [['fullName', 'Sol Prueba'], ['email', 'sol@prueba.test'], ['password', clave], ['confirmPassword', clave]])
      await p.locator(`ion-input[formcontrolname="${c}"] input`).first().fill(v);
    await p.locator('ion-button.submit-button').click();
    await hasta(() => p.evaluate(() => Object.keys(localStorage).some((k) => k.includes('auth-token'))));
    await abrir('/quincena');
    const bien = (await pagina.getByRole('button').first().innerText()) === 'Usar mi recibo de nómina' && (await ve('de ahí sacamos cada cuándo y cuánto cobras'));
    await foto('1-opcion');
    return bien;
  });
  peticiones.length = 0;

  // ---------- XML ----------
  await entiende('XML quincenal', xml(), 'Cobras $7,500.00 cada quincena');
  await entiende('XML semanal: también sabe el día', xml({ periodo: '02', pago: '2027-01-07', total: 3000, menos: 200.5 }), 'Cobras $2,799.50 cada semana, el jueves');
  await entiende('XML mensual, con otros pagos', xml({ periodo: '05', total: 20000, menos: 3000, otros: 475 }), 'Cobras $17,475.00 al mes');
  await entiende('XML con vales de despensa: no los cuenta', xml({ vales: 800 }), 'Cobras $7,500.00 cada quincena', 'No contamos los vales');
  await entiende('XML que ya descuenta los vales: no los resta dos veces', xml({ vales: 800, quitaVales: true }), 'Cobras $7,500.00 cada quincena');
  await entiende('XML normal que trae aguinaldo: avisa', xml({ clave: '002' }), 'Cobras $7,500.00 cada quincena', 'incluye aguinaldo');
  await entiende('Dos quincenas distintas son dos montos', [xml({ pago: '2027-01-29', total: 9500 }), xml()], 'Cobras $7,500.00 el día 15 y $8,000.00 a fin de mes');
  await entiende('Dos quincenas iguales son un monto', [xml({ pago: '2027-01-29' }), xml()], 'Cobras $7,500.00 cada quincena');
  await entiende('Montos que cambian: usa el menor', [xml(), xml({ pago: '2027-01-29', total: 9500 }), xml({ pago: '2027-02-15', total: 9200 })], 'Cobras al menos $7,500.00 el día 15 y $8,000.00 a fin de mes');
  await entiende('Un aguinaldo junto al recibo normal se ignora', [xml({ tipo: 'E', periodo: '99', total: 20000 }), xml()], 'Cobras $7,500.00 cada quincena');

  // ---------- PDF ----------
  await entiende('PDF con el valor junto al nombre', PDF.renglones, 'Cobras $7,500.00 cada quincena');
  await entiende('PDF con el valor abajo del título', PDF.columnas, 'Cobras $2,799.50 cada semana, el jueves');
  await entiende('PDF sin "neto": lo acepta solo si la resta cuadra', PDF.sinEtiqueta, 'Cobras $18,000.00 al mes');
  await entiende('PDF con "Neto a pagar" partido en dos renglones', PDF.partido, 'Cobras $7,500.00 cada quincena');
  await entiende('PDF con espacios dentro de las cifras', PDF.espacios, 'Cobras $7,500.00 cada quincena');
  await entiende('XML y PDF del mismo pago cuentan una vez', [PDF.renglones, xml({ vales: 800 })], 'Cobras $7,500.00 cada quincena');

  // ---------- Lo que no sirve ----------
  const NO_ES = 'Esto no parece un recibo de nómina';
  await avisa('Una factura en XML no es un recibo', archivo('factura.xml', '<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" TipoDeComprobante="I" Total="500"/>'), NO_ES);
  await avisa('Un XML roto no es un recibo', archivo('roto.xml', '<a><b>'), NO_ES);
  await avisa('Un estado de cuenta en PDF no es un recibo', PDF.banco, NO_ES);
  await foto('2-no-es-recibo');
  await avisa('Una foto no se acepta', archivo('foto.pdf', '\x89PNG....', 'image/png'), 'Solo podemos leer archivos XML o PDF');
  await avisa('Un PDF escaneado pide el XML', PDF.imagen, 'es una imagen');
  await avisa('Un PDF dañado no rompe la pantalla', archivo('roto.pdf', '%PDF-1.7 nada'), 'No pudimos abrir este PDF');
  await avisa('El aguinaldo solo no es lo que cobra siempre', xml({ tipo: 'E', periodo: '99' }), 'pago extraordinario');
  await avisa('Tampoco en PDF', PDF.extra, 'pago extraordinario');
  await avisa('Cada 14 días no se confunde con quincena', xml({ periodo: '03' }), 'Te pagan cada 14 días');
  await avisa('Dos empresas no se mezclan', [xml(), xml({ rfc: 'XEXX010101000', pago: '2027-01-29' })], 'dos empresas');

  // ---------- El otro recibo del mes, opcional ----------
  const otro = (...a) => pagina.locator('input[type=file]').setInputFiles(a);
  await paso('Con un recibo quincenal ofrece agregar el otro, y nota si es distinto', async () => {
    await subir(xml());
    await ve('¿es correcto?');
    await ve('Agrega también ese recibo. Es opcional.');
    await foto('4-otro-recibo');
    await otro(xml());
    if (!(await ve('Ese recibo es del mismo pago'))) return false;
    await otro(xml({ tipo: 'E', periodo: '99', pago: '2026-12-20' }));
    if (!(await ve('pago extraordinario')) || !(await ve('Cobras $7,500.00 cada quincena'))) return false;
    await otro(xml({ pago: '2027-01-29', total: 9500 }));
    return (await ve('Cobras $7,500.00 el día 15 y $8,000.00 a fin de mes')) && !(await boton('Agregar el otro recibo').isVisible());
  });
  await boton('Corregir').click();
  await boton('Atrás').click();
  await paso('A quien cobra por semana o al mes no le pide otro recibo', async () => {
    await subir(xml({ periodo: '05' }));
    return (await ve('al mes, ¿es correcto?')) && !(await boton('Agregar el otro recibo').isVisible());
  });
  await boton('Corregir').click();
  await boton('Atrás').click();

  // ---------- Solo pregunta lo que falta ----------
  await paso('Si falta cada cuándo, conserva el monto', async () => {
    await subir(PDF.sinRitmo);
    if (!(await ve('Leímos que cobras $7,500.00'))) return false;
    await boton('Cada semana').click();
    return (await pagina.locator('input[name=amount]').inputValue()).replace(/,/g, '').startsWith('7500');
  });
  await boton('Atrás').click();
  await paso('Si falta el monto, no lo inventa y lo pregunta', async () => {
    await subir(PDF.sinMonto);
    return (await ve('¿Cuánto te pagan cada quincena?')) && (await ve('leímos que cobras cada quincena, pero no encontramos el monto')) && !+(await pagina.locator('input[name=amount]').inputValue());
  });
  await boton('Atrás').click();
  await paso('Si falta el día de la semana, pregunta solo eso', async () => {
    await subir(PDF.sinDia);
    return (await ve('Solo falta el día')) && (await pagina.locator('input[name=amount]').inputValue()).replace(/,/g, '').startsWith('2800');
  });
  await boton('Atrás').click();

  await paso('Nada del recibo sale del teléfono antes de confirmar', async () => {
    const otras = peticiones.filter((r) => !r.startsWith('GET /assets/pdfjs/'));
    if (otras.length) console.log('   Pidió:', otras.join(', '));
    return !otras.length && peticiones.length > 0;
  });
  await paso('Al confirmar se guarda exactamente eso y sigue con los gastos', async () => {
    await subir(xml({ pago: '2027-01-29', total: 9500 }), xml());
    await ve('¿es correcto?');
    await foto('3-confirmar');
    const envio = p.waitForRequest((r) => r.method() === 'POST' && r.url().includes('income_sources'));
    await boton('Sí, es correcto').click();
    const cuerpo = (await envio).postData();
    await p.getByText('¿Qué pagas cada mes?').waitFor();
    return (await ingresos()) === 'biweekly 7500 8000 false 5' && !/SECRETA|INVENTADA|X[AE]XX/.test(cuerpo);
  });
  await paso('Quien ya tiene sueldo lo actualiza con un recibo, sin duplicarlo', async () => {
    await abrir('/quincena');
    await p.getByRole('button', { name: 'Cambiar lo que cobras' }).click();
    await p.getByRole('button', { name: 'Cambiar cómo cobro siempre' }).click();
    await subir(xml({ periodo: '02', pago: '2027-01-07', total: 3000, menos: 200 }));
    await ve('¿es correcto?');
    await boton('Sí, es correcto').click();
    await p.locator('.free-amount').waitFor();
    return hasta(async () => (await ingresos()) === 'weekly 2800  false 4');
  });
  await paso('Desde el inicio, el lápiz del sueldo también lo actualiza con un recibo, y la quincena cambia aunque haya una renta mayor', async () => {
    await pool.query(`insert into income_sources (user_id, name, amount, frequency) select user_id, 'Renta del local', 30000, 'monthly' from income_sources limit 1`);
    await abrir('/dashboard');
    await p.getByLabel('Editar Sueldo').click();
    const pantalla = p.locator('app-pay-schedule-page');
    await pantalla.locator('input[type=file]').first().setInputFiles(xml({ periodo: '04', pago: '2027-02-15', total: 9000, menos: 800 }));
    await pantalla.getByRole('button', { name: 'Sí, es correcto' }).click();
    await pantalla.waitFor({ state: 'detached' });
    if (!(await hasta(async () => (await ingresos()).includes('biweekly 8200 '))) || !(await ingresos()).includes('monthly 30000')) return false;
    if (!(await p.locator('.income-card').innerText()).includes('$8,200.00/quincena')) return false;
    await abrir('/quincena');
    return hasta(async () => /Tu quincena/.test(await p.locator('app-paycheck').innerText()));
  });

  // ---------- Historial: fecha y monto de cada pago confirmado ----------
  const sueldo = p.locator('app-pay-schedule-page');
  const historial = sueldo.locator('app-pay-history');
  const dice = (donde, t) => hasta(async () => (await donde.innerText()).replace(/\s+/g, ' ').includes(t), 4000);
  const q1 = (neto, pago, mas = {}) => xml({ total: neto + 1500, pago, ...mas });
  const guardados = async () => (await pool.query(`select to_char(pay_date, 'MM-DD') || ' ' || amount::float as x from pay_records where income_source_id = $1 order by pay_date`, [id])).rows.map((r) => r.x).join();
  const cobra = async () => (await pool.query(`select concat_ws(' ', amount::float, month_end_amount::float, is_variable) as x from income_sources where id = $1`, [id])).rows[0].x;
  const abrirSueldo = async () => { await abrir('/como-te-pagan/' + id); await sueldo.locator('.current').waitFor(); };
  const confirma = async () => { await sueldo.getByRole('button', { name: 'Sí, es correcto' }).click(); await sueldo.waitFor({ state: 'detached' }); };
  const subeA = (...a) => sueldo.locator('input[type=file]').first().setInputFiles(a);
  const confirmarBorrar = () => p.locator('ion-alert button', { hasText: 'Borrar' }).click();
  await pool.query('delete from income_sources');
  const { id, user_id } = (await pool.query(`insert into income_sources (user_id, name, amount, frequency) select id, 'Sueldo', 9000, 'biweekly' from auth.users limit 1 returning id, user_id`)).rows[0];

  await paso('Cada pago confirmado se guarda: solo fecha y monto, y compara quincenas iguales entre sí', async () => {
    await abrirSueldo();
    if (!(await dice(historial, 'Aún no hay pagos guardados'))) return false;
    await subeA(q1(7500, '2026-09-15'), q1(8000, '2026-09-30'), q1(7600, '2026-10-15'));
    if (!(await dice(sueldo, 'Cobras al menos $7,500.00 el día 15 y $8,000.00 a fin de mes')) || (await guardados())) return false;
    const envio = p.waitForRequest((r) => r.method() === 'POST' && r.url().includes('pay_records'));
    await confirma();
    const claves = Object.keys(JSON.parse((await envio).postData())[0]).sort().join();
    return claves === 'amount,frequency,income_source_id,pay_date,user_id' && (await guardados()) === '09-15 7500,09-30 8000,10-15 7600' && (await cobra()) === '7500 8000 t';
  });
  await paso('El promedio es solo informativo y no pesa más la quincena con más recibos', async () => {
    await abrirSueldo();
    // (7,500 + 7,600) / 2 = 7,550 el día 15, y 8,000 a fin de mes
    const bien = (await dice(historial, 'En promedio ganas $7,775.00 por quincena')) && (await dice(historial, 'Con tus últimos 3 pagos')) && (await dice(historial, 'Solo tú los ves'));
    await foto('5-historial');
    await abrir('/quincena');
    const nota = await hasta(async () => (await p.locator('.average-note').innerText()).includes('ganas $7,775.00 en promedio'), 4000);
    await foto('6-disponible-con-promedio');
    return bien && nota && (await p.locator('.income-line').innerText()).includes('$8,000.00'); // del 1 al 14 se vive del pago de fin de mes
  });
  await paso('El mismo recibo, o el mismo pago con otra fecha, no cuenta dos veces', async () => {
    await abrirSueldo();
    await subeA(q1(7600, '2026-10-16'));
    if (!(await dice(sueldo, 'Ya tenías guardado ese pago'))) return false;
    await confirma();
    return (await guardados()) === '09-15 7500,09-30 8000,10-16 7600' && (await cobra()) === '7500 8000 t';
  });
  await paso('Un aguinaldo o un bono no mueve el cálculo ni se guarda', async () => {
    const antes = await guardados();
    await abrirSueldo();
    await subeA(q1(30000, '2026-12-15', { clave: '002' }));
    if (!(await dice(sueldo, 'No cambia lo que ya sabemos de tu sueldo'))) return false;
    await subeA(q1(30000, '2026-12-20', { tipo: 'E', periodo: '99' }));
    if (!(await dice(sueldo, 'pago extraordinario'))) return false;
    await subeA(q1(30000, '2026-12-15', { clave: '002' }), q1(7700, '2026-11-13'));
    if (!(await dice(sueldo, 'No contamos el recibo que incluye algo especial'))) return false;
    await confirma();
    return (await guardados()) === antes + ',11-13 7700' && (await cobra()) === '7500 8000 t';
  });
  const aMano = async (fecha, monto) => {
    await historial.getByRole('button', { name: 'Agregar un pago sin recibo' }).click();
    await historial.locator('input[name=date]').fill(fecha);
    await historial.locator('input[name=payment]').fill(monto);
    await historial.getByRole('button', { name: 'Revisar' }).click();
  };
  await paso('Sin recibo también se agrega un pago; solo cuentan los 3 últimos de cada quincena', async () => {
    await abrirSueldo();
    await aMano('2099-01-15', '7900');
    if (!(await dice(historial, 'hasta hoy'))) return false;
    await historial.getByRole('button', { name: 'Cancelar' }).click();
    await aMano('2026-12-15', '7900');
    if (!(await dice(sueldo, 'Cobras al menos $7,600.00 el día 15 y $8,000.00 a fin de mes'))) return false;
    await foto('7-confirmar-con-historial');
    await sueldo.getByRole('button', { name: 'Cancelar' }).click();
    if (!(await dice(sueldo, 'al menos $7,500.00 y $8,000.00')) || (await guardados()).includes('12-15')) return false;
    await aMano('2026-12-15', '7900');
    await confirma();
    return (await cobra()) === '7600 8000 t' && (await guardados()).endsWith('12-15 7900');
  });
  await paso('Borrar un pago pide confirmar y vuelve a calcular con los demás', async () => {
    await abrirSueldo();
    await historial.getByLabel('Borrar el pago del 16 de octubre de 2026').click();
    await p.locator('ion-alert button', { hasText: 'Cancelar' }).click();
    await p.locator('ion-alert').waitFor({ state: 'detached' });
    if (!(await guardados()).includes('10-16')) return false;
    await historial.getByLabel('Borrar el pago del 16 de octubre de 2026').click();
    await confirmarBorrar();
    return (await hasta(async () => (await cobra()) === '7500 8000 t')) && !(await guardados()).includes('10-16');
  });
  await paso('Con un aumento escrito a mano, los pagos anteriores dejan de contar', async () => {
    await abrirSueldo();
    await sueldo.getByRole('button', { name: 'Cada quincena' }).click();
    await sueldo.getByRole('button', { name: 'Siempre lo mismo' }).click();
    await sueldo.locator('input[name=amount]').fill('10000');
    await sueldo.getByRole('button', { name: 'Guardar' }).click();
    await sueldo.waitFor({ state: 'detached' });
    if ((await cobra()) !== '10000 f') return false;
    await abrirSueldo();
    if (!(await dice(historial, 'Ya no cuenta')) || (await historial.innerText()).includes('En promedio')) return false;
    await foto('8-aumento');
    await subeA(q1(10500, '2027-01-15'));
    const bien = await dice(sueldo, 'Cobras $10,500.00 cada quincena');
    await confirma();
    return bien && (await cobra()) === '10500 f';
  });
  await paso('Cambiar solo el nombre no descarta los pagos', async () => {
    await abrirSueldo();
    await sueldo.getByRole('button', { name: 'Cada quincena' }).click();
    await sueldo.locator('input[name=name]').fill('Nómina');
    await sueldo.getByRole('button', { name: 'Guardar' }).click();
    await sueldo.waitFor({ state: 'detached' });
    const [{ desde }] = (await pool.query('select pay_history_from > current_date as desde from income_sources where id = $1', [id])).rows;
    await abrirSueldo();
    return !desde && !/15 de enero de 2027\s+Ya no cuenta/.test(await historial.innerText());
  });
  await paso('Si no se pueden leer o guardar los pagos, avisa y no cambia el sueldo', async () => {
    const antes = [await cobra(), await guardados()].join();
    await p.route('**/rest/v1/pay_records**', (r) => r.abort());
    await abrirSueldo();
    await subeA(q1(5000, '2027-01-29'));
    if (!(await dice(sueldo, 'No pudimos cargar tus pagos anteriores')) || !(await dice(historial, 'No pudimos cargar tus pagos guardados'))) return false;
    await abrir('/quincena');
    if (!(await p.locator('.free-amount').isVisible())) return false;
    await p.unroute('**/rest/v1/pay_records**');
    await abrirSueldo();
    await subeA(q1(9500, '2027-01-29'));
    await sueldo.getByRole('button', { name: 'Sí, es correcto' }).waitFor();
    await p.route('**/rest/v1/pay_records**', (r) => r.abort());
    await sueldo.getByRole('button', { name: 'Sí, es correcto' }).click();
    const aviso = await dice(sueldo, 'No se pudo guardar');
    await p.unroute('**/rest/v1/pay_records**');
    if (!aviso || [await cobra(), await guardados()].join() !== antes) return false;
    await confirma();
    return (await cobra()) === '10500 9500 f';
  });
  await paso('Borrar todos los pagos deja el sueldo como está', async () => {
    await abrirSueldo();
    await historial.getByRole('button', { name: 'Borrar todos mis pagos' }).click();
    await confirmarBorrar();
    return (await dice(historial, 'Aún no hay pagos guardados')) && !(await guardados()) && (await cobra()) === '10500 9500 f';
  });
  await paso('Si un ingreso nuevo se guarda pero sus pagos no, reintentar no lo duplica', async () => {
    await pool.query('delete from income_sources');
    await abrir('/quincena');
    await subir(xml());
    await ve('¿es correcto?');
    await p.route('**/rest/v1/pay_records**', (r) => r.abort());
    await boton('Sí, es correcto').click();
    const aviso = await ve('No se pudo guardar');
    await p.unroute('**/rest/v1/pay_records**');
    await boton('Sí, es correcto').click();
    await p.getByText('¿Qué pagas cada mes?').waitFor();
    return aviso && (await ingresos()) === 'biweekly 7500  false 5' && (await pool.query('select 1 from pay_records')).rowCount === 1;
  });
  await paso('Borrar el ingreso borra sus pagos, y borrar la cuenta borra todo', async () => {
    const cuenta = async () => (await pool.query('select count(*)::int as n from pay_records')).rows[0].n;
    await pool.query('delete from income_sources');
    if (await cuenta()) return false;
    await pool.query(`with i as (insert into income_sources (user_id, name, amount, frequency) values ($1, 'Sueldo', 1, 'monthly') returning id)
      insert into pay_records (user_id, income_source_id, frequency, pay_date, amount) select $1, id, 'monthly', '2027-01-01', 1 from i`, [user_id]);
    if ((await cuenta()) !== 1) return false;
    await pool.query('delete from auth.users where id = $1', [user_id]);
    return !(await cuenta());
  });
  anotar('La app no lanzó errores internos', !erroresJs.length, erroresJs.join(' | '));
} finally {
  await navegador.close();
  await lab.cerrar();
}
process.exit(lab.resumen());
