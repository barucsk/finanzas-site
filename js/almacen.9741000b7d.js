/*
 * Almacen: dónde y cómo se guardan los datos.
 *
 * Hay una sola tienda y tres motores con la misma forma de documentos:
 *   nube     claude.use('db'), en el subárbol privado de cada persona
 *   local    localStorage, cuando la página se abre sin claude.ai, con una copia firme en IndexedDB
 *   ejemplo  el motor local sobre una memoria que se pierde al cerrar
 *
 * Encima de lo que dice el motor (fotos) va una capa con los cambios que todavía
 * no aparecen en ellas. Un cambio que falló sigue en la capa, a la vista, hasta que
 * reintentar() lo guarde o un cambio nuevo sobre lo mismo lo reemplace.
 *
 * Avance de reemplazarTodo y borrarTodo: alAvanzar(hechos, total).
 */
(function (raiz) {
  'use strict';

  const Nucleo = raiz.Nucleo || (typeof require === 'function' ? require('./nucleo.js') : null);

  const LLAVE_LOCAL = 'finanzas-personales/v1';
  const COLECCIONES = ['cuentas', 'categorias', 'presupuestos', 'recurrentes', 'metas', 'ajustes', 'movs'];
  // Campo de cada documento que es un mapa: ahí null significa "borrado".
  const MAPA = { movs: 'items', presupuestos: 'vigencias', recurrentes: 'omitidas', metas: 'aportes' };
  // Documentos cuyo id no es al azar: dos dispositivos pueden crear el mismo a la vez.
  const CON_TURNO = new Set(['movs', 'presupuestos', 'ajustes']);
  const LIMITE_MES = 240 * 1024;
  const ESPERA_LENTA = 10000;
  const ESCRITURAS_A_LA_VEZ = 3;
  const PAUSA_MASIVA = 150;
  const VIDA_SANA = 60000;
  const GRACIA_FOTO = 35000; // sin transmisión en vivo, db refresca cada 30 s más o menos
  const TURNO = 10000;
  const ESPERA_COPIA = 3000; // si IndexedDB no contesta, se abre con lo que haya en localStorage
  const RE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
  const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
    'septiembre', 'octubre', 'noviembre', 'diciembre'];

  // ---------------------------------------------------------------- errores

  const MENSAJES = {
    unavailable: 'No hay conexión con tus datos. Revisa tu internet y vuelve a intentar.',
    resource_exhausted: 'Fueron muchos cambios seguidos. Espera un momento y vuelve a intentar.',
    quota_exceeded: 'Ya no queda espacio para guardar. Descarga un respaldo y borra lo que no uses.',
    revoked: 'Esta página perdió el acceso a tus datos. Vuelve a abrirla para seguir.',
    invalid_argument: 'No se pudo guardar. Puede que no tengas permiso de guardar en esta página.',
    not_granted: 'Esta vista no tiene permiso para guardar datos.',
    capability_disabled: 'Esta vista no puede guardar datos.',
    capability_removed: 'Esta vista no puede guardar datos.',
    transform_error: 'No se pudo preparar la información para guardarla.',
    interno: 'Algo falló dentro de la página al guardar.',
    datos_invalidos: 'Falta información o hay un dato que no es válido.',
    mes_lleno: 'Ese mes ya no admite más movimientos.',
    no_existe: 'Eso ya no existe. Puede que lo hayas borrado en otro dispositivo.',
    cuenta_con_movimientos: 'Esta cuenta tiene movimientos. Puedes archivarla en lugar de borrarla.',
    sin_cuenta: 'Para guardar necesitas abrir la página con tu sesión de Claude.',
    sin_confirmar: 'Todavía no termino de leer tus datos. Espera a que estén al día y vuelve a intentar.',
    ocupado: 'Espera a que termine el cambio general de tus datos.',
    cerrada: 'La página ya se cerró.',
    lleno: 'El espacio de este navegador está lleno y el cambio no se guardó.',
    sin_almacenamiento: 'Este navegador no deja guardar datos en esta página.',
    datos_danados: 'Lo guardado en este navegador está dañado. No lo voy a tocar. Puedes restaurar un respaldo.',
  };

  // Repetir la misma llamada no cambia el resultado de estos.
  const SIN_REINTENTO = new Set(['quota_exceeded', 'revoked', 'invalid_argument', 'not_granted',
    'capability_disabled', 'capability_removed', 'transform_error', 'interno', 'no_existe',
    'lleno', 'sin_almacenamiento', 'datos_danados']);

  function fallo(codigo, mensaje) {
    const texto = mensaje || MENSAJES[codigo] || MENSAJES.unavailable;
    const e = new Error(texto);
    e.codigo = codigo;
    e.mensaje = texto;
    return e;
  }

  function aFallo(e) {
    if (e && e.codigo) return e;
    let codigo = e && e.code;
    if (!codigo && (e instanceof TypeError || e instanceof RangeError)) codigo = 'interno';
    if (typeof codigo !== 'string' || !MENSAJES[codigo]) codigo = 'unavailable';
    const nuevo = fallo(codigo);
    nuevo.cause = e;
    return nuevo;
  }

  // ---------------------------------------------------------------- objetos

  const tiene = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  function clonar(v) {
    if (Array.isArray(v)) return v.map(clonar);
    return esObjeto(v) ? fusionar({}, v) : v;
  }

  // Misma regla que db.update: los objetos se combinan, lo demás se reemplaza.
  // `destino` debe ser propio (nunca una foto, que viene congelada).
  function fusionar(destino, parche) {
    for (const k of Object.keys(parche)) {
      const v = parche[k];
      if (k === '__proto__' || v === undefined) continue;
      if (esObjeto(v) && tiene(destino, k) && esObjeto(destino[k])) fusionar(destino[k], v);
      else destino[k] = clonar(v);
    }
    return destino;
  }

  // null y ausente valen lo mismo.
  function contiene(base, parche) {
    return Object.keys(parche).every((k) => {
      const v = parche[k];
      const b = esObjeto(base) && tiene(base, k) ? base[k] : undefined;
      if (v === null || v === undefined) return b === null || b === undefined;
      if (Array.isArray(v)) return JSON.stringify(b) === JSON.stringify(v);
      if (esObjeto(v)) return esObjeto(b) && contiene(b, v);
      return b === v;
    });
  }
  const iguales = (a, b) => contiene(a, b) && contiene(b, a);

  function sinBorrados(col, datos) {
    const campo = MAPA[col];
    if (!campo || !esObjeto(datos[campo])) return datos;
    const limpio = {};
    for (const k of Object.keys(datos[campo])) {
      if (datos[campo][k] !== null) limpio[k] = datos[campo][k];
    }
    return { ...datos, [campo]: limpio };
  }

  function soloBorra(col, datos) {
    const campo = MAPA[col];
    return !!campo && Object.keys(datos).length === 1 && esObjeto(datos[campo]) &&
      Object.values(datos[campo]).every((v) => v === null);
  }

  const itemVivo = (datos, id) => !!datos && esObjeto(datos.items) && tiene(datos.items, id) && esObjeto(datos.items[id]);
  const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;

  // ---------------------------------------------------------------- escrituras

  // Escritura = { tipo: 'combinar' | 'poner' | 'borrar', datos, crear, nuevo }
  // `crear`: si el documento no existe, 'combinar' lo crea en vez de fallar.
  // `nuevo`: se sabe que no existía; ahorra el intento de update.

  function aplicar(crudo, escrituras) {
    let datos = crudo;
    let propio = false;
    for (const e of escrituras) {
      if (e.tipo === 'borrar') {
        datos = undefined;
      } else if (e.tipo === 'poner') {
        datos = clonar(e.datos);
        propio = true;
      } else if (datos !== undefined || e.crear) {
        if (datos === undefined || !propio) datos = clonar(datos || {});
        propio = true;
        fusionar(datos, e.datos);
      }
    }
    return datos;
  }

  // Junta dos escrituras seguidas al mismo documento en una equivalente; null si no se puede.
  // `a.datos` debe ser propio.
  function juntar(a, b) {
    if (b.tipo !== 'combinar') return { tipo: b.tipo, datos: clonar(b.datos), crear: true };
    if (a.tipo === 'borrar') return null;
    return { tipo: a.tipo, datos: fusionar(a.datos, b.datos), crear: a.crear || b.crear, nuevo: a.nuevo && b.nuevo };
  }

  // ---------------------------------------------------------------- del documento al modelo y de regreso

  const LECTORES = {
    movs(datos) {
      if (!esObjeto(datos.items)) return [];
      const lista = [];
      for (const id of Object.keys(datos.items)) {
        if (!itemVivo(datos, id)) continue;
        const mov = Nucleo.normalizar.mov({ ...datos.items[id], id });
        if (mov) lista.push(mov);
      }
      return lista;
    },
    cuentas: (datos, id) => Nucleo.normalizar.cuenta({ ...datos, id }),
    categorias: (datos, id) => Nucleo.normalizar.categoria({ ...datos, id }),
    presupuestos: (datos) => Nucleo.normalizar.vigencias(sinBorrados('presupuestos', datos).vigencias || {}),
    recurrentes: (datos, id) => Nucleo.normalizar.recurrente({ ...sinBorrados('recurrentes', datos), id }),
    metas: (datos, id) => Nucleo.normalizar.meta({ ...sinBorrados('metas', datos), id }),
    ajustes: (datos) => Nucleo.normalizar.ajustes(datos),
  };

  const porTexto = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const masReciente = (a, b) => porTexto(b.fecha, a.fecha) || (b.creado || 0) - (a.creado || 0) || porTexto(a.id, b.id);
  const porOrden = (a, b) => (a.orden || 0) - (b.orden || 0) || (a.creado || 0) - (b.creado || 0) || porTexto(a.id, b.id);
  const porCreado = (a, b) => (a.creado || 0) - (b.creado || 0) || porTexto(a.id, b.id);

  function ajustesPorOmision() {
    return Nucleo.normalizar.ajustes({}) || { moneda: 'MXN', ocultarMontos: false };
  }

  function estadoVacio() {
    return {
      cuentas: [], movs: [], categorias: Nucleo.combinarCategorias([]), presupuestos: Object.create(null),
      recurrentes: [], metas: [], ajustes: ajustesPorOmision(),
    };
  }

  // Un mov puede quedar en dos meses si se cortó la conexión al cambiarlo de fecha: gana el último modificado.
  function sinRepetidos(movs) {
    const unicos = new Map();
    for (const mov of movs) {
      const otro = unicos.get(mov.id);
      const gana = !otro || (mov.mod || 0) > (otro.mod || 0) ||
        ((mov.mod || 0) === (otro.mod || 0) && mov.fecha > otro.fecha);
      if (gana) unicos.set(mov.id, mov);
    }
    return [...unicos.values()];
  }

  function arbolVacio() {
    const arbol = { version: 1 };
    for (const c of COLECCIONES) arbol[c] = {};
    return arbol;
  }

  // Estado completo (de un respaldo o del ejemplo) -> documentos por colección.
  function arbolDesde(datos) {
    const arbol = arbolVacio();
    const lista = (v) => (Array.isArray(v) ? v : []);
    const limpios = (v, normalizar) => lista(v).map((x) => normalizar(x)).filter(Boolean);
    const N = Nucleo.normalizar;

    for (const c of limpios(datos.cuentas, N.cuenta)) arbol.cuentas[c.id] = clonar(c);
    for (const r of limpios(datos.recurrentes, N.recurrente)) arbol.recurrentes[r.id] = clonar(r);
    for (const m of limpios(datos.metas, N.meta)) arbol.metas[m.id] = clonar(sinBorrados('metas', m));
    for (const mov of sinRepetidos(limpios(datos.movs, N.mov))) {
      const mes = Nucleo.mesDe(mov.fecha);
      if (!arbol.movs[mes]) arbol.movs[mes] = { items: {} };
      arbol.movs[mes].items[mov.id] = clonar(mov);
    }

    const base = new Map(Nucleo.combinarCategorias([]).map((c) => [c.id, c]));
    for (const c of limpios(datos.categorias, N.categoria)) {
      if (!base.has(c.id) || !iguales(base.get(c.id), c)) arbol.categorias[c.id] = clonar(c);
    }
    const presupuestos = esObjeto(datos.presupuestos) ? datos.presupuestos : {};
    for (const cat of Object.keys(presupuestos)) {
      const vigencias = RE_ID.test(cat) && N.vigencias(presupuestos[cat]);
      if (vigencias && Object.keys(vigencias).length) arbol.presupuestos[cat] = { vigencias: clonar(vigencias) };
    }
    const ajustes = esObjeto(datos.ajustes) && N.ajustes(datos.ajustes);
    if (ajustes && !iguales(ajustes, ajustesPorOmision())) arbol.ajustes.general = clonar(ajustes);
    return arbol;
  }

  function nombreMes(mes) {
    const nombre = MESES[Number(mes.slice(5)) - 1];
    return nombre.charAt(0).toUpperCase() + nombre.slice(1) + ' de ' + mes.slice(0, 4);
  }

  // ---------------------------------------------------------------- motor de la nube

  const relojReal = {
    ahora: () => Date.now(),
    azar: () => Math.random(),
    luego(fn, ms) {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    },
  };

  const esperar = (reloj, ms) => new Promise((ok) => { reloj.luego(ok, ms); });
  const entre = (reloj, a, b) => a + Math.floor(reloj.azar() * (b - a));

  function motorNube({ db, uid, reloj }) {
    const base = 'data/users/' + uid + '/fin';
    const titular = 'tienda-' + reloj.azar().toString(36).slice(2) + reloj.ahora().toString(36);
    const escuchas = new Map(COLECCIONES.map((c) => [c, { turno: 0, baja: null, reintentos: 0 }]));
    let avisos = null;
    let cerrado = false;

    function soltar(escucha) {
      escucha.turno++;
      const baja = escucha.baja;
      escucha.baja = null;
      if (baja) baja();
    }

    function suscribir(col) {
      const escucha = escuchas.get(col);
      soltar(escucha);
      const turno = escucha.turno;
      const desde = reloj.ahora();
      const vigente = () => !cerrado && escucha.turno === turno;

      const alMorir = (e) => {
        if (!vigente()) return;
        const error = aFallo(e);
        soltar(escucha);
        if (reloj.ahora() - desde >= VIDA_SANA) escucha.reintentos = 0;
        const vuelve = error.codigo === 'unavailable' && escucha.reintentos < 1;
        avisos.sinSenal(col, vuelve ? null : error);
        if (!vuelve) return;
        escucha.reintentos++;
        const pausado = escucha.turno;
        reloj.luego(() => { if (!cerrado && escucha.turno === pausado) suscribir(col); }, entre(reloj, 1000, 3000));
      };

      try {
        const baja = db.collection(base + '/' + col).onSnapshot((foto) => {
          if (!vigente()) return;
          const docs = new Map();
          for (const d of foto.docs) if (d.exists !== false) docs.set(d.id, d.data());
          const meta = foto.metadata || {};
          avisos.foto(col, docs, { deCache: !!meta.fromCache, propia: !!meta.hasPendingWrites });
        }, alMorir);
        // Si murió mientras se suscribía, ya no es la escucha vigente.
        if (vigente()) escucha.baja = baja;
        else baja();
      } catch (e) {
        alMorir(e);
      }
    }

    // Dos dispositivos que estrenan el mismo mes a la vez se pisarían con set(): el turno los pone
    // en fila. Regresa true cuando ya es nuestro. Si aquí no hay turnos se sigue sin él, pero una
    // falla de conexión sí detiene: seguir a ciegas es justo lo que pisa los datos del otro.
    async function tomarTurno(ref) {
      if (typeof ref.acquire !== 'function') return true;
      try {
        return (await ref.acquire({ holder: titular, ttlMs: TURNO })).acquired;
      } catch (e) {
        if (['invalid_argument', 'resource_exhausted', 'capability_removed'].includes(e && e.code)) return true;
        throw e;
      }
    }

    async function existe(ref) {
      const foto = await ref.get();
      if (foto.exists) return true;
      if (foto.metadata && foto.metadata.fromCache) throw fallo('unavailable');
      return false;
    }

    async function crearConDatos(ref, col, datos, original) {
      const limpios = clonar(sinBorrados(col, datos));
      let hay = false;
      if (CON_TURNO.has(col)) {
        // El doble de un turno alcanza para que venza el de un dispositivo que se quedó a medias.
        const limite = reloj.ahora() + 2 * TURNO;
        while (!hay && reloj.ahora() < limite) {
          const pedido = reloj.ahora();
          const nuestro = await tomarTurno(ref);
          if (!nuestro) await esperar(reloj, entre(reloj, 500, 900));
          hay = await existe(ref);
          // Si contestar tardó tanto que el turno está por vencer, otro pudo tomarlo: se pide de nuevo.
          if (nuestro && !hay && reloj.ahora() - pedido < TURNO / 2) return ref.set(limpios);
        }
      }
      if (!hay && !(await existe(ref))) return ref.set(limpios);
      // Existe: o lo acaba de crear otro dispositivo, o el error era de verdad.
      try {
        return await ref.update(datos);
      } catch (e) {
        throw original && e && e.code === 'invalid_argument' ? original : e;
      }
    }

    async function enviar(col, id, { tipo, datos, crear, nuevo }) {
      const ref = db.doc(base + '/' + col + '/' + id);
      if (tipo === 'borrar') return ref.delete();
      if (tipo === 'poner') return ref.set(datos);
      if (nuevo && !soloBorra(col, datos)) return crearConDatos(ref, col, datos, null);
      try {
        return await ref.update(datos);
      } catch (e) {
        if (!e || e.code !== 'invalid_argument') throw e;
        if (crear && !soloBorra(col, datos)) return crearConDatos(ref, col, datos, e);
        if (await existe(ref)) throw e;
        if (!crear) throw fallo('no_existe');
        return undefined; // borrar algo de un documento que no existe: ya está
      }
    }

    return {
      iniciar(a) {
        avisos = a;
        COLECCIONES.forEach(suscribir);
      },
      enviar,
      reabrir(cols) {
        for (const c of cols) {
          escuchas.get(c).reintentos = 0;
          suscribir(c);
        }
      },
      refrescar() {},
      cerrar() {
        cerrado = true;
        for (const e of escuchas.values()) soltar(e);
      },
    };
  }

  // ---------------------------------------------------------------- motor local

  /*
   * El navegador pasa localStorage al disco con retraso: si muere de golpe o se acaba la pila, lo último anotado se pierde
   * (en Edge, matándolo 2.5 segundos después de guardar). IndexedDB confirma en milisegundos que ya quedó escrito, así que
   * cada cambio se deja también ahí, con un número que solo crece, y al abrir gana el más reciente.
   */
  function copiaFirme(idb) {
    let abierta = null;
    const cumplir = (pedido) => new Promise((listo, falla) => {
      pedido.onsuccess = () => listo(pedido.result);
      pedido.onerror = () => falla(pedido.error);
    });
    function abrir() {
      if (abierta) return abierta;
      const pedido = idb.open(LLAVE_LOCAL, 1);
      pedido.onupgradeneeded = () => pedido.result.createObjectStore('copia');
      abierta = cumplir(pedido).then((bd) => {
        bd.onclose = () => { abierta = null; };
        return bd;
      });
      abierta.catch(() => { abierta = null; });
      return abierta;
    }
    return {
      async leer() {
        const caja = (await abrir()).transaction('copia').objectStore('copia');
        return (await cumplir(caja.get('ultima'))) || null;
      },
      async guardar(n, texto) {
        const cambio = (await abrir()).transaction('copia', 'readwrite', { durability: 'strict' });
        const caja = cambio.objectStore('copia');
        const previa = caja.get('ultima');
        // Otra ventana pudo dejar una más nueva mientras tanto.
        previa.onsuccess = () => { if (!previa.result || previa.result.n < n) caja.put({ n, texto }, 'ultima'); };
        await new Promise((listo, falla) => {
          cambio.oncomplete = listo;
          cambio.onabort = cambio.onerror = () => falla(cambio.error);
        });
      },
    };
  }

  /*
   * Texto guardado -> { arbol, n, base }. `n` es null si lo escribió una versión anterior de la app.
   * `base` solo aparece en lo que se guardó sin haber podido leer la copia firme: es el `n` que tenían los datos al abrir.
   */
  function abrirTexto(texto) {
    const arbol = arbolVacio();
    if (!texto) return { arbol, n: 0, base: null };
    let guardado = null;
    try { guardado = JSON.parse(texto); } catch (e) { /* se reporta abajo como dañado */ }
    if (!esObjeto(guardado)) throw fallo('datos_danados');
    for (const c of COLECCIONES) {
      if (guardado[c] === undefined) continue;
      if (!esObjeto(guardado[c])) throw fallo('datos_danados');
      arbol[c] = guardado[c];
    }
    const numero = (v) => (Number.isSafeInteger(v) ? v : null);
    return { arbol, n: numero(guardado.n), base: numero(guardado.base) };
  }

  /* Qué hacer con la copia firme: { n, perdido, arbol, habia }. `perdido`: trae algo que localStorage no tenía al abrir. */
  function compararCopia(alAbrir, firme) {
    if (!firme || !Number.isSafeInteger(firme.n) || typeof firme.texto !== 'string') return null;
    let habia = { arbol: arbolVacio(), n: 0, base: null };
    try { habia = abrirTexto(alAbrir); } catch (e) { /* dañado: se trata como perdido */ }
    // Uno legible sin número no hay con qué compararlo y manda.
    const visto = habia.base === null ? habia.n : habia.base;
    if (visto === null || visto >= firme.n || firme.texto === alAbrir) return { n: firme.n, perdido: false };
    // Con `base`, otra visita ya anotó encima y no se sabe qué había antes: todo lo suyo cuenta como nuevo.
    const antes = habia.base === null ? habia.arbol : arbolVacio();
    try { return { n: firme.n, perdido: true, habia: antes, arbol: abrirTexto(firme.texto).arbol }; } catch (e) { return null; }
  }

  /* Pone sobre `firme` lo que cambió de `antes` a `ahora`, campo por campo. */
  function ponerEncima(antes, ahora, firme) {
    if (JSON.stringify(antes) === JSON.stringify(ahora)) return firme;
    if (!esObjeto(ahora) || !esObjeto(firme)) return ahora;
    const base = esObjeto(antes) ? antes : {}; // algo nuevo en los dos lados, como el mes de un primer movimiento
    const junto = {};
    for (const k of new Set([...Object.keys(firme), ...Object.keys(ahora)])) {
      const v = ponerEncima(base[k], ahora[k], firme[k]);
      if (v !== undefined) junto[k] = v;
    }
    return junto;
  }

  /* Junta los datos de la copia firme con lo anotado mientras no contestaba. */
  function mezclar(habia, actual, firme) {
    // Los movimientos se comparan por id: uno pudo cambiar de mes en cualquiera de los dos lados.
    const porId = (arbol) => {
      const movs = {};
      for (const { items } of Object.values(arbol.movs)) {
        for (const id of Object.keys(items || {})) {
          if (esObjeto(items[id]) && !(movs[id] && (movs[id].mod || 0) > (items[id].mod || 0))) movs[id] = items[id];
        }
      }
      return { ...arbol, movs, categorias: { ...arbol.categorias } };
    };
    const [a, b, f] = [habia, actual, firme].map(porId);
    // Una categoría base sin cambios no está guardada: se compara contra la de fábrica.
    for (const c of Nucleo.combinarCategorias([])) {
      if (!a.categorias[c.id] && b.categorias[c.id] && f.categorias[c.id]) a.categorias[c.id] = c;
    }
    const junto = ponerEncima(a, b, f);
    // Dos cambios buenos por separado pueden no serlo juntos, como una transferencia que acaba en la cuenta de donde sale.
    for (const [col, normalizar] of [['movs', Nucleo.normalizar.mov], ['recurrentes', Nucleo.normalizar.recurrente]]) {
      for (const id of Object.keys(junto[col])) {
        if (b[col][id] && !normalizar({ ...junto[col][id], id })) junto[col][id] = b[col][id];
      }
    }
    const movs = {};
    const cuentas = { ...junto.cuentas };
    for (const [id, m] of Object.entries(junto.movs)) {
      const mes = Nucleo.mesDe(String(m.fecha));
      if (!movs[mes]) movs[mes] = { items: {} };
      movs[mes].items[id] = m;
      // Una cuenta borrada en un lado regresa si en el otro se usó: sin ella, su dinero saldría del patrimonio.
      for (const c of [m.cuenta, m.cuentaDestino]) {
        const usada = c && !cuentas[c] && (actual.cuentas[c] || firme.cuentas[c] || habia.cuentas[c]);
        if (usada) cuentas[c] = usada;
      }
    }
    return { ...junto, movs, cuentas };
  }

  function motorLocal({ almacen, ventana, copia = null, ahora = Date.now, alAbrir }) {
    let avisos = null;
    let leido = { texto: undefined, arbol: arbolVacio(), n: 0, base: null };
    let piso = 0;             // el número más alto que se ha visto
    let leyoCopia = !copia;   // ya se sabe qué trae la copia, y si traía algo perdido ya está aquí

    function esLleno(e) {
      return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22);
    }

    function leer() {
      let texto;
      try {
        texto = almacen.getItem(LLAVE_LOCAL);
      } catch (e) {
        throw fallo('sin_almacenamiento');
      }
      if (texto === leido.texto) return leido.arbol;
      const { arbol, n, base } = abrirTexto(texto);
      leido = { texto, arbol, n, base };
      return arbol;
    }

    /* `completo`: lo que se guarda ya no depende de lo que traiga la copia. */
    function guardar(arbol, completo = false) {
      // Con la hora de base, lo nuevo gana aunque no se haya podido leer el número de la copia.
      const n = Math.max(leido.n + 1, piso + 1, ahora());
      let base = null;
      if (!leyoCopia && !completo) base = leido.base === null && leido.texto === alAbrir ? leido.n : leido.base;
      const texto = JSON.stringify(base === null ? { n, ...arbol } : { n, base, ...arbol });
      try {
        almacen.setItem(LLAVE_LOCAL, texto);
      } catch (e) {
        throw fallo(esLleno(e) ? 'lleno' : 'sin_almacenamiento');
      }
      leido = { texto, arbol, n, base };
      piso = n;
      if (copia) copia.guardar(n, texto, () => leyoCopia).catch(() => {}); // sin ella se guarda igual que siempre
    }

    function avisar(arbol) {
      for (const c of COLECCIONES) {
        avisos.foto(c, new Map(Object.keys(arbol[c]).map((id) => [id, arbol[c][id]])), { deCache: false, propia: false });
      }
    }

    function refrescar() {
      const antes = leido.texto;
      try {
        const arbol = leer();
        if (leido.texto !== antes) avisar(arbol);
      } catch (e) {
        for (const c of COLECCIONES) avisos.sinSenal(c, aFallo(e));
      }
    }

    // key null: otra pestaña vació todo el almacenamiento.
    const alAlmacen = (e) => { if (!e || e.key === LLAVE_LOCAL || e.key === null) refrescar(); };
    // Una pestaña congelada en el historial no recibe los eventos `storage` de mientras.
    const alVolver = () => refrescar();

    return {
      iniciar(a) {
        avisos = a;
        if (ventana && ventana.addEventListener) {
          ventana.addEventListener('storage', alAlmacen);
          ventana.addEventListener('pageshow', alVolver);
        }
        this.reabrir(); // aunque ya se haya leído al rescatar, la tienda todavía no lo sabe
      },
      async enviar(col, id, escritura) {
        const arbol = leer();
        const previo = tiene(arbol[col], id) ? arbol[col][id] : undefined;
        if (previo === undefined && escritura.tipo === 'combinar' && !escritura.crear) throw fallo('no_existe');
        const nuevo = aplicar(previo, [escritura]);
        const docs = { ...arbol[col] };
        if (nuevo === undefined) delete docs[id];
        else docs[id] = sinBorrados(col, nuevo);
        const siguiente = { ...arbol, [col]: docs };
        guardar(siguiente);
        avisar(siguiente);
      },
      // Todo o nada en una sola escritura: si no cabe, lo anterior queda intacto.
      reemplazar(arbol) {
        try {
          leer();
        } catch (e) {
          if (e.codigo !== 'datos_danados') throw e;
          try { almacen.setItem(LLAVE_LOCAL + '-danado', almacen.getItem(LLAVE_LOCAL)); } catch (_) { /* copia de cortesía */ }
        }
        guardar(arbol, true);
        if (COLECCIONES.every((c) => !Object.keys(arbol[c] || {}).length)) {
          try { almacen.removeItem(LLAVE_LOCAL + '-danado'); } catch (_) { /* no había */ }
        }
        avisar(arbol);
      },
      /*
       * La copia firme contestó. Si trae algo que localStorage perdió, regresa; lo anotado mientras tanto queda encima.
       * Si falla por falta de lugar, la copia no se toca y se intenta en la próxima visita.
       */
      rescatar({ arbol, habia, n, perdido }) {
        piso = Math.max(piso, n);
        let actual = null;
        try { actual = leer(); } catch (e) { if (e.codigo !== 'datos_danados') throw e; }
        // Aquí o en otra ventana ya se restauró, se borró todo o se rescató: eso manda.
        const resuelto = actual && leido.base === null && leido.texto !== alAbrir;
        if (resuelto ? leido.n <= n : perdido) {
          const junto = resuelto ? actual : actual ? mezclar(habia, actual, arbol) : arbol;
          guardar(junto, true);
          if (avisos) avisar(junto);
        }
        leyoCopia = true;
      },
      /* La copia está vacía o no se entiende: no hay nada que cuidar en ella. */
      sinCopia() { leyoCopia = true; },
      reabrir() {
        leido = { texto: undefined, arbol: arbolVacio(), n: 0, base: null };
        refrescar();
      },
      refrescar,
      cerrar() {
        if (ventana && ventana.removeEventListener) {
          ventana.removeEventListener('storage', alAlmacen);
          ventana.removeEventListener('pageshow', alVolver);
        }
      },
    };
  }

  // ---------------------------------------------------------------- tienda

  function crearTienda({ modo: modoInicial, alCambiar, alSituacion, reloj }) {
    let modo = modoInicial;
    let motor = null;
    let entregada = false;
    let cerrada = false;
    let ocupada = false;
    let mostrada = false;
    let lenta = false;

    const crudos = new Map(COLECCIONES.map((c) => [c, new Map()]));
    const fuentes = new Map(COLECCIONES.map((c) => [c, { llego: false, confirmada: false, alDia: false, propia: false, error: null }]));

    // ---- lectura: fotos + capa -> estado

    const capa = new Map();   // ruta -> [op]; el arreglo se reemplaza, nunca se modifica
    const leidos = new Map(); // ruta -> { crudo, ops, datos, valor, firma }
    let sucio = true;
    let actual = null;
    let emitido = null;

    const partirRuta = (ruta) => {
      const i = ruta.indexOf('/');
      return [ruta.slice(0, i), ruta.slice(i + 1)];
    };

    function leerDoc(col, id) {
      const ruta = col + '/' + id;
      const crudo = crudos.get(col).get(id);
      const ops = capa.get(ruta);
      const previo = leidos.get(ruta);
      if (previo && previo.crudo === crudo && previo.ops === ops) return previo;
      const datos = ops ? aplicar(crudo, ops) : crudo;
      const valor = esObjeto(datos) ? LECTORES[col](datos, id) : null;
      const nuevo = { crudo, ops, datos, valor, firma: valor ? JSON.stringify(valor) : '' };
      if ((previo ? previo.firma : '') !== nuevo.firma) sucio = true;
      if (datos === undefined) leidos.delete(ruta);
      else leidos.set(ruta, nuevo);
      return nuevo;
    }

    function recalcular() {
      for (const [col, docs] of crudos) for (const id of docs.keys()) leerDoc(col, id);
      for (const ruta of [...capa.keys(), ...leidos.keys()]) leerDoc(...partirRuta(ruta));
      if (sucio || !actual) {
        actual = armarEstado();
        sucio = false;
      }
      return actual;
    }

    function armarEstado() {
      const grupos = {};
      for (const c of COLECCIONES) grupos[c] = [];
      for (const [ruta, doc] of leidos) {
        const [col, id] = partirRuta(ruta);
        if (doc.valor) grupos[col].push([id, doc.valor]);
      }
      const valores = (c) => grupos[c].map((par) => par[1]);
      const presupuestos = Object.create(null);
      for (const [cat, vigencias] of grupos.presupuestos.sort((a, b) => porTexto(a[0], b[0]))) {
        if (Object.keys(vigencias).length) presupuestos[cat] = vigencias;
      }
      const general = grupos.ajustes.find((par) => par[0] === 'general');
      return {
        cuentas: valores('cuentas').sort(porOrden),
        movs: sinRepetidos([].concat(...valores('movs'))).sort(masReciente),
        categorias: Nucleo.combinarCategorias(valores('categorias')),
        presupuestos,
        recurrentes: valores('recurrentes').sort(porCreado),
        metas: valores('metas').sort(porCreado),
        ajustes: general ? general[1] : ajustesPorOmision(),
      };
    }

    // Una copia de caché vacía no prueba que no haya nada guardado: tomarla por buena
    // mandaría a la bienvenida a alguien que ya tiene sus cuentas.
    function mostrable() {
      if (!COLECCIONES.every((c) => fuentes.get(c).llego)) return false;
      return ['cuentas', 'movs'].every((c) => fuentes.get(c).alDia || crudos.get(c).size > 0);
    }

    // ---- avisos a la página

    let programada = false;
    let situacionPrevia = '';

    function programar() {
      if (programada) return;
      programada = true;
      Promise.resolve().then(emitir);
    }

    function llamar(fn, dato) {
      if (typeof fn !== 'function') return;
      try {
        fn(dato);
      } catch (e) {
        // Un error al dibujar no debe detener el guardado.
        if (typeof raiz.reportError === 'function') raiz.reportError(e);
        else console.error(e);
      }
    }

    function emitir() {
      programada = false;
      if (cerrada || (motor && !entregada)) return;
      if (motor) {
        const estado = recalcular();
        if (!mostrada && mostrable()) {
          mostrada = true;
          cancelarLenta();
        }
        if (mostrada && !ocupada && estado !== emitido) {
          emitido = estado;
          llamar(alCambiar, estado);
          if (cerrada) return;
        }
      }
      const s = situacion();
      const firma = JSON.stringify([s.modo, s.fase, s.pendientes, s.desactualizado, s.error && [s.error.codigo, s.error.mensaje, s.error.general]]);
      if (firma === situacionPrevia) return;
      situacionPrevia = firma;
      llamar(alSituacion, s);
    }

    function situacion() {
      const lista = [...fuentes.values()];
      let fase = lenta ? 'lenta' : 'cargando';
      if (modo === 'sin-cuenta') fase = 'sin-cuenta';
      else if (mostrada) fase = 'lista';
      else if (lista.some((f) => f.error)) fase = 'error';
      return {
        modo,
        fase,
        pendientes: activas.size + fallidas.length,
        desactualizado: fase === 'lista' && lista.some((f) => !f.alDia),
        error: errorVisible(lista),
      };
    }

    function errorVisible(lista) {
      const n = fallidas.length;
      const muerta = lista.find((f) => f.error);
      const general = errorMasivo ? errorMasivo.general : null;
      const visible = ({ codigo, mensaje }, antes = '') => ({ codigo, mensaje: antes + mensaje, general, reintentar });
      if (n) return visible(fallidas[0].error, n === 1 ? 'Hay 1 cambio sin guardar. ' : 'Hay ' + n + ' cambios sin guardar. ');
      if (errorMasivo) return visible(errorMasivo);
      return muerta ? visible(muerta.error) : null;
    }

    let cancelarLenta = () => {};
    function esperarPrimeraFoto() {
      cancelarLenta();
      lenta = false;
      cancelarLenta = reloj.luego(() => {
        lenta = true;
        programar();
      }, ESPERA_LENTA);
    }
    if (modo === 'nube') esperarPrimeraFoto();

    // ---- lo que llega del motor

    const avisos = {
      foto(col, docs, { deCache, propia }) {
        const fuente = fuentes.get(col);
        const teniaBuena = fuente.confirmada;
        fuente.llego = true;
        fuente.error = null;
        fuente.alDia = !deCache;
        // La copia de caché puede ser más vieja que lo ya confirmado; la buena llega sola después.
        if (!deCache || !teniaBuena) {
          if (!deCache) fuente.confirmada = true;
          fuente.propia = propia;
          crudos.set(col, docs);
          for (const ruta of [...capa.keys()]) {
            if (!ruta.startsWith(col + '/')) continue;
            for (const op of capa.get(ruta)) {
              if (!op.asentada) continue;
              op.vista = op.vista || (!deCache && !propia);
              if (retirable(op) || (op.vista && op.vencida)) quitarDeCapa(op);
            }
          }
        }
        programar();
      },
      // Sin `error` la escucha se está volviendo a abrir; con `error` ya no vuelve sola.
      sinSenal(col, error) {
        const fuente = fuentes.get(col);
        fuente.alDia = false;
        fuente.error = error;
        programar();
      },
    };

    // ---- capa de cambios propios

    function ponerEnCapa(op) {
      capa.set(op.ruta, [...(capa.get(op.ruta) || []), op]);
    }

    function quitarDeCapa(op) {
      const resto = (capa.get(op.ruta) || []).filter((x) => x !== op);
      if (resto.length) capa.set(op.ruta, resto);
      else capa.delete(op.ruta);
    }

    // Una foto con escrituras propias sin confirmar enseña lo que se mandó, no lo que se guardó.
    function reflejada(op) {
      if (fuentes.get(op.col).propia) return false;
      const crudo = crudos.get(op.col).get(op.id);
      if (op.tipo === 'borrar') return crudo === undefined;
      if (crudo === undefined) return soloBorra(op.col, op.datos);
      return op.tipo === 'poner' ? iguales(crudo, op.datos) : contiene(crudo, op.datos);
    }

    // Mientras siga en la capa un cambio anterior a lo mismo, quitar el nuevo dejaría a la vista el viejo.
    function retirable(op) {
      if (!reflejada(op)) return false;
      const ops = capa.get(op.ruta) || [];
      const tapa = (x) => op.tipo !== 'combinar' || x.cambio.raiz === op.cambio.raiz;
      return !ops.slice(0, Math.max(0, ops.indexOf(op))).some(tapa);
    }

    // Ya se guardó, pero la última foto no lo trae. Puede llegar todavía una foto que salió antes de
    // guardar, así que no se le cree de inmediato; pasada la gracia manda la foto, por si otro
    // dispositivo ya cambió lo mismo. La gracia cubre un refresco completo: con menos, lo guardado
    // desaparecería de la vista hasta el siguiente.
    function asentar(op) {
      op.asentada = true;
      reloj.luego(() => {
        op.vencida = true;
        if (op.vista) {
          quitarDeCapa(op);
          programar();
        }
      }, GRACIA_FOTO);
    }

    // ---- cambios: cada uno es una lista de pasos que se escriben en orden

    const activas = new Set();
    let fallidas = [];
    let errorMasivo = null;
    const filas = new Map(); // clave -> [cambio]; dos cambios a lo mismo van uno tras otro
    const colas = new Map(); // ruta -> { ops, activa }
    let enCurso = 0;
    let despachoProgramado = false;

    const paso = (col, id, tipo, datos, extra) => ({ col, id, ruta: col + '/' + id, tipo, datos, crear: true, ...extra });

    // clave: qué se cambia ('mov/x', 'metas/m1', 'metas/m1#a2'). Un cambio nuevo sobre la misma
    // clave trae el dato completo, así que un intento fallido anterior ya no se debe reenviar.
    function registrar(clave, pasos, { conPartes = false, masiva = false } = {}) {
      descartarFallidas((c) => c.clave === clave || (conPartes && c.clave.startsWith(clave + '#')));
      const cambio = { clave, raiz: clave.split('#')[0], pasos, i: 0, masiva, error: null };
      const promesa = new Promise((resolver, rechazar) => Object.assign(cambio, { resolver, rechazar }));
      cambio.promesa = promesa;
      for (const op of pasos) {
        op.cambio = cambio;
        ponerEnCapa(op);
      }
      if (errorMasivo && !masiva) sumarAlMasivo(pasos);
      iniciar(cambio);
      return promesa;
    }

    function iniciar(cambio) {
      activas.add(cambio);
      const fila = filas.get(cambio.clave) || [];
      filas.set(cambio.clave, [...fila, cambio]);
      if (!fila.length) encolar(cambio.pasos[cambio.i]);
      programar();
    }

    function sacarDeFila(cambio) {
      activas.delete(cambio);
      const resto = filas.get(cambio.clave).filter((c) => c !== cambio);
      if (resto.length) {
        filas.set(cambio.clave, resto);
        encolar(resto[0].pasos[resto[0].i]);
      } else {
        filas.delete(cambio.clave);
      }
      return resto[0];
    }

    function terminarPaso(op, error) {
      const cambio = op.cambio;
      if (error && !op.opcional) {
        fallar(cambio, error);
        return;
      }
      if (!error && op.col === 'movs' && op.tipo === 'combinar' && soloBorra(op.col, op.datos)) {
        for (const id of Object.keys(op.datos.items)) if (escritos.has(id)) escritos.get(id).delete(op.id);
      }
      if (error || retirable(op)) quitarDeCapa(op);
      else asentar(op);
      cambio.i++;
      if (cambio.i < cambio.pasos.length) {
        encolar(cambio.pasos[cambio.i]);
        return;
      }
      sacarDeFila(cambio);
      cambio.resolver();
    }

    function fallar(cambio, error) {
      const siguiente = sacarDeFila(cambio);
      const soltarPasos = () => cambio.pasos.slice(cambio.i).forEach(quitarDeCapa);
      if (siguiente) {
        // Ya hay un cambio más nuevo sobre lo mismo: el resultado que importa es el de ese.
        soltarPasos();
        siguiente.promesa.then(cambio.resolver, cambio.rechazar);
        return;
      }
      // Lo que ya no existe no se arregla reintentando, salvo que falte porque su alta también falló.
      const { ruta } = cambio.pasos[cambio.i];
      const sinAlta = fallidas.some((c) => c.pasos.some((op) => op.ruta === ruta));
      if (cambio.masiva || (error.codigo === 'no_existe' && !sinAlta)) {
        soltarPasos();
      } else {
        cambio.error = error;
        error.porReenviar = true;
        fallidas.push(cambio);
      }
      cambio.rechazar(error);
    }

    function descartarFallidas(condicion) {
      const fuera = fallidas.filter(condicion);
      if (!fuera.length) return;
      fallidas = fallidas.filter((c) => !fuera.includes(c));
      for (const c of fuera) c.pasos.slice(c.i).forEach(quitarDeCapa);
    }

    function encolar(op) {
      if (!colas.has(op.ruta)) colas.set(op.ruta, { ops: [], activa: false });
      colas.get(op.ruta).ops.push(op);
      programarDespacho();
    }

    // Se espera a que termine la tanda actual de código para que una ráfaga salga en una sola escritura.
    function programarDespacho() {
      if (despachoProgramado) return;
      despachoProgramado = true;
      Promise.resolve().then(() => {
        despachoProgramado = false;
        for (const [ruta, cola] of [...colas]) {
          if (enCurso >= ESCRITURAS_A_LA_VEZ) return;
          if (!cola.activa) procesar(ruta, cola);
        }
      });
    }

    async function procesar(ruta, cola) {
      cola.activa = true;
      enCurso++;
      const primera = cola.ops.shift();
      const ops = [primera];
      let lote = { tipo: primera.tipo, datos: clonar(primera.datos), crear: primera.crear, nuevo: primera.nuevo };
      while (cola.ops.length) {
        const junta = juntar(lote, cola.ops[0]);
        if (!junta) break;
        lote = junta;
        ops.push(cola.ops.shift());
      }
      let error = null;
      try {
        await conReintento(() => motor.enviar(primera.col, primera.id, lote));
      } catch (e) {
        error = aFallo(e);
      }
      enCurso--;
      cola.activa = false;
      if (!cola.ops.length) colas.delete(ruta);
      for (const op of ops) terminarPaso(op, error);
      programarDespacho();
      programar();
    }

    async function conReintento(fn) {
      try {
        return await fn();
      } catch (e) {
        const { codigo } = aFallo(e);
        if (SIN_REINTENTO.has(codigo)) throw e;
        await esperar(reloj, codigo === 'resource_exhausted' ? entre(reloj, 2000, 4000) : entre(reloj, 300, 900));
      }
      return fn();
    }

    // Reenvía lo que falló y reabre lo que se dejó de escuchar. Nunca rechaza: dice si todo salió bien.
    // `alAvanzar` es para el cambio general, si había uno a medias.
    function reintentar(alAvanzar) {
      if (cerrada || ocupada) return Promise.resolve(false);
      const muertas = COLECCIONES.filter((c) => fuentes.get(c).error);
      if (muertas.length) {
        for (const c of muertas) fuentes.get(c).error = null;
        if (!mostrada && modo === 'nube') esperarPrimeraFoto();
        motor.reabrir(muertas);
      }
      const lista = fallidas;
      fallidas = [];
      const intentos = lista.map((cambio) => {
        cambio.promesa = new Promise((resolver, rechazar) => Object.assign(cambio, { resolver, rechazar }));
        iniciar(cambio);
        return cambio.promesa;
      });
      if (errorMasivo) intentos.push(cambioGeneral(errorMasivo.general, errorMasivo.objetivo, alAvanzar));
      programar();
      return Promise.allSettled(intentos).then((r) => r.every((x) => x.status === 'fulfilled'));
    }

    // ---- movimientos

    // id -> meses donde esta sesión mandó una copia y no consta que ya se haya quitado.
    const escritos = new Map();

    // Meses donde hay o puede quedar una copia: los de las fotos, los que ya escribimos aunque la foto
    // no los traiga, y todos los que toque un cambio en camino, aunque sea para borrar. Si ese cambio
    // falla, la copia que parecía borrada sigue ahí.
    function mesesCon(id) {
      const meses = new Set(escritos.get(id));
      for (const [mes, datos] of crudos.get('movs')) if (itemVivo(datos, id)) meses.add(mes);
      for (const ops of capa.values()) {
        for (const op of ops) if (op.col === 'movs' && op.datos && tiene(op.datos.items, id)) meses.add(op.id);
      }
      return meses;
    }

    function guardarMovs(lista) {
      const previos = new Map(recalcular().movs.map((m) => [m.id, m]));
      const ahora = reloj.ahora();
      const nuevos = new Map();
      (Array.isArray(lista) ? lista : []).forEach((crudo, i) => {
        const conId = crudo && !crudo.id ? { ...crudo, id: Nucleo.nuevoId('m') } : crudo;
        const mov = Nucleo.normalizar.mov(conId);
        if (!mov) {
          throw fallo('datos_invalidos', lista.length > 1 ? 'El movimiento ' + (i + 1) + ' tiene un dato que no es válido.' : '');
        }
        const previo = previos.get(mov.id);
        nuevos.set(mov.id, {
          ...mov,
          creado: mov.creado || (previo && previo.creado) || ahora,
          mod: Math.max(ahora, mov.mod || 0, previo ? (previo.mod || 0) + 1 : 0),
        });
      });

      const porMes = new Map();
      for (const mov of nuevos.values()) {
        const mes = Nucleo.mesDe(mov.fecha);
        if (!porMes.has(mes)) porMes.set(mes, {});
        porMes.get(mes)[mov.id] = mov;
      }
      for (const [mes, items] of porMes) {
        const antes = leerDoc('movs', mes).datos;
        const despues = bytes(aplicar(antes, [{ tipo: 'combinar', datos: { items }, crear: true }]));
        if (despues > LIMITE_MES && !(antes && despues <= bytes(antes))) {
          throw fallo('mes_lleno', nombreMes(mes) + ' ya no admite más movimientos.');
        }
      }

      const cambios = [...nuevos.values()].map((mov) => {
        const mes = Nucleo.mesDe(mov.fecha);
        const pasos = [paso('movs', mes, 'combinar', { items: { [mov.id]: mov } })];
        for (const viejo of mesesCon(mov.id)) {
          // Si esta limpieza falla no se pierde nada: al leer gana la copia nueva, y se limpia en el siguiente cambio.
          if (viejo !== mes) pasos.push(paso('movs', viejo, 'combinar', { items: { [mov.id]: null } }, { opcional: true }));
        }
        if (!escritos.has(mov.id)) escritos.set(mov.id, new Set());
        escritos.get(mov.id).add(mes);
        return { mov, pasos };
      });
      return Promise.all(cambios.map(({ mov, pasos }) => registrar('mov/' + mov.id, pasos)))
        .then(() => [...nuevos.values()].map(clonar));
    }

    function borrarMovs(ids) {
      const movs = new Map(recalcular().movs.map((m) => [m.id, m]));
      // Los meses de todos se buscan antes de registrar el primero: cada borrado registrado alarga la búsqueda del siguiente.
      const cambios = [...new Set(ids)].map((id) => {
        const mov = movs.get(id);
        // La copia vigente se borra al final: si algo falla antes, no reaparece una versión vieja.
        const vigente = mov ? Nucleo.mesDe(mov.fecha) : '';
        return [id, [...mesesCon(id)].sort((a, b) => (a === vigente) - (b === vigente) || porTexto(a, b))];
      });
      return Promise.all(cambios.filter(([, meses]) => meses.length).map(([id, meses]) =>
        registrar('mov/' + id, meses.map((mes) => paso('movs', mes, 'combinar', { items: { [id]: null } }))))).then(() => undefined);
    }

    // ---- lo demás

    function exigir(valor, codigo = 'datos_invalidos') {
      if (!valor) throw fallo(codigo);
      return valor;
    }

    const noExistia = (col, id) => fuentes.get(col).alDia && !crudos.get(col).has(id);

    const conDatos = (crudo, prefijo) => {
      exigir(esObjeto(crudo));
      return { ...crudo, id: crudo.id || Nucleo.nuevoId(prefijo), creado: crudo.creado || reloj.ahora() };
    };

    function ponerDoc(col, limpio) {
      return registrar(col + '/' + limpio.id, [paso(col, limpio.id, 'poner', clonar(limpio))]).then(() => clonar(limpio));
    }

    // Recurrentes y metas llevan dentro un mapa que también se edita por separado (omitidas, aportes).
    // Guardar la ficha agrega lo que traiga, pero nunca quita: la ficha pudo abrirse antes de que
    // otro dispositivo agregara un aporte.
    function guardarFicha(col, limpio) {
      const campo = MAPA[col];
      const { id } = limpio;
      const visto = leerDoc(col, id).datos;
      const partes = (visto && visto[campo]) || {};
      const mapa = { ...limpio[campo] };
      for (const k of Object.keys(mapa)) if (contiene(partes, { [k]: mapa[k] })) delete mapa[k];
      // Este cambio puede reemplazar a uno que no se guardó: se lleva también lo que aquel traía, y nada
      // más. Con partes de otros cambios, un reintento tardío reviviría las que se borraron mientras.
      const previas = fichasSinGuardar(col, id);
      const traian = Object.assign({}, ...previas.map((op) => op.datos[campo]));
      // Lo que ya existía va sin sus partes: si otro dispositivo lo borró, crearlo aquí lo dejaría sin ellas.
      const crear = visto === undefined || previas.some((op) => op.crear);
      const datos = clonar({ ...limpio, [campo]: { ...traian, ...mapa } });
      const op = paso(col, id, 'combinar', datos, { crear, nuevo: crear && noExistia(col, id) });
      return registrar(col + '/' + id, [op]).then(() => clonar(limpio));
    }

    const fichasSinGuardar = (col, id) => (capa.get(col + '/' + id) || [])
      .filter((op) => !op.asentada && op.tipo === 'combinar' && op.cambio.clave === col + '/' + id);

    function borrarDoc(col, id) {
      if (leerDoc(col, id).datos === undefined && !capa.has(col + '/' + id)) return Promise.resolve();
      return registrar(col + '/' + id, [paso(col, id, 'borrar')], { conPartes: true });
    }

    function cambiarParte(col, id, campo, parte, valor) {
      // Una ficha sin guardar puede traer el valor anterior de esta parte; al reintentarla lo reviviría.
      for (const op of fichasSinGuardar(col, id)) {
        if (!tiene(op.datos[campo], parte)) continue;
        const resto = { ...op.datos[campo] };
        delete resto[parte];
        op.datos = { ...op.datos, [campo]: resto };
        capa.set(op.ruta, [...capa.get(op.ruta)]);
      }
      return registrar(col + '/' + id + '#' + parte, [paso(col, id, 'combinar', { [campo]: { [parte]: valor } }, { crear: false })]);
    }

    function guardarPresupuesto(cat, mes, centavos) {
      const vale = centavos === null || (Number.isSafeInteger(centavos) && centavos >= 0);
      exigir(RE_ID.test(cat) && RE_MES.test(mes) && vale);
      const op = paso('presupuestos', cat, 'combinar', { vigencias: { [mes]: centavos } }, { nuevo: noExistia('presupuestos', cat) });
      return registrar('presupuestos/' + cat + '#' + mes, [op]);
    }

    function guardarAjustes(parcial) {
      exigir(esObjeto(parcial));
      const limpio = exigir(Nucleo.normalizar.ajustes({ ...recalcular().ajustes, ...parcial }));
      const claves = Object.keys(parcial).filter((k) => tiene(limpio, k));
      return Promise.all(claves.map((k) => registrar('ajustes/general#' + k, [paso('ajustes', 'general', 'combinar', { [k]: limpio[k] })])))
        .then(() => ({ ...limpio }));
    }

    // ---- cambio general: restaurar un respaldo o borrar todo

    const A_MEDIAS = { restaurar: 'La restauración quedó a medias.', borrar: 'El borrado quedó a medias.' };

    function guardado(col, id) {
      const seguras = (capa.get(col + '/' + id) || []).filter((op) => op.asentada);
      return aplicar(crudos.get(col).get(id), seguras);
    }

    // Lo que se cambia mientras un cambio general está a medias entra en lo que falta por escribir:
    // si no, al reintentarlo se borraría como si fuera de antes.
    function sumarAlMasivo(pasos) {
      const { objetivo } = errorMasivo;
      // El respaldo puede traer el mismo movimiento en un mes donde aquí todavía no aparece.
      const tocados = pasos.filter((op) => op.col === 'movs').flatMap((op) => Object.keys(op.datos.items));
      for (const { items } of Object.values(objetivo.movs)) for (const id of tocados) delete items[id];
      for (const op of pasos) {
        const docs = objetivo[op.col];
        const hay = tiene(docs, op.id);
        if (!hay && op.tipo === 'combinar' && soloBorra(op.col, op.datos)) continue;
        const datos = hay || op.crear ? aplicar(docs[op.id], [op]) : leerDoc(op.col, op.id).datos;
        if (datos === undefined) {
          delete docs[op.id];
          continue;
        }
        docs[op.id] = clonar(sinBorrados(op.col, datos));
        // La cuenta que usa se queda con él, aunque estuviera por borrarse.
        for (const x of op.col === 'movs' ? Object.values(op.datos.items) : [op.datos]) {
          for (const c of [x && x.cuenta, x && x.cuentaDestino]) {
            const usada = c && !tiene(objetivo.cuentas, c) && leerDoc('cuentas', c).datos;
            if (usada) objetivo.cuentas[c] = clonar(usada);
          }
        }
      }
    }

    function planear(objetivo) {
      // Un cambio que falló pudo llegar al servidor sin que se viera: ahí no se confía en la foto.
      const incierto = (col, id) => (capa.get(col + '/' + id) || []).some((op) => !op.asentada);
      const primero = [];
      const alFinal = [];
      for (const col of COLECCIONES) {
        const meta = objetivo[col];
        const ids = new Set(crudos.get(col).keys());
        for (const ruta of capa.keys()) if (ruta.startsWith(col + '/')) ids.add(ruta.slice(col.length + 1));
        for (const id of Object.keys(meta)) {
          const hay = guardado(col, id);
          if (hay && iguales(hay, meta[id]) && !incierto(col, id)) continue;
          const sobran = {};
          if (col === 'movs' && hay && esObjeto(hay.items)) {
            for (const k of Object.keys(hay.items)) if (hay.items[k] && !tiene(meta[id].items, k)) sobran[k] = hay.items[k];
          }
          if (!Object.keys(sobran).length) {
            primero.push(['poner', col, id, meta[id]]);
            continue;
          }
          // Lo que sobra dentro del mes se conserva hasta el final, por si la restauración se corta a medias.
          const union = { items: { ...sobran, ...meta[id].items } };
          if (!iguales(hay, union) && bytes(union) <= LIMITE_MES) primero.push(['poner', col, id, union]);
          alFinal.unshift(['poner', col, id, meta[id]]);
        }
        for (const id of ids) {
          if (!tiene(meta, id) && (guardado(col, id) !== undefined || incierto(col, id))) alFinal.unshift(['borrar', col, id]);
        }
      }
      return [...primero, ...alFinal];
    }

    async function cambioGeneral(general, objetivo, alAvanzar) {
      for (const mes of Object.keys(objetivo.movs)) {
        if (bytes(objetivo.movs[mes]) > LIMITE_MES) throw fallo('mes_lleno', nombreMes(mes) + ' tiene más movimientos de los que caben.');
      }
      const avanzar = (hechos, total) => llamar(alAvanzar && ((n) => alAvanzar(n, total)), hechos);
      const anterior = errorMasivo;
      let empezo = false;
      ocupada = true;
      errorMasivo = null;
      programar();
      try {
        await Promise.allSettled([...activas].map((c) => c.promesa));
        if (motor.reemplazar) {
          avanzar(0, 1);
          motor.reemplazar(objetivo);
          avanzar(1, 1);
        } else {
          if (!COLECCIONES.every((c) => fuentes.get(c).alDia)) throw fallo('sin_confirmar');
          const plan = planear(objetivo);
          avanzar(0, plan.length);
          for (let i = 0; i < plan.length; i++) {
            if (i) await esperar(reloj, PAUSA_MASIVA);
            const [tipo, col, id, datos] = plan[i];
            empezo = true;
            await registrar('general/' + col + '/' + id, [paso(col, id, tipo, datos)], { masiva: true });
            avanzar(i + 1, plan.length);
          }
        }
        descartarFallidas(() => true);
      } catch (e) {
        const error = aFallo(e);
        if (empezo) {
          errorMasivo = Object.assign(fallo(error.codigo, A_MEDIAS[general] + ' ' + error.mensaje), { general, objetivo });
          // Repetir la llamada reemplazaría lo que se anote desde ahora; reintentar() lo conserva.
          error.porReenviar = true;
        } else {
          errorMasivo = anterior; // no alcanzó a empezar: lo que estaba a medias sigue a medias
        }
        throw error;
      } finally {
        ocupada = false;
        programar();
      }
    }

    // ---- lo público

    // La parte síncrona corre dentro de la llamada: el cambio ya se ve en estado() al regresar.
    const metodo = (fn) => async (...args) => {
      if (cerrada) throw fallo('cerrada');
      if (modo === 'sin-cuenta' || !motor) throw fallo('sin_cuenta');
      if (ocupada) throw fallo('ocupado');
      motor.refrescar();
      const promesa = fn(...args);
      programar();
      return promesa;
    };

    const N = Nucleo.normalizar;
    const publica = {
      get modo() { return modo; },
      guardarMov: metodo((mov) => guardarMovs([mov]).then((l) => l[0])),
      guardarMovs: metodo(guardarMovs),
      borrarMov: metodo((id) => borrarMovs([id])),
      borrarMovs: metodo(borrarMovs),
      guardarCuenta: metodo((c) => ponerDoc('cuentas', exigir(N.cuenta(conDatos(c, 'c'))))),
      borrarCuenta: metodo((id) => {
        const usada = recalcular().movs.some((m) => m.cuenta === id || m.cuentaDestino === id);
        exigir(!usada, 'cuenta_con_movimientos');
        // Una copia vieja no prueba que no tenga movimientos, y sin su cuenta se quedarían sueltos.
        exigir(fuentes.get('movs').alDia, 'sin_confirmar');
        return borrarDoc('cuentas', id);
      }),
      guardarCategoria: metodo((c) => ponerDoc('categorias', exigir(N.categoria(conDatos(c, 'g'))))),
      guardarPresupuesto: metodo(guardarPresupuesto),
      guardarRecurrente: metodo((r) => guardarFicha('recurrentes', exigir(N.recurrente(conDatos(r, 'r'))))),
      borrarRecurrente: metodo((id) => borrarDoc('recurrentes', id)),
      omitirOcurrencia: metodo((id, fecha, omitir = true) => {
        exigir(Nucleo.esFecha(fecha));
        exigir(leerDoc('recurrentes', id).datos, 'no_existe');
        return cambiarParte('recurrentes', id, 'omitidas', fecha, omitir ? true : null);
      }),
      guardarMeta: metodo((m) => guardarFicha('metas', exigir(N.meta(conDatos(m, 'm'))))),
      borrarMeta: metodo((id) => borrarDoc('metas', id)),
      guardarAporte: metodo((id, aporteId, aporte) => {
        exigir(RE_ID.test(aporteId));
        const meta = exigir(leerDoc('metas', id).valor, 'no_existe');
        let limpio = null;
        if (aporte !== null && aporte !== undefined) {
          const revisada = N.meta({ ...meta, aportes: { [aporteId]: aporte } });
          limpio = exigir(revisada && revisada.aportes[aporteId]);
        }
        return cambiarParte('metas', id, 'aportes', aporteId, clonar(limpio));
      }),
      guardarAjustes: metodo(guardarAjustes),
      reemplazarTodo: metodo((datos, alAvanzar) => {
        exigir(esObjeto(datos));
        return cambioGeneral('restaurar', arbolDesde(datos), alAvanzar);
      }),
      borrarTodo: metodo((alAvanzar) => cambioGeneral('borrar', arbolVacio(), alAvanzar)),
      estado() {
        if (!motor) return estadoVacio();
        const estado = recalcular();
        return mostrada || mostrable() ? estado : estadoVacio();
      },
      // Deja de escuchar y de avisar; lo que ya estaba en fila se termina de mandar.
      async cerrar() {
        if (cerrada) return;
        cerrada = true;
        cancelarLenta();
        if (motor) motor.cerrar();
        await Promise.allSettled([...activas].map((c) => c.promesa));
      },
    };

    programar();
    return {
      publica,
      montar(m) {
        motor = m;
        if (!cerrada) motor.iniciar(avisos);
      },
      sinCuenta() {
        modo = 'sin-cuenta';
        cancelarLenta();
        programar();
      },
      entregar() {
        entregada = true;
        programar();
      },
    };
  }

  // ---------------------------------------------------------------- entradas

  function almacenDelNavegador() {
    try {
      return raiz.localStorage || null;
    } catch (e) {
      return null; // origen opaco: leer la propiedad ya lanza
    }
  }

  function copiaDelNavegador() {
    try {
      return raiz.indexedDB ? copiaFirme(raiz.indexedDB) : null;
    } catch (e) {
      return null;
    }
  }

  const SIN_ALMACEN = {
    getItem() { throw new Error('sin almacenamiento'); },
    setItem() { throw new Error('sin almacenamiento'); },
  };

  // Registrar primero `entregar` hace que la página ya tenga la tienda en la mano cuando llegue alCambiar.
  function entregarA(tienda, promesa) {
    promesa.then(() => tienda.entregar());
    return promesa;
  }

  /* Una lectura que falla se repite. Si nunca se pudo, undefined: en esta visita no se sabe qué trae la copia ni se escribe en ella. */
  function leerCopia(copia, reloj, alPrimerFallo) {
    const intentar = (esperas) => copia.leer().catch(() => {
      alPrimerFallo();
      return esperas.length ? esperar(reloj, esperas[0]).then(() => intentar(esperas.slice(1))) : undefined;
    });
    return intentar([1000, 5000, 20000]);
  }

  /*
   * forzar: 'local' ignora claude; 'ejemplo' abre los datos de ejemplo.
   * reloj, ventana y copia existen para las pruebas.
   */
  function conectar(opciones = {}) {
    const { alCambiar, alSituacion, forzar } = opciones;
    const reloj = opciones.reloj || relojReal;
    if (forzar === 'ejemplo') return Promise.resolve(ejemplo({ alCambiar, alSituacion, reloj }));

    const claude = opciones.claude || raiz.claude;
    if (forzar === 'local' || !claude) {
      const tienda = crearTienda({ modo: 'local', alCambiar, alSituacion, reloj });
      const almacen = opciones.almacenLocal || almacenDelNavegador() || SIN_ALMACEN;
      const ventana = opciones.ventana || raiz;
      const copia = opciones.copia || (opciones.almacenLocal ? null : copiaDelNavegador());
      if (!copia) {
        tienda.montar(motorLocal({ almacen, ventana }));
        return entregarA(tienda, Promise.resolve(tienda.publica));
      }
      let alAbrir = null;
      try { alAbrir = almacen.getItem(LLAVE_LOCAL); } catch (e) { /* lo dice el motor al abrir */ }
      let falla;
      const primerFallo = new Promise((listo) => { falla = listo; });
      const leida = leerCopia(copia, reloj, () => falla());
      const motor = motorLocal({
        almacen, ventana, ahora: reloj.ahora, alAbrir,
        copia: { guardar: (n, texto, sePuede) => rescatada.then(() => (sePuede() ? copia.guardar(n, texto) : undefined)) },
      });
      const rescatada = leida.then((firme) => {
        const hallado = compararCopia(alAbrir, firme);
        if (hallado) motor.rescatar(hallado);
        else if (firme !== undefined) motor.sinCopia();
      }).catch(() => {}); // sin lugar para escribirla, la copia se queda como está y la app abre con lo que hay
      return entregarA(tienda, Promise.race([rescatada, primerFallo, esperar(reloj, ESPERA_COPIA)]).then(() => {
        tienda.montar(motor);
        return tienda.publica;
      }));
    }

    const tienda = crearTienda({ modo: 'nube', alCambiar, alSituacion, reloj });
    const pedir = async (nombre) => {
      try {
        return (await claude.use(nombre)) || null;
      } catch (e) {
        return null;
      }
    };
    const abrir = async () => {
      const [db, user] = await Promise.all([pedir('db'), pedir('user')]);
      let uid = null;
      try {
        uid = db && user ? await user.id() : null;
      } catch (e) { /* sin identidad no hay dónde guardar: se trata como sin cuenta */ }
      if (uid) tienda.montar(motorNube({ db, uid, reloj }));
      else tienda.sinCuenta();
      return tienda.publica;
    };
    return entregarA(tienda, abrir());
  }

  function ejemplo({ alCambiar, alSituacion, reloj } = {}, datos) {
    const origen = datos || raiz.Ejemplo.generar(Nucleo.hoyLocal());
    let texto = JSON.stringify(arbolDesde(origen));
    const memoria = { getItem: () => texto, setItem: (_, t) => { texto = t; } };
    const tienda = crearTienda({ modo: 'ejemplo', alCambiar, alSituacion, reloj: reloj || relojReal });
    tienda.montar(motorLocal({ almacen: memoria, ventana: null }));
    tienda.entregar();
    return tienda.publica;
  }

  const api = { conectar, ejemplo, LLAVE_LOCAL };
  raiz.Almacen = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
