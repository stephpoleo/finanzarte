// Publica versiones seguidas y comprueba que una app ya abierta o guardada en el teléfono se actualice sola.
// Uso: node actualizar.mjs CARPETA_DE_LA_APP
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { montar, hasta, URL_APP } from '../scripts/laboratorio.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.argv[2] || '.');
const FOTOS = path.join(process.env.CAPTURAS || path.join(process.cwd(), 'capturas'), 'actualizar');
fs.rmSync(FOTOS, { recursive: true, force: true });
fs.mkdirSync(FOTOS, { recursive: true });

// El sitio publicado es una copia, para no tocar la compilación
const SITIO = fs.mkdtempSync(path.join(os.tmpdir(), 'sitio-'));
for (const f of ['supabase', 'vercel.json']) fs.symlinkSync(path.join(APP, f), path.join(SITIO, f));
const WWW = path.join(SITIO, 'www');
// Cada versión cambia el nombre de todos sus archivos, como una compilación nueva: los anteriores dejan de existir.
function publicar(version) {
  const nueva = path.join(SITIO, 'nueva');
  fs.cpSync(path.join(APP, 'www'), nueva, { recursive: true });
  const js = fs.readdirSync(nueva).filter((f) => /-[A-Z0-9]{8}\.js$/.test(f));
  for (const f of fs.readdirSync(nueva).filter((f) => /\.(js|html)$/.test(f) && !/ngsw|worker/.test(f))) {
    let t = fs.readFileSync(path.join(nueva, f), 'utf8');
    for (const viejo of js) t = t.replaceAll(viejo, viejo.replace('.js', `${version}.js`));
    if (f.endsWith('.html')) t = t.replace('<head>', `<head><meta name="version" content="${version}">`);
    fs.writeFileSync(path.join(nueva, js.includes(f) ? f.replace('.js', `${version}.js`) : f), t);
    if (js.includes(f)) fs.rmSync(path.join(nueva, f));
  }
  const ngsw = path.relative(SITIO, path.join(APP, 'ngsw-config.json'));
  execFileSync(path.join(APP, 'node_modules/.bin/ngsw-config'), ['nueva', ngsw], { cwd: SITIO });
  fs.rmSync(WWW, { recursive: true, force: true });
  fs.renameSync(nueva, WWW);
}
publicar('v1');

const lab = await montar({ raiz: SITIO, sqlExtra: path.join(AQUI, 'finanzarte.sql') });
const { paso, anotar, clave } = lab;
const navegador = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
const errores = [];
const abrirCtx = async (opciones) => {
  const ctx = await navegador.newContext({ viewport: { width: 390, height: 800 }, locale: 'es-MX', ...opciones });
  await ctx.addInitScript(() => {
    let visible = 'visible';
    Object.defineProperty(document, 'visibilityState', { get: () => visible });
    window.irseYVolver = () => { for (visible of ['hidden', 'visible']) document.dispatchEvent(new Event('visibilitychange')); };
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errores.push(e.message.slice(0, 150)));
  return p;
};
const abrir = async (p, ruta) => { await p.goto(URL_APP + ruta); await p.waitForLoadState('networkidle'); };
const version = (p) => p.evaluate(() => document.querySelector('meta[name=version]')?.content);
const llega = (p, v, ms = 20000) => hasta(async () => (await version(p)) === v, ms);
const aviso = (p) => p.locator('.update-card');

try {
  const p = await abrirCtx();
  await paso('La app queda guardada en el teléfono', async () => {
    await abrir(p, '/auth/register');
    for (const [c, v] of [['fullName', 'Sol Prueba'], ['email', 'sol@prueba.test'], ['password', clave], ['confirmPassword', clave]])
      await p.locator(`ion-input[formcontrolname="${c}"] input`).first().fill(v);
    await p.locator('ion-button.submit-button').click();
    await hasta(() => p.evaluate(() => Object.keys(localStorage).some((k) => k.includes('auth-token'))));
    await hasta(() => p.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active), 40000);
    await abrir(p, '/settings');
    return (await p.evaluate(() => !!navigator.serviceWorker.controller)) && (await version(p)) === 'v1';
  });
  const olvidarRecarga = () => p.evaluate(() => sessionStorage.removeItem('finanzarte-actualizada'));

  await paso('Al abrirla después de publicar, se actualiza sola', async () => {
    publicar('v2');
    await p.goto(URL_APP + '/settings');
    return (await llega(p, 'v2')) && new URL(p.url()).pathname === '/settings' && !(await aviso(p).count());
  });
  await paso('Si ya estaba abierta, se actualiza sola al volver a ella', async () => {
    await olvidarRecarga();
    await p.locator('app-settings h1, app-settings h2').first().click();
    publicar('v3');
    await p.evaluate(() => window.irseYVolver());
    return llega(p, 'v3');
  });
  await paso('Con algo escrito no recarga: avisa y conserva lo escrito', async () => {
    await olvidarRecarga();
    await abrir(p, '/quincena');
    await p.getByRole('button', { name: 'Cada quincena' }).click();
    await p.locator('app-pay-schedule input[name=amount]').fill('7500');
    publicar('v4');
    await p.evaluate(() => window.irseYVolver());
    await aviso(p).waitFor({ timeout: 20000 });
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(FOTOS, 'aviso.png') });
    return (await version(p)) === 'v3' && (await p.locator('app-pay-schedule input[name=amount]').inputValue()).replace(/\D/g, '').startsWith('7500');
  });
  await paso('"Después" quita el aviso, que regresa al volver a la app', async () => {
    await aviso(p).getByRole('button', { name: 'Después' }).click();
    await aviso(p).waitFor({ state: 'detached' });
    await p.evaluate(() => window.irseYVolver());
    await aviso(p).waitFor();
    return (await version(p)) === 'v3';
  });
  await paso('"Actualizar" trae la versión nueva', async () => {
    await aviso(p).getByRole('button', { name: 'Actualizar' }).click();
    return llega(p, 'v4');
  });
  await paso('Mientras elige su recibo no recarga', async () => {
    await olvidarRecarga();
    await abrir(p, '/quincena');
    const elegir = p.waitForEvent('filechooser');
    await p.getByRole('button', { name: 'Usar mi recibo de nómina' }).click();
    await elegir;
    publicar('v5');
    await p.evaluate(() => window.irseYVolver());
    await aviso(p).waitFor({ timeout: 20000 });
    return (await version(p)) === 'v4';
  });
  await paso('Sin conexión sigue abriendo', async () => {
    await p.context().setOffline(true);
    await p.goto(URL_APP + '/settings');
    const bien = await hasta(async () => (await p.locator('app-settings').count()) > 0);
    await p.context().setOffline(false);
    return bien;
  });

  // Sin nada guardado: la primera visita, o un teléfono que borró lo guardado
  const sesion = await p.context().storageState();
  await paso('Una versión vieja que pide una pantalla que ya no existe se recupera sola', async () => {
    const q = await abrirCtx({ serviceWorkers: 'block', storageState: sesion });
    let seguir;
    const publicada = new Promise((ok) => (seguir = ok));
    // Deja pendientes los archivos de las demás pantallas hasta que se publica otra versión
    await abrir(q, '/settings');
    const cargados = await q.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.js')).length);
    const vistos = new Set();
    await q.route(/chunk-.*v5\.js$/, async (r) => { vistos.add(r.request().url()); if (vistos.size > cargados - 12) await publicada; await r.continue(); });
    await q.goto(URL_APP + '/settings');
    await q.locator('app-settings').waitFor();
    await q.waitForTimeout(500);
    publicar('v6');
    seguir();
    await q.waitForTimeout(500);
    const antes = await version(q);
    await q.evaluate(() => { history.pushState(null, '', '/savings/add'); dispatchEvent(new PopStateEvent('popstate', { state: null })); });
    const bien = antes === 'v5' && (await llega(q, 'v6')) && new URL(q.url()).pathname === '/savings/add' && (await hasta(async () => (await q.locator('app-goal-form').count()) > 0));
    if (!bien) console.log('   Quedó en', antes, await version(q), q.url(), vistos.size, cargados);
    return bien;
  });
  const internos = errores.filter((e) => !/dynamically imported module|module script/.test(e));
  anotar('La app no lanzó errores internos', !internos.length, internos.join(' | '));
} finally {
  await navegador.close();
  await lab.cerrar();
  fs.rmSync(SITIO, { recursive: true, force: true });
}
process.exit(lab.resumen());
