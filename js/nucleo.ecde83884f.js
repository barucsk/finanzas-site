/* Lógica pura de la app: dinero en centavos enteros, fechas como texto AAAA-MM-DD.
   No toca el DOM ni guarda nada, y solo lee el reloj en hoyLocal(). El contrato está en ESPEC.md. */
(function (raiz) {
  'use strict';

  const MAX_MONTO = 99999999999;
  const MAX_CONCEPTO = 120;
  const MAX_NOMBRE = 60;
  const MAX_MARCA_TIEMPO = 8640000000000000;
  const MS_POR_DIA = 86400000;
  // Fuera de este rango una fecha es un error de captura, y sumar 60 meses nunca llega a cinco cifras.
  const ANIO_MIN = 1900;
  const ANIO_MAX = 2999;

  const RE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
  const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
  const RE_MES = /^\d{4}-\d{2}$/;

  const TIPOS_CUENTA = ['efectivo', 'debito', 'ahorro', 'inversion', 'credito', 'prestamo'];
  const TIPOS_MOV = ['gasto', 'ingreso', 'transferencia', 'ajuste'];
  const MESES_POR_FRECUENCIA = { mensual: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 };
  const DIAS_POR_FRECUENCIA = { semanal: 7, catorcenal: 14 };
  const FRECUENCIAS = ['semanal', 'catorcenal', 'quincenal', 'mensual', 'bimestral', 'trimestral', 'semestral', 'anual'];

  const tiene = (obj, llave) => Object.prototype.hasOwnProperty.call(obj, llave);
  const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  // ---------------------------------------------------------------- Fechas

  const dos = (n) => String(n).padStart(2, '0');
  const armarFecha = (a, m, d) => String(a).padStart(4, '0') + '-' + dos(m) + '-' + dos(d);
  const esBisiesto = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
  const diasEnMes = (a, m) => (m === 2 ? (esBisiesto(a) ? 29 : 28) : m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31);

  function hoyLocal(d = new Date()) {
    return armarFecha(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function partes(f) {
    return { a: Number(f.slice(0, 4)), m: Number(f.slice(5, 7)), d: Number(f.slice(8, 10)) };
  }

  function fechaValida(a, m, d) {
    return a >= ANIO_MIN && a <= ANIO_MAX && m >= 1 && m <= 12 && d >= 1 && d <= diasEnMes(a, m);
  }

  function esFecha(s) {
    if (typeof s !== 'string' || !RE_FECHA.test(s)) return false;
    const { a, m, d } = partes(s);
    return fechaValida(a, m, d);
  }

  function esMes(s) {
    return typeof s === 'string' && RE_MES.test(s) && esFecha(s + '-01');
  }

  function aDias(f) {
    const { a, m, d } = partes(f);
    return Date.UTC(a, m - 1, d) / MS_POR_DIA;
  }

  function deDias(n) {
    const d = new Date(n * MS_POR_DIA);
    return armarFecha(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  const sumarDias = (f, n) => deDias(aDias(f) + n);
  const diasEntre = (a, b) => aDias(b) - aDias(a);
  const mesDe = (f) => f.slice(0, 7);

  // Meses contados desde el año cero: restar dos da la distancia en meses.
  const indiceMes = (f) => Number(f.slice(0, 4)) * 12 + Number(f.slice(5, 7)) - 1;
  const mesDeIndice = (i) => String(Math.floor(i / 12)).padStart(4, '0') + '-' + dos((i % 12) + 1);

  const sumarMesesMes = (mes, n) => mesDeIndice(indiceMes(mes) + n);

  function diasDelMes(mes) {
    return diasEnMes(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)));
  }

  function diaEnMes(mes, dia) {
    return mes + '-' + dos(Math.min(dia, diasDelMes(mes)));
  }

  const sumarMeses = (f, n) => diaEnMes(sumarMesesMes(mesDe(f), n), Number(f.slice(8, 10)));
  const primerDia = (mes) => mes + '-01';
  const ultimoDia = (mes) => mes + '-' + dos(diasDelMes(mes));

  // 0 = domingo. El 1 de enero de 1970 fue jueves.
  const diaDeSemana = (f) => (((aDias(f) + 4) % 7) + 7) % 7;

  // ---------------------------------------------------------------- Texto

  const sinAcentos = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const memoClave = new Map();

  // Texto comparable: sin acentos, mayúsculas ni signos. Con memoria porque la captura
  // compara contra todo el historial en cada tecla.
  function clave(s) {
    let k = memoClave.get(s);
    if (k === undefined) {
      k = sinAcentos(s).replace(/[^a-z0-9]+/g, ' ').trim();
      if (memoClave.size > 20000) memoClave.clear();
      if (typeof s === 'string' && s.length <= 200) memoClave.set(s, k);
    }
    return k;
  }

  // Fuera caracteres de control, medios emojis y marcas que voltean la dirección del texto.
  function textoLimpio(v, max) {
    if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
    if (typeof v !== 'string') return '';
    const s = v.slice(0, max * 8).normalize('NFC')
      .replace(/[\p{Cc}\p{Cs}\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, ' ')
      .replace(/\s+/g, ' ').trim();
    if (s.length <= max) return s;
    let corto = '';
    for (const c of s) {
      if (corto.length + c.length > max) break;
      corto += c;
    }
    return corto.trim();
  }

  // ---------------------------------------------------------------- Dinero

  const RE_MILES = /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d*)?$/;
  const RE_MILES_ESPACIO = /^[1-9]\d{0,2}(?: \d{3})+(?:\.\d*)?$/;
  const RE_PLANO = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
  const RE_COMA_DECIMAL = /^\d+,\d{1,2}$/;
  // "1.500" puede ser mil quinientos o uno y medio: mejor no adivinar.
  const RE_PUNTO_AMBIGUO = /^[1-9]\d{0,2}\.\d{3}$/;

  function terminoACentavos(termino) {
    let t = termino.trim().toLowerCase()
      .replace(/^mxn\s*/, '').replace(/^\$\s*/, '')
      .replace(/\s*(?:mxn|pesos?|m\.?n\.?)$/, '').trim();
    if (RE_PUNTO_AMBIGUO.test(t)) return null;
    if (RE_COMA_DECIMAL.test(t)) t = t.replace(',', '.');
    else if (RE_MILES.test(t) || RE_MILES_ESPACIO.test(t)) t = t.replace(/[, ]/g, '');
    else if (!RE_PLANO.test(t)) return null;
    const [enteros, decimales = ''] = t.split('.');
    const pesos = enteros.replace(/^0+(?=\d)/, '');
    if (pesos.length > 12) return null;
    // Se redondea sobre los dígitos y no sobre el flotante: 1.005 * 100 da 100.49999.
    const dec = decimales.padEnd(3, '0');
    return Number(pesos || '0') * 100 + Number(dec.slice(0, 2)) + (dec[2] >= '5' ? 1 : 0);
  }

  // Cantidad sin signo en centavos; el cero sí pasa. null si no es una cantidad.
  function leerCantidad(texto) {
    if (typeof texto === 'number') texto = Number.isFinite(texto) ? String(texto) : '';
    if (typeof texto !== 'string' || texto.length > 200) return null;
    const s = texto.replace(/[\u00a0\u2007\u2009\u202f]/g, ' ').trim().replace(/^\+\s*/, '');
    if (!s) return null;
    let total = 0;
    for (const termino of s.split('+')) {
      const c = terminoACentavos(termino);
      if (c === null) return null;
      total += c;
    }
    return total <= MAX_MONTO ? total : null;
  }

  function parseMonto(texto) {
    return leerCantidad(texto) || null;
  }

  // Para estados de cuenta: "-1,234.50", "1,234.50-", "(1,234.50)", "$-50".
  function leerConSigno(texto) {
    if (typeof texto === 'number') texto = String(texto);
    if (typeof texto !== 'string') return null;
    let s = texto.replace(/[\u2212\u2013]/g, '-').trim();
    let negativo = false;
    const parentesis = /^\((.*)\)$/.exec(s);
    if (parentesis) { negativo = true; s = parentesis[1].trim(); }
    const menos = /^(\$?)\s*-\s*(.*)$/.exec(s) || /^()(.*?)\s*-$/.exec(s);
    if (menos) {
      if (negativo) return null;
      negativo = true;
      s = menos[1] + menos[2];
    }
    const c = leerCantidad(s);
    if (c === null) return null;
    return negativo && c !== 0 ? -c : c;
  }

  const SIMBOLOS = new Map([['MXN', '$'], ['USD', 'US$'], ['EUR', '€']]);

  function formatear(centavos, opciones) {
    const { moneda = 'MXN', decimales = true, signo = false } = opciones || {};
    if (typeof centavos !== 'number' || !Number.isFinite(centavos)) return '';
    const abs = Math.round(Math.abs(centavos));
    const pesos = decimales ? Math.floor(abs / 100) : Math.round(abs / 100);
    const esCero = decimales ? abs === 0 : pesos === 0;
    const simbolo = SIMBOLOS.get(moneda) || moneda + ' ';
    const miles = String(pesos).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const antes = esCero ? '' : centavos < 0 ? '-' : signo ? '+' : '';
    return antes + simbolo + miles + (decimales ? '.' + dos(abs % 100) : '');
  }

  // ---------------------------------------------------------------- Ids

  const ALFABETO_ID = '0123456789abcdefghijklmnopqrstuv';
  const esId = (v) => typeof v === 'string' && RE_ID.test(v);

  function nuevoId(prefijo = '') {
    const p = String(prefijo).replace(/[^A-Za-z0-9_-]/g, '').replace(/^[_-]+/, '').slice(0, 40);
    const bytes = new Uint8Array(16);
    if (raiz.crypto && raiz.crypto.getRandomValues) raiz.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    let azar = '';
    for (const b of bytes) azar += ALFABETO_ID[b & 31];
    return p + azar;
  }

  function huella(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
  }

  function idOcurrencia(recId, fecha) {
    // Un recId muy largo haría un id de más de 80: se acorta igual en todos los dispositivos.
    const base = recId.length <= 69 ? recId : recId.slice(0, 60) + '_' + huella(recId);
    return 'r-' + base + '-' + fecha.replace(/-/g, '');
  }

  // ---------------------------------------------------------------- Categorías

  // icono: el símbolo #i-<icono> de index.html.
  const crearBase = (tipo, prefijo, datos) => datos.map(([id, nombre, icono], i) => Object.freeze({
    id: prefijo + id, nombre, tipo, icono, archivada: false, orden: (i + 1) * 10
  }));

  const CATEGORIAS_BASE = Object.freeze([
    ...crearBase('gasto', 'g-', [
      ['super', 'Súper', 'canasta'], ['comida', 'Comida fuera', 'cubiertos'], ['casa', 'Casa y renta', 'casa'],
      ['servicios', 'Servicios', 'rayo'], ['transporte', 'Transporte', 'autobus'], ['auto', 'Auto y gasolina', 'auto'],
      ['salud', 'Salud', 'salud'], ['compras', 'Compras', 'bolsa'], ['entretenimiento', 'Entretenimiento', 'boleto'],
      ['suscripciones', 'Suscripciones', 'suscripcion'], ['educacion', 'Educación', 'libro'], ['familia', 'Familia', 'familia'],
      ['mascotas', 'Mascotas', 'huella'], ['viajes', 'Viajes', 'avion'], ['regalos', 'Regalos', 'regalo'],
      ['comisiones', 'Comisiones e intereses', 'porcentaje'], ['impuestos', 'Impuestos', 'recibo'], ['otros', 'Otros gastos', 'otros']
    ]),
    ...crearBase('ingreso', 'i-', [
      ['nomina', 'Nómina', 'maletin'], ['honorarios', 'Honorarios', 'pluma'], ['aguinaldo', 'Aguinaldo y bonos', 'estrella'],
      ['ventas', 'Ventas', 'etiqueta'], ['reembolsos', 'Reembolsos', 'regreso'],
      ['intereses', 'Intereses y rendimientos', 'rendimiento'], ['otros', 'Otros ingresos', 'otros']
    ])
  ]);
  const BASE_POR_ID = new Map(CATEGORIAS_BASE.map((c) => [c.id, c]));

  const SIN_CATEGORIA = Object.freeze({
    id: 'sin', nombre: 'Sin categoría', tipo: 'gasto', icono: 'sin', archivada: false, orden: 9999
  });

  function combinarCategorias(docs) {
    const porId = new Map(CATEGORIAS_BASE.map((c) => [c.id, { ...c }]));
    const lista = Array.isArray(docs) ? docs : docs instanceof Map ? [...docs.values()] : esObjeto(docs) ? Object.values(docs) : [];
    for (const doc of lista) {
      const c = normalizar.categoria(doc);
      if (c) porId.set(c.id, c);
    }
    return [...porId.values()].sort((a, b) =>
      comparar(a.tipo, b.tipo) || a.orden - b.orden || comparar(clave(a.nombre), clave(b.nombre)) || comparar(a.id, b.id));
  }

  // ---------------------------------------------------------------- Normalización

  const entero = (v, min, max) => (Number.isSafeInteger(v) && v >= min && v <= max ? v + 0 : null);
  const marcaTiempo = (v, omision) => entero(v, 0, MAX_MARCA_TIEMPO) ?? omision;
  const ordenDe = (v, omision) => entero(v, -1e9, 1e9) ?? omision;
  const uno = (lista, v) => (typeof v === 'string' && lista.includes(v) ? v : null);
  const idONulo = (v) => (esId(v) && v !== SIN_CATEGORIA.id ? v : null);
  const fechaONulo = (v) => (esFecha(v) ? v : null);
  const montoPositivo = (v) => entero(v, 1, MAX_MONTO);
  const montoConSigno = (v) => entero(v, -MAX_MONTO, MAX_MONTO) || null;

  function normalizarCuenta(o) {
    const tipo = uno(TIPOS_CUENTA, o.tipo);
    // Un saldo ausente es cero; uno corrupto no se maquilla como cero, se descarta la cuenta.
    const saldoInicial = o.saldoInicial == null ? 0 : entero(o.saldoInicial, -MAX_MONTO, MAX_MONTO);
    if (!esId(o.id) || !tipo || saldoInicial === null || !esFecha(o.fechaInicial)) return null;
    const credito = tipo === 'credito';
    return {
      id: o.id,
      nombre: textoLimpio(o.nombre, MAX_NOMBRE) || 'Sin nombre',
      tipo,
      saldoInicial,
      fechaInicial: o.fechaInicial,
      limite: credito ? montoPositivo(o.limite) : null,
      diaCorte: credito ? entero(o.diaCorte, 1, 31) : null,
      diaPago: credito || tipo === 'prestamo' ? entero(o.diaPago, 1, 31) : null,
      exigibleInicial: credito ? entero(o.exigibleInicial, 0, MAX_MONTO) : null,
      orden: ordenDe(o.orden, 0),
      archivada: o.archivada === true,
      creado: marcaTiempo(o.creado, 0)
    };
  }

  function normalizarMov(o) {
    const tipo = uno(TIPOS_MOV, o.tipo);
    const monto = tipo === 'ajuste' ? montoConSigno(o.monto) : montoPositivo(o.monto);
    if (!esId(o.id) || !tipo || monto === null || !esFecha(o.fecha) || !esId(o.cuenta)) return null;
    const esTransferencia = tipo === 'transferencia';
    if (esTransferencia && (!esId(o.cuentaDestino) || o.cuentaDestino === o.cuenta)) return null;
    const deOcurrencia = esId(o.recId) && esFecha(o.recFecha);
    const creado = marcaTiempo(o.creado, 0);
    return {
      id: o.id,
      tipo,
      monto,
      fecha: o.fecha,
      cuenta: o.cuenta,
      cuentaDestino: esTransferencia ? o.cuentaDestino : null,
      categoria: tipo === 'gasto' || tipo === 'ingreso' ? idONulo(o.categoria) : null,
      concepto: textoLimpio(o.concepto, MAX_CONCEPTO),
      msi: tipo === 'gasto' ? entero(o.msi, 2, 60) ?? 0 : 0,
      recId: deOcurrencia ? o.recId : null,
      recFecha: deOcurrencia ? o.recFecha : null,
      creado,
      mod: marcaTiempo(o.mod, creado)
    };
  }

  function normalizarCategoria(o) {
    if (!esId(o.id) || o.id === SIN_CATEGORIA.id) return null;
    const base = BASE_POR_ID.get(o.id);
    const tipo = base ? base.tipo : uno(['gasto', 'ingreso'], o.tipo);
    const nombre = textoLimpio(o.nombre, MAX_NOMBRE) || (base ? base.nombre : '');
    if (!tipo || !nombre) return null;
    return {
      id: o.id,
      nombre,
      tipo,
      icono: typeof o.icono === 'string' && /^[a-z0-9-]{1,40}$/.test(o.icono) ? o.icono : base ? base.icono : 'otros',
      archivada: o.archivada === true,
      orden: ordenDe(o.orden, base ? base.orden : 1000)
    };
  }

  function normalizarRecurrente(o) {
    const tipo = uno(['gasto', 'ingreso', 'transferencia'], o.tipo);
    const frecuencia = uno(FRECUENCIAS, o.frecuencia);
    const monto = montoPositivo(o.monto);
    if (!esId(o.id) || !tipo || !frecuencia || monto === null || !esFecha(o.inicio) || !esId(o.cuenta)) return null;
    const esTransferencia = tipo === 'transferencia';
    if (esTransferencia && (!esId(o.cuentaDestino) || o.cuentaDestino === o.cuenta)) return null;
    const omitidas = {};
    if (esObjeto(o.omitidas)) {
      for (const f of Object.keys(o.omitidas)) if (esFecha(f) && o.omitidas[f] === true) omitidas[f] = true;
    }
    return {
      id: o.id,
      tipo,
      concepto: textoLimpio(o.concepto, MAX_CONCEPTO),
      monto,
      cuenta: o.cuenta,
      cuentaDestino: esTransferencia ? o.cuentaDestino : null,
      categoria: esTransferencia ? null : idONulo(o.categoria),
      frecuencia,
      inicio: o.inicio,
      fin: fechaONulo(o.fin),
      omitidas,
      activa: o.activa !== false,
      pausada: o.activa === false ? fechaONulo(o.pausada) : null,
      creado: marcaTiempo(o.creado, 0)
    };
  }

  function normalizarMeta(o) {
    const objetivo = montoPositivo(o.objetivo);
    if (!esId(o.id) || objetivo === null) return null;
    const aportes = Object.create(null);
    if (esObjeto(o.aportes)) {
      for (const id of Object.keys(o.aportes)) {
        const a = o.aportes[id];
        if (!esId(id)) continue;
        // El null se conserva: es la marca de borrado que viaja al guardar.
        if (a === null) { aportes[id] = null; continue; }
        const monto = esObjeto(a) ? montoConSigno(a.monto) : null;
        if (monto !== null && esFecha(a.fecha)) aportes[id] = { fecha: a.fecha, monto };
      }
    }
    return {
      id: o.id,
      nombre: textoLimpio(o.nombre, MAX_NOMBRE) || 'Sin nombre',
      objetivo,
      fechaLimite: fechaONulo(o.fechaLimite),
      aportes,
      archivada: o.archivada === true,
      creado: marcaTiempo(o.creado, 0)
    };
  }

  // Acepta el mapa de vigencias o el documento que lo envuelve ({vigencias: {...}}).
  function normalizarVigencias(o) {
    const origen = esObjeto(o.vigencias) ? o.vigencias : o;
    const limpio = {};
    for (const mes of Object.keys(origen)) {
      const c = entero(origen[mes], 0, MAX_MONTO);
      if (esMes(mes) && c !== null) limpio[mes] = c;
    }
    return limpio;
  }

  const AJUSTES_BASE = Object.freeze({ moneda: 'MXN', ocultarMontos: false });

  function normalizarAjustes(o) {
    return {
      moneda: typeof o.moneda === 'string' && /^[A-Z]{3}$/.test(o.moneda) ? o.moneda : AJUSTES_BASE.moneda,
      ocultarMontos: o.ocultarMontos === true
    };
  }

  const aPrueba = (fn, siFalla) => (o) => {
    try {
      return esObjeto(o) ? fn(o) : siFalla();
    } catch (e) {
      return siFalla();
    }
  };
  const nulo = () => null;

  const normalizar = {
    cuenta: aPrueba(normalizarCuenta, nulo),
    mov: aPrueba(normalizarMov, nulo),
    categoria: aPrueba(normalizarCategoria, nulo),
    recurrente: aPrueba(normalizarRecurrente, nulo),
    meta: aPrueba(normalizarMeta, nulo),
    vigencias: aPrueba(normalizarVigencias, nulo),
    ajustes: aPrueba(normalizarAjustes, () => ({ ...AJUSTES_BASE }))
  };

  // ---------------------------------------------------------------- Saldos

  function efectoEnCuenta(mov, cuentaId) {
    if (mov.tipo === 'transferencia') {
      return (mov.cuentaDestino === cuentaId ? mov.monto : 0) - (mov.cuenta === cuentaId ? mov.monto : 0);
    }
    if (mov.cuenta !== cuentaId) return 0;
    return mov.tipo === 'gasto' ? -mov.monto : mov.monto;
  }

  function saldos(cuentas, movs, hasta = hoyLocal()) {
    const total = new Map();
    const inicio = new Map();
    for (const c of cuentas) {
      total.set(c.id, c.saldoInicial);
      inicio.set(c.id, c.fechaInicial);
    }
    const sumar = (id, efecto, fecha) => {
      const desde = inicio.get(id);
      if (desde !== undefined && fecha >= desde) total.set(id, total.get(id) + efecto);
    };
    for (const m of movs) {
      if (m.fecha > hasta) continue;
      if (m.tipo === 'transferencia') {
        sumar(m.cuenta, -m.monto, m.fecha);
        sumar(m.cuentaDestino, m.monto, m.fecha);
      } else {
        sumar(m.cuenta, m.tipo === 'gasto' ? -m.monto : m.monto, m.fecha);
      }
    }
    return total;
  }

  function saldoCuenta(cuenta, movs, hasta = hoyLocal()) {
    return saldos([cuenta], movs, hasta).get(cuenta.id);
  }

  function patrimonio(cuentas, movs, hasta = hoyLocal()) {
    let activos = 0;
    let deudas = 0;
    for (const s of saldos(cuentas.filter((c) => !c.archivada), movs, hasta).values()) {
      if (s >= 0) activos += s;
      else deudas -= s;
    }
    return { activos, deudas, neto: activos - deudas };
  }

  // ---------------------------------------------------------------- Meses sin intereses y reportes

  const pagosDe = (mov) => (mov.tipo === 'gasto' && mov.msi > 1 ? mov.msi : 1);

  // La primera parcialidad carga los centavos que no se pueden repartir.
  function montoParcialidad(total, n, k) {
    const base = Math.floor(total / n);
    return k === 1 ? total - base * (n - 1) : base;
  }

  function parcialidad(mov, k) {
    const n = pagosDe(mov);
    return { k, n, fecha: k === 1 ? mov.fecha : sumarMeses(mov.fecha, k - 1), monto: montoParcialidad(mov.monto, n, k) };
  }

  function parcialidades(mov) {
    const lista = [];
    for (let k = 1; k <= pagosDe(mov); k++) lista.push(parcialidad(mov, k));
    return lista;
  }

  // Cada gasto cae a lo más una vez en un mes, así que basta una pasada sin expandir los MSI.
  function porCadaCargo(movs, mes, fn) {
    const objetivo = indiceMes(mes);
    for (const mov of movs) {
      if (mov.tipo !== 'gasto') continue;
      const k = objetivo - indiceMes(mov.fecha) + 1;
      if (k >= 1 && k <= pagosDe(mov)) fn(mov, parcialidad(mov, k));
    }
  }

  function cargosDelMes(movs, mes) {
    const lista = [];
    porCadaCargo(movs, mes, (mov, p) => lista.push({ mov, fecha: p.fecha, monto: p.monto, k: p.k, n: p.n }));
    return lista.sort((a, b) => comparar(b.fecha, a.fecha) || b.mov.creado - a.mov.creado || comparar(a.mov.id, b.mov.id));
  }

  // Con {categorias}, lo que apunte a una categoría borrada (o del otro tipo) se junta en "Sin categoría".
  function resumenMes(movs, mes, opciones) {
    const { hasta = null, categorias = null } = opciones || {};
    const tipos = categorias ? new Map(categorias.map((c) => [c.id, c.tipo])) : null;
    const llave = (mov) => (mov.categoria && (!tipos || tipos.get(mov.categoria) === mov.tipo) ? mov.categoria : SIN_CATEGORIA.id);
    const sumar = (mapa, id, monto) => mapa.set(id, (mapa.get(id) || 0) + monto);
    const porCategoria = new Map();
    const ingresosPorCategoria = new Map();
    let ingresos = 0;
    let gastos = 0;
    porCadaCargo(movs, mes, (mov, p) => {
      if (hasta && p.fecha > hasta) return;
      gastos += p.monto;
      sumar(porCategoria, llave(mov), p.monto);
    });
    for (const mov of movs) {
      if (mov.tipo !== 'ingreso' || mesDe(mov.fecha) !== mes || (hasta && mov.fecha > hasta)) continue;
      ingresos += mov.monto;
      sumar(ingresosPorCategoria, llave(mov), mov.monto);
    }
    return { ingresos, gastos, neto: ingresos - gastos, porCategoria, ingresosPorCategoria };
  }

  function serieAcumulada(movs, mes) {
    const serie = new Array(diasDelMes(mes)).fill(0);
    porCadaCargo(movs, mes, (mov, p) => { serie[Number(p.fecha.slice(8, 10)) - 1] += p.monto; });
    for (let i = 1; i < serie.length; i++) serie[i] += serie[i - 1];
    return serie;
  }

  function historico(movs, mesFinal, n) {
    const primero = indiceMes(mesFinal) - n + 1;
    const lista = [];
    for (let i = 0; i < n; i++) lista.push({ mes: mesDeIndice(primero + i), ingresos: 0, gastos: 0, neto: 0 });
    for (const mov of movs) {
      const i = indiceMes(mov.fecha) - primero;
      if (mov.tipo === 'ingreso') {
        if (i >= 0 && i < n) lista[i].ingresos += mov.monto;
      } else if (mov.tipo === 'gasto') {
        const pagos = pagosDe(mov);
        const ultimo = Math.min(pagos, n - i);
        for (let k = Math.max(1, 1 - i); k <= ultimo; k++) lista[i + k - 1].gastos += montoParcialidad(mov.monto, pagos, k);
      }
    }
    for (const r of lista) r.neto = r.ingresos - r.gastos;
    return lista;
  }

  // ---------------------------------------------------------------- Tarjeta de crédito

  function ultimaFechaConDia(dia, hasta) {
    const f = diaEnMes(mesDe(hasta), dia);
    return f <= hasta ? f : diaEnMes(sumarMesesMes(mesDe(hasta), -1), dia);
  }

  function primeraFechaConDia(dia, desde) {
    const f = diaEnMes(mesDe(desde), dia);
    return f >= desde ? f : diaEnMes(sumarMesesMes(mesDe(desde), 1), dia);
  }

  // Lo que falta por facturar de una compra a MSI, ya pasado el corte dado.
  function msiPendiente(mov, diaCorte, corte) {
    const facturadas = indiceMes(corte) - indiceMes(primeraFechaConDia(diaCorte, mov.fecha)) + 1;
    if (facturadas <= 0) return mov.monto;
    return facturadas >= mov.msi ? 0 : Math.floor(mov.monto / mov.msi) * (mov.msi - facturadas);
  }

  function estadoTarjeta(cuenta, movs, hoy = hoyLocal()) {
    const { id, fechaInicial, diaCorte, diaPago, limite } = cuenta;
    const corteAnterior = diaCorte ? ultimaFechaConDia(diaCorte, hoy) : null;
    const conCorte = corteAnterior !== null && corteAnterior >= fechaInicial;
    let saldo = cuenta.saldoInicial;
    let saldoAlCorte = cuenta.saldoInicial;
    let msiHoy = 0;
    let msiBase = 0;
    let abonos = 0;
    for (const m of movs) {
      if ((m.cuenta !== id && m.cuentaDestino !== id) || m.fecha > hoy) continue;
      const efecto = efectoEnCuenta(m, id);
      if (m.fecha >= fechaInicial) {
        saldo += efecto;
        if (conCorte && m.fecha <= corteAnterior) saldoAlCorte += efecto;
      }
      if (!diaCorte) continue;
      if (m.tipo === 'gasto' && m.msi > 1) {
        const pendiente = msiPendiente(m, diaCorte, corteAnterior);
        msiHoy += pendiente;
        // Sin corte propio la base es el saldo inicial, que solo trae las compras de antes de ese día.
        if (conCorte ? m.fecha <= corteAnterior : m.fecha < fechaInicial) msiBase += pendiente;
      }
      const esAbono = m.tipo === 'ingreso' || (m.tipo === 'transferencia' && m.cuentaDestino === id);
      if (esAbono && (conCorte ? m.fecha > corteAnterior : m.fecha >= fechaInicial)) abonos += m.monto;
    }

    const deuda = Math.max(0, -saldo);
    const estado = {
      saldo,
      deuda,
      aFavor: Math.max(0, saldo),
      disponible: limite == null ? null : limite + saldo,
      uso: limite ? deuda / limite : null,
      corteAnterior: null, corteSiguiente: null, exigible: null, abonos: null, porPagar: null,
      fechaLimite: null, vencido: null, msiPorFacturar: null, estimado: true
    };
    if (!diaCorte) return estado;

    const exigible = !conCorte && cuenta.exigibleInicial != null
      ? cuenta.exigibleInicial
      : Math.max(0, -saldoAlCorte - msiBase);
    const porPagar = Math.max(0, exigible - abonos);
    const fechaLimite = diaPago ? primeraFechaConDia(diaPago, sumarDias(corteAnterior, 1)) : null;
    return Object.assign(estado, {
      corteAnterior,
      corteSiguiente: primeraFechaConDia(diaCorte, sumarDias(corteAnterior, 1)),
      exigible,
      abonos,
      porPagar,
      fechaLimite,
      vencido: porPagar > 0 && fechaLimite !== null && hoy > fechaLimite,
      msiPorFacturar: msiHoy
    });
  }

  // ---------------------------------------------------------------- Recurrentes

  // Regresa el calendario completo, también lo omitido o ya hecho: eso lo filtra pendientes().
  function ocurrencias(rec, desde, hasta) {
    const lista = [];
    const ini = desde > rec.inicio ? desde : rec.inicio;
    const fin = rec.fin && rec.fin < hasta ? rec.fin : hasta;
    if (ini > fin) return lista;

    const paso = DIAS_POR_FRECUENCIA[rec.frecuencia];
    if (paso) {
      const ultimo = aDias(fin);
      let d = aDias(rec.inicio) + Math.ceil(diasEntre(rec.inicio, ini) / paso) * paso;
      for (; d <= ultimo; d += paso) lista.push(deDias(d));
      return lista;
    }
    const agregar = (f) => { if (f >= ini && f <= fin) lista.push(f); };
    if (rec.frecuencia === 'quincenal') {
      for (let mes = mesDe(ini); mes <= mesDe(fin); mes = sumarMesesMes(mes, 1)) {
        agregar(mes + '-15');
        agregar(ultimoDia(mes));
      }
      return lista;
    }
    const meses = MESES_POR_FRECUENCIA[rec.frecuencia];
    if (!meses) return lista;
    const distancia = (f) => indiceMes(f) - indiceMes(rec.inicio);
    // Siempre se suma desde el inicio: así el 31 vuelve a ser 31 después de febrero.
    for (let k = Math.floor(distancia(ini) / meses); k * meses <= distancia(fin); k++) agregar(sumarMeses(rec.inicio, k * meses));
    return lista;
  }

  function pendientes(recurrentes, movs, hoy = hoyLocal(), dias = 30) {
    const hechas = new Set();
    for (const m of movs) if (m.recId && m.recFecha) hechas.add(m.recId + '|' + m.recFecha);
    const desde = sumarDias(hoy, -90);
    const hasta = sumarDias(hoy, dias);
    const lista = [];
    for (const rec of recurrentes) {
      if (!rec.activa) continue;
      for (const fecha of ocurrencias(rec, desde, hasta)) {
        if (hechas.has(rec.id + '|' + fecha) || (rec.omitidas && tiene(rec.omitidas, fecha))) continue;
        lista.push({ rec, fecha, vencido: fecha < hoy });
      }
    }
    return lista.sort((a, b) =>
      comparar(a.fecha, b.fecha) || comparar(clave(a.rec.concepto), clave(b.rec.concepto)) || comparar(a.rec.id, b.rec.id));
  }

  // Mover las fechas de un pago fijo, o reactivarlo, no crea deudas ni vuelve a pedir lo pagado:
  // regresa `rec` con las fechas que sobran ya omitidas. Lo que se debía se pasa a la fecha nueva de
  // su mes; si ese mes ya no tiene, a la más reciente de las que quedaron atrás.
  function ajustarCalendario(previo, rec, movs, hoy = hoyLocal()) {
    const igual = previo.inicio === rec.inicio && previo.frecuencia === rec.frecuencia;
    if (igual && (previo.activa || !rec.activa)) return rec;
    const pagadas = movs.filter((m) => m.recId === previo.id && m.recFecha).map((m) => m.recFecha);
    // Si no ha pasado ninguna de sus fechas ni tiene pagos, corregirlo es como darlo de alta.
    if (previo.inicio >= hoy && !pagadas.length) return rec;

    const porMes = (r) => !!MESES_POR_FRECUENCIA[r.frecuencia];
    const mesConMes = porMes(previo) && porMes(rec);
    const mismoMes = (lista, f) => lista.some((x) => mesDe(x) === mesDe(f));
    const pagado = (f) => mesConMes && mismoMes(pagadas, f);
    const dias = diasEntre(hoy, ultimoDia(mesDe(sumarDias(hoy, 30))));
    const faltan = (r) => pendientes([{ ...r, activa: true }], movs, hoy, dias).map((x) => x.fecha);

    // Mes con mes, el actual se debe aunque su día no haya llegado.
    const enPausa = (f) => !previo.activa && f < hoy && !(previo.pausada && f <= previo.pausada);
    const deben = faltan(previo).filter((f) => (f < hoy || (mesConMes && mismoMes([hoy], f))) && !pagado(f) && !enPausa(f));

    const quedan = faltan(rec);
    const conFecha = (f) => porMes(rec) && ocurrencias(rec, primerDia(mesDe(f)), ultimoDia(mesDe(f))).length > 0;
    const sueltas = deben.filter((f) => !quedan.includes(f) && !conFecha(f) && !(rec.fin && f > rec.fin)).length;
    const nuevas = quedan.filter((f) => f < hoy && !pagado(f) && !deben.includes(f) && !(porMes(rec) && mismoMes(deben, f)));
    const sobran = [...quedan.filter(pagado), ...nuevas.slice(0, Math.max(0, nuevas.length - sueltas))];
    return { ...rec, omitidas: { ...rec.omitidas, ...Object.fromEntries(sobran.map((f) => [f, true])) } };
  }

  // ---------------------------------------------------------------- Presupuesto

  function presupuestoDe(presupuestos, catId, mes) {
    if (!presupuestos || !tiene(presupuestos, catId) || !esObjeto(presupuestos[catId])) return 0;
    const vigencias = presupuestos[catId];
    let mejor = '';
    for (const m of Object.keys(vigencias)) if (m <= mes && m > mejor) mejor = m;
    return mejor ? vigencias[mejor] : 0;
  }

  function estadoPresupuesto({ presupuestos, movs, categorias, mes, hoy = hoyLocal() }) {
    const gastado = resumenMes(movs, mes, { categorias }).porCategoria;
    const filas = [];
    const fuera = [];
    let total = 0;
    let gastadoTotal = 0;
    let fueraTotal = 0;
    for (const categoria of [...categorias.filter((c) => c.tipo === 'gasto'), SIN_CATEGORIA]) {
      const g = gastado.get(categoria.id) || 0;
      const p = categoria === SIN_CATEGORIA ? 0 : presupuestoDe(presupuestos, categoria.id, mes);
      if (p > 0) {
        filas.push({ categoria, presupuesto: p, gastado: g, restante: p - g, razon: g / p });
        total += p;
        gastadoTotal += g;
      } else if (g > 0) {
        fuera.push({ categoria, gastado: g });
        fueraTotal += g;
      }
    }
    fuera.sort((a, b) => b.gastado - a.gastado || comparar(a.categoria.id, b.categoria.id));

    const dias = diasDelMes(mes);
    const mesHoy = mesDe(hoy);
    const dia = Number(hoy.slice(8, 10));
    const diasRestantes = mes < mesHoy ? 0 : mes > mesHoy ? dias : dias - dia + 1;
    const restante = total - gastadoTotal;
    return {
      total,
      gastado: gastadoTotal,
      restante,
      diasRestantes,
      porDia: restante > 0 && diasRestantes > 0 ? Math.floor(restante / diasRestantes) : null,
      avance: mes < mesHoy ? 1 : mes > mesHoy ? 0 : dia / dias,
      filas,
      fuera: { total: fueraTotal, filas: fuera }
    };
  }

  function sugerirPresupuesto(movs, mes) {
    const CINCUENTA_PESOS = 5000;
    // Un mes cuenta si hubo compras en él: uno con puros MSI arrastrados bajaría el promedio.
    const conDatos = new Set();
    for (const m of movs) if (m.tipo === 'gasto' && mesDe(m.fecha) < mes) conDatos.add(mesDe(m.fecha));
    const meses = [...conDatos].sort().slice(-3);
    const suma = new Map();
    for (const previo of meses) {
      for (const [id, monto] of resumenMes(movs, previo).porCategoria) suma.set(id, (suma.get(id) || 0) + monto);
    }
    suma.delete(SIN_CATEGORIA.id);
    const sugerido = new Map();
    for (const [id, monto] of suma) {
      if (monto > 0) sugerido.set(id, Math.ceil(monto / (meses.length * CINCUENTA_PESOS)) * CINCUENTA_PESOS);
    }
    return sugerido;
  }

  // ---------------------------------------------------------------- Metas

  function estadoMeta(meta, hoy = hoyLocal()) {
    let ahorrado = 0;
    for (const a of Object.values(meta.aportes || {})) if (a && a.fecha <= hoy) ahorrado += a.monto;
    const falta = Math.max(0, meta.objetivo - ahorrado);
    const cumplida = falta === 0;
    const limite = meta.fechaLimite || null;
    const vencida = limite !== null && !cumplida && limite < hoy;
    let mesesRestantes = null;
    if (limite) {
      // Cuántos aportes mensuales caben empezando hoy y antes de la fecha límite.
      mesesRestantes = 0;
      if (limite >= hoy) {
        const m = indiceMes(limite) - indiceMes(hoy);
        mesesRestantes = Math.max(1, sumarMeses(hoy, m) < limite ? m + 1 : m);
      }
    }
    return {
      ahorrado,
      falta,
      razon: Math.min(1, Math.max(0, ahorrado / meta.objetivo)),
      mesesRestantes,
      sugeridoMensual: mesesRestantes && !cumplida ? Math.ceil(falta / mesesRestantes) : null,
      vencida,
      cumplida
    };
  }

  // ---------------------------------------------------------------- Diccionario de conceptos

  // Frases ya en forma de clave(), separadas por coma. Gana la frase más larga.
  const PALABRAS_POR_CATEGORIA = {
    'g-super': 'super,supermercado,mandado,despensa,soriana,chedraui,walmart,wal mart,bodega aurrera,aurrera,costco,sams,sam s,'
      + 'la comer,city market,fresko,heb,h e b,casa ley,alsuper,calimax,superama,tiendas 3b,3b,tiendas neto,oxxo,7 eleven,seven eleven,'
      + 'circle k,tortilla,tortilleria,fruteria,fruta,verdura,verduleria,carniceria,polleria,cremeria,abarrote,tianguis,mercado,'
      + 'panaderia,pan,leche,huevo,garrafon',
    'g-comida': 'taco,taqueria,comida,desayuno,almuerzo,cena,cafe,cafeteria,starbucks,cielito querido,restaurante,restaurant,fonda,'
      + 'pizza,pizzeria,little caesars,domino s,dominos,hamburguesa,mcdonalds,mcdonald s,mc donalds,burger king,carl s jr,carls jr,kfc,'
      + 'subway,vips,sanborns,toks,casa de tono,sushi,torta,uber eats,ubereats,didi food,rappi,antojito,tamal,elote,helado,nieve,bar,'
      + 'cerveza,chela,lonche,botana,alitas,wingstop,mariscos,quesadilla,gordita,pozole,birria,barbacoa,postre,propina',
    'g-casa': 'renta,alquiler,hipoteca,infonavit,fovissste,mantenimiento,ikea,home depot,homedepot,sodimac,ferreteria,plomero,'
      + 'electricista,limpieza,jardinero,lavanderia,tintoreria,cerrajero',
    'g-servicios': 'cfe,luz,agua,sacmex,gas,gas natural,gas lp,naturgy,telmex,telcel,izzi,totalplay,total play,megacable,at t,att,'
      + 'movistar,bait,unefon,internet,telefono,recarga,sky,dish',
    'g-transporte': 'uber,didi,cabify,indrive,taxi,metro,metrobus,mexibus,cablebus,camion,autobus,ado,ecobici,pasaje,combi,tren',
    'g-auto': 'gasolina,gasolinera,pemex,oxxo gas,hidrosina,mobil,shell,g500,diesel,estacionamiento,parquimetro,caseta,peaje,televia,'
      + 'verificacion,tenencia,refrendo,llanta,taller,mecanico,autozone,afinacion,refaccion,autolavado,seguro auto,seguro del auto,seguro coche,'
      + 'seguro del coche',
    'g-salud': 'farmacia,farmacia guadalajara,farmacias guadalajara,farmacias del ahorro,farmacia del ahorro,benavides,farmacias similares,'
      + 'doctor,doctora,medico,medicina,medicamento,dentista,hospital,laboratorio,chopo,consulta,psicologo,psicologa,terapia,gimnasio,gym,'
      + 'smart fit,smartfit,sports world,lentes,optica,vacuna,nutriologo,nutriologa',
    'g-compras': 'amazon,mercado libre,mercadolibre,liverpool,palacio de hierro,coppel,elektra,sears,suburbia,zara,bershka,shein,temu,'
      + 'aliexpress,ropa,zapato,tenis,pantalla,tele,television,celular,laptop,computadora,audifonos,refri,refrigerador,lavadora,estufa,'
      + 'licuadora,colchon,mueble,muebles,bicicleta,best buy,office depot,officemax,steren,miniso,waldos,nike,adidas',
    'g-entretenimiento': 'cine,cinepolis,cinemex,concierto,boleto,ticketmaster,teatro,museo,videojuego,steam,playstation,xbox,nintendo,'
      + 'boliche,fiesta,antro,estadio,libro,gandhi',
    'g-suscripciones': 'netflix,spotify,disney,disney plus,hbo,hbo max,prime video,amazon prime,youtube,youtube premium,apple music,'
      + 'apple tv,apple com bill,icloud,google one,dropbox,chatgpt,openai,claude,canva,notion,crunchyroll,paramount,vix,office 365,'
      + 'microsoft 365,game pass,xbox game pass,playstation plus,audible,adobe,suscripcion',
    'g-educacion': 'colegiatura,escuela,universidad,curso,udemy,platzi,coursera,duolingo,inscripcion,utiles,papeleria,lumen,kinder,'
      + 'guarderia,clase,libreria',
    'g-familia': 'familia,mama,hijo,hija,hijos,hijas,panales,bebe,juguete,ninera,pension alimenticia',
    'g-mascotas': 'mascota,veterinario,veterinaria,croquetas,petco,maskota,perro,gato',
    'g-viajes': 'viaje,vuelo,avion,hotel,hospedaje,airbnb,booking,aeromexico,volaris,viva aerobus,vivaaerobus,expedia,despegar,equipaje',
    'g-regalos': 'regalo,flores,donativo,donacion,cumpleanos,boda',
    'g-comisiones': 'comision,comisiones,iva comision,iva por comisiones,interes,intereses,anualidad,recargo,moratorios',
    'g-impuestos': 'sat,isr,impuesto,predial,multa,pago referenciado,tramite,notaria',
    'i-nomina': 'nomina,sueldo,salario,quincena',
    'i-honorarios': 'honorario,factura,freelance,consultoria',
    'i-aguinaldo': 'aguinaldo,bono,ptu,utilidades,reparto de utilidades,fondo de ahorro,prima vacacional',
    'i-ventas': 'venta,vendi',
    'i-reembolsos': 'reembolso,devolucion,cashback,bonificacion,reintegro',
    'i-intereses': 'interes,intereses,rendimiento,cetes,dividendo',
    'i-otros': 'renta,regalo,beca,pension,premio'
  };

  const DICCIONARIO = { gasto: new Map(), ingreso: new Map() };
  // Palabras que nombran un comercio o un concepto: por sí solas no bastan para reconocer una cuenta.
  const PALABRAS_COMUNES = new Set(['pago', 'abono', 'casa', 'auto', 'viajes', 'plata']);
  for (const [id, frases] of Object.entries(PALABRAS_POR_CATEGORIA)) {
    for (const frase of frases.split(',')) {
      DICCIONARIO[id[0] === 'g' ? 'gasto' : 'ingreso'].set(frase, id);
      if (!frase.includes(' ')) PALABRAS_COMUNES.add(frase);
    }
  }

  function buscarFrase(mapa, palabras) {
    for (let largo = Math.min(4, palabras.length); largo >= 1; largo--) {
      for (let i = 0; i + largo <= palabras.length; i++) {
        const frase = palabras.slice(i, i + largo).join(' ');
        const id = mapa.get(frase)
          || (frase.endsWith('s') && mapa.get(frase.slice(0, -1)))
          || (frase.endsWith('es') && mapa.get(frase.slice(0, -2)));
        if (id) return id;
      }
    }
    return null;
  }

  function indiceDeCategorias(categorias) {
    const activas = (categorias || CATEGORIAS_BASE).filter((c) => !c.archivada);
    const nombres = { gasto: new Map(), ingreso: new Map() };
    for (const c of activas) nombres[c.tipo].set(clave(c.nombre), c.id);
    return { tipoDe: new Map(activas.map((c) => [c.id, c.tipo])), nombres };
  }

  const masReciente = (a, b) => !b || a.fecha > b.fecha || (a.fecha === b.fecha && a.creado > b.creado);

  // Último uso de cada concepto con categoría vigente, para no recorrer el historial por cada fila importada.
  function indiceDeHistorial(movs, indice, soloConcepto) {
    const ultimos = new Map();
    for (const m of movs) {
      if (!m.categoria || !m.concepto || indice.tipoDe.get(m.categoria) !== m.tipo) continue;
      const k = clave(m.concepto);
      if (soloConcepto !== undefined && k !== soloConcepto) continue;
      const llave = m.tipo + '|' + k;
      if (masReciente(m, ultimos.get(llave))) ultimos.set(llave, m);
    }
    return ultimos;
  }

  // -> {id, de: 'historial'|'nombre'|'diccionario'} o null
  function sugerirCategoria(concepto, tipo, indice, historial) {
    const k = clave(concepto);
    if (!k) return null;
    const usado = historial.get(tipo + '|' + k);
    if (usado) return { id: usado.categoria, de: 'historial' };
    const palabras = k.split(' ');
    const porNombre = buscarFrase(indice.nombres[tipo], palabras);
    if (porNombre) return { id: porNombre, de: 'nombre' };
    const id = buscarFrase(DICCIONARIO[tipo], palabras);
    return id && indice.tipoDe.get(id) === tipo ? { id, de: 'diccionario' } : null;
  }

  // ---------------------------------------------------------------- Captura en lenguaje natural

  const NOMBRES_MES = [
    ['enero', 'january'], ['febrero', 'february'], ['marzo', 'march'], ['abril', 'april'], ['mayo', 'may'], ['junio', 'june'],
    ['julio', 'july'], ['agosto', 'august'], ['septiembre', 'setiembre', 'september'], ['octubre', 'october'],
    ['noviembre', 'november'], ['diciembre', 'december']
  ];
  const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

  // Acepta el nombre completo o la abreviatura (dic, sept), en español o inglés. 0 si no es un mes.
  function mesPorNombre(palabra) {
    if (palabra.length < 3) return 0;
    return NOMBRES_MES.findIndex((nombres) => nombres.some((n) => n.startsWith(palabra))) + 1;
  }

  const conjunto = (s) => new Set(s.split(' '));
  const ARTICULOS = conjunto('la el mi su los las');
  const CONECTORES = conjunto('de del la el los las mi y');
  const GENERICAS = conjunto('tarjeta cuenta banco credito debito tdc tdd');
  const ANTES_DE_FECHA = conjunto('el del de este desde');
  const PREPOSICIONES = conjunto('con de del desde en a al hacia para por');
  const DE_ORIGEN = conjunto('de del desde con');
  const DE_DESTINO = conjunto('a al hacia para');
  const RELLENO_FINAL = conjunto('con de del a al en el la por para y mi');
  const RELLENO_INICIAL = conjunto('de del en por el con');
  const UNIDADES = conjunto('kg kgs kilo kilos gr g grs gramos l lt lts litro litros ml pz pza pzas pieza piezas personas');
  const MONEDA = conjunto('peso pesos mxn varos');
  // "cena 450 entre 3", "hotel 3000 2 noches": ese número solo es el monto si no hay otro.
  const ANTES_DE_CUANTOS = conjunto('entre para con las');
  const PLAZOS = conjunto('meses pagos mensualidades');
  const DURACIONES = conjunto('mes meses pagos mensualidades noche noches dia dias hora horas');
  const VERBO_TRANSFERIR = conjunto('transferencia transferi transferir transfiero traspaso traspase traspasar ahorre');
  const VERBO_MOVER = conjunto('pase pasar movi mover deposite depositar mande mandar envie enviar meti meter guarde guardar aparte apartar');
  const VERBO_PAGAR = conjunto('pago pague pagar abono abone abonar liquide liquidar mensualidad');
  const CLASE_DE_PAGO = conjunto('minimo total completo parcial mensual');
  const VERBO_RETIRAR = conjunto('retiro retire');
  const VERBO_INGRESAR = conjunto('ingreso ingrese recibi cobre gane');
  // Después de "me": "me cayó la quincena", "Pedro me pagó".
  const VERBO_RECIBIR = conjunto('pago pagaron deposito depositaron transfirio transfirieron cayo cayeron dieron presto prestaron regreso regresaron '
    + 'devolvio devolvieron');
  const VERBO_GASTAR = conjunto('gasto gaste compre pague');
  const SIEMPRE_INGRESO = conjunto('nomina quincena sueldo salario aguinaldo honorarios reembolso ptu vendi venta bono beca devolucion cashback '
    + 'bonificacion rendimiento rendimientos');
  const PALABRA_DE_TIPO = new Map([
    ['efectivo', 'efectivo'], ['cash', 'efectivo'], ['credito', 'credito'], ['tdc', 'credito'], ['debito', 'debito'], ['tdd', 'debito'],
    ['ahorro', 'ahorro'], ['ahorros', 'ahorro'], ['inversion', 'inversion'], ['inversiones', 'inversion'], ['prestamo', 'prestamo']
  ]);

  // Ficha = palabra tecleada (t) y su forma comparable (n). `usada` = ya se interpretó y no va en el concepto.
  function trocear(texto) {
    const s = textoLimpio(texto, 300)
      .replace(/\$\s+(?=\d)/g, '$')
      .replace(/(\d)\s+\+\s+(?=[$\d])/g, '$1+')
      .replace(/(^|\s)\+\s+(?=[$\d])/g, '$1+');
    return s ? s.split(' ').map((t) => ({
      t,
      n: sinAcentos(t).replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''),
      usada: false
    })) : [];
  }

  function captador(fichas) {
    const libre = (i) => (fichas[i] && !fichas[i].usada ? fichas[i].n : null);
    const usar = (desde, hasta) => {
      const textos = [];
      for (let i = desde; i <= hasta; i++) { fichas[i].usada = true; textos.push(fichas[i].t); }
      return textos.join(' ');
    };
    return { libre, usar };
  }

  function tomarMsi(fichas) {
    const { libre, usar } = captador(fichas);
    for (let i = 0; i < fichas.length; i++) {
      const n = libre(i);
      let fin = -1;
      let meses = 0;
      if (/^\d{1,2}msi$/.test(n)) {
        meses = parseInt(n, 10);
        fin = i;
      } else if (/^\d{1,2}$/.test(n) && !fichas[i].t.includes('$')) {
        meses = Number(n);
        if (libre(i + 1) === 'msi') fin = i + 1;
        else if (libre(i - 1) === 'msi') fin = i;
        else if (PLAZOS.has(libre(i + 1))) {
          const aPlazos = libre(i - 1) === 'a' || (libre(i - 1) === 'en' && libre(i + 1) !== 'meses');
          if (libre(i + 2) === 'sin' && /^interes(es)?$/.test(libre(i + 3))) fin = i + 3;
          else if (aPlazos && !(libre(i + 2) === 'con' && /^interes(es)?$/.test(libre(i + 3)))) fin = i + 1;
        }
      }
      if (fin < 0) continue;
      let ini = libre(i - 1) === 'msi' ? i - 1 : i;
      if (libre(ini - 1) === 'a' || libre(ini - 1) === 'en') ini--;
      return { msi: meses >= 2 && meses <= 60 ? meses : 0, texto: usar(ini, fin) };
    }
    return { msi: 0, texto: null };
  }

  // Sin año: la más reciente ya pasada, salvo que caiga dentro del próximo mes ("renta 15/01" un 30 de diciembre).
  function fechaSinAnio(d, m, hoy) {
    const anio = partes(hoy).a;
    const opciones = [anio - 1, anio, anio + 1].filter((a) => fechaValida(a, m, d)).map((a) => armarFecha(a, m, d));
    const cercana = opciones.find((f) => f > hoy && diasEntre(hoy, f) <= 31);
    return cercana || opciones.filter((f) => f <= hoy).pop() || null;
  }

  function ultimoDiaDelMesConNumero(dia, hoy) {
    for (let i = 0; i < 3; i++) {
      const mes = sumarMesesMes(mesDe(hoy), -i);
      const f = mes + '-' + dos(dia);
      if (dia <= diasDelMes(mes) && f <= hoy) return f;
    }
    return null;
  }

  function tomarFecha(fichas, hoy) {
    const { libre, usar } = captador(fichas);
    const cuantosMontos = () => fichas.filter((f) => !f.usada && leerCantidad(f.t.replace(/[,;:.!?)]+$/, ''))).length;

    // -> [fecha, última ficha que ocupa] o null
    function fechaEn(i) {
      const n = libre(i);
      const sig = (k) => libre(i + k);
      if (n === 'hoy') return [hoy, i];
      if (n === 'ayer' || n === 'anoche') return [sumarDias(hoy, -1), i];
      if (n === 'antier' || n === 'anteayer' || n === 'antenoche') return [sumarDias(hoy, -2), i];
      if (n === 'antes' && sig(1) === 'de' && sig(2) === 'ayer') return [sumarDias(hoy, -2), i + 2];
      if (n === 'pasado' && sig(1) === 'manana') return [sumarDias(hoy, 2), i + 1];
      if (n === 'manana' && libre(i - 1) !== 'la') return [sumarDias(hoy, 1), i];

      if (n === 'hace') {
        const cuantos = sig(1) === 'un' || sig(1) === 'una' ? 1 : /^\d{1,2}$/.test(sig(1)) ? Number(sig(1)) : 0;
        const unidad = /^dias?$/.test(sig(2)) ? 1 : /^semanas?$/.test(sig(2)) ? 7 : 0;
        if (cuantos && unidad) return [sumarDias(hoy, -cuantos * unidad), i + 2];
      }

      const dia = DIAS_SEMANA.indexOf(n);
      if (dia >= 0) {
        const pasado = sig(1) === 'pasado';
        const esFinal = !fichas.slice(i + 1).some((f) => !f.usada);
        const antesDelMonto = libre(i - 1) && fichas[i + 1] && leerCantidad(fichas[i + 1].t) !== null;
        // "domingo a los niños" no es una fecha; "el domingo" y "uber viernes 120" sí.
        if (!pasado && !esFinal && !antesDelMonto && !['el', 'del', 'este'].includes(libre(i - 1))) return null;
        const atras = (diaDeSemana(hoy) - dia + 7) % 7;
        return [sumarDias(hoy, -(pasado && atras === 0 ? 7 : atras)), pasado ? i + 1 : i];
      }

      if (fichas[i].t.includes('$')) return null;
      let m = /^(\d{1,2})\/(\d{1,2})$/.exec(n);
      if (m) {
        const esFraccion = /^(1\/2|1\/4|3\/4)$/.test(n) && (UNIDADES.has(sig(1)) || ['de', 'pollo', 'docena'].includes(sig(1)));
        const f = esFraccion ? null : fechaSinAnio(Number(m[1]), Number(m[2]), hoy);
        return f && [f, i];
      }
      if (/\d.*[-/].*\d/.test(n)) {
        const f = parseFechaFlexible(n, 'dmy');
        if (f) return [f, i];
      }
      m = /^(\d{1,2})[-/]([a-z]+)$/.exec(n);
      if (m && mesPorNombre(m[2])) {
        const f = fechaSinAnio(Number(m[1]), mesPorNombre(m[2]), hoy);
        return f && [f, i];
      }

      if (/^\d{1,2}$/.test(n)) {
        const conDe = sig(1) === 'de' ? 1 : 0;
        const nombre = sig(1 + conDe);
        // "1 set de toallas" no es el primero de septiembre.
        const mes = nombre && nombre !== 'set' ? mesPorNombre(nombre) : 0;
        if (mes) {
          const j = i + 1 + conDe;
          const deAnio = libre(j + 1) === 'de' || libre(j + 1) === 'del' ? 1 : 0;
          const anio = /^20\d\d$/.test(libre(j + 1 + deAnio)) ? Number(libre(j + 1 + deAnio)) : 0;
          // "15 dic 2000" puede ser dos mil pesos: sin "de", solo es año si queda otro número para el monto.
          const cercano = Math.abs(anio - partes(hoy).a) <= 5 && cuantosMontos() > 2;
          if (anio && (deAnio || cercano) && fechaValida(anio, mes, Number(n))) {
            return [armarFecha(anio, mes, Number(n)), j + 1 + deAnio];
          }
          const f = fechaSinAnio(Number(n), mes, hoy);
          return f && [f, j];
        }
        const previa = libre(i - 1);
        if (['el', 'del', 'dia'].includes(previa) && Number(n) >= 1 && Number(n) <= 31 && cuantosMontos() > 1) {
          const f = ultimoDiaDelMesConNumero(Number(n), hoy);
          return f && [f, i];
        }
      }
      return null;
    }

    for (let i = 0; i < fichas.length; i++) {
      if (!libre(i)) continue;
      const hallada = fechaEn(i);
      if (!hallada) continue;
      let ini = i;
      if (libre(ini - 1) === 'dia') ini--;
      if (ANTES_DE_FECHA.has(libre(ini - 1))) ini--;
      return { fecha: hallada[0], texto: usar(ini, hallada[1]) };
    }
    return { fecha: hoy, texto: null };
  }

  function tomarMonto(fichas) {
    const { libre, usar } = captador(fichas);
    let mejor = null;
    for (let i = 0; i < fichas.length; i++) {
      if (fichas[i].usada) continue;
      const crudo = fichas[i].t.replace(/[,;:.!?)]+$/, '').replace(/^\(/, '');
      const signo = /^[+-]/.test(crudo) ? crudo[0] : '';
      let numero = crudo.slice(signo.length);
      const enMiles = /^\$?[\d.,]+(k|mil)$/i.test(numero);
      if (enMiles) numero = numero.replace(/(k|mil)$/i, '');
      let monto = parseMonto(numero);
      if (monto === null) continue;
      let fin = i;
      let prioridad = /\.\d|,\d{1,2}$/.test(numero) ? 2 : 1;
      if (enMiles || libre(i + 1) === 'mil') {
        monto *= 1000;
        prioridad = 3;
        if (!enMiles) fin++;
        // "12 mil 500"
        if (!enMiles && /^[1-9]\d\d$/.test(libre(fin + 1))) { fin++; monto += Number(libre(fin)) * 100; }
      }
      if (DURACIONES.has(libre(fin + 1)) || (/^\d{1,2}$/.test(numero) && ANTES_DE_CUANTOS.has(libre(i - 1)))) prioridad = 0.5;
      if (UNIDADES.has(libre(fin + 1))) prioridad = 0;
      if (MONEDA.has(libre(fin + 1))) { fin++; prioridad = 3; }
      if (signo) prioridad = 4;
      if (numero.includes('$')) prioridad = 5;
      if (monto > MAX_MONTO || prioridad === 0) continue;
      if (!mejor || prioridad >= mejor.prioridad) mejor = { monto, signo, prioridad, ini: i, fin };
      i = fin;
    }
    if (!mejor) return { monto: null, signo: '', texto: null };
    return { monto: mejor.monto, signo: mejor.signo, texto: usar(mejor.ini, mejor.fin) };
  }

  function describirCuenta(cuenta) {
    const palabras = clave(cuenta.nombre).split(' ').filter((p) => p && !CONECTORES.has(p));
    return {
      cuenta,
      propias: new Set(palabras.filter((p) => !GENERICAS.has(p) && p.length > 1)),
      genericas: new Set(palabras.filter((p) => GENERICAS.has(p)))
    };
  }

  function variante(grupo, palabra) {
    if (grupo.has(palabra)) return palabra;
    if (palabra.length > 4 && palabra.endsWith('s') && grupo.has(palabra.slice(0, -1))) return palabra.slice(0, -1);
    return palabra.length > 3 && grupo.has(palabra + 's') ? palabra + 's' : null;
  }

  // Qué tan bien nombra a la cuenta el texto que empieza en la ficha i, o null.
  function coincidencia(desc, libre, i) {
    const vistas = new Set();
    let propias = 0;
    let genericas = 0;
    let comunes = 0;
    let fin = i - 1;
    for (let j = i; libre(j); j++) {
      const n = libre(j);
      const propia = variante(desc.propias, n);
      if (propia && !vistas.has(propia)) {
        vistas.add(propia);
        propias++;
        if (PALABRAS_COMUNES.has(propia)) comunes++;
      } else if (!vistas.has(n) && (desc.genericas.has(n) || (GENERICAS.has(n) && PALABRA_DE_TIPO.get(n) === desc.cuenta.tipo)
        || (n === 'tarjeta' && (desc.cuenta.tipo === 'credito' || desc.cuenta.tipo === 'debito')))) {
        vistas.add(n);
        genericas++;
      } else if (j > i && CONECTORES.has(n)) {
        continue;
      } else break;
      fin = j;
    }
    const nombreGenerico = desc.propias.size === 0;
    if (nombreGenerico ? !genericas || [...desc.genericas].some((g) => !vistas.has(g)) : !propias) return null;
    return {
      cuentas: [desc.cuenta], fin,
      puntos: propias + genericas,
      cobertura: nombreGenerico ? 1 : propias / desc.propias.size,
      comun: propias > 0 && propias === comunes
    };
  }

  // "efectivo", "con crédito", "de ahorro": cuentas nombradas por su tipo.
  function coincidenciaPorTipo(activas, libre, i) {
    let fin = i;
    let palabra = libre(i);
    if (palabra === 'tarjeta') {
      const j = libre(i + 1) === 'de' ? i + 2 : i + 1;
      if (libre(j) === 'credito' || libre(j) === 'debito') { fin = j; palabra = libre(j); }
    }
    const tipo = palabra === 'tarjeta' ? 'credito' : PALABRA_DE_TIPO.get(palabra);
    const cuentas = tipo ? activas.filter((c) => c.tipo === tipo) : [];
    return cuentas.length ? { cuentas, fin, puntos: 1, cobertura: 1, comun: false, porTipo: palabra } : null;
  }

  function buscarMenciones(fichas, activas, esTransferencia) {
    const { libre } = captador(fichas);
    const descritas = activas.map(describirCuenta);
    const menciones = [];
    for (let i = 0; i < fichas.length; i++) {
      if (!libre(i) || CONECTORES.has(libre(i))) continue;
      let mejor = null;
      for (const desc of descritas) {
        const c = coincidencia(desc, libre, i);
        if (!c) continue;
        const ventaja = mejor ? c.puntos - mejor.puntos || c.cobertura - mejor.cobertura : 1;
        if (ventaja > 0) mejor = c;
        else if (ventaja === 0) mejor.cuentas.push(desc.cuenta);
      }
      mejor = mejor || coincidenciaPorTipo(activas, libre, i);
      if (!mejor) continue;

      let ini = i;
      while (ARTICULOS.has(libre(ini - 1)) || GENERICAS.has(libre(ini - 1))) ini--;
      const prep = PREPOSICIONES.has(libre(ini - 1)) ? libre(ini - 1) : null;
      if (prep) ini--;
      const conMedio = prep === 'con' || prep === 'desde';
      const esFinal = !fichas.slice(mejor.fin + 1).some((f) => !f.usada);

      if (!esTransferencia && !conMedio) {
        const comercio = mejor.comun && (mejor.cobertura < 1 || prep === 'en');
        const tipoDudoso = mejor.porTipo && mejor.porTipo !== 'efectivo' && mejor.porTipo !== 'cash'
          && !(esFinal && ['credito', 'debito', 'tdc', 'tdd'].includes(mejor.porTipo));
        if (comercio || tipoDudoso) continue;
      }
      // "pago" a secas no es la cuenta Mercado Pago.
      if (esTransferencia && mejor.comun && mejor.cobertura < 1 && !prep) continue;
      menciones.push({ ...mejor, ini, desde: i, prep, fuerza: conMedio ? 3 : mejor.comun ? 1 : 2 });
      i = mejor.fin;
    }
    return menciones;
  }

  /* pistas = de dónde salió cada dato, para la vista previa:
     { monto, fecha, cuenta, msi: el texto reconocido o null; categoria: 'historial'|'nombre'|'diccionario'|null;
       cuentasPosibles: [ids] si el nombre servía para varias; aviso: 'msi-requiere-credito'|null } */
  function interpretarCaptura(texto, opciones) {
    const { hoy = hoyLocal(), cuentas = [], categorias = CATEGORIAS_BASE, movs = [], cuentaPorOmision = null } = opciones || {};
    const activas = cuentas.filter((c) => !c.archivada);
    const omision = activas.find((c) => c.id === cuentaPorOmision) || null;
    const esDeuda = (c) => c.tipo === 'credito' || c.tipo === 'prestamo';

    const fichas = trocear(texto);
    const { libre, usar } = captador(fichas);
    const { msi, texto: textoMsi } = tomarMsi(fichas);
    const { fecha, texto: textoFecha } = tomarFecha(fichas, hoy);
    const { monto, signo, texto: textoMonto } = tomarMonto(fichas);
    const pistas = {
      monto: textoMonto, fecha: textoFecha, cuenta: null, msi: textoMsi, categoria: null, cuentasPosibles: [], aviso: null
    };

    const libres = () => fichas.map((f, i) => i).filter((i) => libre(i));
    const unica = (lista) => (lista.length === 1 ? lista[0] : null);

    function elegir(candidatas, preferida) {
      let lista = candidatas;
      if (preferida && lista.some(preferida)) lista = lista.filter(preferida);
      if (lista.length === 1) return lista[0];
      pistas.cuentasPosibles = lista.map((c) => c.id);
      if (omision && lista.includes(omision)) return omision;
      let ultimo = null;
      for (const m of movs) if (lista.some((c) => c.id === m.cuenta) && masReciente(m, ultimo)) ultimo = m;
      return ultimo ? lista.find((c) => c.id === ultimo.cuenta) : lista[0];
    }

    function tomarMencion(mencion) {
      const dicho = usar(mencion.ini, mencion.fin);
      pistas.cuenta = pistas.cuenta ? pistas.cuenta + ' ' + dicho : dicho;
    }

    function concepto() {
      // Todo lo no interpretado, aunque no tenga letras latinas ni números.
      const quedan = fichas.map((f, i) => i).filter((i) => !fichas[i].usada);
      while (quedan.length && RELLENO_FINAL.has(libre(quedan[quedan.length - 1]))) quedan.pop();
      while (quedan.length && RELLENO_INICIAL.has(libre(quedan[0]))) quedan.shift();
      return textoLimpio(quedan.map((i) => fichas[i].t).join(' ').replace(/^[\s,;:.-]+|[\s,;:-]+$/g, ''), MAX_CONCEPTO);
    }

    function terminar(r) {
      const faltaDestino = r.tipo === 'transferencia' && !r.cuentaDestino;
      const faltante = monto === null ? 'monto' : !r.cuenta || faltaDestino ? 'cuenta' : null;
      const salida = {
        ok: faltante === null,
        tipo: r.tipo,
        monto,
        concepto: r.concepto,
        cuenta: r.cuenta ? r.cuenta.id : null,
        cuentaDestino: r.cuentaDestino ? r.cuentaDestino.id : null,
        categoria: r.categoria || null,
        fecha,
        msi: r.msi || 0,
        pistas
      };
      if (faltante) salida.faltante = faltante;
      return salida;
    }

    const palabras = libres();
    const primera = palabras.length ? libre(palabras[0]) : null;

    // --- Pago de tarjeta: transferencia hacia la deuda
    function pagoDeDeuda() {
      const menciones = buscarMenciones(fichas, activas, true);
      const mencionado = (i) => menciones.some((m) => i >= m.ini && i <= m.fin);
      // Con un préstamo no se compra: "hipoteca 9000" a secas es pagarlo.
      const soloPrestamo = menciones.length > 0 && menciones[0].cuentas.every((c) => c.tipo === 'prestamo') && palabras.every(mencionado);
      if (!VERBO_PAGAR.has(primera) && !soloPrestamo) return null;
      let p = 1;
      while (CONECTORES.has(libre(palabras[p])) || libre(palabras[p]) === 'a' || CLASE_DE_PAGO.has(libre(palabras[p]))) p++;
      const nombraDeuda = ['tarjeta', 'tdc', 'credito', 'prestamo'].includes(libre(palabras[p]));
      let destino = menciones.find((m) => m.prep !== 'con' && m.prep !== 'desde' && !m.porTipo && m.cuentas.some(esDeuda));
      if (!nombraDeuda) {
        // "pago nu 3500" paga la tarjeta; "pago luz nu 500" es un gasto con ella.
        if (!destino) return null;
        if (palabras.slice(p).some((i) => !mencionado(i) && !RELLENO_FINAL.has(libre(i)))) return null;
      }
      const origen = menciones.find((m) => m !== destino && m.cuentas.some((c) => !esDeuda(c)));
      let cuentaDestino = destino ? elegir(destino.cuentas, esDeuda) : null;
      if (!cuentaDestino) {
        const tipo = libre(palabras[p]) === 'prestamo' ? 'prestamo' : 'credito';
        cuentaDestino = unica(activas.filter((c) => c.tipo === tipo));
      }
      let cuenta = null;
      if (origen) cuenta = elegir(origen.cuentas, (c) => !esDeuda(c));
      else if (omision && !esDeuda(omision)) cuenta = omision;
      else {
        let ultimo = null;
        for (const m of movs) {
          if (m.tipo === 'transferencia' && cuentaDestino && m.cuentaDestino === cuentaDestino.id && masReciente(m, ultimo)) ultimo = m;
        }
        cuenta = (ultimo && activas.find((c) => c.id === ultimo.cuenta && !esDeuda(c))) || unica(activas.filter((c) => !esDeuda(c)));
      }
      const deQue = (cuentaDestino ? cuentaDestino.tipo : libre(palabras[p])) === 'prestamo' ? 'Pago de préstamo' : 'Pago de tarjeta';
      usar(palabras[0], palabras[0]);
      if (nombraDeuda) for (let i = 1; i <= p; i++) fichas[palabras[i]].usada = true;
      if (destino) tomarMencion(destino);
      if (origen) tomarMencion(origen);
      const resto = concepto();
      return { tipo: 'transferencia', cuenta, cuentaDestino, concepto: deQue + (resto ? ' ' + resto : '') };
    }

    // Si la cuenta de diario es la tarjeta, un retiro o un ahorro sin origen no la endeuda.
    function origenPorOmision(destino) {
      return omision && omision !== destino && !esDeuda(omision) ? omision : unica(activas.filter((c) => c !== destino && !esDeuda(c)));
    }

    // --- Transferencia entre cuentas propias
    function transferencia() {
      const explicita = VERBO_TRANSFERIR.has(primera);
      const menciones = buscarMenciones(fichas, activas, true);
      // El mercado al que pasaste no es la cuenta Mercado Pago.
      const clara = (m) => !(m.comun && m.cobertura < 1);
      // "saqué 500 del cajero" o "de bbva" es un retiro; "saqué copias 30" es un gasto.
      const retiro = VERBO_RETIRAR.has(primera) || (primera === 'saque'
        && (palabras.some((i) => libre(i) === 'cajero') || menciones.some((m) => (m.prep === 'de' || m.prep === 'del') && clara(m))));
      if (!explicita && !retiro && !VERBO_MOVER.has(primera)) return null;
      let destino = menciones.find((m) => DE_DESTINO.has(m.prep));
      let origen = menciones.find((m) => m !== destino && DE_ORIGEN.has(m.prep));
      const sueltas = menciones.filter((m) => m !== destino && m !== origen);
      if (sueltas.length && !origen && (destino || sueltas.length > 1)) origen = sueltas.shift();
      if (sueltas.length && !destino && !retiro) destino = sueltas.shift();
      if (sueltas.length && !origen) origen = sueltas.shift();

      if (!explicita && !retiro) {
        if (!destino || !clara(destino)) return null;
        // "pasé 1000 a ahorro" y "deposité 500 en bbva" bastan; "metí gasolina 500 bbva" no dice que bbva sea el destino.
        const soloEso = palabras.slice(1).every((i) => (i >= destino.ini && i <= destino.fin) || RELLENO_FINAL.has(libre(i)));
        const llega = DE_DESTINO.has(destino.prep) || (destino.prep === 'en' && soloEso && destino.cuentas.every((c) => c.tipo !== 'efectivo'));
        if (!origen && !(llega && !destino.cuentas.some(esDeuda))) return null;
      }
      const efectivo = retiro ? unica(activas.filter((c) => c.tipo === 'efectivo')) : null;
      if (retiro && !efectivo) return null;

      let cuenta = origen ? elegir(origen.cuentas, (c) => !esDeuda(c)) : null;
      let cuentaDestino = efectivo || (destino ? elegir(destino.cuentas, (c) => c !== cuenta) : null);
      if (!origen) cuenta = origenPorOmision(cuentaDestino);
      if (cuenta === cuentaDestino) cuentaDestino = null;
      usar(palabras[0], palabras[0]);
      if (origen) tomarMencion(origen);
      if (destino) tomarMencion(destino);
      return { tipo: 'transferencia', cuenta, cuentaDestino, concepto: concepto() || (retiro ? 'Retiro de efectivo' : 'Transferencia') };
    }

    if (!msi && signo !== '+') {
      const movida = pagoDeDeuda() || transferencia();
      if (movida) return terminar(movida);
    }

    // --- Gasto o ingreso
    let tipo = signo === '+' && !msi ? 'ingreso' : 'gasto';
    let tipoDicho = signo !== '';
    let meDieron = '';
    if (!msi) {
      // "lo que me prestó Juan" no: ahí se está devolviendo.
      const me = palabras.findIndex((i, k) => libre(i) === 'me' && VERBO_RECIBIR.has(libre(palabras[k + 1])) && libre(palabras[k - 1]) !== 'que');
      if (VERBO_INGRESAR.has(primera) || (me >= 0 && !VERBO_GASTAR.has(primera))) {
        tipo = 'ingreso';
        tipoDicho = true;
        if (me >= 0) meDieron = usar(palabras[me], palabras[me]) + ' ' + usar(palabras[me + 1], palabras[me + 1]);
        else usar(palabras[0], palabras[0]);
      } else if (!signo && SIEMPRE_INGRESO.has(primera)) tipo = 'ingreso';
    }
    if (tipo === 'gasto' && VERBO_GASTAR.has(primera)) {
      tipoDicho = true;
      usar(palabras[0], palabras[0]);
    }

    let mencion = null;
    const usables = activas.filter((c) => c.tipo !== 'prestamo');
    for (const m of buscarMenciones(fichas, usables, false)) if (!mencion || m.fuerza >= mencion.fuerza) mencion = m;
    let cuenta = null;
    let dicho = '';
    if (mencion) {
      cuenta = elegir(mencion.cuentas, msi ? (c) => c.tipo === 'credito' : null);
      dicho = fichas.slice(mencion.desde, mencion.fin + 1).map((f) => f.t).join(' ');
      tomarMencion(mencion);
    }
    let queFue = concepto();

    // "ahorro 500" es apartar dinero, no gastarlo desde el ahorro.
    if (mencion && !queFue && !tipoDicho && !msi && !mencion.prep && (cuenta.tipo === 'ahorro' || cuenta.tipo === 'inversion')) {
      return terminar({ tipo: 'transferencia', cuenta: origenPorOmision(cuenta), cuentaDestino: cuenta, concepto: 'Transferencia' });
    }
    if (!queFue && mencion && !mencion.prep) queFue = textoLimpio(dicho, MAX_CONCEPTO);
    if (!queFue) queFue = meDieron;

    if (msi) {
      if (cuenta && cuenta.tipo !== 'credito') {
        cuenta = null;
        pistas.aviso = 'msi-requiere-credito';
      } else if (!cuenta) {
        cuenta = omision && omision.tipo === 'credito' ? omision : unica(activas.filter((c) => c.tipo === 'credito'));
      }
    } else if (!cuenta && tipo === 'ingreso' && omision && esDeuda(omision)) {
      // La cuenta de diario puede ser la tarjeta, pero el sueldo no llega ahí.
      let ultimo = null;
      for (const m of movs) if (m.tipo === 'ingreso' && activas.some((c) => c.id === m.cuenta && !esDeuda(c)) && masReciente(m, ultimo)) ultimo = m;
      cuenta = ultimo ? activas.find((c) => c.id === ultimo.cuenta) : unica(activas.filter((c) => !esDeuda(c)));
    } else if (!cuenta) cuenta = omision || unica(activas);

    const indice = indiceDeCategorias(categorias);
    const sugerida = sugerirCategoria(queFue, tipo, indice, indiceDeHistorial(movs, indice, clave(queFue)));
    if (sugerida) pistas.categoria = sugerida.de;
    return terminar({ tipo, cuenta, cuentaDestino: null, concepto: queFue, categoria: sugerida && sugerida.id, msi });
  }

  // ---------------------------------------------------------------- CSV: lectura

  function separadorProbable(s) {
    const cuenta = { ',': [0], ';': [0], '\t': [0] };
    let enComillas = false;
    let linea = 0;
    for (let i = 0; i < s.length && linea < 25; i++) {
      const c = s[i];
      if (c === '"') enComillas = !enComillas;
      else if (enComillas) continue;
      else if (c === '\n') {
        linea++;
        for (const k in cuenta) cuenta[k].push(0);
      } else if (c in cuenta) cuenta[c][linea]++;
    }
    // Gana el que aparece en más renglones; "1,234.50" mete comas sueltas en archivos con punto y coma.
    const puntos = (k) => {
      const renglones = cuenta[k].filter((n) => n > 0);
      const parejos = renglones.filter((n) => n === Math.max(...renglones)).length;
      return renglones.length * 1000 + parejos * 10;
    };
    const mejor = ['\t', ';', ','].reduce((a, b) => (puntos(b) > puntos(a) ? b : a));
    return puntos(mejor) > 0 ? mejor : ',';
  }

  function parseCSV(texto) {
    let s = String(texto == null ? '' : texto).replace(/^\ufeff/, '');
    // Excel escribe a veces "sep=;" como primer renglón.
    const indicado = /^sep=([,;\t])\r?\n/i.exec(s);
    if (indicado) s = s.slice(indicado[0].length);
    const separador = indicado ? indicado[1] : separadorProbable(s);

    const filas = [];
    let fila = [];
    let celda = '';
    let entreComillas = false;
    let comillasActivas = true;
    let cerrada = false;
    let apertura = -1;
    const cerrarCelda = () => { fila.push(celda); celda = ''; cerrada = false; };
    const cerrarFila = () => {
      cerrarCelda();
      if (fila.some((c) => c.trim() !== '')) filas.push(fila);
      fila = [];
    };
    for (let i = 0; i <= s.length; i++) {
      if (i === s.length) {
        if (!entreComillas) break;
        // Comilla que nunca cierra: era texto. Se relee desde ahí para no tragarse el resto del archivo.
        i = apertura;
        celda = '"';
        entreComillas = false;
        comillasActivas = false;
        continue;
      }
      const c = s[i];
      if (entreComillas) {
        if (c !== '"') celda += c;
        else if (s[i + 1] === '"') { celda += '"'; i++; }
        else { entreComillas = false; cerrada = true; }
      } else if (c === '"' && comillasActivas && !cerrada && celda.trim() === '') {
        celda = '';
        entreComillas = true;
        apertura = i;
      } else if (c === separador) cerrarCelda();
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        cerrarFila();
      } else celda += c;
    }
    if (celda !== '' || fila.length) cerrarFila();
    return { filas, separador };
  }

  // -> AAAA-MM-DD o null. `orden` solo decide entre 05/06 y 06/05.
  function parseFechaFlexible(texto, orden = 'dmy') {
    if (typeof texto !== 'string') return null;
    const s = sinAcentos(texto.slice(0, 80)).trim().replace(/[t\s,]+\d{1,2}:\d{2}.*$/, '').replace(/[\s,.]+$/, '');
    return leerFecha(s, orden) || leerFecha(s.replace(/^[a-z]+[.,]?\s+/, ''), orden);
  }

  function leerFecha(s, orden) {
    const armar = (a, m, d) => {
      let anio = Number(a);
      if (String(a).length <= 2) anio += anio < 70 ? 2000 : 1900;
      return fechaValida(anio, Number(m), Number(d)) ? armarFecha(anio, Number(m), Number(d)) : null;
    };
    let m = /^(\d{4})([-/. ])(\d{1,2})\2(\d{1,2})$/.exec(s);
    if (m) return armar(m[1], m[3], m[4]);
    m = /^(\d{1,2})([-/. ])(\d{1,2})\2(\d{4}|\d{2})$/.exec(s);
    if (m) {
      if (orden === 'ymd' && m[4].length === 2) return armar(m[1], m[3], m[4]);
      return orden === 'mdy' ? armar(m[4], m[1], m[3]) : armar(m[4], m[3], m[1]);
    }
    m = /^(\d{1,2})[-/. ]*(?:de\s+)?([a-z]{3,})[-/., ]*(?:del?\s+)?(\d{4}|\d{2})$/.exec(s);
    if (m) return armar(m[3], mesPorNombre(m[2]), m[1]);
    m = /^([a-z]{3,})[-/. ]*(\d{1,2})[-/, ]+(\d{4}|\d{2})$/.exec(s);
    if (m) return armar(m[3], mesPorNombre(m[1]), m[2]);
    m = /^(\d{4})[-/. ]([a-z]{3,})[-/. ](\d{1,2})$/.exec(s);
    if (m) return armar(m[1], mesPorNombre(m[2]), m[3]);
    m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
    if (m && armar(m[1], m[2], m[3])) return armar(m[1], m[2], m[3]);
    m = /^(\d{2})(\d{2})(\d{4})$/.exec(s);
    if (m) return orden === 'mdy' ? armar(m[3], m[1], m[2]) : armar(m[3], m[2], m[1]);
    return null;
  }

  function rolDeEncabezado(texto) {
    const k = clave(texto);
    if (!k || k.length > 60) return null;
    if (/\b(fecha|date|fec)\b/.test(k) || k === 'dia') return 'fecha';
    if (/\b(saldo|balance|cuenta|tipo|type)\b/.test(k)) return 'otro';
    const cargo = /\b(cargos?|retiros?|debitos?|debe|egresos?|salidas?|gastos?|debit|withdrawals?)\b/.test(k);
    const abono = /\b(abonos?|depositos?|creditos?|haber|ingresos?|entradas?|credit|deposits?)\b/.test(k);
    if (cargo && abono) return 'monto';
    if (cargo) return 'cargo';
    if (abono) return 'abono';
    if (/\b(monto|importe|cantidad|amount|valor)\b/.test(k)) return 'monto';
    if (/\b(concepto|descripcion|detalle|comercio|establecimiento|description|merchant|movimientos?|transaccion)\b/.test(k)) return 'concepto';
    return null;
  }

  /* Además de lo pactado regresa `primeraFila`: índice del primer renglón con datos, porque
     muchos bancos ponen titular y periodo antes del encabezado. */
  function detectarColumnas(filas) {
    const salida = { encabezado: false, fecha: -1, concepto: -1, monto: -1, cargo: -1, abono: -1, orden: 'dmy', primeraFila: 0 };
    if (!Array.isArray(filas) || !filas.length) return salida;

    const ignoradas = new Set();
    for (let i = 0; i < Math.min(25, filas.length); i++) {
      const roles = filas[i].map(rolDeEncabezado);
      if (!roles.includes('fecha') || !roles.some((r) => r && r !== 'fecha' && r !== 'otro')) continue;
      salida.encabezado = true;
      salida.primeraFila = i + 1;
      roles.forEach((rol, col) => {
        if (rol === 'otro') ignoradas.add(col);
        else if (rol && salida[rol] < 0) salida[rol] = col;
      });
      const deOperacion = filas[i].findIndex((c, col) => roles[col] === 'fecha' && /operacion|compra|transaccion/.test(clave(c)));
      if (deOperacion >= 0) salida.fecha = deOperacion;
      break;
    }
    if (salida.cargo >= 0 && salida.abono >= 0) salida.monto = -1;
    else if (salida.monto >= 0) salida.cargo = salida.abono = -1;

    const muestra = filas.slice(salida.primeraFila, salida.primeraFila + 60);
    const ancho = Math.max(0, ...muestra.map((f) => f.length));
    const leeFecha = (c) => parseFechaFlexible(c, 'dmy') || parseFechaFlexible(c, 'mdy');
    const columnas = [];
    for (let col = 0; col < ancho; col++) {
      const celdas = muestra.map((f) => (f[col] || '').trim());
      const llenas = celdas.filter(Boolean);
      const parte = (prueba) => (llenas.length ? llenas.filter(prueba).length / llenas.length : 0);
      columnas.push({
        col, celdas,
        fecha: parte(leeFecha),
        // Un folio de puros dígitos no es dinero; un monto suele traer decimales, signo o $.
        monto: parte((c) => leerConSigno(c) !== null && !/^0\d|^\d{7,}$/.test(c)),
        conCentavos: parte((c) => /[.,]\d{1,2}\)?-?$|^[-(]|\$/.test(c)),
        largo: llenas.reduce((n, c) => n + c.length, 0) / (celdas.length || 1)
      });
    }
    const libresDe = (prueba) => columnas.filter((c) => !ignoradas.has(c.col)
      && ![salida.fecha, salida.concepto, salida.monto, salida.cargo, salida.abono].includes(c.col) && prueba(c));

    if (salida.fecha < 0) {
      const candidata = libresDe((c) => c.fecha >= 0.6)[0];
      if (candidata) salida.fecha = candidata.col;
    }
    if (salida.monto < 0 && salida.cargo < 0 && salida.abono < 0) {
      let dinero = libresDe((c) => c.monto >= 0.6 && c.fecha < 0.6);
      if (dinero.some((c) => c.conCentavos >= 0.5)) dinero = dinero.filter((c) => c.conCentavos >= 0.5);
      const [a, b] = dinero;
      const vacia = (c) => !c || leerConSigno(c) === 0;
      const seTurnan = b && a.celdas.some(vacia) && b.celdas.some(vacia) && a.celdas.every((c, i) => vacia(c) || vacia(b.celdas[i]));
      if (seTurnan) { salida.cargo = a.col; salida.abono = b.col; }
      else if (a) salida.monto = a.col;
    }
    if (salida.concepto < 0) {
      const textos = libresDe((c) => c.fecha < 0.6 && c.monto < 0.6 && c.largo > 0).sort((a, b) => b.largo - a.largo);
      if (textos.length) salida.concepto = textos[0].col;
    }

    if (salida.fecha >= 0) {
      if (!salida.encabezado && filas.length > 1 && !leeFecha(filas[0][salida.fecha] || '')) {
        salida.encabezado = true;
        salida.primeraFila = 1;
      }
      const fechas = (columnas[salida.fecha] || { celdas: [] }).celdas;
      const pares = fechas.map((c) => /^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}\b/.exec(c)).filter(Boolean);
      if (fechas.some((c) => /^\d{4}[-/. ]?\d{2}/.test(c)) && !pares.length) salida.orden = 'ymd';
      else if (pares.some((p) => Number(p[2]) > 12) && !pares.some((p) => Number(p[1]) > 12)) salida.orden = 'mdy';
    }
    return salida;
  }

  /* Convención de signo: negativo es gasto y positivo es ingreso; invertirSigno para estados de tarjeta.
     `ahora` (ms) es opcional porque aquí no se lee el reloj; sin él, creado y mod quedan en 0.
     `posiblePago` marca abonos que parecen pago de tarjeta: contarlos como ingreso inflaría los reportes. */
  function filasAMovs(filas, mapeo, opciones) {
    const { cuenta, categorias, movs = [], invertirSigno = false, ahora = 0 } = opciones || {};
    const cuentaId = esObjeto(cuenta) ? cuenta.id : cuenta;
    const indice = indiceDeCategorias(categorias);
    const historial = indiceDeHistorial(movs, indice);

    // Se cuentan los iguales: dos cafés del mismo precio el mismo día no son un duplicado.
    const existentes = new Map();
    for (const m of movs) {
      const efecto = efectoEnCuenta(m, cuentaId);
      if (efecto) existentes.set(m.fecha + '|' + efecto, (existentes.get(m.fecha + '|' + efecto) || 0) + 1);
    }

    const salida = { movs: [], errores: [] };
    const primera = Number.isInteger(mapeo.primeraFila) ? mapeo.primeraFila : mapeo.encabezado ? 1 : 0;
    // Al reimportar lo que exporta esta app, una transferencia no puede volver convertida en gasto.
    const esPropio = primera > 0 && clave((filas[primera - 1] || []).join(' ')) === clave(ENCABEZADO_CSV.join(' '));
    for (let i = primera; i < filas.length; i++) {
      const celda = (col) => (col >= 0 && filas[i][col] != null ? String(filas[i][col]).trim() : '');
      if (!filas[i].some((c) => String(c == null ? '' : c).trim())) continue;
      const error = (motivo) => salida.errores.push({ fila: i + 1, motivo });
      if (esPropio && ['transferencia', 'ajuste'].includes(clave(celda(1)))) {
        error('Las transferencias y los ajustes no se importan. Para eso usa el respaldo');
        continue;
      }

      const fecha = parseFechaFlexible(celda(mapeo.fecha), mapeo.orden);
      if (!fecha) { error('Fecha no reconocida'); continue; }

      let monto;
      const textoCargo = celda(mapeo.cargo);
      const textoAbono = celda(mapeo.abono);
      if (textoCargo || textoAbono) {
        const cargo = textoCargo ? leerConSigno(textoCargo) : 0;
        const abono = textoAbono ? leerConSigno(textoAbono) : 0;
        if (cargo && abono) { error('Trae cargo y abono a la vez'); continue; }
        monto = cargo === null || abono === null ? null : Math.abs(abono) - Math.abs(cargo);
      } else {
        const textoMonto = celda(mapeo.monto);
        if (!textoMonto) { error('Sin monto'); continue; }
        monto = leerConSigno(textoMonto);
      }
      if (monto === null) { error('Monto no reconocido'); continue; }
      if (monto === 0) { error('Monto en cero'); continue; }
      if (invertirSigno) monto = -monto;

      const tipo = monto < 0 ? 'gasto' : 'ingreso';
      const concepto = textoLimpio(celda(mapeo.concepto).replace(/^'(?=[=+\-@])/, ''), MAX_CONCEPTO);
      const sugerida = sugerirCategoria(concepto, tipo, indice, historial);
      const mov = normalizar.mov({
        id: nuevoId('c-'), tipo, monto: Math.abs(monto), fecha, cuenta: cuentaId, concepto,
        categoria: sugerida ? sugerida.id : null, creado: ahora, mod: ahora
      });
      if (!mov) { error('Renglón no válido'); continue; }
      const llave = fecha + '|' + monto;
      const quedan = existentes.get(llave) || 0;
      if (quedan) existentes.set(llave, quedan - 1);
      salida.movs.push({
        mov,
        duplicado: quedan > 0,
        posiblePago: tipo === 'ingreso' && /\b(su pago|pago recibido|pago (de |a )?(tarjeta|tdc)|pago interbancario)\b/.test(clave(concepto))
      });
    }
    return salida;
  }

  // ---------------------------------------------------------------- CSV: escritura

  function celdaTexto(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",;\t\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  const celdaMonto = (c) => (c < 0 ? '-' : '') + Math.floor(Math.abs(c) / 100) + '.' + dos(Math.abs(c) % 100);
  const NOMBRE_TIPO = { gasto: 'Gasto', ingreso: 'Ingreso', transferencia: 'Transferencia', ajuste: 'Ajuste' };

  const ENCABEZADO_CSV = ['Fecha', 'Tipo', 'Concepto', 'Categoría', 'Cuenta', 'Cuenta destino', 'Monto', 'MSI'];

  // Monto = efecto en la columna Cuenta, con signo: los gastos e ingresos se pueden volver a importar tal cual.
  function aCSV(movs, opciones) {
    const { cuentas = [], categorias = [] } = opciones || {};
    const nombreCuenta = new Map(cuentas.map((c) => [c.id, c.nombre]));
    const nombreCategoria = new Map(categorias.map((c) => [c.id, c.nombre]));
    const renglones = [ENCABEZADO_CSV.join(',')];
    for (const m of movs) {
      const llevaCategoria = m.tipo === 'gasto' || m.tipo === 'ingreso';
      renglones.push([
        m.fecha,
        NOMBRE_TIPO[m.tipo],
        celdaTexto(m.concepto),
        celdaTexto(llevaCategoria ? nombreCategoria.get(m.categoria) || SIN_CATEGORIA.nombre : ''),
        celdaTexto(nombreCuenta.get(m.cuenta)),
        celdaTexto(nombreCuenta.get(m.cuentaDestino)),
        celdaMonto(efectoEnCuenta(m, m.cuenta)),
        m.msi || ''
      ].join(','));
    }
    return '\ufeff' + renglones.join('\r\n') + '\r\n';
  }

  // ---------------------------------------------------------------- Respaldo

  const APP_RESPALDO = 'finanzas-personales';
  const VERSION_RESPALDO = 1;
  const LISTAS = [['cuentas', 'cuenta', 'ninguna cuenta'], ['movs', 'mov', 'ningún movimiento'], ['categorias', 'categoria', 'ninguna categoría'],
    ['recurrentes', 'recurrente', 'ningún pago fijo'], ['metas', 'meta', 'ninguna meta']];

  function crearRespaldo(estado, fechaHora) {
    const datos = {};
    for (const [nombre] of LISTAS) datos[nombre] = estado[nombre] || [];
    datos.presupuestos = estado.presupuestos || {};
    datos.ajustes = normalizar.ajustes(estado.ajustes);
    // Copia fiel, sin filtrar: si algo está raro, que quede en el respaldo.
    return { app: APP_RESPALDO, version: VERSION_RESPALDO, creado: fechaHora, datos: JSON.parse(JSON.stringify(datos)) };
  }

  function validarRespaldo(obj) {
    const conteo = { cuentas: 0, movs: 0, categorias: 0, presupuestos: 0, recurrentes: 0, metas: 0 };
    const rechazar = (error) => ({ ok: false, datos: null, conteo: { ...conteo }, descartados: 0, error });
    if (!esObjeto(obj) || obj.app !== APP_RESPALDO) return rechazar('Este archivo no es un respaldo de esta app.');
    if (Number.isInteger(obj.version) && obj.version > VERSION_RESPALDO) return rechazar('Este respaldo es de una versión más nueva de la app.');
    if (obj.version !== VERSION_RESPALDO || !esObjeto(obj.datos)) return rechazar('El respaldo está incompleto o dañado.');
    const origen = obj.datos;
    // Restaurar reemplaza todo: una lista ausente no puede pasar por lista vacía.
    if (LISTAS.some(([nombre]) => !Array.isArray(origen[nombre])) || !esObjeto(origen.presupuestos)) {
      return rechazar('El respaldo está incompleto o dañado.');
    }

    let descartados = 0;
    const datos = {};
    for (const [nombre, tipo, ninguno] of LISTAS) {
      const porId = new Map();
      for (const crudo of origen[nombre]) {
        const limpio = normalizar[tipo](crudo);
        const previo = limpio && porId.get(limpio.id);
        if (!limpio || previo) descartados++;
        if (limpio && !(previo && nombre === 'movs' && previo.mod > limpio.mod)) porId.set(limpio.id, limpio);
      }
      datos[nombre] = [...porId.values()];
      conteo[nombre] = datos[nombre].length;
      if (origen[nombre].length && !porId.size) return rechazar('No se pudo leer ' + ninguno + ' del respaldo. Prueba con otro archivo.');
    }
    datos.presupuestos = Object.create(null);
    for (const id of Object.keys(origen.presupuestos)) {
      const vigencias = esId(id) ? normalizar.vigencias(origen.presupuestos[id]) : null;
      if (vigencias && Object.keys(vigencias).length) {
        datos.presupuestos[id] = vigencias;
        conteo.presupuestos++;
      } else descartados++;
    }
    datos.ajustes = normalizar.ajustes(origen.ajustes);
    return { ok: true, datos, conteo, descartados };
  }

  // ----------------------------------------------------------------

  const api = {
    MAX_MONTO, MAX_CONCEPTO,
    hoyLocal, esFecha, esMes, partes, sumarDias, sumarMeses, diasEntre, mesDe, sumarMesesMes, primerDia, ultimoDia, diasDelMes,
    clave, parseMonto, formatear, nuevoId,
    CATEGORIAS_BASE, SIN_CATEGORIA, combinarCategorias, normalizar,
    efectoEnCuenta, saldoCuenta, saldos, patrimonio,
    parcialidades, cargosDelMes, resumenMes, serieAcumulada, historico, estadoTarjeta,
    ocurrencias, pendientes, ajustarCalendario, idOcurrencia,
    presupuestoDe, estadoPresupuesto, sugerirPresupuesto, estadoMeta,
    interpretarCaptura,
    parseCSV, detectarColumnas, parseFechaFlexible, filasAMovs, aCSV,
    crearRespaldo, validarRespaldo
  };
  raiz.Nucleo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
