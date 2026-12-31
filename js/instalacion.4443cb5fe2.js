/*
 * Instalar la app y usarla sin internet. Solo trabaja en la versión para hosting, que es la que trae
 * manifiesto; dentro de claude.ai o abierta como archivo no hace nada.
 */
(function (raiz) {
  'use strict';

  const doc = raiz.document;
  const nav = raiz.navigator || {};
  const alojada = !!(doc && doc.querySelector('link[rel="manifest"]') && !raiz.claude);
  const HORA = 3600000;

  const metaVersion = alojada && doc.querySelector('meta[name="version"]');
  // Una pestaña común también dice 'fullscreen' cuando el navegador está en pantalla completa; por eso no cuenta.
  const enVentanaPropia = () => nav.standalone === true || ['standalone', 'minimal-ui', 'window-controls-overlay'].some((m) => raiz.matchMedia(`(display-mode: ${m})`).matches);
  // El iPad se presenta como Mac; lo delata la pantalla táctil.
  const ua = nav.userAgent || '';
  const esIOS = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(nav.platform || '') && nav.maxTouchPoints > 1);
  // Si la raíz del dominio tiene otra app, su trabajador también controla esta página mientras llega el propio.
  const controlada = () => {
    const c = alojada && nav.serviceWorker && nav.serviceWorker.controller;
    return !!c && c.scriptURL === new URL('sw.js', doc.baseURI).href;
  };

  let estado = Object.freeze({
    alojada,
    version: metaVersion ? metaVersion.content : '',
    sinInternet: controlada() ? 'lista' : 'guardando', // o 'fallo' o 'sin-soporte'
    recienLista: false,       // quedó lista en esta visita
    nueva: false,             // hay otra versión lista para usarse
    instalada: alojada && enVentanaPropia(),
    sePuedeInstalar: false,   // el navegador presta su propio diálogo
    ios: esIOS,               // iPhone o iPad, con cualquier navegador
    safariMac: !esIOS && /Mac/.test(nav.platform || '') && /Safari/.test(ua) && !/Chrom|Edg|OPR|Firefox/.test(ua),
    protegido: null,          // true: el navegador no borra los datos por falta de espacio
  });
  const oyentes = [];
  function cambiar(parcial) {
    if (Object.keys(parcial).every((k) => estado[k] === parcial[k])) return;
    estado = Object.freeze(Object.assign({}, estado, parcial));
    oyentes.forEach((f) => f(estado));
  }

  // ---------------------------------------------------------------- sin internet y versiones

  let registro = null;
  let ultimaBusqueda = 0;
  let recargando = false;
  let antesDeRecargar = () => {};

  function recargar() {
    if (recargando) return;
    recargando = true;
    antesDeRecargar();
    raiz.location.reload();
  }

  /* Que haya un trabajador en espera no basta: Safari reinstala la misma versión cuando el hosting renueva su certificado. */
  const versionDe = (trabajador) => new Promise((listo) => {
    const canal = new MessageChannel();
    canal.port1.onmessage = (e) => listo(e.data);
    setTimeout(() => listo(''), 3000);
    trabajador.postMessage('version', [canal.port2]);
  });
  async function anunciar(trabajador) {
    if (trabajador && await versionDe(trabajador) !== estado.version) cambiar({ nueva: true });
  }

  function vigilar(trabajador) {
    if (!trabajador) return;
    const primera = !registro.active;
    trabajador.addEventListener('statechange', () => {
      if (trabajador.state === 'installed' && registro.active) anunciar(trabajador);
      else if (trabajador.state === 'activated') cambiar({ sinInternet: 'lista', recienLista: primera });
      else if (trabajador.state === 'redundant' && !registro.active) cambiar({ sinInternet: 'fallo' });
    });
  }

  async function registrar() {
    if (estado.sinInternet === 'fallo') cambiar({ sinInternet: 'guardando' });
    try {
      const r = await nav.serviceWorker.register('sw.js', { updateViaCache: 'none' });
      if (r !== registro) {
        registro = r;
        r.addEventListener('updatefound', () => vigilar(r.installing));
      }
      vigilar(r.installing);
      ultimaBusqueda = Date.now();
      if (r.active) cambiar({ sinInternet: 'lista' });
      if (r.active) anunciar(r.waiting);
    } catch (_) {
      cambiar({ sinInternet: 'fallo' });
    }
  }

  /* 'nueva' | 'incompleta' | 'al-dia' | 'sin-conexion' */
  async function buscar() {
    if (!registro) return 'sin-conexion';
    ultimaBusqueda = Date.now();
    try { await registro.update(); } catch (_) { return 'sin-conexion'; }
    const bajando = registro.installing;
    if (bajando) await new Promise((listo) => { bajando.addEventListener('statechange', listo, { once: true }); });
    if (bajando && bajando.state === 'redundant') return 'incompleta';
    await anunciar(registro.waiting);
    return estado.nueva ? 'nueva' : 'al-dia';
  }

  /* `antes` corre justo antes de recargar, que puede tardar si la versión anterior está bajando algo. */
  function actualizar(antes) {
    antesDeRecargar = antes;
    const listo = registro && registro.waiting;
    if (!listo) { recargar(); return; } // otra ventana ya la puso en uso
    listo.addEventListener('statechange', () => { if (listo.state === 'activated') recargar(); });
    listo.postMessage('usar-version-nueva');
  }

  // ---------------------------------------------------------------- instalar y proteger

  let dialogo = null;

  /* 'aceptada' | 'rechazada' | 'no-disponible' */
  async function instalar() {
    if (!dialogo) return 'no-disponible';
    const d = dialogo;
    dialogo = null; // solo sirve una vez; si la persona dice que no, el navegador puede mandar otro
    cambiar({ sePuedeInstalar: false });
    d.prompt();
    const { outcome } = await d.userChoice;
    return outcome === 'accepted' ? 'aceptada' : 'rechazada';
  }

  /* Que el navegador no borre los datos ni la app cuando al equipo le falte espacio. */
  async function proteger() {
    const a = nav.storage;
    if (!alojada || !a || !a.persist) return;
    try { cambiar({ protegido: await a.persisted() || await a.persist() }); } catch (_) { /* se queda sin saberse */ }
  }

  // ---------------------------------------------------------------- arranque

  if (alojada) {
    raiz.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); dialogo = e; cambiar({ sePuedeInstalar: true }); });
    raiz.addEventListener('appinstalled', () => { dialogo = null; cambiar({ sePuedeInstalar: false, instalada: true }); proteger(); });

    if (nav.serviceWorker) {
      // Otra ventana puso en uso la versión nueva; esta sigue con la anterior hasta recargarse.
      const habia = controlada();
      nav.serviceWorker.addEventListener('controllerchange', () => { if (habia && !recargando) anunciar(nav.serviceWorker.controller); });
      const alEntrar = () => {
        if (estado.sinInternet === 'fallo') registrar();
        else if (registro && Date.now() - ultimaBusqueda > HORA) buscar();
      };
      doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') alEntrar(); });
      raiz.addEventListener('pageshow', alEntrar); // en iPhone no siempre llega visibilitychange
      raiz.addEventListener('online', alEntrar);
      // Después de cargar, para no quitarle red a la primera visita.
      if (doc.readyState === 'complete') registrar(); else raiz.addEventListener('load', registrar);
    } else {
      cambiar({ sinInternet: 'sin-soporte' });
    }

    // Chrome, Edge y Safari deciden solos, según el uso o si está instalada; se vuelve a pedir en cada visita. Firefox pregunta: ahí espera a que se guarde algo.
    if (estado.instalada || !/Firefox/.test(ua)) proteger();
  }

  raiz.Instalacion = {
    estado: () => estado,
    alCambiar(f) { oyentes.push(f); },
    registrar, buscar, actualizar, instalar, proteger,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
