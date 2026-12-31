/*
 * Guarda la app completa en el equipo para que abra sin internet.
 *
 * Cada versión tiene su propia caja (cache) y solo entra en uso si se guardó entera y sin alteraciones;
 * si algo falla, sigue la versión anterior. Los datos de la persona no pasan por aquí.
 *
 * herramientas/construir.js llena VERSION y ARCHIVOS.
 */
'use strict';

const VERSION = '2e8fb2e12ed6';
const ARCHIVOS = [
 {
  "ruta": "fuentes/inter-latin.7607354f1c.woff2",
  "huella": "7607354f1c7c3affaa83d5efbc70b35528d5f4a9d2976f5537c21a5ffc9caa90",
  "texto": false,
  "esencial": false
 },
 {
  "ruta": "fuentes/libre-caslon-text-400.29310efc10.woff2",
  "huella": "29310efc1007f608549e29ff78fa5ce8dffe0c1aa82c21b082d1de9dfc7334f0",
  "texto": false,
  "esencial": false
 },
 {
  "ruta": "css/app.7e382e03d1.css",
  "huella": "7e382e03d13fbf20b2d294e269997c724829ae55af18c11d2259ac9dae721061",
  "texto": true,
  "esencial": true
 },
 {
  "ruta": "js/nucleo.ecde83884f.js",
  "huella": "ecde83884f9470764485da05a6da76fb91056f114aab4a3a29e6d24befd8f776",
  "texto": true,
  "esencial": true
 },
 {
  "ruta": "js/ejemplo.bbf99ffa65.js",
  "huella": "bbf99ffa65fb9a535560edf4e7c1c56abdef55d83a9f39a0945623847f103b9d",
  "texto": true,
  "esencial": true
 },
 {
  "ruta": "js/almacen.9741000b7d.js",
  "huella": "9741000b7dad9e876539b3c0bd6499dd6d602627c018be800a53a9e7ac3ec59f",
  "texto": true,
  "esencial": true
 },
 {
  "ruta": "js/graficas.064a46bc7a.js",
  "huella": "064a46bc7aae2637af1318587dded81ef0cc65368c81f6b5a100de267e11ef44",
  "texto": true,
  "esencial": true
 },
 {
  "ruta": "js/instalacion.4443cb5fe2.js",
  "huella": "4443cb5fe22305f2f3fc5502bae7bbf46dc3a95e0f5f0fc8df98aa03a716f5e3",
  "texto": true,
  "esencial": true
 },
 {
  "ruta": "js/app.48a2f99377.js",
  "huella": "48a2f99377e5c05a326d47704db4e4b5ce4f3f38a78508260c10def4f734231a",
  "texto": true,
  "esencial": true
 },
 {
  "ruta": "iconos/icono.ad0f25a30b.svg",
  "huella": "ad0f25a30bec7b21ea5c5d79376c585b0d53e80a870331d69282fba3f6dbd196",
  "texto": true,
  "esencial": false
 },
 {
  "ruta": "iconos/icono-192.f0b9b9c240.png",
  "huella": "f0b9b9c2408b885cc19b4395d2a31934d606a42362e71200f9660d90a2adcbae",
  "texto": false,
  "esencial": false
 },
 {
  "ruta": "iconos/icono-512.2a54f3205f.png",
  "huella": "2a54f3205fa8083513fc665d72c933d29eace6c2d646d1ee952c7d78d61c9f0f",
  "texto": false,
  "esencial": false
 },
 {
  "ruta": "iconos/icono-lleno-512.ab8dd3c047.png",
  "huella": "ab8dd3c04714f5ab7798b7f2efc781aab0a15ce79510a81cf20d4cc928804d0d",
  "texto": false,
  "esencial": false
 },
 {
  "ruta": "iconos/icono-apple-180.35a215953d.png",
  "huella": "35a215953d5c596501e20f77b469c4f5cd1c66c2721e124b7f407fcffdb4db67",
  "texto": false,
  "esencial": false
 },
 {
  "ruta": "manifest.json",
  "huella": "0a6c132c3e4e545d2f501b1f74d119aab04e8ecf86dae188b61116d30c52b227",
  "texto": true,
  "esencial": false
 }
]; // [{ ruta, huella, texto, esencial }]

// El dominio puede tener otras apps, u otra copia de esta en otra carpeta: solo se tocan las cajas propias.
const PREFIJO = `finanzas-personales:${new URL(self.registration.scope).pathname}:`;
const CAJA = PREFIJO + VERSION;
const INICIO = new URL('./', self.registration.scope).href;
const PAGINA = [INICIO, new URL('index.html', INICIO).href];
const POR_URL = new Map(ARCHIVOS.map((a) => [new URL(a.ruta, INICIO).href, a]));

const hex = (datos) => Array.from(new Uint8Array(datos), (b) => b.toString(16).padStart(2, '0')).join('');

/* En los de texto no cuentan los finales de línea: algunos programas de FTP los cambian al subir. */
async function huellaDe(datos, texto) {
  const limpio = texto ? new Uint8Array(datos).filter((b) => b !== 13) : datos;
  return hex(await crypto.subtle.digest('SHA-256', limpio));
}

/* `reload` se salta la caché del navegador; el parámetro, la del hosting. */
async function traer(url) {
  const pedido = new URL(url);
  pedido.searchParams.set('v', VERSION);
  const r = await fetch(pedido, { cache: 'reload', credentials: 'same-origin' });
  if (!r.ok) throw new Error(`${r.status} en ${url}`);
  return { datos: await r.arrayBuffer(), tipo: r.headers.get('content-type') || 'application/octet-stream' };
}

// Respuesta nueva: una que llegó por redirección no sirve para abrir la página.
const respuesta = ({ datos, tipo }) => new Response(datos, { headers: { 'content-type': tipo } });

async function guardarArchivo(caja, url) {
  const archivo = POR_URL.get(url);
  const bajado = await traer(url);
  if (await huellaDe(bajado.datos, archivo.texto) !== archivo.huella) throw new Error(`${archivo.ruta} no llegó como se publicó`);
  await caja.put(url, respuesta(bajado));
}

async function guardarPagina(caja) {
  const bajado = await traer(INICIO);
  // El final se revisa porque una subida interrumpida deja la página cortada.
  const html = new TextDecoder().decode(bajado.datos);
  if (!html.includes(`content="${VERSION}"`) || !html.includes('</html>')) throw new Error('la página es de otra versión o está incompleta');
  await caja.put(INICIO, respuesta(bajado));
}

async function instalar() {
  // Safari vuelve a instalar la misma versión cuando el hosting renueva su certificado. Su caja es la que está en uso:
  // se completa si algo falta, y nunca se borra.
  const yaEstaba = await caches.has(CAJA);
  const caja = await caches.open(CAJA);
  const poner = async (url) => { if (!await caja.match(url)) await (url === INICIO ? guardarPagina(caja) : guardarArchivo(caja, url)); };
  const urls = Array.from(POR_URL.keys());
  const esencial = (url) => POR_URL.get(url).esencial;
  try {
    await Promise.all([INICIO, ...urls.filter(esencial)].map(poner));
  } catch (error) {
    if (!yaEstaba) await caches.delete(CAJA);
    throw error;
  }
  // Sin letras o iconos la app funciona igual; si alguno falta, se guarda la próxima vez que se pida.
  await Promise.allSettled(urls.filter((url) => !esencial(url)).map(poner));
}

async function limpiar() {
  const cajas = await caches.keys();
  await Promise.all(cajas.filter((c) => c.startsWith(PREFIJO) && c !== CAJA).map((c) => caches.delete(c)));
}

async function responder(url, pedido) {
  const caja = await caches.open(CAJA);
  const guardado = await caja.match(url);
  if (guardado) return guardado;
  // Falta porque no bajó al instalar o porque el navegador lo borró para hacer espacio: se repone.
  try {
    await (url === INICIO ? guardarPagina(caja) : guardarArchivo(caja, url));
    return await caja.match(url);
  } catch (_) {
    return fetch(pedido); // el hosting ya tiene otra versión, o no hay red
  }
}

self.addEventListener('install', (e) => e.waitUntil(instalar()));
self.addEventListener('activate', (e) => e.waitUntil(limpiar()));
self.addEventListener('message', (e) => {
  if (e.data === 'usar-version-nueva') self.skipWaiting();
  if (e.data === 'version') e.ports[0].postMessage(VERSION);
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  url.search = '';
  url.hash = '';
  if (e.request.mode === 'navigate') {
    if (PAGINA.includes(url.href)) e.respondWith(responder(INICIO, e.request));
  } else if (POR_URL.has(url.href)) e.respondWith(responder(url.href, e.request));
});
