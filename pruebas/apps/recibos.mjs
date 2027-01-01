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
  await entiende('Montos que cambian: usa el menor', [xml(), xml({ pago: '2027-01-29', total: 9500 }), xml({ pago: '2027-02-15', total: 9200 })], 'Cobras al menos $7,500.00 cada quincena');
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
    await pantalla.locator('input[type=file]').first().setInputFiles(xml({ periodo: '04', pago: '2027-01-15', total: 9000, menos: 800 }));
    await pantalla.getByRole('button', { name: 'Sí, es correcto' }).click();
    await pantalla.waitFor({ state: 'detached' });
    if (!(await hasta(async () => (await ingresos()).includes('biweekly 8200 '))) || !(await ingresos()).includes('monthly 30000')) return false;
    if (!(await p.locator('.income-card').innerText()).includes('$8,200.00/quincena')) return false;
    await abrir('/quincena');
    return hasta(async () => /Tu quincena/.test(await p.locator('app-paycheck').innerText()));
  });
  anotar('La app no lanzó errores internos', !erroresJs.length, erroresJs.join(' | '));
} finally {
  await navegador.close();
  await lab.cerrar();
}
process.exit(lab.resumen());
