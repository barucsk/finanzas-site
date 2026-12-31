/* Vistas, formularios y navegación. Todo número sale de Nucleo; todo guardado pasa por Almacen. */
(function (raiz) {
  'use strict';

  const N = raiz.Nucleo;
  const G = raiz.Graficas;
  const doc = raiz.document;

  // ==========================================================================
  // Utilidades
  // ==========================================================================

  class Html { constructor(s) { this.s = s; } }
  const SIGNOS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escapar = (v) => String(v).replace(/[&<>"']/g, (c) => SIGNOS[c]);
  function plano(v) {
    if (v == null || v === false || v === true) return '';
    if (v instanceof Html) return v.s;
    if (Array.isArray(v)) return v.map(plano).join('');
    return escapar(v);
  }
  /* Única puerta de los datos al HTML: lo que no sea otra plantilla sale escapado. */
  const h = (textos, ...valores) => new Html(textos.reduce((a, t, i) => a + t + (i < valores.length ? plano(valores[i]) : ''), ''));

  const $ = (sel, en = doc) => en.querySelector(sel);
  const $$ = (sel, en = doc) => Array.from(en.querySelectorAll(sel));
  const ic = (nombre, clase = '') => h`<svg class="ic ${clase}" aria-hidden="true"><use href="#i-${nombre}"/></svg>`;
  const plano1 = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const suma = (lista, f) => lista.reduce((a, x) => a + f(x), 0);
  const plural = (n, uno, varios) => `${n.toLocaleString('es-MX')}\u00a0${n === 1 ? uno : varios}`;
  const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const pct = (razon) => `${Math.round(razon * 100)}%`;
  const ancho = (razon) => `${Math.max(0, Math.min(100, razon * 100)).toFixed(1)}%`;

  // ---------- Fechas en palabras ----------

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const mesCorto = (mes) => MESES[Number(mes.slice(5, 7)) - 1].slice(0, 3);
  const diaSemana = (f) => { const p = N.partes(f); return new Date(Date.UTC(p.a, p.m - 1, p.d)).getUTCDay(); };

  function nombreMes(mes, conAnio) {
    const anio = mes.slice(0, 4);
    const nombre = MESES[Number(mes.slice(5, 7)) - 1];
    return conAnio || anio !== N.hoyLocal().slice(0, 4) ? `${nombre} de ${anio}` : nombre;
  }
  function fechaCorta(f) {
    const p = N.partes(f);
    const base = `${p.d} ${MESES[p.m - 1].slice(0, 3)}`;
    return String(p.a) === N.hoyLocal().slice(0, 4) ? base : `${base} ${p.a}`;
  }
  function fechaLarga(f) {
    const p = N.partes(f);
    const base = `${DIAS[diaSemana(f)]} ${p.d} de ${MESES[p.m - 1]}`;
    return String(p.a) === N.hoyLocal().slice(0, 4) ? base : `${base} de ${p.a}`;
  }
  function fechaRelativa(f) {
    const d = N.diasEntre(N.hoyLocal(), f);
    if (d === 0) return 'hoy';
    if (d === -1) return 'ayer';
    if (d === 1) return 'mañana';
    return `${DIAS[diaSemana(f)].slice(0, 3)} ${fechaCorta(f)}`;
  }
  function cuandoVence(f) {
    const d = N.diasEntre(N.hoyLocal(), f);
    if (d === 0) return 'hoy';
    if (d === 1) return 'mañana';
    if (d < 0) return `hace ${plural(-d, 'día', 'días')}`;
    return `en ${plural(d, 'día', 'días')}`;
  }

  // ---------- Dinero en palabras ----------

  const oculto = () => !!(estado && estado.ajustes.ocultarMontos);
  const moneda = () => (estado && estado.ajustes.moneda) || 'MXN';
  const formato = (c, op) => N.formatear(c, Object.assign({ moneda: moneda() }, op)).replace(/^-/, '−');
  const simbolo = () => formato(0, { decimales: false }).replace('0', '').trim();
  const din = (c, op) => (oculto() ? `${simbolo()} •••••` : formato(c, op));
  const din0 = (c) => din(c, { decimales: false });
  /* Solo para lo que la persona acaba de teclear: eso no se oculta. Un saldo, un promedio o un monto que ya estaba guardado va con din. */
  const dinForma = formato;
  const dinDe = (b, c, op) => (b.tecleado ? dinForma : din)(c, op);
  const conSigno = (c) => (c > 0 && !oculto() ? '+' : '') + din(c);
  const textoMonto = (c) => (c == null ? '' : (Math.abs(c) / 100).toFixed(Math.abs(c) % 100 ? 2 : 0));

  /* Un solo estilo por eje: completo si todo cabe bajo 10 mil, compacto si no. */
  function ejeDinero(mayor) {
    if (oculto()) return () => '';
    const pesos = mayor / 100;
    const cero = formato(0, { decimales: false });
    const corto = (n) => cero.replace('0', String(Math.round(n * 100) / 100));
    if (pesos >= 1e6) return (c) => (c ? `${corto(c / 1e8)} M` : cero);
    if (pesos >= 1e4) return (c) => (c ? `${corto(c / 1e5)} mil` : cero);
    return (c) => formato(c, { decimales: false });
  }

  // ==========================================================================
  // Estado de la interfaz y derivados
  // ==========================================================================

  let tienda = null;
  let estado = null;
  let situacion = { modo: null, fase: 'cargando', pendientes: 0, desactualizado: false, error: null };
  let enEjemplo = false;
  let escritorio = null;
  let instalable = false;
  /* Versión para hosting: instalada, sin internet, actualizada. En claude.ai o como archivo, `alojada` es falso. */
  const app = () => (raiz.Instalacion ? raiz.Instalacion.estado() : { alojada: false });

  const TODOS = 'todos';
  const filtrosLimpios = () => ({ texto: '', mes: '', tipo: '', cuenta: '', categoria: '' });
  const ui = {
    vista: 'inicio',
    mes: '',            // '' sigue al mes en curso
    filtros: filtrosLimpios(),
    limite: 200,
    captura: '',
    capturaCategoria: null,
    rango: '1',
    abiertos: {},
    alta: null,
    hoja: null,
  };

  /* Derivados del estado, calculados a lo más una vez por estado y día. */
  let memo = {};
  function de(nombre, calcular) {
    const hoy = N.hoyLocal();
    if (memo.estado !== estado || memo.hoy !== hoy) memo = { estado, hoy, v: new Map() };
    if (!memo.v.has(nombre)) memo.v.set(nombre, calcular(hoy));
    return memo.v.get(nombre);
  }

  const hoyF = () => N.hoyLocal();
  const mesHoy = () => N.mesDe(hoyF());
  const mesVista = () => ui.mes || mesHoy();
  const mapaCuentas = () => de('cuentas', () => new Map(estado.cuentas.map((c) => [c.id, c])));
  const mapaCategorias = () => de('categorias', () => new Map(estado.categorias.map((c) => [c.id, c])));
  const porOrden = (a, b) => (a.orden || 0) - (b.orden || 0) || (a.creado || 0) - (b.creado || 0);
  const cuentasActivas = () => de('activas', () => estado.cuentas.filter((c) => !c.archivada).sort(porOrden));
  const cuentaActiva = (id) => cuentasActivas().find((c) => c.id === id);
  const saldos = () => de('saldos', (hoy) => N.saldos(estado.cuentas, estado.movs, hoy));
  const patrimonio = () => de('patrimonio', (hoy) => N.patrimonio(estado.cuentas, estado.movs, hoy));
  const tarjeta = (c) => de(`tarjeta ${c.id}`, (hoy) => N.estadoTarjeta(c, estado.movs, hoy));
  const presupuestoMes = (mes) => de(`presupuesto ${mes}`, (hoy) => N.estadoPresupuesto({
    presupuestos: estado.presupuestos, movs: estado.movs, categorias: estado.categorias, mes, hoy,
  }));
  /* El mes en curso se lee hasta hoy; lo anotado para después se dice aparte. */
  const resumen = (mes) => de(`resumen ${mes}`, (hoy) => N.resumenMes(estado.movs, mes, { hasta: mes === N.mesDe(hoy) ? hoy : null, categorias: estado.categorias }));
  const resumenEntero = (mes) => de(`entero ${mes}`, () => N.resumenMes(estado.movs, mes, { categorias: estado.categorias }));

  const nombreCuenta = (id) => (mapaCuentas().get(id) || { nombre: 'Cuenta borrada' }).nombre;
  const categoriaDe = (id) => (id && mapaCategorias().get(id)) || N.SIN_CATEGORIA;
  const nombreCategoria = (id) => categoriaDe(id).nombre;
  const esDeuda = (tipo) => tipo === 'credito' || tipo === 'prestamo';

  // Clave del símbolo #i-<clave> de index.html, y cómo se lee en voz alta al elegirlo.
  const ICONOS_CATEGORIA = {
    canasta: 'Canasta', cubiertos: 'Cubiertos', casa: 'Casa', rayo: 'Rayo', autobus: 'Autobús', auto: 'Auto', salud: 'Corazón', bolsa: 'Bolsa', boleto: 'Boleto',
    suscripcion: 'Flechas en ciclo', libro: 'Libro', familia: 'Personas', huella: 'Huella', avion: 'Avión', regalo: 'Regalo', porcentaje: 'Porcentaje', recibo: 'Recibo',
    maletin: 'Maletín', pluma: 'Pluma', estrella: 'Estrella', etiqueta: 'Etiqueta', regreso: 'Regreso', rendimiento: 'Tendencia', otros: 'Figuras',
  };
  const iconoCategoria = (cat) => (cat.id === N.SIN_CATEGORIA.id ? 'sin' : Object.hasOwn(ICONOS_CATEGORIA, cat.icono) ? cat.icono : 'otros');
  const TIPOS_CUENTA = {
    efectivo: { nombre: 'Efectivo', ayuda: 'Lo que traes en la cartera' },
    debito: { nombre: 'Débito', ayuda: 'Cuenta de nómina o de banco' },
    ahorro: { nombre: 'Ahorro', ayuda: 'Dinero apartado' },
    inversion: { nombre: 'Inversión', ayuda: 'Cetes, fondos, afore' },
    credito: { nombre: 'Tarjeta de crédito', ayuda: 'Con corte y fecha de pago' },
    prestamo: { nombre: 'Préstamo', ayuda: 'Auto, hipoteca, personal' },
  };
  const TIPOS_MOV = { gasto: 'Gasto', ingreso: 'Ingreso', transferencia: 'Transferencia', ajuste: 'Ajuste' };
  const FRECUENCIAS = {
    semanal: 'Cada semana', catorcenal: 'Cada 14 días', quincenal: 'Cada quincena', mensual: 'Cada mes', bimestral: 'Cada 2 meses',
    trimestral: 'Cada 3 meses', semestral: 'Cada 6 meses', anual: 'Cada año',
  };
  const VECES_AL_ANIO = { semanal: 52, catorcenal: 26, quincenal: 24, mensual: 12, bimestral: 6, trimestral: 4, semestral: 2, anual: 1 };
  const alMes = (rec) => Math.round((rec.monto * VECES_AL_ANIO[rec.frecuencia]) / 12);

  const recientes = () => de('recientes', () => estado.movs.slice().sort((a, b) => (b.creado || 0) - (a.creado || 0)));

  function cuentaPorOmision(tipo = 'gasto') {
    const activas = cuentasActivas();
    // Un ingreso casi nunca entra a una tarjeta o un préstamo: solo se proponen si no hay otra cuenta.
    const propias = activas.filter((c) => !esDeuda(c.tipo));
    const lista = tipo === 'ingreso' && propias.length ? propias : activas;
    const ultimo = recientes().find((m) => m.tipo === tipo && lista.some((c) => c.id === m.cuenta));
    if (ultimo) return ultimo.cuenta;
    const preferida = lista.find((c) => c.tipo === 'debito') || lista.find((c) => c.tipo === 'efectivo') || lista[0];
    return preferida ? preferida.id : null;
  }

  function categoriasPorUso(tipo) {
    return de(`uso ${tipo}`, () => {
      const veces = new Map();
      recientes().slice(0, 400).forEach((m) => { if (m.tipo === tipo && m.categoria) veces.set(m.categoria, (veces.get(m.categoria) || 0) + 1); });
      return estado.categorias.filter((c) => c.tipo === tipo && !c.archivada)
        .sort((a, b) => (veces.get(b.id) || 0) - (veces.get(a.id) || 0) || porOrden(a, b));
    });
  }

  /* Pagos fijos y tarjetas en una sola fila de vencimientos. */
  function proximosPagos() {
    return de('proximos', (hoy) => {
      const fijos = N.pendientes(estado.recurrentes, estado.movs, hoy, 30).map((p) => ({
        clase: 'fijo', id: p.rec.id, fecha: p.fecha, vencido: p.vencido, monto: p.rec.monto, rec: p.rec, titulo: p.rec.concepto || TIPOS_MOV[p.rec.tipo],
      }));
      const tarjetas = cuentasActivas().filter((c) => c.tipo === 'credito').map((c) => ({ c, t: tarjeta(c) }))
        .filter((x) => x.t.porPagar > 0)
        .map((x) => ({ clase: 'tarjeta', id: x.c.id, fecha: x.t.fechaLimite, vencido: !!x.t.vencido, monto: x.t.porPagar, cuenta: x.c, titulo: x.c.nombre }));
      return fijos.concat(tarjetas).sort(porFecha);
    });
  }
  const porFecha = (a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999');
  const esCobro = (p) => p.clase === 'fijo' && p.rec.tipo === 'ingreso';

  /* Tarjetas que todavía no piden pago: van a la vista con los demás, pero no suman ni cuentan como pendientes. */
  function tarjetasPorCortar() {
    return de('por cortar', (hoy) => cuentasActivas().filter((c) => c.tipo === 'credito').flatMap((c) => {
      const t = tarjeta(c);
      const x = { clase: 'por-cortar', id: c.id, titulo: c.nombre };
      if (c.diaCorte == null) return t.deuda > 0 ? [x] : [];
      if (t.porPagar > 0) return [];
      const alCorte = N.estadoTarjeta(c, estado.movs, t.corteSiguiente);
      const cabe = !alCorte.fechaLimite || alCorte.fechaLimite <= N.sumarDias(hoy, 30);
      return alCorte.porPagar > 0 && cabe ? [Object.assign(x, { corte: t.corteSiguiente, fecha: alCorte.fechaLimite, monto: alCorte.porPagar })] : [];
    }));
  }

  /* Cuánto se puede gastar al día en lo demás: del mes en curso se apartan los pagos fijos que todavía salen de los mismos topes. */
  function ritmoPresupuesto(mes) {
    const p = presupuestoMes(mes);
    const fijos = mes !== mesHoy() || p.porDia == null ? 0 : suma(proximosPagos().filter((x) => x.clase === 'fijo' && x.rec.tipo === 'gasto'
      && N.mesDe(x.fecha) === mes && p.filas.some((f) => f.categoria.id === x.rec.categoria)), (x) => x.monto);
    return { fijos, porDia: fijos ? Math.max(0, Math.floor((p.restante - fijos) / p.diasRestantes)) : p.porDia };
  }

  // ==========================================================================
  // Avisos
  // ==========================================================================

  let avisoSuave = null;
  /* `regreso`: ruta a la que vuelve el foco al cerrarse; si viene, el aviso lo recibe al salir (ver regresoDeFoco). */
  function avisar({ texto, acciones = [], tono = '', dura = 7000, regreso = null }) {
    // La hoja abierta tapa lo de atrás. Las acciones se quedan allá: abrirían otra hoja encima de lo que se está escribiendo.
    const zona = (ui.hoja && !acciones.length && $('#avisos-hoja')) || $('#avisos');
    const nacio = tienda;
    const nodo = doc.createElement('div');
    nodo.className = `aviso ${tono}`;
    const p = doc.createElement('p');
    p.textContent = texto;
    nodo.append(p);
    let reloj = 0;
    const cerrar = () => {
      clearTimeout(reloj);
      const conFoco = nodo.contains(doc.activeElement);
      nodo.remove();
      if (avisoSuave && avisoSuave.nodo === nodo) avisoSuave = null;
      if (conFoco) ((regreso && $(regreso)) || $(ui.hoja ? '#hoja-titulo' : '#contenido')).focus({ preventScroll: true });
    };
    const contar = () => { clearTimeout(reloj); if (dura) reloj = setTimeout(cerrar, dura); };
    acciones.concat(dura ? [] : [{ texto: 'Cerrar', hacer() {} }]).forEach((a) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = a.texto;
      // Las acciones escriben en la tienda de ese momento: un aviso del ejemplo no debe tocar los datos de verdad.
      b.addEventListener('click', () => { cerrar(); if (tienda === nacio) a.hacer(); });
      nodo.append(b);
    });
    nodo.addEventListener('pointerenter', () => clearTimeout(reloj));
    nodo.addEventListener('pointerleave', contar);
    nodo.addEventListener('focusin', () => clearTimeout(reloj));
    nodo.addEventListener('focusout', contar);
    nodo.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); cerrar(); } });
    if (dura) {
      if (avisoSuave) avisoSuave.cerrar();
      avisoSuave = { nodo, cerrar };
    }
    zona.append(nodo);
    contar();
    if (regreso && !ui.hoja && !esCampo(doc.activeElement)) $('button', nodo).focus();
    return { cerrar, decir(t) { p.textContent = t; } };
  }
  function quitarAvisos() {
    if (avisoSuave) avisoSuave.cerrar();
    $('#avisos').replaceChildren();
  }
  const sacarAvisosDeLaHoja = () => $('#avisos').append(...$$('#avisos-hoja .aviso'));

  let conTeclado = false; // si la última acción se dio con Enter o Espacio
  /* Al borrar con teclado, el botón usado desaparece y el aviso queda al final del documento: Deshacer recibe el foco y luego lo devuelve a la fila de junto. */
  function regresoDeFoco() {
    if (!conTeclado) return null;
    const n = doc.activeElement;
    const iguales = n.dataset.accion ? $$(`#contenido [data-accion="${n.dataset.accion}"]`) : [];
    const i = iguales.indexOf(n);
    const junto = i < 0 ? null : iguales[i + 1] || iguales[i - 1];
    return junto ? rutaDeFoco(junto) : '#contenido';
  }
  const SIN_REINTENTAR = ['mes_lleno', 'datos_invalidos', 'no_existe', 'cuenta_con_movimientos', 'sin_cuenta', 'cerrada'];

  /* Manda una escritura. La hoja ya se cerró, así que si falla el aviso se queda, con lo tecleado a un toque. */
  function mandar(tarea, { fallo = 'No se guardó el cambio', editar } = {}) {
    return Promise.resolve().then(tarea).then(() => true, (err) => {
      // Si la tienda se quedó con el cambio para reenviarlo, la franja de arriba ya lo dice y trae su Reintentar.
      // Puede haber franja por otro cambio: lo que decide es este error, no que haya una puesta.
      if (err && err.porReenviar) return false;
      const acciones = [];
      if (!err || !SIN_REINTENTAR.includes(err.codigo)) acciones.push({ texto: 'Reintentar', hacer: () => mandar(tarea, { fallo, editar }) });
      if (editar) acciones.push({ texto: 'Editar', hacer: editar });
      avisar({ texto: `${fallo}. ${(err && err.mensaje) || 'Revisa tu conexión.'}`, acciones, tono: 'malo', dura: 0 });
      return false;
    });
  }

  // ==========================================================================
  // Dibujo: marcos fijos y partes que se actualizan solas
  // ==========================================================================

  const pintado = new WeakMap();
  const esCampo = (n) => n.matches('textarea, select, input:not([type="radio"]):not([type="checkbox"]):not([type="file"])');
  const porRepintar = new Set();

  function rutaDeFoco(n) {
    if (n.id) return `#${CSS.escape(n.id)}`;
    if (!n.dataset.accion) return null;
    return ['accion', 'id', 'valor', 'fecha'].filter((k) => n.dataset[k] != null).map((k) => `[data-${k}="${CSS.escape(n.dataset[k])}"]`).join('');
  }

  /* Cambia el contenido solo si es distinto, nunca debajo de un campo con foco, y devuelve el foco al mismo botón. */
  function poner(nodo, html) {
    const nuevo = plano(html);
    if (pintado.get(nodo) === nuevo) return;
    const foco = doc.activeElement;
    let ruta = null;
    if (foco && foco !== nodo && nodo.contains(foco)) {
      if (esCampo(foco)) { porRepintar.add(nodo); return; }
      ruta = rutaDeFoco(foco);
    }
    nodo.innerHTML = nuevo;
    pintado.set(nodo, nuevo);
    if (ruta) { const n = nodo.querySelector(ruta); if (n) n.focus({ preventScroll: true }); }
  }

  function fallaDeVista(err) {
    if (raiz.console) raiz.console.error(err);
    return h`<div class="vacio malo">
      <p><strong>Esta parte no se pudo mostrar.</strong> Tus datos siguen guardados. Puedes bajar un respaldo y recargar la página.</p>
      <p class="error-tecnico">${(err && err.message) || err}</p>
      <p><button type="button" class="boton" data-accion="respaldar">${ic('importar')}Descargar respaldo</button></p>
    </div>`;
  }

  function pintarPartes(zona, partes) {
    // Una parte puede traer otras dentro, así que se busca de nuevo después de cada una.
    const vistas = new Set();
    let n;
    while ((n = $$('[data-parte]', zona).find((x) => !vistas.has(x)))) {
      vistas.add(n);
      const f = partes[n.dataset.parte];
      if (!f) continue;
      let html;
      try { html = f(); } catch (err) { html = fallaDeVista(err); }
      poner(n, html);
    }
  }

  let montada = '';
  function montar(zona, clave, marco) {
    if (montada === clave) return false;
    montada = clave;
    try { zona.innerHTML = plano(marco()); } catch (err) { zona.innerHTML = plano(fallaDeVista(err)); }
    raiz.scrollTo(0, 0);
    return true;
  }

  function vistaActual() {
    if (situacion.fase === 'sin-cuenta') return 'sin-cuenta';
    // La tienda no entrega estado hasta tener una foto confirmada: sin cuentas aquí es de verdad alguien nuevo.
    if (!estado) return 'espera';
    return estado.cuentas.length ? ui.vista : 'bienvenida';
  }

  let enCola = false;
  let presionado = false; // redibujar entre que se presiona y se suelta el ratón cambiaría el botón, y el clic se perdería
  function pintar() {
    if (enCola) return;
    enCola = true;
    // Dentro de un marco o en segundo plano los cuadros de animación pueden tardar un segundo: gana el que llegue antes.
    const siFalta = () => { if (enCola && !presionado) pintarYa(); };
    raiz.requestAnimationFrame(siFalta);
    setTimeout(siFalta, 32);
  }
  function pintarYa() {
    enCola = false;
    const clave = vistaActual();
    const vista = VISTAS[clave];
    const zona = $('#contenido');
    const suelta = clave === 'bienvenida' || clave === 'espera' || clave === 'sin-cuenta';
    $('#armazon').classList.toggle('suelta', suelta);
    $('#barra').hidden = suelta;
    doc.body.classList.toggle('suelta', suelta);
    montar(zona, clave, vista.marco);
    pintarPartes(zona, vista.partes || {});
    try { if (vista.despues) vista.despues(zona); } catch (err) { if (raiz.console) raiz.console.error(err); }
    pintarMarco();
    if (ui.hoja) pintarHoja();
  }

  function pintarMarco() {
    $$('[data-vista]').forEach((a) => {
      if (a.dataset.vista === ui.vista) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('#barra-mas').classList.toggle('activa', !['inicio', 'movimientos', 'presupuesto'].includes(ui.vista));
    const vencidos = estado ? proximosPagos().filter((p) => p.vencido).length : 0;
    $$('[data-pagos]').forEach((n) => {
      n.hidden = !vencidos;
      n.textContent = vencidos;
      n.setAttribute('aria-label', plural(vencidos, 'pendiente de revisar', 'pendientes de revisar'));
    });
    poner($('#riel-pie'), pieDeRiel());
    poner($('#franjas'), franjas());
    pintarPulso();
  }

  const pieDeRiel = () => {
    if (situacion.modo === 'nube') return 'Guardado en tu cuenta de Claude. Solo tú lo ves.';
    if (situacion.modo === 'local') return app().alojada ? 'Guardado solo en este equipo.' : 'Guardado en este navegador.';
    return '';
  };

  function franjas() {
    const f = [];
    if (enEjemplo) {
      f.push(h`<div class="franja de-ejemplo"><p><strong>Datos de ejemplo.</strong> Nada se guarda.</p>
        <button type="button" class="boton chico" data-accion="salir-ejemplo">Empezar con mis datos</button></div>`);
    }
    if (situacion.error) {
      f.push(h`<div class="franja mala" role="alert">${ic('alerta')}<p>${situacion.error.mensaje || 'Algo no se guardó.'}</p>
        ${situacion.error.reintentar && h`<button type="button" class="boton chico" data-accion="reintentar">Reintentar</button>`}</div>`);
    } else if (estado && estado.cuentas.length && situacion.desactualizado) {
      f.push(h`<div class="franja"><p>Mostrando la última copia de este dispositivo. Buscando lo más reciente…</p></div>`);
    }
    if (enRiesgo() && !enEjemplo && estado && estado.cuentas.length && ui.vista !== 'ajustes') {
      f.push(h`<div class="franja"><p>Si pasas un tiempo sin abrirla, Safari puede borrar tus datos. Instálala para evitarlo.</p>${boton('ver-en-ajustes', 'Ver cómo', { clase: 'chico', valor: 'instalar' })}</div>`);
    }
    if (enSafariMac() && !enEjemplo && estado && estado.cuentas.length && ui.vista !== 'ajustes') {
      f.push(h`<div class="franja"><p>Si pasas un tiempo sin abrirla, Safari puede borrar tus datos. En Mac usa Chrome o Edge.</p>${boton('ver-en-ajustes', 'Ver más', { clase: 'chico', valor: 'donde' })}</div>`);
    }
    if (app().nueva) f.push(h`<div class="franja"><p>Hay una versión nueva de la app.</p>${boton('actualizar-app', 'Actualizar', { clase: 'chico' })}</div>`);
    return f;
  }

  /* «Guardando…» solo si tarda: en una escritura normal parpadearía sin decir nada útil. */
  let relojPulso = 0;
  let guardando = false;
  function pintarPulso() {
    const n = $('#pulso');
    const hay = situacion.pendientes > 0 && !situacion.error;
    if (hay === guardando) return;
    guardando = hay;
    clearTimeout(relojPulso);
    if (hay) relojPulso = setTimeout(() => { n.textContent = 'Guardando…'; n.classList.add('visible'); }, 350);
    else if (n.classList.contains('visible')) {
      n.textContent = situacion.error ? '' : 'Guardado';
      relojPulso = setTimeout(() => n.classList.remove('visible'), 1200);
    }
  }

  // ==========================================================================
  // Piezas compartidas entre vistas
  // ==========================================================================

  const boton = (accion, texto, { icono, clase = '', id, valor, fecha } = {}) => h`<button type="button" class="boton ${clase}" data-accion="${accion}"
    ${id != null && h`data-id="${id}"`} ${valor != null && h`data-valor="${valor}"`} ${fecha != null && h`data-fecha="${fecha}"`}>${icono && ic(icono)}${texto}</button>`;
  const enlace = (accion, texto, op) => boton(accion, texto, Object.assign({}, op, { clase: `texto ${(op && op.clase) || ''}` }));
  const botonIcono = (accion, icono, etiqueta, { id, valor, fecha, clase = '' } = {}) => h`<button type="button" class="solo-icono ${clase}" data-accion="${accion}"
    ${id != null && h`data-id="${id}"`} ${valor != null && h`data-valor="${valor}"`} ${fecha != null && h`data-fecha="${fecha}"`} aria-label="${etiqueta}" title="${etiqueta}">${ic(icono)}</button>`;

  function selectorMes() {
    const mes = mesVista();
    return h`<div class="mes" role="group" aria-label="Mes">
      ${botonIcono('mes', 'atras', 'Mes anterior', { valor: -1 })}
      <span class="mes-nombre">${mayus(nombreMes(mes, true))}</span>
      ${botonIcono('mes', 'adelante', 'Mes siguiente', { valor: 1 })}
      ${mes !== mesHoy() && enlace('mes', 'Ir a hoy', { valor: 0 })}
    </div>`;
  }

  const medidor = (razon, { clase = '', marca, etiqueta } = {}) => h`<div class="medidor ${clase}" role="img" aria-label="${etiqueta || pct(razon)}">
    <span style="width:${ancho(razon)}"></span>${marca != null && h`<i style="left:${ancho(marca)}"></i>`}</div>`;

  const vacio = (titulo, texto, acciones) => h`<div class="vacio"><h2>${titulo}</h2><p>${texto}</p>${acciones && h`<p class="acciones">${acciones}</p>`}</div>`;

  const tablaAlterna = (clave, cabezas, filas) => h`<details class="tabla-alterna" data-abierto="${clave}" ${ui.abiertos[clave] && h`open`}><summary>Ver tabla</summary>
    <div class="desliza"><table><thead><tr>${cabezas.map((c, i) => h`<th scope="col" ${i > 0 && h`class="num"`}>${c}</th>`)}</tr></thead>
    <tbody>${filas.map((f) => h`<tr>${f.map((c, i) => (i ? h`<td class="num">${c}</td>` : h`<th scope="row">${c}</th>`))}</tr>`)}</tbody></table></div></details>`;

  /* Cómo se lee un movimiento desde afuera: signo e icono, nunca solo color. */
  function montoDeFila(m, monto, cuentaId) {
    if (m.tipo === 'gasto') return { texto: oculto() ? din(0) : `−${din(monto)}`, clase: '' };
    if (m.tipo === 'ingreso') return { texto: conSigno(monto), clase: 'entra' };
    if (m.tipo === 'ajuste') return { texto: monto > 0 ? conSigno(monto) : `${oculto() ? '' : '−'}${din(Math.abs(monto))}`, clase: '' };
    const efecto = cuentaId ? N.efectoEnCuenta(m, cuentaId) : 0;
    if (efecto > 0) return { texto: conSigno(monto), clase: '' };
    if (efecto < 0) return { texto: `${oculto() ? '' : '−'}${din(monto)}`, clase: '' };
    return { texto: din(monto), clase: 'neutro' };
  }

  function tituloMov(m) {
    if (m.concepto) return m.concepto;
    if (m.tipo === 'transferencia') return `A ${nombreCuenta(m.cuentaDestino)}`;
    if (m.tipo === 'ajuste') return 'Ajuste de saldo';
    return nombreCategoria(m.categoria);
  }

  function filaMov(f, { fecha = false, acciones = false, cuentaId = '' } = {}) {
    const m = f.mov;
    const cat = categoriaDe(m.categoria);
    const icono = m.tipo === 'transferencia' ? 'transferencia' : m.tipo === 'ajuste' ? 'ajuste' : iconoCategoria(cat);
    const monto = montoDeFila(m, f.monto, cuentaId);
    const detalle = [
      m.tipo === 'transferencia' ? `${nombreCuenta(m.cuenta)} a ${nombreCuenta(m.cuentaDestino)}` : m.tipo === 'ajuste' ? 'Ajuste de saldo' : cat.nombre,
      m.tipo !== 'transferencia' && nombreCuenta(m.cuenta),
      f.n > 1 && (f.completo ? `${f.n} meses sin intereses` : `${f.k} de ${f.n}, compra de ${din(m.monto)}`),
      fecha && fechaRelativa(f.fecha),
      !fecha && f.fecha > hoyF() && 'programado',
    ].filter(Boolean).join(' · ');
    const titulo = tituloMov(m);
    return h`<li class="mov">
      <button type="button" class="mov-abrir" data-accion="editar-mov" data-id="${m.id}" data-valor="${f.k}">
        <span class="mov-icono">${ic(icono)}</span>
        <span class="mov-texto"><span class="mov-titulo">${titulo}</span><span class="mov-detalle">${detalle}</span></span>
        <span class="monto ${monto.clase}">${monto.texto}</span>
      </button>
      ${acciones && h`<span class="mov-acciones">${botonIcono('duplicar-mov', 'duplicar', `Duplicar ${titulo}`, { id: m.id })}${botonIcono('borrar-mov', 'borrar', `Borrar ${titulo}`, { id: m.id })}</span>`}
    </li>`;
  }

  const filaPorCortar = (x) => h`<li class="pago"><span class="mov-icono">${ic('credito')}</span>
    <span class="mov-texto"><span class="mov-titulo">${x.titulo}</span>
      <span class="mov-detalle">${x.corte ? `Corta el ${fechaCorta(x.corte)}${x.fecha ? ` y se paga el ${fechaCorta(x.fecha)}` : ', sin fecha límite'}` : 'Tiene deuda y le faltan sus fechas'}</span></span>
    <span class="monto">${x.corte && `Van ${din(x.monto)}`}</span>
    ${!x.corte && h`<span class="pago-acciones">${boton('editar-cuenta', 'Agregar fechas', { id: x.id, clase: 'chico' })}</span>`}</li>`;

  function filaPago(p) {
    if (p.clase === 'por-cortar') return filaPorCortar(p);
    const esTarjeta = p.clase === 'tarjeta';
    // De un pago fijo solo se sabe que no está registrado; vencer, vence la tarjeta.
    const cuando = p.fecha ? (p.vencido ? `${esTarjeta ? 'Venció' : 'Tocaba'} ${cuandoVence(p.fecha)}` : `${mayus(cuandoVence(p.fecha))}, ${fechaCorta(p.fecha)}`) : 'Sin fecha límite';
    const urge = p.vencido && !esCobro(p);
    const cuenta = esTarjeta ? (p.vencido ? 'Puede generar intereses, estimado' : 'Para no generar intereses, estimado')
      : p.rec.tipo === 'transferencia' ? `${nombreCuenta(p.rec.cuenta)} a ${nombreCuenta(p.rec.cuentaDestino)}` : nombreCuenta(p.rec.cuenta);
    const icono = esTarjeta ? 'credito' : p.rec.tipo === 'transferencia' ? 'transferencia' : iconoCategoria(categoriaDe(p.rec.categoria));
    return h`<li class="pago ${p.vencido && 'vencido'}">
      <span class="mov-icono">${ic(icono)}</span>
      <span class="mov-texto"><span class="mov-titulo">${p.titulo}</span>
        <span class="mov-detalle">${urge && ic('alerta', 'mini')}<span class="${urge && 'malo'}">${cuando}</span> · ${cuenta}</span></span>
      <span class="monto ${esCobro(p) && 'entra'}">${esCobro(p) ? conSigno(p.monto) : din(p.monto)}</span>
      <span class="pago-acciones">${esTarjeta ? boton('pagar-tarjeta', 'Pagar', { id: p.id, clase: 'chico' }) : h`
        ${boton('registrar-pago', 'Registrar', { id: p.id, fecha: p.fecha, clase: 'chico' })}
        <span class="solo-en-pagos">${enlace('cambiar-pago', 'Cambiar monto', { id: p.id, fecha: p.fecha, clase: 'chico' })}${enlace('omitir-pago', 'Omitir', { id: p.id, fecha: p.fecha, clase: 'chico' })}</span>`}
      </span></li>`;
  }

  // ==========================================================================
  // Vista: Inicio
  // ==========================================================================

  /* El título dice lo que pasó, no el nombre de la pantalla. */
  function hallazgo() {
    const mes = mesVista();
    const actual = mesHoy();
    const previo = N.sumarMesesMes(mes, -1);
    const nombrePrevio = nombreMes(previo);
    if (mes > actual) {
      const ya = resumenEntero(mes).gastos;
      return ya ? `${mayus(nombreMes(mes))} ya trae ${din0(ya)} de gasto anotado` : `Todavía no hay nada anotado para ${nombreMes(mes)}`;
    }
    const gasto = resumen(mes).gastos;
    const enCurso = mes === actual;
    if (!gasto) return enCurso ? `Aún no anotas gastos en ${nombreMes(mes)}` : `No hay gastos anotados en ${nombreMes(mes)}`;
    const corte = N.sumarMeses(hoyF(), -1);
    const antes = enCurso ? N.resumenMes(estado.movs, previo, { hasta: corte }).gastos : resumenEntero(previo).gastos;
    const inicio = enCurso ? `Llevas ${din0(gasto)} este\u00a0mes` : `En ${nombreMes(mes)} gastaste ${din0(gasto)}`;
    if (!antes) return inicio;
    const dif = gasto - antes;
    const cola = enCurso ? `que en ${nombrePrevio} a estas alturas` : `que en ${nombrePrevio}`;
    if (Math.abs(dif) < antes * 0.01) return `${inicio}, casi lo mismo ${cola}`;
    return `${inicio}, ${oculto() ? '' : `${din0(Math.abs(dif))} `}${dif < 0 ? 'menos' : 'más'} ${cola}`;
  }

  function contextoCaptura() {
    return { hoy: hoyF(), cuentas: cuentasActivas(), categorias: estado.categorias.filter((c) => !c.archivada), movs: estado.movs, cuentaPorOmision: cuentaPorOmision() };
  }
  function interpretar(texto) {
    if (!texto.trim()) return null;
    const r = N.interpretarCaptura(texto, contextoCaptura());
    if (!r) return r;
    // Se elige solo cuando no se reconoció ninguna, y vale mientras se siga escribiendo ese mismo concepto.
    const elegida = ui.capturaCategoria;
    if (elegida && r.tipo === 'gasto' && !r.categoria && plano1(r.concepto).startsWith(elegida.concepto)) r.categoria = elegida.id;
    // Un ingreso o un pago de tarjeta sin cuenta dicha va a la de débito; la vista previa lo muestra antes de guardar.
    const dudosa = r.pistas && r.pistas.cuentasPosibles.length;
    if (!r.cuenta && !dudosa && r.monto && (r.tipo === 'ingreso' || (r.tipo === 'transferencia' && r.cuentaDestino))) {
      const debito = cuentasActivas().find((c) => c.tipo === 'debito' && c.id !== r.cuentaDestino);
      if (debito) return Object.assign({}, r, { cuenta: debito.id, faltante: null, ok: true });
    }
    return r;
  }

  /* Cuentas que arrancan después de ese día: lo de antes ya venía en su saldo inicial y no lo mueve. */
  const cuentasSinMover = (m) => [m.cuenta, m.tipo === 'transferencia' && m.cuentaDestino].map((id) => id && mapaCuentas().get(id)).filter((c) => c && m.fecha < c.fechaInicial);
  function notaDeArranque(m) {
    const antes = cuentasSinMover(m);
    if (!antes.length) return '';
    const cuando = (c) => (c.fechaInicial === hoyF() ? 'hoy' : `el ${fechaCorta(c.fechaInicial)}`);
    return antes.length > 1 ? `No cambia los saldos: ${antes[0].nombre} arranca ${cuando(antes[0])} y ${antes[1].nombre} ${cuando(antes[1])}`
      : `No cambia el saldo de ${antes[0].nombre}: arranca ${cuando(antes[0])}`;
  }

  const EJEMPLOS_CAPTURA = ['tacos 180 ayer', 'gasolina $900 el lunes', '+15000 nómina', 'pantalla 12000 a 12 msi'];
  function vistaPreviaCaptura() {
    const r = interpretar(ui.captura);
    if (!r) {
      return h`<div class="previa-pista"><p>Escribe qué fue y cuánto. Por ejemplo</p>
        <p class="previa-ejemplos">${EJEMPLOS_CAPTURA.map((t) => h`<button type="button" data-accion="usar-ejemplo" data-valor="${t}">${t}</button>`)}</p></div>`;
    }
    if (r.faltante === 'monto') return h`<p class="previa-falta">${mayus(r.concepto || 'Movimiento')}. Falta el monto.</p>`;
    const partes = [];
    if (r.tipo === 'transferencia') {
      partes.push(r.cuenta && r.cuentaDestino ? `${nombreCuenta(r.cuenta)} a ${nombreCuenta(r.cuentaDestino)}` : 'falta decir entre qué cuentas');
    } else {
      partes.push(r.categoria ? nombreCategoria(r.categoria) : 'sin categoría');
      partes.push(r.cuenta ? nombreCuenta(r.cuenta) : !r.msi ? 'falta la cuenta'
        : cuentasActivas().some((c) => c.tipo === 'credito') ? 'falta la tarjeta' : 'falta la tarjeta con la que compraste; agrégala en Cuentas');
    }
    partes.push(fechaRelativa(r.fecha));
    if (r.msi) {
      const p = N.parcialidades({ id: 'x', tipo: 'gasto', monto: r.monto, fecha: r.fecha, msi: r.msi });
      partes.push(`${r.msi} pagos de ${dinForma(p[p.length - 1].monto)}`);
    }
    const icono = r.tipo === 'transferencia' ? 'transferencia' : iconoCategoria(categoriaDe(r.categoria));
    const nota = notaDeArranque(r);
    return h`<p class="previa">${ic(icono)}<span><strong>${TIPOS_MOV[r.tipo]} de ${dinForma(r.monto)}</strong>${partes.map((t) => h` · ${t}`)}${r.concepto && h`<span class="previa-concepto">${mayus(r.concepto)}</span>`}</span></p>
      ${nota && h`<p class="previa-nota">${nota}.</p>`}
      ${r.ok && r.tipo === 'gasto' && !r.categoria && h`<p class="previa-categorias"><span>¿En qué categoría?</span>
        ${categoriasPorUso('gasto').slice(0, 5).map((c) => h`<button type="button" data-accion="categoria-captura" data-valor="${c.id}">${c.nombre}</button>`)}</p>`}`;
  }

  function opcionesAcumulado() {
    const mes = mesVista();
    const previo = N.sumarMesesMes(mes, -1);
    const hoy = hoyF();
    const dias = N.diasDelMes(mes);
    const completa = N.serieAcumulada(estado.movs, mes);
    const este = completa.map((v, i) => (mes === mesHoy() && i + 1 > N.partes(hoy).d ? null : v));
    const antes = N.serieAcumulada(estado.movs, previo);
    const largo = Math.max(dias, antes.length);
    const rellenar = (s) => Array.from({ length: largo }, (_, i) => (i < s.length ? s[i] : null));
    const p = presupuestoMes(mes);
    const { total } = p;
    // La línea suma todo el gasto; si hay gasto en categorías sin tope, decir solo «Presupuesto» haría ver un exceso que no existe.
    const nombreTope = !p.fuera.total ? 'Presupuesto' : p.filas.length === 1 ? `Tope de ${p.filas[0].categoria.nombre}` : `Tope de ${plural(p.filas.length, 'categoría', 'categorías')}`;
    const series = [{ nombre: mes === mesHoy() ? 'Este mes' : mayus(nombreMes(mes)), valores: rellenar(este), clase: 'gasto', area: true }];
    const ultimo = este.reduce((u, v) => (v == null ? u : v), 0);
    series[0].final = din0(ultimo);
    const hayPrevio = antes.some((v) => v > 0);
    if (hayPrevio) series.push({ nombre: mayus(nombreMes(previo)), valores: rellenar(antes), clase: 'contexto', final: mayus(nombreMes(previo)) });
    const mayor = Math.max(total, ...completa, ...antes);
    return {
      hay: completa.some((v) => v > 0) || hayPrevio,
      op: {
        etiquetas: Array.from({ length: largo }, (_, i) => `Día ${i + 1}`),
        marcasX: [1, 8, 15, 22, largo].map((d) => ({ i: d - 1, texto: String(d) })),
        series,
        referencia: total ? { valor: total, texto: `${nombreTope} ${din0(total)}`, nombre: nombreTope } : null,
        formato: din0, formatoEje: ejeDinero(mayor), unidad: 100, alto: 300,
        descripcion: `Gasto acumulado por día en ${nombreMes(mes)}: ${din0(ultimo)}. Usa las flechas para leer día por día.`,
      },
      este, antes, previo, mes,
    };
  }

  const vistaInicio = {
    marco: () => h`
      <header class="cabeza ancho">
        <div class="cabeza-linea" data-parte="mes"></div>
        <h1 class="hallazgo" data-parte="titulo"></h1>
      </header>
      <section class="banda" aria-label="Captura rápida">
        <form class="ancho captura" data-forma="captura" autocomplete="off">
          <label for="captura">Anota un movimiento</label>
          <div class="captura-linea">
            <input id="captura" name="captura" type="text" data-ui="captura" value="${ui.captura}" placeholder="tacos 180 ayer" enterkeyhint="done" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="160">
            <button type="submit" class="boton claro">Guardar</button>
          </div>
          <div class="captura-previa" data-parte="previa" aria-live="polite"></div>
        </form>
      </section>
      <div class="ancho">
        <div class="principal">
          <section class="principal-grafica" aria-labelledby="t-acumulado">
            <h2 id="t-acumulado">Gasto acumulado del mes</h2>
            <div class="grafica" id="g-acumulado"></div>
            <div data-parte="bajo-grafica"></div>
          </section>
          <section class="cifras" aria-label="Cifras del mes" data-parte="cifras"></section>
        </div>
        <div class="dos">
          <section aria-labelledby="t-enque" data-parte="categorias"></section>
          <section aria-labelledby="t-proximos" data-parte="proximos"></section>
        </div>
        <div class="dos">
          <section aria-labelledby="t-cuentas" data-parte="cuentas"></section>
          <section aria-labelledby="t-ultimos" data-parte="ultimos"></section>
        </div>
      </div>`,
    partes: {
      mes: () => h`${selectorMes()}${botonIcono('ocultar-montos', oculto() ? 'ojo-no' : 'ojo', oculto() ? 'Mostrar montos' : 'Ocultar montos')}`,
      titulo: () => hallazgo(),
      previa: () => vistaPreviaCaptura(),
      'bajo-grafica': () => {
        const g = opcionesAcumulado();
        if (!g.hay) {
          return h`<div class="vacio vacio-grafica"><p><strong>Aquí verás tu gasto día por día</strong>, comparado con el del mes anterior. Empieza por el último que recuerdes.</p></div>`;
        }
        return tablaAlterna('acumulado', ['Día', g.mes === mesHoy() ? 'Este mes' : mayus(nombreMes(g.mes)), mayus(nombreMes(g.previo))],
          g.op.etiquetas.map((_, i) => [i + 1, g.este[i] == null ? '' : din(g.este[i]), g.antes[i] == null ? '' : din(g.antes[i])]));
      },
      cifras: () => {
        const mes = mesVista();
        const p = presupuestoMes(mes);
        const r = mes > mesHoy() ? resumenEntero(mes) : resumen(mes);
        const porVenir = (tipo) => {
          const monto = resumenEntero(mes)[tipo] - r[tipo];
          return monto > 0 && h`<dd class="nota">${din0(monto)} más ya anotados para los próximos días</dd>`;
        };
        const ritmo = ritmoPresupuesto(mes);
        const alDia = `${din0(ritmo.porDia)} al día por ${plural(p.diasRestantes, 'día', 'días')}`;
        const pat = patrimonio();
        const pasado = p.total && p.restante < 0;
        return h`<dl>
          <div class="cifra principal-cifra ${pasado && 'malo'}">
            <dt>${!p.total ? 'Presupuesto' : pasado ? 'Te pasaste del presupuesto' : mes < mesHoy() ? 'Sobró del presupuesto' : 'Por gastar del presupuesto'}</dt>
            ${p.total ? h`<dd>${pasado && ic('alerta')}${din0(Math.abs(p.restante))}</dd>
              <dd class="nota">${p.porDia == null ? `De ${din0(p.total)} presupuestados` : !ritmo.fijos ? alDia
                : `De ahí salen ${din0(ritmo.fijos)} de pagos fijos. ${ritmo.porDia ? `Para lo demás, ${alDia}` : 'Para lo demás no queda nada'}`}${p.fuera.total > 0 && `. Aparte, ${din0(p.fuera.total)} en categorías sin tope`}</dd>`
              : h`<dd class="sin-dato">Sin presupuesto</dd><dd class="nota"><a href="#presupuesto">Hacer el de ${nombreMes(mes)}</a></dd>`}
          </div>
          <div class="cifra"><dt>Ingresos</dt><dd>${din0(r.ingresos)}</dd>${porVenir('ingresos')}</div>
          <div class="cifra"><dt>Gastos</dt><dd>${din0(r.gastos)}</dd>${porVenir('gastos')}</div>
          <div class="cifra"><dt>Patrimonio hoy</dt><dd>${din0(pat.neto)}</dd></div>
        </dl>`;
      },
      categorias: () => {
        const mes = mesVista();
        const r = mes > mesHoy() ? resumenEntero(mes) : resumen(mes);
        const filas = agruparCategorias(r.porCategoria);
        const mayor = filas.length ? filas[0].monto : 0;
        const visibles = ui.abiertos.categorias ? filas : filas.slice(0, 7);
        return h`<h2 id="t-enque">En qué se va</h2>
          ${filas.length ? h`<ul class="barras">${visibles.map((f) => h`<li><button type="button" data-accion="ver-categoria" data-id="${f.cat.id}">
            <span class="barras-nombre">${ic(iconoCategoria(f.cat))}${f.cat.nombre}</span><span class="monto">${din0(f.monto)}</span>
            <span class="barras-pista"><span style="width:${ancho(f.monto / mayor)}"></span></span></button></li>`)}</ul>
            ${filas.length > 7 && enlace('alternar', ui.abiertos.categorias ? 'Ver menos' : `Ver ${filas.length - 7} más`, { valor: 'categorias' })}`
          : h`<p class="quieto">Cuando anotes gastos, aquí se ordenan por categoría, de mayor a menor.</p>`}`;
      },
      proximos: () => {
        const tarjetas = tarjetasPorCortar();
        const lista = proximosPagos().concat(tarjetas.filter((x) => x.corte)).sort(porFecha);
        const sinFechas = tarjetas.filter((x) => !x.corte);
        const n = lista.length + sinFechas.length;
        return h`<h2 id="t-proximos">Próximos pagos y cobros</h2>
          ${n > 0 && h`<ul class="lista">${lista.slice(0, 5).concat(sinFechas).map(filaPago)}</ul>`}
          ${lista.length > 5 && h`<a class="mas" href="#pagos">Ver los ${n}</a>`}
          ${!lista.length && h`<p class="quieto">${!n && 'Nada anotado por pagar en los próximos 30 días. '}Agrega tu renta, servicios o suscripciones en <a href="#pagos">Pagos fijos</a> y te aparecen aquí antes de su fecha.</p>`}`;
      },
      cuentas: () => h`<h2 id="t-cuentas">Cuentas</h2><ul class="lista">${cuentasActivas().map((c) => h`<li><button type="button" class="mov-abrir" data-accion="opciones-cuenta" data-id="${c.id}">
          <span class="mov-icono">${ic(c.tipo)}</span><span class="mov-texto"><span class="mov-titulo">${c.nombre}</span><span class="mov-detalle">${TIPOS_CUENTA[c.tipo].nombre}</span></span>
          <span class="monto">${din(saldos().get(c.id) || 0)}</span></button></li>`)}</ul><a class="mas" href="#cuentas">Ver cuentas</a>`,
      ultimos: () => {
        const hoy = hoyF();
        const lista = estado.movs.filter((m) => m.fecha <= hoy).sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado || 0) - (a.creado || 0)).slice(0, 6);
        return h`<h2 id="t-ultimos">Últimos movimientos</h2>
          ${lista.length ? h`<ul class="lista">${lista.map((m) => filaMov({ mov: m, fecha: m.fecha, monto: m.monto, k: 1, n: m.msi || 1, completo: true }, { fecha: true }))}</ul><a class="mas" href="#movimientos">Ver todos</a>`
          : h`<p class="quieto">Todavía no hay movimientos. Anota uno en la franja de arriba: con el concepto y el monto basta.</p>`}`;
      },
    },
    despues(zona) {
      const g = opcionesAcumulado();
      const el = $('#g-acumulado', zona);
      el.hidden = !g.hay;
      if (g.hay) G.lineas(el, g.op);
    },
  };

  /* Junta en «Sin categoría» lo que apunta a una categoría que ya no existe. */
  function agruparCategorias(mapa) {
    const juntas = new Map();
    mapa.forEach((monto, id) => {
      const cat = categoriaDe(id);
      juntas.set(cat.id, (juntas.get(cat.id) || 0) + monto);
    });
    return Array.from(juntas, ([id, monto]) => ({ cat: categoriaDe(id), monto })).filter((f) => f.monto > 0).sort((a, b) => b.monto - a.monto);
  }

  // ==========================================================================
  // Vista: Movimientos
  // ==========================================================================

  const mesFiltro = () => ui.filtros.mes || mesHoy();

  function filasFiltradas() {
    const f = ui.filtros;
    return de(`filas ${JSON.stringify(f)}`, () => {
      const mes = mesFiltro();
      let filas;
      if (mes === TODOS) {
        filas = estado.movs.map((m) => ({ mov: m, fecha: m.fecha, monto: m.monto, k: 1, n: m.msi || 1, completo: true }));
      } else {
        // En un mes se ve lo que ese mes carga: de una compra a meses, solo su parcialidad.
        filas = N.cargosDelMes(estado.movs, mes).concat(
          estado.movs.filter((m) => m.tipo !== 'gasto' && N.mesDe(m.fecha) === mes).map((m) => ({ mov: m, fecha: m.fecha, monto: m.monto, k: 1, n: 1 })));
      }
      const palabras = plano1(f.texto).split(/\s+/).filter(Boolean);
      return filas.filter(({ mov: m, monto }) => {
        if (f.tipo && m.tipo !== f.tipo) return false;
        if (f.cuenta && m.cuenta !== f.cuenta && m.cuentaDestino !== f.cuenta) return false;
        if (f.categoria && ((m.tipo !== 'gasto' && m.tipo !== 'ingreso') || categoriaDe(m.categoria).id !== f.categoria)) return false;
        if (!palabras.length) return true;
        const pesos = (c) => `${(Math.abs(c) / 100).toFixed(2)} ${N.formatear(Math.abs(c), {})} ${formato(Math.abs(c))}`;
        const texto = plano1([tituloMov(m), m.categoria || m.tipo === 'gasto' ? nombreCategoria(m.categoria) : '', nombreCuenta(m.cuenta), m.cuentaDestino ? nombreCuenta(m.cuentaDestino) : '',
          TIPOS_MOV[m.tipo], pesos(monto), pesos(m.monto)].join(' '));
        return palabras.every((p) => texto.includes(p));
      }).sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.mov.creado || 0) - (a.mov.creado || 0));
    });
  }

  const totalTipo = (filas, tipo) => suma(filas, (f) => (f.mov.tipo === tipo ? f.monto : 0));

  function mesesConDatos() {
    return de(`meses ${mesFiltro()}`, (hoy) => {
      const s = new Set([N.mesDe(hoy), mesFiltro()]);
      estado.movs.forEach((m) => { s.add(N.mesDe(m.fecha)); if (m.msi) N.parcialidades(m).forEach((p) => s.add(N.mesDe(p.fecha))); });
      s.delete(TODOS);
      return Array.from(s).sort().reverse();
    });
  }

  const opcion = (valor, texto, elegido) => h`<option value="${valor}" ${valor === elegido && h`selected`}>${texto}</option>`;
  const selectorFiltro = (campo, etiqueta, opciones) => h`<label class="selector ${ui.filtros[campo] && 'puesto'}"><span class="solo-lector">${etiqueta}</span>
    <select id="filtro-${campo}" data-filtro="${campo}">${opciones}</select>${ic('abajo')}</label>`;

  const vistaMovimientos = {
    marco: () => h`
      <header class="cabeza ancho">
        <div class="cabeza-linea"><h1>Movimientos</h1>
          <div class="acciones">${enlace('importar', 'Importar', { icono: 'importar' })}${enlace('exportar-csv', 'Exportar', { icono: 'exportar' })}</div></div>
      </header>
      <div class="filtros"><div class="ancho">
        <div class="filtros-linea">
          <label class="busqueda" for="buscar">${ic('buscar')}<span class="solo-lector">Buscar</span>
            <input id="buscar" type="search" data-filtro="texto" value="${ui.filtros.texto}" placeholder="Concepto o monto" enterkeyhint="search" autocomplete="off"></label>
          <div class="filtros-selectores" data-parte="selectores"></div>
        </div>
        <div data-parte="activos"></div>
      </div></div>
      <div class="ancho"><div data-parte="lista"></div></div>`,
    partes: {
      selectores: () => h`
        ${selectorFiltro('mes', 'Mes', [opcion(TODOS, 'Todos los meses', mesFiltro()), ...mesesConDatos().map((m) => opcion(m, mayus(nombreMes(m, true)), mesFiltro()))])}
        ${selectorFiltro('tipo', 'Tipo', [opcion('', 'Todo tipo', ui.filtros.tipo), ...Object.keys(TIPOS_MOV).map((t) => opcion(t, TIPOS_MOV[t], ui.filtros.tipo))])}
        ${selectorFiltro('cuenta', 'Cuenta', [opcion('', 'Toda cuenta', ui.filtros.cuenta), ...estado.cuentas.slice().sort(porOrden).map((c) => opcion(c.id, c.nombre, ui.filtros.cuenta))])}
        ${selectorFiltro('categoria', 'Categoría', [opcion('', 'Toda categoría', ui.filtros.categoria),
          ...['gasto', 'ingreso'].map((t) => h`<optgroup label="${TIPOS_MOV[t]}">${estado.categorias.filter((c) => c.tipo === t).sort(porOrden).map((c) => opcion(c.id, c.nombre, ui.filtros.categoria))}</optgroup>`),
          opcion(N.SIN_CATEGORIA.id, N.SIN_CATEGORIA.nombre, ui.filtros.categoria)])}`,
      activos: () => {
        const f = ui.filtros;
        const chips = [
          f.texto && ['texto', `“${f.texto}”`],
          f.mes && f.mes !== mesHoy() && ['mes', f.mes === TODOS ? 'Todos los meses' : mayus(nombreMes(f.mes, true))],
          f.tipo && ['tipo', TIPOS_MOV[f.tipo]],
          f.cuenta && ['cuenta', nombreCuenta(f.cuenta)],
          f.categoria && ['categoria', nombreCategoria(f.categoria)],
        ].filter(Boolean);
        const filas = filasFiltradas();
        const partes = [plural(filas.length, 'movimiento', 'movimientos')];
        ['gasto', 'ingreso', 'transferencia'].forEach((t) => {
          const total = totalTipo(filas, t);
          if (total) partes.push(`${{ gasto: 'Gastos', ingreso: 'Ingresos', transferencia: 'Transferencias' }[t]} ${din(total)}`);
        });
        return h`<div class="filtros-pie"><p class="filtros-total">${partes.map((p, i) => h`<span>${i ? p : h`<strong>${p}</strong>`}</span>`)}</p>
          ${chips.length > 0 && h`<ul class="chips">${chips.map(([campo, texto]) => h`<li><button type="button" class="chip" data-accion="quitar-filtro" data-valor="${campo}" aria-label="Quitar filtro ${texto}">${texto}${ic('cerrar')}</button></li>`)}
            ${chips.length > 1 && h`<li>${enlace('quitar-filtro', 'Quitar todos', { valor: '*' })}</li>`}</ul>`}</div>`;
      },
      lista: () => {
        const filas = filasFiltradas();
        if (!filas.length) {
          const filtrado = ui.filtros.texto || ui.filtros.tipo || ui.filtros.cuenta || ui.filtros.categoria;
          if (filtrado) {
            return vacio('Nada con esos filtros', mesFiltro() === TODOS ? 'Prueba con otra palabra o quita algún filtro.' : `Solo se está buscando en ${nombreMes(mesFiltro())}.`,
              h`${mesFiltro() !== TODOS && boton('buscar-todos', 'Buscar en todos los meses')}${enlace('quitar-filtro', 'Quitar filtros', { valor: '*' })}`);
          }
          return vacio(`Sin movimientos en ${mesFiltro() === TODOS ? 'ningún mes' : nombreMes(mesFiltro())}`, 'Anota el primero, o trae los de tu banco desde un archivo CSV.',
            h`${boton('agregar', 'Agregar movimiento', { icono: 'mas', clase: 'lleno' })}${boton('importar', 'Importar CSV', { icono: 'importar' })}`);
        }
        const dias = [];
        filas.slice(0, ui.limite).forEach((f) => {
          const ultimo = dias[dias.length - 1];
          if (ultimo && ultimo.fecha === f.fecha) ultimo.filas.push(f);
          else dias.push({ fecha: f.fecha, filas: [f] });
        });
        // El subtotal del último día visible se calcula con el día completo aunque la lista esté cortada.
        return h`${dias.map((d) => {
          const delDia = filas.filter((f) => f.fecha === d.fecha);
          const gasto = totalTipo(delDia, 'gasto');
          const ingreso = totalTipo(delDia, 'ingreso');
          const dif = N.diasEntre(hoyF(), d.fecha);
          return h`<section class="dia"><h2><span>${dif === 0 ? 'Hoy, ' : dif === -1 ? 'Ayer, ' : dif === 1 ? 'Mañana, ' : ''}${dif >= -1 && dif <= 1 ? fechaLarga(d.fecha) : mayus(fechaLarga(d.fecha))}</span>
            <span class="dia-total">${[ingreso && `entró ${din(ingreso)}`, gasto && `gastaste ${din(gasto)}`].filter(Boolean).join(', ')}</span></h2>
            <ul class="lista">${d.filas.map((f) => filaMov(f, { acciones: true, cuentaId: ui.filtros.cuenta }))}</ul></section>`;
        })}
        ${filas.length > ui.limite && h`<p class="centro">${boton('ver-mas', `Ver ${Math.min(200, filas.length - ui.limite)} más`)}<span class="quieto">${plural(filas.length - ui.limite, 'movimiento', 'movimientos')} sin mostrar</span></p>`}`;
      },
    },
  };

  // ==========================================================================
  // Vista: Presupuesto
  // ==========================================================================

  function tituloPresupuesto(p, mes) {
    if (!p.total) return `Sin presupuesto para ${nombreMes(mes)}`;
    const pasadas = p.filas.filter((f) => f.restante < 0).length;
    if (p.restante < 0) return `Te pasaste ${din0(-p.restante)} del presupuesto de ${nombreMes(mes)}`;
    if (mes < mesHoy()) return `En ${nombreMes(mes)} te sobraron ${din0(p.restante)}`;
    if (mes > mesHoy()) return `Para ${nombreMes(mes)} tienes ${din0(p.total)}`;
    return `Te quedan ${din0(p.restante)} para ${plural(p.diasRestantes, 'día', 'días')}${pasadas ? `, con ${plural(pasadas, 'categoría excedida', 'categorías excedidas')}` : ''}`;
  }

  const vistaPresupuesto = {
    marco: () => h`
      <header class="cabeza ancho"><div class="cabeza-linea" data-parte="mes"></div><h1 class="hallazgo" data-parte="titulo"></h1></header>
      <div class="ancho"><div data-parte="total"></div><div data-parte="filas"></div><div data-parte="fuera"></div></div>`,
    partes: {
      mes: () => h`${selectorMes()}<div class="acciones">${enlace('sugerir', 'Sugerir topes')}</div>`,
      titulo: () => tituloPresupuesto(presupuestoMes(mesVista()), mesVista()),
      total: () => {
        const mes = mesVista();
        const p = presupuestoMes(mes);
        if (!p.total) {
          return vacio('Ponle un tope a lo que más se mueve', 'No hace falta presupuestar todo: con súper, comida fuera y transporte ya se nota. Cada tope vale desde el mes en que lo pones; los meses anteriores no cambian.',
            h`${boton('sugerir', 'Sugerir con mis últimos meses', { clase: 'lleno' })}${boton('nuevo-presupuesto', 'Elegir categoría', { icono: 'mas' })}`);
        }
        const ritmo = ritmoPresupuesto(mes);
        const razon = p.gastado / p.total;
        const pasado = p.restante < 0;
        const enCurso = mes === mesHoy();
        return h`<section class="total-presupuesto" aria-label="Total del mes">
          <dl class="tira">
            <div><dt>Gastado</dt><dd>${din0(p.gastado)}</dd></div>
            <div><dt>Presupuesto</dt><dd>${din0(p.total)}</dd></div>
            <div class="${pasado && 'malo'}"><dt>${pasado ? 'Excedido' : mes < mesHoy() ? 'Sobró' : 'Restante'}</dt><dd>${pasado && ic('alerta')}${din0(Math.abs(p.restante))}</dd></div>
            ${mes >= mesHoy() && h`<div><dt>Por día</dt><dd>${ritmo.porDia ? din0(ritmo.porDia) : 'Nada'}</dd></div>`}
          </dl>
          ${medidor(razon, { clase: `grande ${pasado ? 'pasado' : ''}`, marca: enCurso ? p.avance : null, etiqueta: `Gastado ${pct(razon)} del presupuesto${enCurso ? `, con ${pct(p.avance)} del mes transcurrido` : ''}` })}
          <p class="medidor-pie">${pct(razon)} gastado${enCurso && `. La marca es hoy: ha pasado ${pct(p.avance)} del mes.`}${ritmo.fijos > 0 && ` Lo de cada día ya descuenta ${din0(ritmo.fijos)} de pagos fijos que faltan.`}</p>
        </section>`;
      },
      filas: () => {
        const p = presupuestoMes(mesVista());
        if (!p.filas.length) return '';
        const filas = p.filas.slice().sort((a, b) => b.razon - a.razon);
        return h`<section aria-labelledby="t-porcat"><div class="seccion-cabeza"><h2 id="t-porcat">Por categoría</h2>${enlace('nuevo-presupuesto', 'Agregar categoría', { icono: 'mas' })}</div>
          <ul class="presupuestos">${filas.map((f) => {
            const pasado = f.restante < 0;
            const razon = f.presupuesto ? f.gastado / f.presupuesto : 1;
            return h`<li><button type="button" data-accion="editar-presupuesto" data-id="${f.categoria.id}">
              <span class="barras-nombre">${ic(iconoCategoria(f.categoria))}${f.categoria.nombre}</span>
              ${medidor(razon, { clase: pasado ? 'pasado' : '', etiqueta: `${pct(razon)} gastado` })}
              <span class="presupuesto-gasto"><strong>${din0(f.gastado)}</strong> de ${din0(f.presupuesto)}</span>
              <span class="presupuesto-resta ${pasado && 'malo'}">${pasado ? h`${ic('alerta', 'mini')}Excedido ${din0(-f.restante)}` : f.restante === 0 ? 'Justo en el tope' : `${mesVista() < mesHoy() ? 'Sobraron' : 'Quedan'} ${din0(f.restante)}`}</span>
            </button></li>`;
          })}</ul></section>`;
      },
      fuera: () => {
        const p = presupuestoMes(mesVista());
        if (!p.fuera.filas.length) return '';
        return h`<section aria-labelledby="t-fuera"><div class="seccion-cabeza"><h2 id="t-fuera">Fuera de presupuesto</h2><span class="monto">${din0(p.fuera.total)}</span></div>
          <ul class="lista">${p.fuera.filas.slice().sort((a, b) => b.gastado - a.gastado).map((f) => {
            const esSin = f.categoria.id === N.SIN_CATEGORIA.id;
            return h`<li class="pago"><span class="mov-icono">${ic(iconoCategoria(f.categoria))}</span>
              <span class="mov-texto"><span class="mov-titulo">${f.categoria.nombre}</span></span><span class="monto">${din0(f.gastado)}</span>
              <span class="pago-acciones">${esSin ? enlace('ver-categoria', 'Ver cuáles', { id: f.categoria.id, clase: 'chico' }) : enlace('editar-presupuesto', 'Poner tope', { id: f.categoria.id, clase: 'chico' })}</span></li>`;
          })}</ul></section>`;
      },
    },
  };

  // ==========================================================================
  // Vista: Cuentas
  // ==========================================================================

  const GRUPOS_CUENTA = [
    { nombre: 'Efectivo y débito', tipos: ['efectivo', 'debito'] },
    { nombre: 'Ahorro e inversión', tipos: ['ahorro', 'inversion'] },
    { nombre: 'Tarjetas de crédito', tipos: ['credito'] },
    { nombre: 'Préstamos', tipos: ['prestamo'] },
  ];

  function filaTarjeta(c) {
    const t = tarjeta(c);
    const conCorte = c.diaCorte != null;
    return h`<li class="tarjeta">
      <div class="tarjeta-cabeza">
        <button type="button" class="mov-abrir" data-accion="opciones-cuenta" data-id="${c.id}">
          <span class="mov-icono">${ic('credito')}</span>
          <span class="mov-texto"><span class="mov-titulo">${c.nombre}</span><span class="mov-detalle">${t.aFavor > 0 ? 'Saldo a favor' : 'Debes hoy'}</span></span>
          <span class="monto cifra-media">${din(t.aFavor > 0 ? t.aFavor : t.deuda)}</span>
        </button>
      </div>
      ${c.limite != null && h`<div class="tarjeta-uso">${medidor(t.uso || 0, { clase: t.disponible < 0 ? 'pasado' : '', etiqueta: `${pct(t.uso || 0)} del límite usado` })}
        <p class="medidor-pie">${pct(t.uso || 0)} de ${din0(c.limite)}. ${t.disponible < 0 ? h`<span class="malo">${ic('alerta', 'mini')}Sobregirada ${din0(-t.disponible)}</span>` : `Disponible ${din0(t.disponible)}`}</p></div>`}
      ${conCorte ? h`<dl class="tarjeta-datos">
          <div class="${t.vencido && 'malo'}"><dt>${t.vencido ? 'Sin pagar, según lo anotado' : 'Para no generar intereses'}</dt><dd>${t.porPagar > 0 ? din(t.porPagar) : 'Cubierto'}</dd>
            <dd class="nota">${t.porPagar > 0 ? (t.fechaLimite ? h`${t.vencido && ic('alerta', 'mini')}${t.vencido ? `Venció ${cuandoVence(t.fechaLimite)}. Tu banco puede cobrarte intereses` : `Paga a más tardar el ${fechaCorta(t.fechaLimite)}`}` : 'Agrega el día límite de pago') : 'del último corte'}</dd></div>
          <div><dt>Último corte</dt><dd>${fechaCorta(t.corteAnterior)}</dd><dd class="nota">el que sigue, ${fechaCorta(t.corteSiguiente)}</dd></div>
          <div><dt>Meses sin intereses</dt><dd>${t.msiPorFacturar ? din(t.msiPorFacturar) : 'Nada'}</dd><dd class="nota">por facturar</dd></div>
        </dl><p class="estimado">Estimado con lo que has anotado. Tu estado de cuenta manda.</p>`
        : h`<p class="quieto">Agrega el día de corte y el de pago para saber cuánto pagar y cuándo. ${enlace('editar-cuenta', 'Agregar fechas', { id: c.id, clase: 'chico' })}</p>`}
      <p class="acciones">${boton('pagar-tarjeta', 'Pagar', { id: c.id, clase: 'chico' })}${enlace('ver-cuenta', 'Ver movimientos', { id: c.id, clase: 'chico' })}${enlace('actualizar-saldo', 'Actualizar saldo', { id: c.id, clase: 'chico' })}</p>
    </li>`;
  }

  const vistaCuentas = {
    marco: () => h`
      <header class="cabeza ancho"><div class="cabeza-linea"><p class="rotulo">Cuentas</p>
        <div class="acciones">${enlace('nueva-cuenta', 'Agregar cuenta', { icono: 'mas' })}</div></div>
        <h1 class="hallazgo" data-parte="titulo"></h1></header>
      <div class="ancho"><div data-parte="tira"></div><div data-parte="grupos" class="grupos"></div><div data-parte="archivadas"></div></div>`,
    partes: {
      titulo: () => {
        const p = patrimonio();
        return p.neto >= 0 ? `Tu patrimonio es de ${din0(p.neto)}` : `Debes ${din0(-p.neto)} más de lo que tienes`;
      },
      tira: () => {
        const p = patrimonio();
        return h`<dl class="tira tira-dos"><div><dt>Lo que tienes</dt><dd>${din0(p.activos)}</dd></div><div><dt>Lo que debes</dt><dd>${din0(p.deudas)}</dd></div></dl>`;
      },
      grupos: () => {
        const activas = cuentasActivas();
        if (!activas.length) return vacio('Todas tus cuentas están archivadas', 'Reactiva una o agrega otra para seguir anotando.', boton('nueva-cuenta', 'Agregar cuenta', { icono: 'mas', clase: 'lleno' }));
        return GRUPOS_CUENTA.map((g) => {
          const lista = activas.filter((c) => g.tipos.includes(c.tipo));
          if (!lista.length) return '';
          const total = suma(lista, (c) => saldos().get(c.id) || 0);
          const deuda = g.tipos.some(esDeuda);
          return h`<section class="grupo ${g.tipos[0] === 'credito' && 'grupo-tarjetas'}"><div class="seccion-cabeza"><h2>${g.nombre}</h2><span class="monto">${din(total)}</span></div>
            <ul class="lista">${lista.map((c) => (c.tipo === 'credito' ? filaTarjeta(c) : h`<li><button type="button" class="mov-abrir" data-accion="opciones-cuenta" data-id="${c.id}">
              <span class="mov-icono">${ic(c.tipo)}</span><span class="mov-texto"><span class="mov-titulo">${c.nombre}</span><span class="mov-detalle">${deuda ? ((saldos().get(c.id) || 0) > 0 ? 'Saldo a favor' : 'Debes hoy') : TIPOS_CUENTA[c.tipo].nombre}</span></span>
              <span class="monto">${din(deuda ? Math.abs(saldos().get(c.id) || 0) : saldos().get(c.id) || 0)}</span></button></li>`))}</ul></section>`;
        });
      },
      archivadas: () => {
        const lista = estado.cuentas.filter((c) => c.archivada);
        return lista.length ? h`<details class="tabla-alterna" data-abierto="archivadas" ${ui.abiertos.archivadas && h`open`}><summary>${plural(lista.length, 'cuenta archivada', 'cuentas archivadas')}</summary>
          <ul class="lista">${lista.map((c) => h`<li class="pago"><span class="mov-icono">${ic(c.tipo)}</span><span class="mov-texto"><span class="mov-titulo">${c.nombre}</span><span class="mov-detalle">No cuenta en tu patrimonio</span></span>
            <span class="monto">${din(saldos().get(c.id) || 0)}</span><span class="pago-acciones">${enlace('archivar-cuenta', 'Reactivar', { id: c.id, clase: 'chico' })}</span></li>`)}</ul></details>` : '';
      },
    },
  };

  // ==========================================================================
  // Vista: Pagos fijos
  // ==========================================================================

  const vistaPagos = {
    marco: () => h`
      <header class="cabeza ancho"><div class="cabeza-linea"><p class="rotulo">Pagos fijos</p>
        <div class="acciones">${enlace('nuevo-recurrente', 'Agregar pago fijo', { icono: 'mas' })}</div></div>
        <h1 class="hallazgo" data-parte="titulo"></h1></header>
      <div class="ancho en-pagos"><div data-parte="pendientes"></div><div data-parte="lista"></div></div>`,
    partes: {
      titulo: () => {
        const total = (lista) => din0(suma(lista, (p) => p.monto));
        const pendientes = proximosPagos().filter((p) => p.vencido);
        const vencidas = pendientes.filter((p) => p.clase === 'tarjeta');
        const cobros = pendientes.filter(esCobro);
        const pagos = pendientes.filter((p) => p.clase === 'fijo' && !esCobro(p));
        if (vencidas.length) {
          const otros = pendientes.length - vencidas.length;
          return `Tienes ${plural(vencidas.length, 'pago de tarjeta vencido', 'pagos de tarjeta vencidos')} por ${total(vencidas)}${otros ? ` y ${plural(otros, 'movimiento', 'movimientos')} sin registrar` : ''}`;
        }
        if (pagos.length && cobros.length) return `Tienes ${plural(pagos.length, 'pago', 'pagos')} y ${plural(cobros.length, 'ingreso', 'ingresos')} sin registrar`;
        if (pagos.length) return `Tienes ${plural(pagos.length, 'pago', 'pagos')} sin registrar por ${total(pagos)}`;
        if (cobros.length) return `Tienes ${plural(cobros.length, 'ingreso', 'ingresos')} sin registrar por ${total(cobros)}`;
        const salen = proximosPagos().filter((p) => !esCobro(p));
        const tarjetas = tarjetasPorCortar();
        const cortes = tarjetas.filter((x) => x.corte);
        const loQueCorten = `lo que ${cortes.length === 1 ? `corte ${cortes[0].titulo}` : 'corten tus tarjetas'}`;
        if (salen.length) return `En los próximos 30 días salen ${total(salen)}${cortes.length ? `, más ${loQueCorten}` : ''}`;
        if (cortes.length) return `En los próximos 30 días solo sale ${loQueCorten}`;
        if (tarjetas.length) return `Faltan las fechas de ${tarjetas.length === 1 ? tarjetas[0].titulo : plural(tarjetas.length, 'tarjeta', 'tarjetas')} para saber qué pagar`;
        return 'Nada anotado por pagar en los próximos 30 días';
      },
      pendientes: () => {
        const lista = proximosPagos().concat(tarjetasPorCortar()).sort(porFecha);
        const hoy = hoyF();
        const grupos = [
          ['Vencidos', lista.filter((p) => p.vencido && p.clase === 'tarjeta')],
          ['Sin registrar', lista.filter((p) => p.vencido && p.clase === 'fijo'), 'Si ya se hizo, toca Registrar. Si esta vez no hubo, toca Omitir.'],
          ['Hoy y los próximos 7 días', lista.filter((p) => !p.vencido && p.fecha && N.diasEntre(hoy, p.fecha) <= 7)],
          ['Más adelante', lista.filter((p) => !p.vencido && (!p.fecha || N.diasEntre(hoy, p.fecha) > 7))],
        ];
        return grupos.filter((g) => g[1].length).map(([nombre, filas, nota]) => h`<section><div class="seccion-cabeza"><h2>${nombre}</h2></div>
          ${nota && h`<p class="nota-seccion">${nota}</p>`}<ul class="lista">${filas.map(filaPago)}</ul></section>`);
      },
      lista: () => {
        const recs = estado.recurrentes.slice().sort((a, b) => (b.activa ? 1 : 0) - (a.activa ? 1 : 0) || alMes(b) - alMes(a));
        if (!recs.length) {
          return vacio('Lo que se repite, anótalo una vez', 'Renta, luz, internet, suscripciones, nómina. Aquí te aparecen antes de su fecha y los registras con un toque.',
            boton('nuevo-recurrente', 'Agregar pago fijo', { icono: 'mas', clase: 'lleno' }));
        }
        const activas = recs.filter((r) => r.activa && !(r.fin && r.fin < hoyF()));
        const gasto = suma(activas.filter((r) => r.tipo === 'gasto'), alMes);
        const ingreso = suma(activas.filter((r) => r.tipo === 'ingreso'), alMes);
        return h`<section><div class="seccion-cabeza"><h2>Todo lo que se repite</h2><span class="nota-derecha">${[gasto && `${din0(gasto)} de gasto al mes`, ingreso && `${din0(ingreso)} de ingreso al mes`].filter(Boolean).join(', ')}</span></div>
          <ul class="lista">${recs.map((r) => {
            const icono = r.tipo === 'transferencia' ? 'transferencia' : iconoCategoria(categoriaDe(r.categoria));
            const terminado = r.fin && r.fin < hoyF();
            return h`<li><button type="button" class="mov-abrir ${(!r.activa || terminado) && 'apagado'}" data-accion="editar-recurrente" data-id="${r.id}">
              <span class="mov-icono">${ic(icono)}</span>
              <span class="mov-texto"><span class="mov-titulo">${r.concepto || TIPOS_MOV[r.tipo]}</span>
                <span class="mov-detalle">${[!r.activa ? 'En pausa' : terminado ? 'Terminado' : FRECUENCIAS[r.frecuencia], r.tipo === 'transferencia' ? `${nombreCuenta(r.cuenta)} a ${nombreCuenta(r.cuentaDestino)}` : nombreCuenta(r.cuenta)].join(' · ')}</span></span>
              <span class="monto-doble"><span class="monto ${r.tipo === 'ingreso' && 'entra'}">${r.tipo === 'ingreso' ? conSigno(r.monto) : din(r.monto)}</span>${r.frecuencia !== 'mensual' && h`<span class="mov-detalle">${din0(alMes(r))} al mes</span>`}</span>
            </button></li>`;
          })}</ul></section>`;
      },
    },
  };

  // ==========================================================================
  // Vista: Metas
  // ==========================================================================

  const aportesDe = (meta) => Object.keys(meta.aportes).filter((k) => meta.aportes[k]).map((k) => Object.assign({ id: k }, meta.aportes[k])).sort((a, b) => b.fecha.localeCompare(a.fecha));

  function bloqueMeta(m) {
    const e = N.estadoMeta(m, hoyF());
    const historial = aportesDe(m);
    const pie = e.cumplida ? 'Meta cumplida.' : [
      `Faltan ${din0(e.falta)}`,
      e.vencida ? `la fecha era el ${fechaCorta(m.fechaLimite)}` : m.fechaLimite && `para el ${fechaCorta(m.fechaLimite)}`,
      !e.vencida && e.sugeridoMensual != null && `${din0(e.sugeridoMensual)} al mes para llegar`,
    ].filter(Boolean).join(', ');
    return h`<li class="meta">
      <div class="seccion-cabeza"><h2>${m.nombre}</h2>${botonIcono('editar-meta', 'editar', `Editar ${m.nombre}`, { id: m.id })}</div>
      <p class="meta-cifra"><strong>${din0(e.ahorrado)}</strong> <span>de ${din0(m.objetivo)}</span></p>
      ${medidor(e.razon, { clase: 'grande', etiqueta: `${pct(e.razon)} de la meta` })}
      <p class="medidor-pie ${e.vencida && !e.cumplida && 'malo'}">${e.cumplida ? ic('bien', 'mini') : e.vencida && ic('alerta', 'mini')}${pie}</p>
      <p class="acciones">${boton('aportar', 'Aportar', { id: m.id, valor: '1', clase: 'chico' })}${e.ahorrado > 0 && enlace('aportar', 'Retirar', { id: m.id, valor: '-1', clase: 'chico' })}</p>
      ${historial.length > 0 && h`<details class="tabla-alterna" data-abierto="meta-${m.id}" ${ui.abiertos[`meta-${m.id}`] && h`open`}><summary>${plural(historial.length, 'movimiento', 'movimientos')}</summary>
        <ul class="lista">${historial.map((a) => h`<li class="pago"><span class="mov-texto"><span class="mov-titulo">${a.monto < 0 ? 'Retiro' : 'Aporte'}</span><span class="mov-detalle">${fechaRelativa(a.fecha)}</span></span>
          <span class="monto">${a.monto > 0 ? conSigno(a.monto) : din(a.monto)}</span><span class="pago-acciones">${botonIcono('borrar-aporte', 'borrar', `Borrar ${a.monto < 0 ? 'retiro' : 'aporte'} del ${fechaCorta(a.fecha)}`, { id: m.id, valor: a.id })}</span></li>`)}</ul></details>`}
    </li>`;
  }

  const vistaMetas = {
    marco: () => h`
      <header class="cabeza ancho"><div class="cabeza-linea"><p class="rotulo">Metas</p>
        <div class="acciones">${enlace('nueva-meta', 'Agregar meta', { icono: 'mas' })}</div></div>
        <h1 class="hallazgo" data-parte="titulo"></h1></header>
      <div class="ancho"><div data-parte="lista"></div><div data-parte="archivadas"></div></div>`,
    partes: {
      titulo: () => {
        const vivas = estado.metas.filter((m) => !m.archivada);
        const total = suma(vivas, (m) => N.estadoMeta(m, hoyF()).ahorrado);
        return vivas.length ? `Llevas ${din0(total)} apartados para ${vivas.length === 1 ? vivas[0].nombre : plural(vivas.length, 'meta', 'metas')}` : 'Aparta para algo con nombre y fecha';
      },
      lista: () => {
        const vivas = estado.metas.filter((m) => !m.archivada).sort((a, b) => (a.fechaLimite || '9999').localeCompare(b.fechaLimite || '9999') || (a.creado || 0) - (b.creado || 0));
        if (!vivas.length) {
          return vacio('Sin metas por ahora', 'Un viaje, el fondo de emergencia, el enganche. Dices cuánto y para cuándo, y aquí ves cuánto apartar cada mes.', boton('nueva-meta', 'Agregar meta', { icono: 'mas', clase: 'lleno' }));
        }
        return h`<ul class="metas">${vivas.map(bloqueMeta)}</ul><p class="estimado">Las metas son un apartado mental: aportar aquí no mueve dinero entre tus cuentas.</p>`;
      },
      archivadas: () => {
        const lista = estado.metas.filter((m) => m.archivada);
        return lista.length ? h`<details class="tabla-alterna" data-abierto="metas-archivadas" ${ui.abiertos['metas-archivadas'] && h`open`}><summary>${plural(lista.length, 'meta archivada', 'metas archivadas')}</summary>
          <ul class="lista">${lista.map((m) => h`<li class="pago"><span class="mov-texto"><span class="mov-titulo">${m.nombre}</span></span><span class="monto">${din0(N.estadoMeta(m, hoyF()).ahorrado)}</span>
            <span class="pago-acciones">${enlace('archivar-meta', 'Reactivar', { id: m.id, clase: 'chico' })}</span></li>`)}</ul></details>` : '';
      },
    },
  };

  // ==========================================================================
  // Vista: Análisis
  // ==========================================================================

  // Doce meses, o menos si la historia es más corta: medio año de huecos no dice nada. Nunca menos de seis.
  const historicoVista = () => de(`historico ${mesVista()}`, () => {
    const x = N.historico(estado.movs, mesVista(), 12);
    const primero = x.findIndex((m) => m.ingresos || m.gastos);
    return primero < 0 ? x : x.slice(Math.min(primero, x.length - 6));
  });
  const tasaAhorro = (x) => (x.ingresos > 0 ? x.neto / x.ingresos : null);

  function comparativo() {
    const mes = mesVista();
    return de(`comparativo ${mes}`, () => {
      const previos = [1, 2, 3].map((k) => resumenEntero(N.sumarMesesMes(mes, -k)));
      const conDatos = previos.filter((r) => r.gastos > 0);
      const este = new Map(agruparCategorias(resumenEntero(mes).porCategoria).map((f) => [f.cat.id, f.monto]));
      const antes = new Map();
      conDatos.forEach((r) => agruparCategorias(r.porCategoria).forEach((f) => antes.set(f.cat.id, (antes.get(f.cat.id) || 0) + f.monto)));
      const ids = new Set([...este.keys(), ...antes.keys()]);
      const filas = Array.from(ids, (id) => ({ cat: categoriaDe(id), monto: este.get(id) || 0, promedio: conDatos.length ? Math.round((antes.get(id) || 0) / conDatos.length) : 0 }));
      return { meses: conDatos.length, filas: filas.sort((a, b) => Math.max(b.monto, b.promedio) - Math.max(a.monto, a.promedio)) };
    });
  }

  function conceptosTop() {
    const n = Number(ui.rango);
    return de(`conceptos ${mesVista()} ${n}`, () => {
      const juntos = new Map();
      for (let k = 0; k < n; k++) {
        N.cargosDelMes(estado.movs, N.sumarMesesMes(mesVista(), -k)).forEach((c) => {
          const nombre = tituloMov(c.mov);
          const llave = plano1(nombre);
          const x = juntos.get(llave) || { nombre, monto: 0, veces: 0, mensualidades: 0, aMeses: 0, compras: new Set() };
          x.monto += c.monto;
          if (c.n > 1) { x.mensualidades += 1; x.aMeses += c.monto; x.compras.add(c.mov.id); } else x.veces += 1;
          juntos.set(llave, x);
        });
      }
      return Array.from(juntos.values()).sort((a, b) => b.monto - a.monto).slice(0, 10);
    });
  }
  /* Cada mensualidad es un cargo del mes, no otra compra: se cuentan aparte. */
  function detalleConcepto(x) {
    const veces = x.veces && `${plural(x.veces, 'vez', 'veces')}${x.veces > 1 ? `, ${din0(Math.round((x.monto - x.aMeses) / x.veces))} en promedio` : ''}`;
    const mensualidades = x.mensualidades && `${plural(x.mensualidades, 'mensualidad', 'mensualidades')}${x.mensualidades > 1 || x.veces ? ` de ${din0(Math.round(x.aMeses / x.mensualidades))}${x.compras.size > 1 ? ' en promedio' : ''}` : ''}`;
    return [veces, mensualidades].filter(Boolean).join(x.veces > 1 ? ', y ' : ' y ');
  }

  const vistaAnalisis = {
    marco: () => h`
      <header class="cabeza ancho"><div class="cabeza-linea" data-parte="mes"></div><h1 class="hallazgo" data-parte="titulo"></h1></header>
      <div class="ancho">
        <section aria-labelledby="t-doce"><div class="seccion-cabeza"><h2 id="t-doce">Ingresos y gastos por mes</h2></div>
          <div class="grafica" id="g-doce"></div><div data-parte="tabla-doce"></div></section>
        <section aria-labelledby="t-tasa"><div class="seccion-cabeza"><h2 id="t-tasa">Qué parte de tu ingreso no gastaste</h2></div>
          <div data-parte="nota-tasa"></div><div class="grafica" id="g-tasa"></div><div data-parte="tabla-tasa"></div></section>
        <div class="dos">
          <section aria-labelledby="t-contra" data-parte="contra"></section>
          <section aria-labelledby="t-conceptos"><div class="seccion-cabeza"><h2 id="t-conceptos">En qué conceptos</h2><div data-parte="rango"></div></div><div data-parte="conceptos"></div></section>
        </div>
      </div>`,
    partes: {
      mes: () => selectorMes(),
      titulo: () => {
        const conDatos = historicoVista().filter((x) => x.ingresos || x.gastos);
        if (!conDatos.length) return 'Aún no hay meses que comparar';
        const neto = suma(conDatos, (x) => x.neto);
        const periodo = conDatos.length === 1 ? `En ${nombreMes(conDatos[0].mes)}` : `En ${conDatos.length} meses`;
        return neto >= 0 ? `${periodo} gastaste ${din0(neto)} menos de lo que ganaste` : `${periodo} gastaste ${din0(-neto)} más de lo que ganaste`;
      },
      'tabla-doce': () => {
        const x = historicoVista();
        if (!x.some((m) => m.ingresos || m.gastos)) return h`<p class="quieto">Con tu primer mes de ingresos y gastos anotados, esta gráfica empieza a contar la historia.</p>`;
        return h`${estado.movs.some((m) => m.msi) && h`<p class="ayuda">De las compras a meses solo se cuenta lo que tocó en cada mes.</p>`}
          ${tablaAlterna('doce', ['Mes', 'Ingresos', 'Gastos', 'Diferencia'], x.map((m) => [mayus(nombreMes(m.mes, true)), din0(m.ingresos), din0(m.gastos), din0(m.neto)]))}`;
      },
      'nota-tasa': () => {
        const conIngreso = historicoVista().filter((x) => x.ingresos > 0);
        if (!conIngreso.length) return h`<p class="quieto">Anota tus ingresos para ver qué parte no gastas cada mes.</p>`;
        const total = suma(conIngreso, (x) => x.neto) / suma(conIngreso, (x) => x.ingresos);
        return h`<p class="nota-seccion">En promedio, <strong>${pct(total)}</strong>. Bajo cero es un mes en que salió más de lo que entró.</p>`;
      },
      'tabla-tasa': () => {
        const x = historicoVista().filter((m) => m.ingresos > 0);
        return x.length ? tablaAlterna('tasa', ['Mes', 'Diferencia', 'Del ingreso'], x.map((m) => [mayus(nombreMes(m.mes, true)), din0(m.neto), pct(tasaAhorro(m))])) : '';
      },
      contra: () => {
        const c = comparativo();
        const mes = mesVista();
        const mayor = Math.max(1, ...c.filas.map((f) => Math.max(f.monto, f.promedio)));
        const filas = c.filas.slice(0, 10);
        return h`<h2 id="t-contra">${mayus(nombreMes(mes))} contra tu promedio</h2>
          ${!filas.length ? h`<p class="quieto">Sin gastos en ${nombreMes(mes)} ni en los tres meses anteriores.</p>` : h`
          <p class="nota-seccion">${c.meses ? h`La barra es ${nombreMes(mes)}; la raya, el promedio de ${c.meses === 1 ? 'el mes anterior' : `los ${c.meses} meses anteriores`}.${mes === mesHoy() && ' El mes en curso aún no termina.'}` : 'Todavía no hay meses anteriores con los que comparar.'}</p>
          <ul class="barras contra">${filas.map((f) => {
            const dif = f.monto - f.promedio;
            return h`<li><button type="button" data-accion="ver-categoria" data-id="${f.cat.id}">
              <span class="barras-nombre">${ic(iconoCategoria(f.cat))}${f.cat.nombre}</span><span class="monto">${din0(f.monto)}</span>
              <span class="barras-pista"><span style="width:${ancho(f.monto / mayor)}"></span>${c.meses > 0 && h`<i style="left:${ancho(f.promedio / mayor)}"></i>`}</span>
              ${c.meses > 0 && h`<span class="barras-nota">${Math.abs(dif) < 5000 ? 'Igual que siempre' : `${din0(Math.abs(dif))} ${dif > 0 ? 'más' : 'menos'} que tu promedio`}</span>`}</button></li>`;
          })}</ul>
          ${tablaAlterna('contra', ['Categoría', mayus(nombreMes(mes)), 'Promedio'], c.filas.map((f) => [f.cat.nombre, din0(f.monto), din0(f.promedio)]))}`}`;
      },
      rango: () => h`<label class="selector"><span class="solo-lector">Periodo</span><select id="rango" data-ui="rango">
        ${opcion('1', mayus(nombreMes(mesVista())), ui.rango)}${opcion('3', '3 meses', ui.rango)}${opcion('12', '12 meses', ui.rango)}</select>${ic('abajo')}</label>`,
      conceptos: () => {
        const lista = conceptosTop();
        if (!lista.length) return h`<p class="quieto">Sin gastos en este periodo.</p>`;
        return h`<ol class="lista conceptos">${lista.map((x) => h`<li><button type="button" class="mov-abrir" data-accion="ver-concepto" data-valor="${x.nombre}">
          <span class="mov-texto"><span class="mov-titulo">${x.nombre}</span><span class="mov-detalle">${detalleConcepto(x)}</span></span><span class="monto">${din0(x.monto)}</span></button></li>`)}</ol>`;
      },
    },
    despues(zona) {
      const x = historicoVista();
      const hay = x.some((m) => m.ingresos || m.gastos);
      const doce = $('#g-doce', zona);
      doce.hidden = !hay;
      if (hay) {
        G.columnas(doce, {
          etiquetas: x.map((m) => mesCorto(m.mes)),
          etiquetasLargas: x.map((m) => mayus(nombreMes(m.mes, true))),
          series: [{ nombre: 'Ingresos', clase: 'ingreso', valores: x.map((m) => m.ingresos) }, { nombre: 'Gastos', clase: 'gasto', valores: x.map((m) => m.gastos) }],
          formato: din0, formatoEje: ejeDinero(Math.max(...x.map((m) => Math.max(m.ingresos, m.gastos)))), unidad: 100, alto: 300,
          notas: (i) => [{ valor: din0(x[i].neto), nombre: 'Diferencia' }],
          descripcion: `Ingresos y gastos de ${x.length} meses. Usa las flechas para leer mes por mes.`,
        });
      }
      const tasas = x.map(tasaAhorro);
      const elTasa = $('#g-tasa', zona);
      const hayTasa = tasas.filter((t) => t != null).length > 1;
      elTasa.hidden = !hayTasa;
      if (hayTasa) {
        // Un mes con ingreso casi nulo da tasas de miles por ciento que aplastan a las demás.
        const acotadas = tasas.map((t) => (t == null ? null : Math.max(-1, t) * 100));
        G.lineas(elTasa, {
          etiquetas: x.map((m) => mayus(nombreMes(m.mes, true))),
          marcasX: x.map((m, i) => ({ i, texto: mesCorto(m.mes) })).filter((_, i) => (elTasa.clientWidth < 560 && x.length > 8 ? (x.length - 1 - i) % 2 === 0 : true)),
          series: [{ nombre: 'Del ingreso', valores: acotadas, clase: 'ingreso' }],
          formato: (v) => `${v <= -100 ? 'Menos de ' : ''}${Math.round(v)}%`, formatoEje: (v) => `${Math.round(v)}%`, unidad: 1, alto: 200,
          descripcion: 'Porcentaje del ingreso que quedó sin gastar cada mes.',
        });
      }
    },
  };

  // ==========================================================================
  // Vista: Ajustes
  // ==========================================================================

  const MONEDAS = { MXN: 'Peso mexicano', USD: 'Dólar', EUR: 'Euro', COP: 'Peso colombiano', ARS: 'Peso argentino', CLP: 'Peso chileno', PEN: 'Sol', GTQ: 'Quetzal' };

  function dondeSeGuarda() {
    if (enEjemplo) return h`<p><strong>En ningún lado.</strong> Son datos de ejemplo: al salir o recargar se pierden.</p>`;
    if (situacion.modo === 'nube') {
      return h`<p><strong>En tu cuenta de Claude, dentro de esta página.</strong> Los ves igual en el celular y en la compu.</p>
        <p>Viven en los servidores de Claude, no solo en tus dispositivos. Si compartes la página, cada persona ve únicamente lo suyo.</p>
        <p>Si borras la página, se borran los datos. Baja un respaldo de vez en cuando.</p>`;
    }
    if (app().alojada) {
      return h`<p><strong>En este equipo, y en ningún otro lado.</strong> No se mandan a internet, así que tampoco pasan solos a tu celular o a otra compu.</p>
        ${enRiesgo() && h`<p><strong>Así, sin instalar, se pueden borrar solos.</strong> Safari quita lo que guarda una página si pasas un tiempo sin abrirla. Con la app instalada no pasa.</p>`}
        ${enSafariMac() && h`<p><strong>En Safari se pueden borrar solos.</strong> Quita lo que guarda una página si pasas un tiempo sin abrirla. En Mac usa Chrome o Edge; si ya anotaste aquí, descarga un respaldo y restáuralo allá.</p>`}
        <p>Si borras los datos del navegador o quitas la app, puedes perderlos. Baja un respaldo seguido.</p>`;
    }
    return h`<p><strong>En este navegador, y en ningún otro lado.</strong> No se mandan a internet.</p>
      <p>Si borras los datos del navegador o cambias de equipo, se pierden. Baja un respaldo seguido.</p>`;
  }

  /* Instalar, usar sin internet y versión: solo en la versión para hosting. */
  const PASOS_IOS = 'En Safari toca Compartir (si no lo ves, está en el botón de junto a la dirección), baja o toca Ver más, y elige Agregar a Inicio. Deja activado Abrir como app web.';
  /* En iPhone y iPad, Safari borra lo que guarda una página que se deja de usar (7 o 30 días de uso de Safari, según la versión); a la app instalada no le pasa. */
  const enRiesgo = () => app().alojada && app().ios && !app().instalada && app().sinInternet !== 'sin-soporte'; // sin https, instalarla no sirve
  const enSafariMac = () => app().alojada && app().safariMac && !app().instalada;
  const comoInstalar = () => {
    const { sePuedeInstalar, ios } = app();
    if (sePuedeInstalar) return h`<p class="acciones">${boton('instalar', 'Instalar')}</p>`;
    if (ios) {
      return h`${!enEjemplo && estado && estado.cuentas.length > 0 && h`<p><strong>Primero descarga un respaldo.</strong> La app instalada empieza vacía y lo restauras allá.</p>`}
        <p>${PASOS_IOS}</p><p>Ábrela una vez con internet y espera a que diga que está lista para usarse sin él.</p>`;
    }
    return h`<p>Para instalarla, abre el menú del navegador y elige Instalar app o Agregar a la pantalla principal. Si no aparece, usa Chrome o Edge. Cada navegador guarda lo suyo: para pasar tus datos, descarga un respaldo y restáuralo allá.</p>`;
  };
  function appEnEsteEquipo() {
    const { sinInternet, instalada, version, nueva } = app();
    const seguro = raiz.location.protocol === 'https:';
    return h`<h2>La app en este equipo</h2><div class="prosa">
      ${sinInternet === 'lista' && h`<p><strong>Lista para usarse sin internet.</strong> Abre y guarda igual con o sin conexión.</p>`}
      ${sinInternet === 'guardando' && h`<p>Guardando la app para que abra sin internet…</p>`}
      ${sinInternet === 'fallo' && h`<p><strong>Todavía no abre sin internet.</strong> No se bajó completa. Tus datos no se tocaron.</p><p class="acciones">${boton('reintentar-app', 'Volver a intentar')}</p>`}
      ${sinInternet === 'sin-soporte' && h`<p><strong>Aquí no abre sin internet.</strong> ${seguro ? 'Este navegador no lo permite; las ventanas privadas tampoco.' : 'La dirección tiene que empezar con https.'}</p>`}
      ${instalada ? h`<p>Está instalada.</p>` : (seguro || sinInternet !== 'sin-soporte') && comoInstalar()}
      <p class="acciones">Versión ${version.slice(0, 7)} ${nueva ? boton('actualizar-app', 'Actualizar a la nueva', { clase: 'chico' }) : sinInternet === 'lista' && enlace('buscar-version', 'Buscar una más nueva')}</p></div>`;
  }

  function listaCategorias(tipo) {
    const lista = estado.categorias.filter((c) => c.tipo === tipo).sort((a, b) => (a.archivada ? 1 : 0) - (b.archivada ? 1 : 0) || porOrden(a, b));
    return h`<ul class="categorias">${lista.map((c) => h`<li><button type="button" class="${c.archivada && 'apagado'}" data-accion="editar-categoria" data-id="${c.id}">${ic(iconoCategoria(c))}<span>${c.nombre}${c.archivada && h` <small>archivada</small>`}</span></button></li>`)}
      <li><button type="button" class="agregar" data-accion="nueva-categoria" data-valor="${tipo}">${ic('mas')}<span>Agregar</span></button></li></ul>`;
  }

  const vistaAjustes = {
    marco: () => h`
      <header class="cabeza ancho"><h1>Ajustes</h1></header>
      <div class="ancho ajustes">
        <section><h2>Categorías de gasto</h2><div data-parte="cat-gasto"></div></section>
        <section><h2>Categorías de ingreso</h2><div data-parte="cat-ingreso"></div></section>
        <section><h2>Cómo se ve</h2><div data-parte="aspecto"></div></section>
        <section><h2>Dónde están tus datos</h2><div class="prosa" data-parte="donde"></div></section>
        <section><h2>Respaldo</h2><div class="prosa">
          <p>El respaldo es un archivo con todo: cuentas, movimientos, presupuestos, pagos fijos y metas. Con él puedes regresar a como estabas o pasarte a otro equipo.</p>
          <p class="acciones">${boton('respaldar', 'Descargar respaldo', { icono: 'importar' })}${boton('restaurar', 'Restaurar un respaldo', { icono: 'exportar' })}</p>
          ${app().ios && app().instalada && h`<p>Al descargarlo, elige Guardar en Archivos.</p>`}
          <p>Para abrir tus movimientos en Excel, bájalos como CSV.</p>
          <p class="acciones">${boton('exportar-csv', 'Exportar movimientos a CSV')}${enlace('importar', 'Importar CSV de tu banco')}</p></div></section>
        <section data-parte="instalar"></section>
        <section><h2>Borrar todo</h2><div class="prosa"><p>Quita todas tus cuentas, movimientos, presupuestos, pagos fijos, metas y categorías propias. No se puede deshacer.</p>
          <p class="acciones">${boton('borrar-todo', 'Borrar todo…', { clase: 'peligro' })}</p></div></section>
      </div>`,
    partes: {
      'cat-gasto': () => listaCategorias('gasto'),
      'cat-ingreso': () => listaCategorias('ingreso'),
      aspecto: () => h`<div class="opcion"><label for="ajuste-moneda">Moneda<small>Solo cambia cómo se escriben los montos. No convierte.</small></label>
          <span class="selector"><select id="ajuste-moneda" data-ajuste="moneda">${Object.keys(MONEDAS).concat(MONEDAS[moneda()] ? [] : [moneda()]).map((m) => opcion(m, `${m}, ${MONEDAS[m] || 'otra'}`, moneda()))}</select>${ic('abajo')}</span></div>
        <div class="opcion"><label for="ajuste-ocultar">Ocultar montos<small>Cambia las cifras por puntos cuando abres la app frente a alguien.</small></label>
          <input type="checkbox" role="switch" class="interruptor" id="ajuste-ocultar" data-ajuste="ocultarMontos" ${oculto() && h`checked`}></div>`,
      donde: () => dondeSeGuarda(),
      instalar: () => (app().alojada ? appEnEsteEquipo() : instalable ? h`<h2>App de escritorio</h2><div class="prosa"><p>Ábrela en su propia ventana, con su icono, sin buscarla entre pestañas.</p><p class="acciones">${boton('instalar', 'Instalar como app')}</p></div>` : ''),
    },
  };

  // ==========================================================================
  // Vistas sin datos: bienvenida, espera, sin sesión
  // ==========================================================================

  const SUGERENCIAS_ALTA = [{ tipo: 'efectivo', nombre: 'Efectivo' }, { tipo: 'debito', nombre: 'Débito' }, { tipo: 'credito', nombre: 'Tarjeta de crédito' }];
  const alta = () => ui.alta || (ui.alta = { filas: [{ tipo: 'efectivo', nombre: 'Efectivo', monto: '' }, { tipo: 'debito', nombre: '', monto: '' }], errores: {} });

  /* Saldo de una cuenta: a diferencia de un movimiento, puede ser cero o negativo. Vacío es cero. */
  function leerSaldo(texto) {
    const t = String(texto || '').trim();
    if (!t || /^[-−$\s0.,]*$/.test(t)) return /\d/.test(t) || !t ? 0 : null;
    const negativo = /^\$?\s*[-−]/.test(t);
    const monto = N.parseMonto(t.replace(/[-−]/, ''));
    return monto == null ? null : negativo ? -monto : monto;
  }
  const saldoDeFila = (f) => { const m = leerSaldo(f.monto); return m == null ? null : esDeuda(f.tipo) ? (m ? -Math.abs(m) : 0) : m; };

  const vistaBienvenida = {
    marco: () => h`<div class="bienvenida">
      <div class="bienvenida-panel">
        <p class="bienvenida-marca">Finanzas personales</p>
        <div class="bienvenida-cifra" data-parte="cifra" aria-live="polite"></div>
        <p class="bienvenida-nota">A partir de aquí, cada gasto, ingreso o pago que anotes mueve estas cifras.</p>
      </div>
      <form class="bienvenida-forma" data-forma="alta" autocomplete="off" novalidate>
        <h1>¿Dónde está tu dinero?</h1>
        <p class="prosa">Anota tus cuentas con lo que tienen o deben hoy. Lo de antes no hace falta y luego puedes agregar más.</p>
        <div class="bienvenida-aviso" data-parte="antes"></div>
        <div data-parte="filas"></div>
        <div class="alta-sugerencias" data-parte="sugerencias"></div>
        <p class="error" data-parte="error" role="alert"></p>
        <p class="acciones"><button type="submit" class="boton lleno grande">Empezar</button></p>
        <p class="bienvenida-otras">${enlace('ver-ejemplo', 'Ver con datos de ejemplo')}${enlace('restaurar', 'Restaurar un respaldo')}</p>
        <p class="bienvenida-otras" data-parte="instalar"></p>
        <p class="estimado" data-parte="donde"></p>
      </form></div>`,
    partes: {
      cifra: () => {
        const montos = alta().filas.map(saldoDeFila).map((m) => m || 0);
        const tienes = suma(montos, (m) => Math.max(0, m));
        const debes = suma(montos, (m) => Math.max(0, -m));
        const conCentavos = montos.some((m) => m % 100);
        return h`<dl><div><dt>Tu patrimonio hoy</dt><dd>${dinForma(tienes - debes, { decimales: conCentavos })}</dd></div>
          <div class="chica"><dt>Tienes</dt><dd>${dinForma(tienes, { decimales: conCentavos })}</dd></div><div class="chica"><dt>Debes</dt><dd>${dinForma(debes, { decimales: conCentavos })}</dd></div></dl>`;
      },
      filas: () => h`<ul class="alta-filas">${alta().filas.map((f, i) => h`<li>
        <label class="alta-nombre"><span>Nombre</span><input id="alta-nombre-${i}" data-alta="nombre" data-indice="${i}" value="${f.nombre}" maxlength="60" placeholder="${{ debito: 'BBVA nómina', credito: 'Nu', ahorro: 'Cajita', inversion: 'Cetes', prestamo: 'Auto', efectivo: 'Cartera' }[f.tipo]}"></label>
        <label class="alta-tipo"><span>Tipo</span><span class="selector"><select id="alta-tipo-${i}" data-alta="tipo" data-indice="${i}">${Object.keys(TIPOS_CUENTA).map((t) => opcion(t, TIPOS_CUENTA[t].nombre, f.tipo))}</select>${ic('abajo')}</span></label>
        <label class="alta-monto"><span>${esDeuda(f.tipo) ? 'Debes hoy' : 'Tienes hoy'}</span><input id="alta-monto-${i}" data-alta="monto" data-indice="${i}" value="${f.monto}" inputmode="decimal" placeholder="0" maxlength="30"></label>
        ${botonIcono('alta-quitar', 'cerrar', `Quitar ${f.nombre || TIPOS_CUENTA[f.tipo].nombre}`, { valor: i })}</li>`)}</ul>`,
      sugerencias: () => h`<span>Agregar</span>${SUGERENCIAS_ALTA.map((s) => h`<button type="button" class="chip" data-accion="alta-agregar" data-valor="${s.tipo}">${ic(s.tipo)}${s.nombre}</button>`)}
        <button type="button" class="chip" data-accion="alta-agregar" data-valor="ahorro">${ic('mas')}Otra</button>`,
      error: () => alta().error || '',
      donde: () => (situacion.modo !== 'local' ? 'Se guarda en tu cuenta de Claude. Solo tú lo ves.' : app().alojada ? 'Se guarda solo en este equipo, sin mandarse a internet.' : 'Se guarda en este navegador, sin mandarse a internet.'),
      // En iPhone y iPad la app instalada no ve lo que se anotó en Safari: conviene saberlo antes de empezar.
      antes: () => (enRiesgo() ? h`<p><strong>Instálala antes de anotar.</strong> La app instalada empieza vacía: no ve lo que anotes aquí.</p><p>${PASOS_IOS}</p>` : enSafariMac() ? h`<p><strong>Mejor ábrela en Chrome o Edge.</strong> Safari puede borrar tus datos si pasas un tiempo sin abrirla.</p>` : ''),
      instalar: () => (app().sePuedeInstalar && !app().instalada ? enlace('instalar', 'Instalar la app en este equipo') : ''),
    },
  };

  const vistaEspera = {
    marco: () => h`<div class="espera"><h1>Finanzas personales</h1><div data-parte="texto"></div></div>`,
    partes: {
      texto: () => {
        const { fase, error } = situacion;
        if (fase !== 'lenta' && fase !== 'error') return h`<p>Abriendo tus datos…</p>`;
        // La causa ya la dice la franja de arriba; aquí va lo que se puede hacer.
        if (error && error.codigo === 'datos_danados') {
          return h`<p>Lo que estaba guardado en este navegador no se puede leer. Si tienes un respaldo, con él recuperas lo que traiga.</p>
            <p class="acciones">${boton('restaurar', 'Restaurar un respaldo', { clase: 'lleno' })}${boton('ver-ejemplo', 'Ver con datos de ejemplo')}</p>`;
        }
        const esConexion = !error || error.codigo === 'unavailable' || error.codigo === 'resource_exhausted';
        return h`<p>${fase === 'error' ? 'No se pudieron abrir tus datos.' : 'Está tardando más de lo normal. Sigo intentando.'}</p>
          <p>${esConexion && 'No se ha perdido nada; es la conexión. '}Mientras, puedes ver cómo funciona.</p>
          <p class="acciones">${error && error.reintentar && boton('reintentar', 'Reintentar', { clase: 'lleno' })}${boton('ver-ejemplo', 'Ver con datos de ejemplo')}</p>`;
      },
    },
  };

  const vistaSinCuenta = {
    marco: () => h`<div class="espera"><h1>Entra a tu cuenta para guardar</h1>
      <p>Esta app guarda tus finanzas en tu cuenta de Claude, y ahora no puede llegar a ella. Inicia sesión en claude.ai y vuelve a abrir la página.</p>
      <p>Sin sesión no se guarda nada, así que preferimos no dejarte capturar. Lo que sí puedes hacer es verla funcionando.</p>
      <p class="acciones">${boton('ver-ejemplo', 'Ver con datos de ejemplo', { clase: 'lleno' })}</p></div>`,
  };

  const VISTAS = {
    inicio: vistaInicio, movimientos: vistaMovimientos, presupuesto: vistaPresupuesto, cuentas: vistaCuentas, pagos: vistaPagos, metas: vistaMetas,
    analisis: vistaAnalisis, ajustes: vistaAjustes, bienvenida: vistaBienvenida, espera: vistaEspera, 'sin-cuenta': vistaSinCuenta,
  };

  // ==========================================================================
  // Hojas: un solo <dialog> con marco fijo, partes vivas y borrador
  // ==========================================================================

  /* iPhone y iPad apagan archivos buenos cuyo tipo no reconocen; ahí se deja elegir cualquiera y se revisa el contenido. */
  const aceptar = (tipos) => h`accept="${tipos}${app().ios && ',application/octet-stream'}"`;
  const campo = (nombre, etiqueta, control, ayuda) => h`<div class="campo"><label for="f-${nombre}">${etiqueta}</label>${control}
    <p class="error" id="e-${nombre}"></p>${ayuda && h`<p class="ayuda">${ayuda}</p>`}</div>`;
  const entrada = (nombre, valor, { tipo = 'text', extra = '' } = {}) => h`<input id="f-${nombre}" data-campo="${nombre}" type="${tipo}" value="${valor}" aria-describedby="e-${nombre}" autocomplete="off" ${extra}>`;
  const conSimbolo = (control) => h`<span class="con-signo ${simbolo().length > 1 && 'largo'}"><span aria-hidden="true">${simbolo()}</span>${control}</span>`;
  const entradaMonto = (nombre, valor, foco) => conSimbolo(entrada(nombre, valor, { extra: h`inputmode="decimal" enterkeyhint="done" placeholder="0" maxlength="40" ${foco && h`data-foco`}` }));
  const elegir = (nombre, opciones) => h`<span class="selector"><select id="f-${nombre}" data-campo="${nombre}" aria-describedby="e-${nombre}">${opciones}</select>${ic('abajo')}</span>`;
  const segmento = (nombre, etiqueta, opciones, elegido) => h`<fieldset class="segmento"><legend class="solo-lector">${etiqueta}</legend>${opciones.map(([v, t]) => h`<label>
    <input type="radio" id="f-${nombre}-${v}" name="f-${nombre}" data-campo="${nombre}" value="${v}" ${v === elegido && h`checked`}><span>${t}</span></label>`)}</fieldset>`;
  const opcionesCuenta = (elegida, { sin, filtro = () => true } = {}) => {
    const lista = estado.cuentas.filter((c) => (!c.archivada || c.id === elegida) && filtro(c)).sort(porOrden);
    return h`${(sin || !lista.some((c) => c.id === elegida)) && h`<option value="">${sin || 'Elige una cuenta'}</option>`}${lista.map((c) => opcion(c.id, c.nombre, elegida))}`;
  };
  const guardarPie = (texto = 'Guardar') => h`<button type="submit" class="boton lleno">${texto}</button>`;

  /* Cuadrícula de categorías: las que más usas primero; el resto a un toque. */
  function cuadricula(b, tipo) {
    const todas = categoriasPorUso(tipo);
    let visibles = b.verTodas || todas.length <= 9 ? todas : todas.slice(0, 8);
    if (b.categoria && !visibles.some((c) => c.id === b.categoria)) {
      const elegida = mapaCategorias().get(b.categoria);
      if (elegida && elegida.tipo === tipo) visibles = [elegida].concat(visibles.slice(0, b.verTodas ? undefined : 7));
    }
    return h`<fieldset class="campo cuadricula"><legend>Categoría</legend><div class="cuadricula-celdas">
      ${visibles.map((c) => h`<label><input type="radio" id="f-cat-${c.id}" name="f-categoria" data-campo="categoria" value="${c.id}" ${c.id === b.categoria && h`checked`}><span>${ic(iconoCategoria(c))}<span>${c.nombre}</span></span></label>`)}
      ${!b.verTodas && visibles.length < todas.length && h`<button type="button" data-accion="ver-todas-categorias"><span>${ic('opciones')}<span>Ver todas</span></span></button>`}
      </div><p class="error" id="e-categoria"></p></fieldset>`;
  }

  function sugerenciasConcepto(b) {
    const buscado = plano1(b.concepto);
    if (!buscado) return [];
    const vistas = new Set();
    const lista = [];
    for (const m of recientes()) {
      if (m.tipo !== b.tipo || !m.concepto) continue;
      const llave = plano1(m.concepto);
      if (vistas.has(llave) || !llave.includes(buscado)) continue;
      vistas.add(llave);
      lista.push(m);
      if (lista.length === 4) break;
    }
    return lista.length === 1 && plano1(lista[0].concepto) === buscado ? [] : lista;
  }

  const borradorMov = (m) => ({
    tipo: m.tipo, signo: m.monto < 0 ? '-1' : '1', monto: textoMonto(m.monto), concepto: m.concepto || '', categoria: m.categoria || null, catTocada: !!m.categoria,
    cuenta: m.cuenta || '', cuentaDestino: m.cuentaDestino || '', fecha: m.fecha, msi: m.msi ? String(m.msi) : '', verTodas: false,
  });

  function movDesde(p, b) {
    const previo = p.id ? estado.movs.find((m) => m.id === p.id) : null;
    const errores = {};
    const monto = N.parseMonto(b.monto);
    if (monto == null) errores.monto = String(b.monto).trim() ? 'No se entiende el monto. Escríbelo como 1,234.50.' : 'Escribe el monto.';
    if (!mapaCuentas().has(b.cuenta)) errores.cuenta = 'Elige la cuenta.';
    if (b.tipo === 'transferencia') {
      if (!mapaCuentas().has(b.cuentaDestino)) errores.cuentaDestino = 'Elige a qué cuenta llega.';
      else if (b.cuentaDestino === b.cuenta) errores.cuentaDestino = 'Tiene que ser distinta de la de origen.';
    }
    if (!N.esFecha(b.fecha)) errores.fecha = 'Revisa la fecha.';
    const conMsi = b.tipo === 'gasto' && b.msi && (mapaCuentas().get(b.cuenta) || {}).tipo === 'credito';
    const msi = conMsi ? Number(b.msi) : 0;
    if (conMsi && !(Number.isInteger(msi) && msi >= 2 && msi <= 60)) errores.msi = 'Entre 2 y 60 meses.';
    if (Object.keys(errores).length) return { errores };
    const cat = b.tipo === 'gasto' || b.tipo === 'ingreso' ? mapaCategorias().get(b.categoria) : null;
    const ahora = Date.now();
    return {
      previo,
      mov: {
        id: previo ? previo.id : p.nuevoId || N.nuevoId('m-'),
        tipo: b.tipo, monto: b.tipo === 'ajuste' ? monto * Number(b.signo) : monto, fecha: b.fecha,
        cuenta: b.cuenta, cuentaDestino: b.tipo === 'transferencia' ? b.cuentaDestino : null,
        categoria: cat && cat.tipo === b.tipo ? cat.id : null, concepto: b.concepto.trim(), msi,
        recId: previo ? previo.recId || null : p.recId || null, recFecha: previo ? previo.recFecha || null : p.recFecha || null,
        creado: previo ? previo.creado : ahora, mod: ahora,
      },
    };
  }

  /* El origen no puede ser también el destino. Con las flechas, «Sale de» pasa por encima del destino elegido: se recuerda para regresarlo al seguir de largo. */
  function separarDestino(b) {
    if (b.cuentaDestino && b.cuentaDestino === b.cuenta) Object.assign(b, { destinoPrevio: b.cuentaDestino, cuentaDestino: '' });
    else if (!b.cuentaDestino && b.destinoPrevio && b.destinoPrevio !== b.cuenta) Object.assign(b, { destinoPrevio: '', cuentaDestino: b.destinoPrevio });
  }

  /* --- Hoja: movimiento --- */

  /* Al llegar desde Pagar, qué cifra es la que viene puesta. */
  function notaDePago(p, b, monto) {
    const c = p.pagar && b.tipo === 'transferencia' && b.cuentaDestino === p.pagar && mapaCuentas().get(p.pagar);
    if (!c) return '';
    const t = tarjeta(c);
    if (t.porPagar == null) return t.deuda > 0 && monto === t.deuda ? 'Es todo lo que debes en la tarjeta.' : '';
    if (t.porPagar > 0) return monto !== t.porPagar ? '' : t.vencido ? 'Es lo que quedó sin pagar del último corte, estimado.' : 'Es el pago para no generar intereses, estimado.';
    const aMeses = Math.min(t.deuda, t.msiPorFacturar);
    return `No tienes pago pendiente del último corte.${t.deuda > 0 ? ` Debes ${din(t.deuda)} en total${aMeses > 0 ? `, de eso ${din(aMeses)} son meses sin intereses por facturar` : ''}.` : ''}`;
  }

  function avisoDePago(b) {
    if (b.tipo === 'transferencia') return (mapaCuentas().get(b.cuentaDestino) || {}).tipo === 'credito' ? 'Pagar la tarjeta no cuenta como gasto: cada compra ya se contó cuando la anotaste.' : '';
    if (b.tipo !== 'gasto' || !/^(pago|pague|abono|liquide)\b/.test(plano1(b.concepto)) || !cuentasActivas().some((c) => c.tipo === 'credito')) return '';
    // El mismo reconocimiento de la captura rápida: «pago nu» sí es, «pago luz con nu» no.
    const r = N.interpretarCaptura(`$1 ${b.concepto}`, contextoCaptura());
    return r.tipo === 'transferencia' && r.concepto.startsWith('Pago de tarjeta') ? 'Si es el pago de tu tarjeta, elige Transferencia. Como gasto se contaría dos veces.' : '';
  }

  const hojaMov = {
    titulo: (p, b) => (b.tipo === 'ajuste' ? 'Ajuste de saldo' : p.id ? `Editar ${TIPOS_MOV[b.tipo].toLowerCase()}` : p.recId ? 'Registrar pago fijo' : 'Agregar movimiento'),
    inicial: (p) => {
      const m = p.id && estado.movs.find((x) => x.id === p.id);
      if (m) return borradorMov(m);
      return { tipo: 'gasto', signo: '1', monto: '', concepto: '', categoria: null, catTocada: false, cuenta: cuentaPorOmision() || '', cuentaAuto: true, cuentaDestino: '', fecha: hoyF(), msi: '', verTodas: false };
    },
    marco: (p, b) => h`
      <p class="confirmado" data-parte="confirmado" role="status"></p>
      ${b.tipo === 'ajuste' ? segmento('signo', 'Dirección del ajuste', [['1', 'Suma al saldo'], ['-1', 'Resta del saldo']], b.signo)
        : segmento('tipo', 'Tipo de movimiento', [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['transferencia', 'Transferencia']], b.tipo)}
      <div class="campo campo-monto"><label for="f-monto">Monto</label>${entradaMonto('monto', b.monto, true)}<p class="error" id="e-monto"></p><p class="ayuda" data-parte="monto-nota"></p></div>
      ${campo('concepto', 'Concepto', entrada('concepto', b.concepto, { extra: h`maxlength="120" enterkeyhint="done" placeholder="Tacos, renta, Uber"` }))}
      <div data-parte="sugerencias"></div>
      <div data-parte="categoria"></div>
      <div data-parte="cuentas" class="par"></div>
      <p class="ayuda" data-parte="pago-aviso"></p>
      <div class="campo"><label for="f-fecha">Fecha</label><div class="fecha-linea">${entrada('fecha', b.fecha, { tipo: 'date', extra: h`required` })}
        <span data-parte="atajos-fecha"></span></div><p class="error" id="e-fecha"></p><p class="ayuda" data-parte="fecha-aviso"></p></div>
      <div data-parte="msi"></div>`,
    partes: {
      confirmado: (p, b) => b.confirmado && h`${b.sinGuardar ? ic('alerta', 'mini malo') : ic('bien', 'mini')}${b.confirmado}`,
      'monto-nota': (p, b) => { const m = N.parseMonto(b.monto); return m != null && /\d\s*\+\s*\d/.test(b.monto) ? `Suma ${dinForma(m)}` : notaDePago(p, b, m); },
      sugerencias: (p, b) => { const s = sugerenciasConcepto(b); return s.length > 0 && h`<ul class="chips deslizable">${s.map((m) => h`<li><button type="button" class="chip" data-accion="usar-concepto" data-id="${m.id}">${m.concepto}</button></li>`)}</ul>`; },
      categoria: (p, b) => (b.tipo === 'gasto' || b.tipo === 'ingreso') && cuadricula(b, b.tipo),
      cuentas: (p, b, fijo) => h`${campo('cuenta', { gasto: fijo ? 'Se paga con' : 'Pagaste con', ingreso: fijo ? 'Entra a' : 'Entró a', transferencia: 'Sale de', ajuste: 'Cuenta' }[b.tipo], elegir('cuenta', opcionesCuenta(b.cuenta)))}
        ${b.tipo === 'transferencia' && h`<div data-parte="cuentaDestino"></div>`}`,
      // Parte propia: al cambiar el origen, el foco está en ese campo y lo que lo rodea no se redibuja.
      cuentaDestino: (p, b) => campo('cuentaDestino', 'Llega a', elegir('cuentaDestino', opcionesCuenta(b.cuentaDestino, { filtro: (c) => c.id !== b.cuenta }))),
      'pago-aviso': (p, b) => avisoDePago(b),
      'atajos-fecha': (p, b) => [['Hoy', hoyF()], ['Ayer', N.sumarDias(hoyF(), -1)]].map(([t, f]) => h`<button type="button" class="chip ${b.fecha === f && 'elegido'}" data-accion="poner-fecha" data-valor="${f}" aria-pressed="${b.fecha === f ? 'true' : 'false'}">${t}</button>`),
      'fecha-aviso': (p, b) => {
        if (!N.esFecha(b.fecha)) return '';
        const antes = cuentasSinMover(b);
        if (antes.length) {
          const arranques = antes.map((c, i) => `${c.nombre} ${i ? '' : 'arranca '}el ${fechaCorta(c.fechaInicial)}`).join(' y ');
          const reporta = b.tipo === 'gasto' || b.tipo === 'ingreso';
          return antes.length > 1 ? `${arranques}, cada una con su saldo de ese día. Este movimiento no cambia esos saldos.`
            : `${arranques} con su saldo de ese día. Este movimiento ${reporta ? 'cuenta en tus reportes, pero ' : ''}no cambia ese saldo.`;
        }
        return b.fecha > hoyF() ? 'Es una fecha futura: el saldo cambia cuando llegue ese día.' : '';
      },
      msi: (p, b) => {
        const c = mapaCuentas().get(b.cuenta);
        if (b.tipo !== 'gasto' || !c || c.tipo !== 'credito') return '';
        return h`<div class="campo"><label for="f-msi">Meses sin intereses</label><div class="fecha-linea"><input id="f-msi" data-campo="msi" type="text" data-viva inputmode="numeric" maxlength="2" placeholder="No" autocomplete="off" aria-describedby="e-msi nota-msi">
          <span data-parte="msi-atajos"></span></div><p class="error" id="e-msi"></p><p class="ayuda" id="nota-msi" data-parte="msi-nota"></p></div>`;
      },
      'msi-atajos': (p, b) => [3, 6, 9, 12, 18].map((k) => { const si = Number(b.msi) === k; return h`<button type="button" class="chip ${si && 'elegido'}" data-accion="poner-msi" data-valor="${k}" aria-pressed="${si ? 'true' : 'false'}">${k}</button>`; }),
      'msi-nota': (p, b) => {
        const monto = N.parseMonto(b.monto);
        const n = Number(b.msi);
        if (monto == null || !Number.isInteger(n) || n < 2 || n > 60) return 'Vacío si fue en un solo pago.';
        const lista = N.parcialidades({ id: 'x', tipo: 'gasto', monto, fecha: b.fecha, msi: n });
        return `${n} pagos de ${dinDe(b, lista[n - 1].monto)}${lista[0].monto !== lista[n - 1].monto ? `, el primero de ${dinDe(b, lista[0].monto)}` : ''}. En tus gastos cuenta un pago por mes; en la tarjeta debes el total desde la compra.`;
      },
    },
    pie: (p, b) => h`${guardarPie()}${!p.id && !p.recId && h`<button type="submit" class="boton" value="otro">Guardar y agregar otro</button>`}
      ${p.id && h`<span class="empuja">${enlace('borrar-mov', 'Borrar', { id: p.id, icono: 'borrar', clase: 'peligro' })}</span>`}`,
    alCambiar(nombre, p, b) {
      if (nombre === 'categoria') b.catTocada = true;
      if (nombre === 'tipo') {
        const cat = mapaCategorias().get(b.categoria);
        if (cat && cat.tipo !== b.tipo) { b.categoria = null; b.catTocada = false; }
        b.verTodas = false;
        // La cuenta propuesta sigue al tipo hasta que la persona elige una.
        if (b.cuentaAuto) b.cuenta = cuentaPorOmision(b.tipo) || '';
      }
      if (nombre === 'cuenta') b.cuentaAuto = false;
      if (nombre === 'cuentaDestino') b.destinoPrevio = '';
      if (nombre === 'cuenta' || nombre === 'tipo') separarDestino(b);
      if ((nombre === 'monto' || nombre === 'tipo') && !b.sinGuardar) b.confirmado = '';
      if ((nombre === 'concepto' || nombre === 'tipo') && !b.catTocada && (b.tipo === 'gasto' || b.tipo === 'ingreso')) {
        // El mismo reconocimiento de la captura rápida: lo ya usado o los comercios conocidos.
        const r = b.concepto.trim() ? N.interpretarCaptura(`${b.tipo === 'ingreso' ? '+' : ''}$1 ${b.concepto}`, contextoCaptura()) : null;
        b.categoria = r && r.tipo === b.tipo ? r.categoria || null : null;
      }
    },
    enviar(p, b, valor) {
      const r = movDesde(p, b);
      if (r.errores) return r.errores;
      registrarMov(r.mov, { previo: r.previo, borrador: Object.assign({}, b, { confirmado: '', sinGuardar: false }), params: p, callado: valor === 'otro', tecleado: b.tecleado });
      if (valor === 'otro') {
        abrirHoja('mov', {}, Object.assign(hojaMov.inicial({}), { tipo: b.tipo, cuenta: b.cuenta, cuentaAuto: false, cuentaDestino: b.cuentaDestino, fecha: b.fecha, confirmado: `${describir(r.mov, b.tecleado)}, anotado. Va el siguiente.` }));
        return 'abierta';
      }
      return null;
    },
  };

  /* --- Hoja: cuenta --- */

  /* El pago del último corte se pregunta solo mientras se usa: desde el primer corte después del alta se calcula con lo anotado. */
  function pideExigible(b) {
    const diaCorte = Number(b.diaCorte);
    if (!Number.isInteger(diaCorte) || diaCorte < 1 || diaCorte > 31 || !N.esFecha(b.fechaInicial)) return true;
    return N.estadoTarjeta({ id: 'x', saldoInicial: 0, fechaInicial: b.fechaInicial, diaCorte, diaPago: null, limite: null }, [], hoyF()).corteAnterior < b.fechaInicial;
  }

  const hojaCuenta = {
    titulo: (p) => (p.id ? 'Editar cuenta' : 'Agregar cuenta'),
    inicial: (p) => {
      const c = p.id && mapaCuentas().get(p.id);
      if (!c) return { nombre: '', tipo: p.tipo || 'debito', monto: '', favor: false, fechaInicial: hoyF(), limite: '', diaCorte: '', diaPago: '', exigible: '' };
      const deuda = esDeuda(c.tipo);
      return {
        nombre: c.nombre, tipo: c.tipo, monto: `${!deuda && c.saldoInicial < 0 ? '-' : ''}${textoMonto(c.saldoInicial)}`, favor: deuda && c.saldoInicial > 0, fechaInicial: c.fechaInicial,
        limite: textoMonto(c.limite), diaCorte: c.diaCorte || '', diaPago: c.diaPago || '', exigible: textoMonto(c.exigibleInicial),
      };
    },
    marco: (p, b) => h`
      <fieldset class="campo cuadricula tipos-cuenta"><legend>Tipo</legend><div class="cuadricula-celdas">${Object.keys(TIPOS_CUENTA).map((t) => h`<label><input type="radio" id="f-tipo-${t}" name="f-tipo" data-campo="tipo" value="${t}" ${t === b.tipo && h`checked`}>
        <span>${ic(t)}<span>${TIPOS_CUENTA[t].nombre}</span></span></label>`)}</div></fieldset>
      ${campo('nombre', 'Nombre', entrada('nombre', b.nombre, { extra: h`maxlength="60" placeholder="Como tú le dices" ${!p.id && h`data-foco`}` }))}
      <div class="par"><div data-parte="saldo"></div>
      ${campo('fechaInicial', 'Al día', entrada('fechaInicial', b.fechaInicial, { tipo: 'date' }))}</div>
      <p class="ayuda" data-parte="nota-saldo"></p>
      <div data-parte="credito"></div>`,
    partes: {
      saldo: (p, b) => campo('monto', { credito: 'Debes', prestamo: 'Debes' }[b.tipo] || 'Tienes', entradaMonto('monto', b.monto)),
      'nota-saldo': (p) => (p.id ? 'Es el saldo con que arrancó. Si lo que no cuadra es el saldo de hoy, usa mejor Actualizar saldo.' : 'Los movimientos anteriores a esa fecha no cambian el saldo.'),
      credito: (p, b) => esDeuda(b.tipo) && h`
        <label class="casilla"><input type="checkbox" id="f-favor" data-campo="favor" ${b.favor && h`checked`}><span>Es saldo a mi favor</span></label>
        ${b.tipo === 'credito' && h`<div class="tercia">
          ${campo('limite', 'Límite', entradaMonto('limite', b.limite))}
          ${campo('diaCorte', 'Día de corte', entrada('diaCorte', b.diaCorte, { extra: h`inputmode="numeric" maxlength="2" placeholder="15"` }))}
          ${campo('diaPago', 'Día límite de pago', entrada('diaPago', b.diaPago, { extra: h`inputmode="numeric" maxlength="2" placeholder="5"` }))}</div>
          <div data-parte="exigible"></div>
          <p class="ayuda" data-parte="msi-previas"></p>`}`,
      exigible: (p, b) => (pideExigible(b)
        ? campo('exigible', 'Pago para no generar intereses del último corte', entradaMonto('exigible', b.exigible), 'Viene en tu último estado de cuenta. Si ya lo pagaste, pon 0. Si lo dejas vacío, se toma toda tu deuda.')
        : h`<p class="ayuda">Ya hubo un corte desde esa fecha: el pago para no generar intereses se calcula con tus movimientos. Si ya pagaste, usa Pagar.</p>`),
      'msi-previas': (p, b) => (!b.favor && leerSaldo(b.monto) && !estado.movs.some((m) => m.cuenta === p.id && m.msi && m.fecha < b.fechaInicial)
        ? '¿Ya traes compras a meses sin intereses? Después de guardar, anota cada una con su fecha original y su monto total. No cambian lo que debes hoy, pero sin ellas te vamos a pedir de más cada mes.' : ''),
    },
    pie: () => guardarPie(),
    enviar(p, b) {
      const e = {};
      const previa = p.id ? mapaCuentas().get(p.id) : null;
      if (!b.nombre.trim()) e.nombre = 'Ponle un nombre.';
      const saldo = leerSaldo(b.monto);
      if (saldo == null) e.monto = 'No se entiende el monto.';
      if (!N.esFecha(b.fechaInicial)) e.fechaInicial = 'Revisa la fecha.';
      else if (b.fechaInicial > hoyF()) e.fechaInicial = 'No puede ser una fecha futura.';
      const credito = b.tipo === 'credito';
      const dia = (k) => { const t = String(b[k]).trim(); if (!credito || !t) return null; const n = Number(t); if (Number.isInteger(n) && n >= 1 && n <= 31) return n; e[k] = 'Del 1 al 31.'; return null; };
      const diaCorte = dia('diaCorte');
      const diaPago = dia('diaPago');
      const limite = credito && String(b.limite).trim() ? N.parseMonto(b.limite) : null;
      if (credito && String(b.limite).trim() && limite == null) e.limite = 'No se entiende.';
      const pide = credito && pideExigible(b);
      const exigible = pide && String(b.exigible).trim() ? leerSaldo(b.exigible) : null;
      if (pide && String(b.exigible).trim() && (exigible == null || exigible < 0)) e.exigible = 'No se entiende el monto.';
      if (Object.keys(e).length) return e;
      const cuenta = Object.assign({ orden: estado.cuentas.length, archivada: false, creado: Date.now() }, previa, {
        id: previa ? previa.id : N.nuevoId('c-'), nombre: b.nombre.trim(), tipo: b.tipo,
        saldoInicial: esDeuda(b.tipo) ? (b.favor ? Math.abs(saldo) : saldo ? -Math.abs(saldo) : 0) : saldo,
        fechaInicial: b.fechaInicial, limite, diaCorte, diaPago, exigibleInicial: credito && !pide && previa ? previa.exigibleInicial : exigible,
      });
      const params = Object.assign({}, p);
      const copia = Object.assign({}, b);
      mandar(() => tienda.guardarCuenta(cuenta), { fallo: `No se guardó ${cuenta.nombre}`, editar: () => abrirHoja('cuenta', params, copia) })
        .then((bien) => bien && avisar({ texto: previa ? `${cuenta.nombre}, actualizada` : `${cuenta.nombre}, agregada`, acciones: previa ? [{ texto: 'Deshacer', hacer: () => mandar(() => tienda.guardarCuenta(previa)) }] : [] }));
      return null;
    },
  };

  const renglon = (accion, icono, texto, nota, op) => h`<li><button type="button" class="renglon ${op.clase}" data-accion="${accion}" data-id="${op.id}" ${op.apagado && h`disabled`}>${ic(icono)}<span>${texto}${nota && h`<small>${nota}</small>`}</span></button></li>`;

  /* --- Hoja: opciones de una cuenta --- */
  const hojaOpciones = {
    titulo: (p) => nombreCuenta(p.id),
    inicial: () => ({}),
    marco: () => h`<div data-parte="todo"></div>`,
    partes: {
      todo: (p) => {
        const c = mapaCuentas().get(p.id);
        if (!c) return h`<p>Esta cuenta ya no existe.</p>`;
        const usada = estado.movs.some((m) => m.cuenta === c.id || m.cuentaDestino === c.id);
        const enFijos = estado.recurrentes.some((r) => r.cuenta === c.id || r.cuentaDestino === c.id);
        const saldo = saldos().get(c.id) || 0;
        const op = { id: c.id };
        return h`<p class="opciones-saldo"><strong>${din(esDeuda(c.tipo) ? Math.abs(saldo) : saldo)}</strong> <span>${esDeuda(c.tipo) ? (saldo > 0 ? 'a favor' : 'debes hoy') : 'hoy'}</span></p><ul class="renglones">
          ${c.tipo === 'credito' && renglon('pagar-tarjeta', 'transferencia', 'Pagar', 'Transferencia desde otra cuenta', op)}
          ${renglon('actualizar-saldo', 'ajuste', 'Actualizar saldo', 'Cuando el banco dice otra cosa', op)}
          ${renglon('ver-cuenta', 'movimientos', 'Ver movimientos', '', op)}
          ${renglon('editar-cuenta', 'editar', 'Editar', '', op)}
          ${renglon('archivar-cuenta', 'ojo-no', 'Archivar', enFijos ? 'La usa un pago fijo: cámbiale la cuenta' : 'Deja de contar en tu patrimonio; su historial se queda', op)}
          ${renglon('borrar-cuenta', 'borrar', 'Borrar', usada ? 'Tiene movimientos: archívala' : enFijos ? 'La usa un pago fijo: cámbialo primero' : '', Object.assign({ apagado: usada || enFijos, clase: 'peligro' }, op))}
        </ul>`;
      },
    },
  };

  /* --- Hoja: actualizar saldo --- */
  const saldoEscrito = (c, b) => { const s = leerSaldo(b.monto); return s == null || !String(b.monto).trim() ? null : esDeuda(c.tipo) ? (b.favor ? Math.abs(s) : s ? -Math.abs(s) : 0) : s; };
  const hojaSaldo = {
    titulo: (p) => `Actualizar saldo de ${nombreCuenta(p.id)}`,
    inicial: () => ({ monto: '', favor: false }),
    marco: (p, b) => {
      const c = mapaCuentas().get(p.id);
      return h`<div class="campo campo-monto"><label for="f-monto">${esDeuda(c.tipo) ? 'Lo que debes según el banco' : 'Lo que tienes de verdad'}</label>${entradaMonto('monto', b.monto, true)}<p class="error" id="e-monto"></p></div>
        ${esDeuda(c.tipo) && h`<label class="casilla"><input type="checkbox" id="f-favor" data-campo="favor" ${b.favor && h`checked`}><span>Es saldo a mi favor</span></label>`}
        <div data-parte="diferencia" class="comparacion" aria-live="polite"></div>`;
    },
    partes: {
      diferencia: (p, b) => {
        const c = mapaCuentas().get(p.id);
        const actual = saldos().get(p.id) || 0;
        const nuevo = saldoEscrito(c, b);
        const deuda = esDeuda(c.tipo);
        const lee = (s) => (deuda ? `${din(Math.abs(s))}${s > 0 ? ' a favor' : ''}` : din(s));
        const compara = (dif) => {
          if (!deuda) return din(dif, { signo: true });
          const cuanto = din(Math.abs(dif));
          return actual >= 0 && nuevo >= 0 ? `${cuanto} ${dif > 0 ? 'más' : 'menos'} a favor` : `Debes ${cuanto} ${dif < 0 ? 'más' : 'menos'}`;
        };
        return h`<dl class="cuadro"><div><dt>Según lo anotado</dt><dd>${lee(actual)}</dd></div>${nuevo != null && h`<div><dt>Diferencia</dt><dd>${nuevo === actual ? 'Ninguna, ya coincide' : compara(nuevo - actual)}</dd></div>`}</dl>
          <p class="ayuda">${nuevo != null && nuevo !== actual ? 'Se guarda un ajuste por la diferencia con fecha de hoy. No cuenta como gasto ni como ingreso.' : 'Si la diferencia es un gasto que olvidaste, mejor anótalo: así sale en tus reportes.'}</p>`;
      },
    },
    pie: () => guardarPie('Guardar ajuste'),
    enviar(p, b) {
      const nuevo = saldoEscrito(mapaCuentas().get(p.id), b);
      if (nuevo == null) return { monto: 'Escribe el saldo de hoy.' };
      const dif = nuevo - (saldos().get(p.id) || 0);
      if (!dif) { avisar({ texto: 'Ya coincidía. No hubo nada que ajustar.' }); return null; }
      const ahora = Date.now();
      registrarMov({ id: N.nuevoId('m-'), tipo: 'ajuste', monto: dif, fecha: hoyF(), cuenta: p.id, cuentaDestino: null, categoria: null, concepto: '', msi: 0, recId: null, recFecha: null, creado: ahora, mod: ahora },
        { texto: `Saldo de ${nombreCuenta(p.id)} actualizado`, borradorSaldo: [p, Object.assign({}, b)] });
      return null;
    },
  };

  /* --- Hoja: presupuesto de una categoría --- */
  const hojaPresupuesto = {
    titulo: (p, b) => (p.id ? nombreCategoria(p.id) : 'Presupuesto por categoría'),
    inicial: (p) => ({ categoria: p.id || '', monto: p.id ? textoMonto(N.presupuestoDe(estado.presupuestos, p.id, p.mes) || null) : '' }),
    marco: (p, b) => h`
      ${!p.id && campo('categoria', 'Categoría', elegir('categoria', h`<option value="">Elige una</option>${estado.categorias.filter((c) => c.tipo === 'gasto' && !c.archivada && !N.presupuestoDe(estado.presupuestos, c.id, p.mes)).sort(porOrden).map((c) => opcion(c.id, c.nombre, b.categoria))}`))}
      <div class="campo campo-monto"><label for="f-monto">Tope al mes</label>${entradaMonto('monto', b.monto, true)}<p class="error" id="e-monto"></p></div>
      <div data-parte="contexto"></div>
      <p class="ayuda">Vale desde ${nombreMes(p.mes, true)} en adelante. Los meses anteriores se quedan como estaban.</p>`,
    partes: {
      contexto: (p, b) => {
        const id = p.id || b.categoria;
        if (!id) return '';
        const sug = N.sugerirPresupuesto(estado.movs, p.mes).get(id);
        const meses = [3, 2, 1].map((k) => { const m = N.sumarMesesMes(p.mes, -k); return [m, resumenEntero(m).porCategoria.get(id) || 0]; });
        return h`<dl class="cuadro cuadro-tres">${meses.map(([m, v]) => h`<div><dt>${mayus(nombreMes(m))}</dt><dd>${din0(v)}</dd></div>`)}</dl>
          ${sug > 0 && h`<p>${boton('usar-sugerido', oculto() ? 'Usar tu promedio' : `Usar ${din0(sug)}, tu promedio`, { valor: sug, clase: 'chico' })}</p>`}`;
      },
    },
    pie: (p) => h`${guardarPie()}${p.id && N.presupuestoDe(estado.presupuestos, p.id, p.mes) > 0 && h`<span class="empuja">${enlace('quitar-presupuesto', 'Quitar tope', { id: p.id, clase: 'peligro' })}</span>`}`,
    enviar(p, b) {
      const id = p.id || b.categoria;
      const e = {};
      if (!id) e.categoria = 'Elige la categoría.';
      const monto = N.parseMonto(b.monto);
      if (monto == null) e.monto = 'Escribe un monto mayor a cero.';
      if (Object.keys(e).length) return e;
      ponerPresupuesto(id, p.mes, monto, b);
      return null;
    },
  };

  /* --- Hoja: sugerencias de presupuesto --- */
  const hojaSugerir = {
    titulo: (p) => `Presupuesto para ${nombreMes(p.mes)}`,
    inicial: (p) => ({
      filas: Array.from(N.sugerirPresupuesto(estado.movs, p.mes), ([id, monto]) => ({ id, monto: textoMonto(monto), sugerido: monto, tenia: N.presupuestoDe(estado.presupuestos, id, p.mes) || 0 }))
        .filter((f) => mapaCategorias().has(f.id) && !mapaCategorias().get(f.id).archivada && f.sugerido > 0).sort((a, b) => b.sugerido - a.sugerido).map((f) => Object.assign(f, { si: !f.tenia })),
    }),
    marco: (p, b) => (b.filas.length ? h`<p>Es el promedio de lo que gastaste en tus últimos meses, redondeado hacia arriba. Cambia lo que quieras y quita lo que no vas a cuidar.</p>
      <ul class="sugeridos">${b.filas.map((f, i) => h`<li><label class="casilla"><input type="checkbox" id="f-si-${i}" data-fila="si" data-indice="${i}" ${f.si && h`checked`}><span>${mapaCategorias().get(f.id).nombre}${f.tenia > 0 && h`<small>hoy ${din0(f.tenia)}</small>`}</span></label>
        ${conSimbolo(h`<input id="f-monto-${i}" data-fila="monto" data-indice="${i}" value="${f.monto}" inputmode="decimal" aria-label="Tope de ${mapaCategorias().get(f.id).nombre}">`)}</li>`)}</ul>
      <p class="error" id="e-filas"></p><div data-parte="suma" class="comparacion"></div>`
      : h`<div class="vacio"><p><strong>Todavía no hay de dónde sacar un promedio.</strong> Con un mes de gastos anotados ya se puede. Por ahora, pon los topes a mano.</p></div>`),
    partes: { suma: (p, b) => h`<dl class="cuadro"><div><dt>Suma de lo elegido</dt><dd>${din0(suma(b.filas.filter((f) => f.si), (f) => N.parseMonto(f.monto) || 0))}</dd></div></dl>` },
    pie: (p, b) => (b.filas.length ? guardarPie('Guardar los elegidos') : boton('nuevo-presupuesto', 'Elegir categoría', { clase: 'lleno' })),
    enviar(p, b) {
      const elegidas = b.filas.filter((f) => f.si).map((f) => ({ id: f.id, antes: topePropio(f.id, p.mes), monto: N.parseMonto(f.monto) }));
      if (!elegidas.length) return { filas: 'Elige al menos una categoría.' };
      if (elegidas.some((f) => f.monto == null)) return { filas: 'Hay un monto que no se entiende.' };
      const copia = { filas: b.filas.map((f) => Object.assign({}, f)) };
      mandar(async () => { for (const f of elegidas) await tienda.guardarPresupuesto(f.id, p.mes, f.monto); }, { fallo: 'No se guardó todo el presupuesto', editar: () => abrirHoja('sugerir', p, copia) })
        .then((bien) => bien && avisar({ texto: `${plural(elegidas.length, 'tope guardado', 'topes guardados')} desde ${nombreMes(p.mes)}`, acciones: [{ texto: 'Deshacer', hacer: () => mandar(async () => { for (const f of elegidas) await tienda.guardarPresupuesto(f.id, p.mes, f.antes); }) }] }));
      return null;
    },
  };

  /* --- Hoja: pago fijo --- */

  function recurrenteDesde(p, b) {
    const e = {};
    const previo = p.id ? estado.recurrentes.find((r) => r.id === p.id) : null;
    const monto = N.parseMonto(b.monto);
    if (monto == null) e.monto = 'Escribe un monto mayor a cero.';
    if (!b.concepto.trim()) e.concepto = 'Ponle un nombre para reconocerlo.';
    if (!mapaCuentas().has(b.cuenta)) e.cuenta = 'Elige la cuenta.';
    if (b.tipo === 'transferencia' && (!mapaCuentas().has(b.cuentaDestino) || b.cuentaDestino === b.cuenta)) e.cuentaDestino = 'Elige otra cuenta.';
    if (!N.esFecha(b.inicio)) e.inicio = 'Revisa la fecha.';
    if (b.fin && (!N.esFecha(b.fin) || b.fin < b.inicio)) e.fin = 'Tiene que ser después de la primera.';
    if (Object.keys(e).length) return { errores: e };
    const cat = mapaCategorias().get(b.categoria);
    const rec = Object.assign({ omitidas: {}, creado: Date.now() }, previo, {
      id: previo ? previo.id : N.nuevoId('p-'), tipo: b.tipo, concepto: b.concepto.trim(), monto, cuenta: b.cuenta, cuentaDestino: b.tipo === 'transferencia' ? b.cuentaDestino : null,
      categoria: b.tipo !== 'transferencia' && cat && cat.tipo === b.tipo ? cat.id : null, frecuencia: b.frecuencia, inicio: b.inicio, fin: b.fin || null, activa: !!b.activa,
      pausada: b.activa ? null : previo && !previo.activa ? previo.pausada : hoyF(),
    });
    return { previo, rec: previo ? N.ajustarCalendario(previo, rec, estado.movs, hoyF()) : rec };
  }
  const hojaRecurrente = {
    titulo: (p) => (p.id ? 'Editar pago fijo' : 'Agregar pago fijo'),
    inicial: (p) => {
      const r = p.id && estado.recurrentes.find((x) => x.id === p.id);
      if (!r) return { tipo: 'gasto', concepto: '', monto: '', categoria: null, catTocada: false, cuenta: cuentaPorOmision() || '', cuentaAuto: true, cuentaDestino: '', frecuencia: 'mensual', inicio: hoyF(), fin: '', activa: true, verTodas: false };
      return { tipo: r.tipo, concepto: r.concepto, monto: textoMonto(r.monto), categoria: r.categoria, catTocada: true, cuenta: r.cuenta, cuentaDestino: r.cuentaDestino || '', frecuencia: r.frecuencia, inicio: r.inicio, fin: r.fin || '', activa: r.activa, verTodas: false };
    },
    marco: (p, b) => h`
      ${segmento('tipo', 'Tipo', [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['transferencia', 'Transferencia']], b.tipo)}
      <div class="campo campo-monto"><label for="f-monto">Monto</label>${entradaMonto('monto', b.monto, !p.id)}<p class="error" id="e-monto"></p></div>
      ${campo('concepto', 'Concepto', entrada('concepto', b.concepto, { extra: h`maxlength="120" placeholder="Renta, luz, Netflix, nómina"` }))}
      <div class="par">${campo('frecuencia', 'Se repite', elegir('frecuencia', Object.keys(FRECUENCIAS).map((f) => opcion(f, FRECUENCIAS[f], b.frecuencia))))}
        ${campo('inicio', 'Primera fecha', entrada('inicio', b.inicio, { tipo: 'date' }))}</div>
      <p class="ayuda" data-parte="fechas"></p>
      <div data-parte="cuentas" class="par"></div>
      <div data-parte="categoria"></div>
      ${campo('fin', 'Termina (opcional)', entrada('fin', b.fin, { tipo: 'date' }))}
      ${p.id && h`<label class="casilla"><input type="checkbox" id="f-activa" data-campo="activa" ${b.activa && h`checked`}><span>Activo<small>En pausa no te lo recuerda</small></span></label>`}`,
    partes: {
      fechas: (p, b) => {
        if (!N.esFecha(b.inicio)) return '';
        const desde = b.inicio > hoyF() ? b.inicio : hoyF();
        const previo = p.id && estado.recurrentes.find((r) => r.id === p.id);
        const nuevo = Object.assign({ id: 'x', omitidas: {} }, previo, { frecuencia: b.frecuencia, inicio: b.inicio, fin: b.fin || null, activa: true });
        const lista = N.pendientes([previo ? N.ajustarCalendario(previo, nuevo, estado.movs, hoyF()) : nuevo], estado.movs, desde, N.diasEntre(desde, N.sumarMeses(desde, 25)))
          .map((x) => x.fecha).filter((f) => f >= desde).slice(0, 3);
        const nota = b.frecuencia === 'quincenal' ? 'El 15 y el último día de cada mes. ' : '';
        return lista.length ? `${nota}Siguen: ${lista.map(fechaCorta).join(', ')}.` : 'Ya no hay fechas por venir.';
      },
      cuentas: (p, b) => hojaMov.partes.cuentas(p, b, true),
      cuentaDestino: (p, b) => hojaMov.partes.cuentaDestino(p, b),
      categoria: (p, b) => hojaMov.partes.categoria(p, b),
    },
    pie: (p) => h`${guardarPie()}${p.id && h`<span class="empuja">${enlace('borrar-recurrente', 'Borrar', { id: p.id, icono: 'borrar', clase: 'peligro' })}</span>`}`,
    alCambiar(nombre, p, b) { hojaMov.alCambiar(nombre, p, b); },
    enviar(p, b) {
      const r = recurrenteDesde(p, b);
      if (r.errores) return r.errores;
      const copia = Object.assign({}, b);
      // Guardar la ficha nunca quita omitidas: las que agregó este cambio se quitan una por una.
      const omitio = r.previo ? Object.keys(r.rec.omitidas).filter((f) => !Object.hasOwn(r.previo.omitidas, f)) : [];
      const regresar = () => Promise.all([tienda.guardarRecurrente(r.previo)].concat(omitio.map((f) => tienda.omitirOcurrencia(r.previo.id, f, false))));
      mandar(() => tienda.guardarRecurrente(r.rec), { fallo: `No se guardó ${r.rec.concepto}`, editar: () => abrirHoja('recurrente', p, copia) })
        .then((bien) => bien && avisar({ texto: `${r.rec.concepto}, ${r.previo ? 'actualizado' : 'agregado'}`, acciones: [{ texto: 'Deshacer', hacer: () => mandar(() => (r.previo ? regresar() : tienda.borrarRecurrente(r.rec.id))) }] }));
      return null;
    },
  };

  /* --- Hojas: meta y aporte --- */
  const hojaMeta = {
    titulo: (p) => (p.id ? 'Editar meta' : 'Agregar meta'),
    inicial: (p) => { const m = p.id && estado.metas.find((x) => x.id === p.id); return m ? { nombre: m.nombre, objetivo: textoMonto(m.objetivo), fechaLimite: m.fechaLimite || '', llevo: '' } : { nombre: '', objetivo: '', fechaLimite: '', llevo: '' }; },
    marco: (p, b) => h`
      ${campo('nombre', 'Para qué', entrada('nombre', b.nombre, { extra: h`maxlength="60" placeholder="Fondo de emergencia" ${!p.id && h`data-foco`}` }))}
      <div class="par">${campo('objetivo', 'Cuánto necesitas', entradaMonto('objetivo', b.objetivo))}${campo('fechaLimite', 'Para cuándo (opcional)', entrada('fechaLimite', b.fechaLimite, { tipo: 'date' }))}</div>
      ${!p.id && campo('llevo', 'Ya llevas (opcional)', entradaMonto('llevo', b.llevo))}
      <p class="ayuda" data-parte="ritmo"></p>`,
    partes: {
      ritmo: (p, b) => {
        const objetivo = N.parseMonto(b.objetivo);
        if (objetivo == null || !N.esFecha(b.fechaLimite)) return '';
        const previa = p.id && estado.metas.find((x) => x.id === p.id);
        const llevo = N.parseMonto(b.llevo);
        const e = N.estadoMeta({ id: 'x', nombre: '', objetivo, fechaLimite: b.fechaLimite, aportes: previa ? previa.aportes : llevo ? { a: { fecha: hoyF(), monto: llevo } } : {}, archivada: false, creado: 0 }, hoyF());
        return e.vencida ? 'Esa fecha ya pasó.' : e.sugeridoMensual ? `Para llegar: ${(previa ? din : dinForma)(e.sugeridoMensual, { decimales: false })} al mes.` : '';
      },
    },
    pie: (p) => h`${guardarPie()}${p.id && h`<span class="empuja">${enlace('archivar-meta', 'Archivar', { id: p.id })}${enlace('borrar-meta', 'Borrar', { id: p.id, clase: 'peligro' })}</span>`}`,
    enviar(p, b) {
      const e = {};
      const previa = p.id ? estado.metas.find((x) => x.id === p.id) : null;
      if (!b.nombre.trim()) e.nombre = 'Ponle un nombre.';
      const objetivo = N.parseMonto(b.objetivo);
      if (objetivo == null) e.objetivo = 'Escribe un monto mayor a cero.';
      if (b.fechaLimite && !N.esFecha(b.fechaLimite)) e.fechaLimite = 'Revisa la fecha.';
      const llevo = String(b.llevo).trim() ? leerSaldo(b.llevo) : 0;
      if (llevo == null || llevo < 0) e.llevo = 'No se entiende el monto.';
      if (Object.keys(e).length) return e;
      const aportes = previa ? previa.aportes : llevo ? { [N.nuevoId('a-')]: { fecha: hoyF(), monto: llevo } } : {};
      const meta = Object.assign({ archivada: false, creado: Date.now() }, previa, { id: previa ? previa.id : N.nuevoId('o-'), nombre: b.nombre.trim(), objetivo, fechaLimite: b.fechaLimite || null, aportes });
      const copia = Object.assign({}, b);
      mandar(() => tienda.guardarMeta(meta), { fallo: `No se guardó ${meta.nombre}`, editar: () => abrirHoja('meta', p, copia) })
        .then((bien) => bien && avisar({ texto: `${meta.nombre}, ${previa ? 'actualizada' : 'agregada'}` }));
      return null;
    },
  };
  const hojaAporte = {
    titulo: (p) => `${p.signo > 0 ? 'Aportar a' : 'Retirar de'} ${(estado.metas.find((m) => m.id === p.id) || { nombre: 'la meta' }).nombre}`,
    inicial: () => ({ monto: '', fecha: hoyF() }),
    marco: (p, b) => h`<div class="campo campo-monto"><label for="f-monto">Monto</label>${entradaMonto('monto', b.monto, true)}<p class="error" id="e-monto"></p></div><div data-parte="ritmo"></div>
      ${campo('fecha', 'Fecha', entrada('fecha', b.fecha, { tipo: 'date' }))}<p class="ayuda">No mueve dinero entre tus cuentas. Si lo pasaste a otra, anota también la transferencia.</p>`,
    partes: {
      ritmo: (p) => {
        const m = estado.metas.find((x) => x.id === p.id);
        const e = m && N.estadoMeta(m, hoyF());
        if (!e || p.signo < 0) return '';
        const valor = e.sugeridoMensual || (e.falta > 0 ? e.falta : 0);
        const texto = e.sugeridoMensual ? `Usar ${oculto() ? '' : `${din(valor)}, `}lo que toca al mes para llegar` : oculto() ? 'Completar lo que falta' : `Completar con ${din(valor)}`;
        return valor > 0 && h`<p>${boton('usar-sugerido', texto, { valor, clase: 'chico' })}</p>`;
      },
    },
    pie: (p) => guardarPie(p.signo > 0 ? 'Aportar' : 'Retirar'),
    enviar(p, b) {
      const e = {};
      const monto = N.parseMonto(b.monto);
      const meta = estado.metas.find((m) => m.id === p.id);
      if (monto == null) e.monto = 'Escribe un monto mayor a cero.';
      else if (p.signo < 0 && meta && monto > N.estadoMeta(meta, hoyF()).ahorrado) e.monto = oculto() ? 'Es más de lo que llevas apartado.' : `Solo hay ${din(N.estadoMeta(meta, hoyF()).ahorrado)}.`;
      if (!N.esFecha(b.fecha)) e.fecha = 'Revisa la fecha.';
      if (Object.keys(e).length) return e;
      const id = N.nuevoId('a-');
      const copia = Object.assign({}, b);
      mandar(() => tienda.guardarAporte(p.id, id, { fecha: b.fecha, monto: monto * p.signo }), { fallo: 'No se guardó el aporte', editar: () => abrirHoja('aporte', p, copia) })
        .then((bien) => bien && avisar({ texto: `${p.signo > 0 ? 'Aportaste' : 'Retiraste'} ${dinDe(copia, monto)}`, acciones: [{ texto: 'Deshacer', hacer: () => mandar(() => tienda.guardarAporte(p.id, id, null)) }] }));
      return null;
    },
  };

  /* --- Hoja: categoría --- */
  const hojaCategoria = {
    titulo: (p) => (p.id ? 'Editar categoría' : `Agregar categoría de ${p.tipo}`),
    inicial: (p) => { const c = p.id && mapaCategorias().get(p.id); return c ? { nombre: c.nombre, icono: iconoCategoria(c) } : { nombre: '', icono: 'otros' }; },
    marco: (p, b) => h`${campo('nombre', 'Nombre', entrada('nombre', b.nombre, { extra: h`maxlength="40" data-foco` }))}
      <fieldset class="campo iconos-elegir"><legend>Icono</legend><div>${Object.keys(ICONOS_CATEGORIA).map((i) => h`<label><input type="radio" name="f-icono" id="f-icono-${i}" data-campo="icono" value="${i}" ${i === b.icono && h`checked`} aria-label="${ICONOS_CATEGORIA[i]}"><span>${ic(i)}</span></label>`)}</div></fieldset>`,
    partes: {},
    pie: (p) => { const c = p.id && mapaCategorias().get(p.id); return h`${guardarPie()}${c && h`<span class="empuja">${enlace('archivar-categoria', c.archivada ? 'Reactivar' : 'Archivar', { id: c.id })}</span>`}`; },
    enviar(p, b) {
      const previa = p.id ? mapaCategorias().get(p.id) : null;
      const nombre = b.nombre.trim();
      const tipo = previa ? previa.tipo : p.tipo;
      if (!nombre) return { nombre: 'Ponle un nombre.' };
      if (estado.categorias.some((c) => c.tipo === tipo && c.id !== p.id && plano1(c.nombre) === plano1(nombre))) return { nombre: 'Ya hay una con ese nombre.' };
      const cat = Object.assign({ archivada: false, orden: estado.categorias.length + 1 }, previa, { id: previa ? previa.id : N.nuevoId(tipo === 'gasto' ? 'g-' : 'i-'), nombre, tipo, icono: b.icono });
      const copia = Object.assign({}, b);
      mandar(() => tienda.guardarCategoria(cat), { fallo: `No se guardó ${nombre}`, editar: () => abrirHoja('categoria', p, copia) }).then((bien) => bien && avisar({ texto: `${nombre}, ${previa ? 'actualizada' : 'agregada'}` }));
      return null;
    },
  };

  /* --- Hoja: importar CSV --- */
  let lecturaCSV = { llave: null, valor: null };
  function leerImporte(b) {
    if (!b.texto) return null;
    const llave = JSON.stringify([b.marca, b.mapeo, b.cuenta, b.invertir, b.origenPagos, estado.movs.length]);
    if (lecturaCSV.llave === llave) return lecturaCSV.valor;
    const { filas } = N.parseCSV(b.texto);
    const mapeo = Object.assign({}, N.detectarColumnas(filas), b.mapeo);
    const r = N.filasAMovs(filas, mapeo, { cuenta: b.cuenta, categorias: estado.categorias, movs: estado.movs, invertirSigno: !!b.invertir, ahora: Date.now() });
    // Un pago a la tarjeta leído como ingreso inflaría los reportes: es una transferencia desde otra cuenta.
    const pagos = r.movs.filter((x) => x.posiblePago).length;
    if (b.origenPagos && b.origenPagos !== b.cuenta) {
      r.movs.forEach((x) => { if (x.posiblePago) x.mov = Object.assign({}, x.mov, { tipo: 'transferencia', cuenta: b.origenPagos, cuentaDestino: b.cuenta, categoria: null }); });
    }
    lecturaCSV = { llave, valor: { filas, mapeo, pagos, movs: r.movs, errores: r.errores } };
    return lecturaCSV.valor;
  }
  const porImportar = (b) => { const l = leerImporte(b); return l ? l.movs.filter((x) => b.repetidos || !x.duplicado) : []; };
  const hojaImportar = {
    titulo: () => 'Importar movimientos',
    inicial: () => ({ texto: '', marca: 0, archivo: '', cuenta: ui.filtros.cuenta || cuentaPorOmision() || '', invertir: false, repetidos: false, origenPagos: '', mapeo: {} }),
    marco: (p, b) => h`
      <div data-parte="archivo"></div>
      <div data-parte="cuenta"></div>
      <div data-parte="columnas"></div>
      <div data-parte="muestra"></div>
      <p class="error" id="e-archivo"></p>`,
    partes: {
      archivo: (p, b) => h`<label class="soltar" for="f-archivo">${ic('importar')}<span><strong>${b.archivo || 'Elige el archivo CSV de tu banco'}</strong><small>${b.archivo ? 'Toca para cambiarlo' : 'En la banca en línea suele estar como “descargar movimientos”.'}</small></span>
        <input id="f-archivo" type="file" ${aceptar('.csv,.txt,text/csv,text/plain')} data-archivo="csv"></label>
        ${!b.texto && h`<details><summary>O pega el texto</summary><textarea id="f-texto" data-pegar="csv" rows="4" aria-label="Texto del CSV" placeholder="Fecha,Concepto,Cargo,Abono"></textarea></details>`}`,
      cuenta: (p, b) => campo('cuenta', 'Son movimientos de', elegir('cuenta', opcionesCuenta(b.cuenta))),
      columnas: (p, b) => {
        const l = leerImporte(b);
        if (!l || !l.filas.length) return '';
        const n = Math.max(...l.filas.slice(0, 60).map((f) => f.length));
        const nombres = Array.from({ length: n }, (_, i) => (l.mapeo.encabezado && (l.filas[Math.max(0, (l.mapeo.primeraFila || 1) - 1)] || [])[i]) || `Columna ${i + 1}`);
        const sel = (k, etiqueta) => campo(`m-${k}`, etiqueta, h`<span class="selector"><select id="f-m-${k}" data-mapeo="${k}">${opcion('-1', 'No viene', String(l.mapeo[k]))}${nombres.map((t, i) => opcion(String(i), t, String(l.mapeo[k])))}</select>${ic('abajo')}</span>`);
        return h`<details class="tabla-alterna" data-abierto="columnas" ${(ui.abiertos.columnas || !l.movs.length) && h`open`}><summary>Qué trae cada columna</summary><div class="tercia">
          ${sel('fecha', 'Fecha')}${sel('concepto', 'Concepto')}${campo('m-orden', 'Orden de la fecha', h`<span class="selector"><select id="f-m-orden" data-mapeo="orden">${[['dmy', 'Día, mes, año'], ['mdy', 'Mes, día, año'], ['ymd', 'Año, mes, día']].map(([v, t]) => opcion(v, t, l.mapeo.orden))}</select>${ic('abajo')}</span>`)}
          ${sel('monto', 'Monto')}${sel('cargo', 'Cargos')}${sel('abono', 'Abonos')}</div></details>`;
      },
      muestra: (p, b) => {
        const l = leerImporte(b);
        if (!l) return '';
        const repetidos = l.movs.filter((x) => x.duplicado).length;
        const lista = porImportar(b);
        return h`<p class="importe-resumen"><strong>${plural(lista.length, 'movimiento', 'movimientos')} por importar.</strong>
            ${repetidos > 0 && ` ${plural(repetidos, 'ya lo tienes anotado', 'ya los tienes anotados')}.`}${l.errores.length > 0 && ` ${plural(l.errores.length, 'renglón no se entendió', 'renglones no se entendieron')}.`}</p>
          ${lista.length > 0 && h`<ul class="lista importe">${lista.slice(0, 6).map((x) => filaMovSimple(x.mov))}</ul>${lista.length > 6 && h`<p class="quieto">y ${lista.length - 6} más</p>`}`}
          ${l.pagos > 0 && campo('origenPagos', `${plural(l.pagos, 'abono parece pago', 'abonos parecen pagos')} de la tarjeta. Salió de`, elegir('origenPagos', opcionesCuenta(b.origenPagos, { sin: 'No es un pago: déjalo como ingreso', filtro: (c) => c.id !== b.cuenta })))}
          <label class="casilla"><input type="checkbox" id="f-invertir" data-campo="invertir" ${b.invertir && h`checked`}><span>Los gastos salen como ingresos: voltéalos</span></label>
          ${repetidos > 0 && h`<label class="casilla"><input type="checkbox" id="f-repetidos" data-campo="repetidos" ${b.repetidos && h`checked`}><span>Importar también los repetidos</span></label>`}
          ${l.errores.length > 0 && h`<details class="tabla-alterna"><summary>Renglones que se quedan fuera</summary><ul class="simple">${l.errores.slice(0, 20).map((e) => h`<li>Renglón ${e.fila}: ${e.motivo}</li>`)}</ul></details>`}`;
      },
    },
    pie: (p, b) => h`<span data-parte="boton"></span>`,
    enviar(p, b) {
      const lista = porImportar(b).map((x) => x.mov);
      if (!b.texto) return { archivo: 'Primero elige el archivo.' };
      if (!mapaCuentas().has(b.cuenta)) return { cuenta: 'Elige la cuenta.' };
      if (!lista.length) return { archivo: 'No hay nada nuevo que importar. Revisa qué trae cada columna.' };
      const copia = Object.assign({}, b);
      const progreso = avisar({ texto: `Importando ${plural(lista.length, 'movimiento', 'movimientos')}…`, dura: 0 });
      mandar(() => tienda.guardarMovs(lista), { fallo: 'No se importó todo', editar: () => abrirHoja('importar', p, copia) }).then((bien) => {
        progreso.cerrar();
        if (bien) avisar({ texto: `${plural(lista.length, 'movimiento importado', 'movimientos importados')}`, dura: 12000, acciones: [{ texto: 'Deshacer', hacer: () => mandar(() => tienda.borrarMovs(lista.map((m) => m.id)), { fallo: 'No se pudo deshacer completo' }) }] });
      });
      ir('movimientos', { mes: TODOS, cuenta: b.cuenta });
      return null;
    },
  };
  hojaImportar.partes.boton = (p, b) => { const n = porImportar(b).length; return guardarPie(n ? `Importar ${n}` : 'Importar'); };
  const filaMovSimple = (m) => { const x = montoDeFila(m, m.monto); return h`<li class="pago"><span class="mov-texto"><span class="mov-titulo">${tituloMov(m)}</span><span class="mov-detalle">${fechaCorta(m.fecha)} · ${m.tipo === 'transferencia' ? 'Transferencia' : nombreCategoria(m.categoria)}</span></span><span class="monto ${x.clase}">${x.texto}</span></li>`; };

  /* --- Hoja: restaurar respaldo --- */
  const NOMBRES_CONTEO = { cuentas: ['cuenta', 'cuentas'], movs: ['movimiento', 'movimientos'], categorias: ['categoría', 'categorías'], presupuestos: ['categoría con presupuesto', 'categorías con presupuesto'], recurrentes: ['pago fijo', 'pagos fijos'], metas: ['meta', 'metas'] };
  let respaldoLeido = null; // fuera del borrador: puede pesar megas y no debe viajar en la foto de la interfaz
  const hojaRestaurar = {
    titulo: () => 'Restaurar un respaldo',
    inicial: () => { respaldoLeido = null; return { archivo: '', falla: '' }; },
    marco: () => h`<div data-parte="todo"></div><p class="error" id="e-archivo"></p>`,
    partes: {
      todo: (p, b) => h`<label class="soltar" for="f-archivo">${ic('importar')}<span><strong>${b.archivo || 'Elige el archivo del respaldo'}</strong><small>${b.archivo ? 'Toca para cambiarlo' : 'Termina en .json'}</small></span><input id="f-archivo" type="file" ${aceptar('.json,application/json')} data-archivo="respaldo"></label>
        ${b.falla && h`<p class="malo">${ic('alerta', 'mini')}${b.falla}</p>`}
        ${respaldoLeido && h`<h3>Trae esto</h3><ul class="simple">${Object.keys(NOMBRES_CONTEO).filter((k) => respaldoLeido.conteo[k]).map((k) => h`<li>${plural(respaldoLeido.conteo[k], NOMBRES_CONTEO[k][0], NOMBRES_CONTEO[k][1])}</li>`)}</ul>
          ${respaldoLeido.descartados > 0 && h`<p class="ayuda">${plural(respaldoLeido.descartados, 'registro venía dañado y se queda fuera', 'registros venían dañados y se quedan fuera')}.</p>`}
          ${estado && estado.cuentas.length > 0 && h`<div class="advertencia">${ic('alerta')}<p><strong>Reemplaza todo lo que tienes ahora:</strong> ${plural(estado.cuentas.length, 'cuenta', 'cuentas')} y ${plural(estado.movs.length, 'movimiento', 'movimientos')}. No se puede deshacer. ${enlace('respaldar', 'Descarga antes un respaldo de lo actual', { clase: 'chico' })}</p></div>`}`}`,
    },
    pie: () => h`<span data-parte="boton"></span>`,
    enviar(p, b) {
      if (!respaldoLeido) return { archivo: 'Primero elige el archivo.' };
      const leido = respaldoLeido;
      protegerDatos();
      const reabrir = () => { respaldoLeido = leido; abrirHoja('restaurar', p, { archivo: b.archivo, falla: '' }); };
      tareaLarga('restaurar', (avanzar) => tienda.reemplazarTodo(leido.datos, avanzar), reabrir);
      return 'abierta';
    },
  };
  hojaRestaurar.partes.boton = () => (respaldoLeido ? h`<button type="submit" class="boton lleno">${estado && estado.cuentas.length ? 'Reemplazar todo' : 'Restaurar'}</button>` : '');

  /* --- Hoja: borrar todo --- */
  const hojaBorrarTodo = {
    titulo: () => 'Borrar todo',
    inicial: () => ({ palabra: '' }),
    marco: (p, b) => h`<p>Se borran ${plural(estado.cuentas.length, 'cuenta', 'cuentas')} y ${plural(estado.movs.length, 'movimiento', 'movimientos')}, junto con presupuestos, pagos fijos y metas. No se puede deshacer ni recuperar.</p>
      <p>${boton('respaldar', 'Descargar respaldo antes', { icono: 'importar', clase: 'chico' })}</p>
      ${campo('palabra', 'Escribe BORRAR para confirmar', entrada('palabra', b.palabra, { extra: h`autocapitalize="characters" spellcheck="false"` }))}`,
    partes: {},
    pie: () => h`<button type="submit" class="boton peligro-lleno">Borrar todo</button>`,
    enviar(p, b) {
      if (b.palabra.trim().toUpperCase() !== 'BORRAR') return { palabra: 'Escribe la palabra BORRAR.' };
      tareaLarga('borrar', (avanzar) => tienda.borrarTodo(avanzar), () => abrirHoja('borrar-todo'));
      return 'abierta';
    },
  };

  /* --- Hoja: avance de una tarea larga --- */
  const hojaTarea = {
    titulo: (p) => `${p.nombre}…`, inicial: () => ({ razon: 0 }), fija: true,
    marco: () => h`<div data-parte="avance"></div><p>No cierres la página hasta que termine.</p>`,
    partes: { avance: (p, b) => medidor(b.razon, { clase: 'grande', etiqueta: `Avance ${pct(b.razon)}` }) },
  };
  const TAREAS = {
    restaurar: { nombre: 'Restaurando', exito: 'Respaldo restaurado', fallo: 'No se restauró' },
    borrar: { nombre: 'Borrando', exito: 'Todo quedó borrado', fallo: 'No se borró' },
  };
  let avisoDeTarea = null;
  /* Si no alcanzó a empezar, `reabrir` vuelve a la hoja donde se confirma: repetirla sin preguntar se llevaría lo que se anotó después. */
  function tareaLarga(clase, tarea, reabrir) {
    const { nombre, exito, fallo } = TAREAS[clase];
    if (avisoDeTarea) avisoDeTarea.cerrar();
    abrirHoja('tarea', { nombre });
    const avanzar = (a, b) => {
      const hecho = typeof a === 'object' && a ? a.hecho : a;
      const total = typeof a === 'object' && a ? a.total : b;
      if (ui.hoja && ui.hoja.tipo === 'tarea') { ui.hoja.b.razon = total ? hecho / total : hecho <= 1 ? hecho : 0; pintarHoja(); }
    };
    return Promise.resolve().then(() => tarea(avanzar)).then(
      () => { cerrarHoja(true); avisar({ texto: exito }); ir('inicio'); },
      (err) => {
        cerrarHoja(true);
        avisoDeTarea = avisar(err && err.porReenviar ? { texto: `${fallo} completo. Arriba puedes reintentar.`, tono: 'malo' }
          : { texto: `${fallo}. ${(err && err.mensaje) || 'Revisa tu conexión.'}`, tono: 'malo', dura: 0, acciones: [{ texto: 'Reintentar', hacer: reabrir }] });
      });
  }
  const unaVuelta = () => new Promise((listo) => setTimeout(listo, 0));
  /* Termina lo que quedó a medias. Un cambio suelto que siga sin guardarse no cuenta como falla: ese lo dice la franja. */
  const retomarTarea = (error) => tareaLarga(error.general, async (avanzar) => {
    await error.reintentar(avanzar);
    await unaVuelta();
    if (situacion.error && situacion.error.general) throw Object.assign(new Error('a medias'), { porReenviar: true });
  });

  /* --- Hojas: copiar texto y menú del celular --- */
  const hojaCopiar = {
    titulo: (p) => p.nombre, inicial: () => ({}), partes: {},
    marco: (p) => h`<p>Aquí no se pueden bajar archivos. Copia el texto y guárdalo en un archivo llamado <strong>${p.nombre}</strong>.</p><textarea id="f-copia" rows="10" readonly aria-label="Contenido">${p.texto}</textarea>`,
    pie: () => boton('copiar', 'Copiar', { icono: 'duplicar', clase: 'lleno' }),
  };
  const hojaMas = {
    titulo: () => 'Más', inicial: () => ({}), partes: {},
    marco: () => h`<ul class="renglones">${[['cuentas', 'Cuentas'], ['pagos', 'Pagos fijos'], ['metas', 'Metas'], ['analisis', 'Análisis'], ['ajustes', 'Ajustes']].map(([v, t]) => h`<li><button type="button" class="renglon" data-accion="ir" data-valor="${v}" ${ui.vista === v && h`aria-current="page"`}>${ic(v)}<span>${t}</span></button></li>`)}</ul>`,
  };

  const HOJAS = {
    mov: hojaMov, cuenta: hojaCuenta, opciones: hojaOpciones, saldo: hojaSaldo, presupuesto: hojaPresupuesto, sugerir: hojaSugerir, recurrente: hojaRecurrente,
    meta: hojaMeta, aporte: hojaAporte, categoria: hojaCategoria, importar: hojaImportar, restaurar: hojaRestaurar, 'borrar-todo': hojaBorrarTodo, tarea: hojaTarea, copiar: hojaCopiar, mas: hojaMas,
  };

  // ---------- Mecánica de la hoja ----------

  function abrirHoja(tipo, params = {}, borrador) {
    const def = HOJAS[tipo];
    const dlg = $('#hoja');
    const b = borrador || def.inicial(params);
    ui.hoja = { tipo, params, b, sucio: false, errores: {} };
    dlg.className = `hoja-${tipo}`;
    sacarAvisosDeLaHoja();
    poner(dlg, '');
    pintado.delete(dlg);
    dlg.innerHTML = plano(h`<form data-forma="hoja" novalidate autocomplete="off">
      <header><h2 id="hoja-titulo" tabindex="-1"></h2>${!def.fija && botonIcono('cerrar-hoja', 'cerrar', 'Cerrar')}</header>
      <div class="hoja-cuerpo">${def.marco(params, b)}</div>
      <div class="avisos-hoja" id="avisos-hoja" role="status" aria-live="polite"></div>
      ${def.pie && h`<footer>${def.pie(params, b)}</footer>`}</form>`);
    pintarHoja();
    if (!dlg.open) dlg.showModal();
    const foco = $('[data-foco]', dlg);
    if (foco) { foco.focus(); if (foco.select) foco.select(); } else $('#hoja-titulo', dlg).focus();
  }

  function pintarHoja() {
    const hoja = ui.hoja;
    const def = HOJAS[hoja.tipo];
    const dlg = $('#hoja');
    $('#hoja-titulo', dlg).textContent = def.titulo(hoja.params, hoja.b);
    const partes = {};
    Object.keys(def.partes).forEach((k) => { partes[k] = () => def.partes[k](hoja.params, hoja.b); });
    pintarPartes(dlg, partes);
    $$('[data-viva]', dlg).forEach((n) => { if (n !== doc.activeElement && n.value !== hoja.b[n.dataset.campo]) n.value = hoja.b[n.dataset.campo] || ''; });
    pintarErrores();
  }

  function pintarErrores() {
    const { errores } = ui.hoja;
    $$('#hoja .error[id]').forEach((n) => {
      const nombre = n.id.slice(2);
      const texto = errores[nombre] || '';
      if (n.textContent !== texto) n.textContent = texto;
      const control = doc.getElementById(`f-${nombre}`);
      if (control) { if (texto) control.setAttribute('aria-invalid', 'true'); else control.removeAttribute('aria-invalid'); }
    });
  }

  /* Cerrar con algo escrito no lo tira: queda a un toque en el aviso. */
  function cerrarHoja(enviada) {
    const hoja = ui.hoja;
    if (!hoja) return;
    ui.hoja = null;
    const dlg = $('#hoja');
    if (dlg.open) dlg.close();
    sacarAvisosDeLaHoja();
    dlg.innerHTML = '';
    if (!enviada && hoja.sucio) avisar({ texto: 'Cerraste sin guardar.', acciones: [{ texto: 'Recuperar', hacer: () => { abrirHoja(hoja.tipo, hoja.params, hoja.b); ui.hoja.sucio = true; } }] });
    pintar();
  }

  function enviarHoja(valor) {
    const hoja = ui.hoja;
    const def = HOJAS[hoja.tipo];
    if (!def.enviar) return;
    let r;
    try { r = def.enviar(hoja.params, hoja.b, valor); } catch (err) { if (raiz.console) raiz.console.error(err); avisar({ texto: 'Algo falló al preparar el guardado. Lo que escribiste sigue aquí.', tono: 'malo' }); return; }
    if (r && typeof r === 'object') {
      hoja.errores = r;
      pintarErrores();
      const primero = $('#hoja [aria-invalid]');
      if (primero) primero.focus();
      return;
    }
    if (r !== 'abierta') cerrarHoja(true);
  }

  // ==========================================================================
  // Movimientos: guardar, deshacer, borrar
  // ==========================================================================

  /* Con los montos ocultos la cifra se omite, salvo que se acabe de teclear: en puntos no diría nada. */
  const describir = (m, tecleado) => `${TIPOS_MOV[m.tipo]}${tecleado || !oculto() ? ` de ${dinForma(Math.abs(m.monto))}` : ''}${m.concepto ? `, ${m.concepto}` : ''}`;

  /* La tienda aplica el cambio al instante, así que el aviso sale ya; si la escritura se rechaza, se retira. */
  function registrarMov(mov, { previo = null, borrador, params = {}, borradorSaldo, callado, texto, tecleado } = {}) {
    const recuperar = borradorSaldo ? () => abrirHoja('saldo', borradorSaldo[0], borradorSaldo[1]) : borrador ? () => abrirHoja('mov', params, borrador) : null;
    let aviso = null;
    mandar(() => tienda.guardarMov(mov), { fallo: `No se guardó: ${describir(mov, tecleado)}`, editar: recuperar }).then((bien) => {
      if (bien) return;
      if (aviso) aviso.cerrar();
      // Con otra hoja ya abierta, la franja y los avisos quedan detrás: se dice ahí mismo.
      if (callado && ui.hoja && ui.hoja.tipo === 'mov') {
        Object.assign(ui.hoja.b, { confirmado: 'El anterior no se guardó. Al cerrar esta hoja puedes reintentar.', sinGuardar: true });
        pintarHoja();
      }
    });
    if (callado) return;
    const sinCategoria = (mov.tipo === 'gasto' || mov.tipo === 'ingreso') && !mov.categoria;
    const nota = notaDeArranque(mov);
    aviso = avisar({
      texto: texto || `${previo ? 'Cambio guardado' : 'Anotado'}: ${describir(mov, tecleado).replace(/^./, (c) => c.toLowerCase())}${nota && `. ${nota}`}`,
      acciones: [
        { texto: 'Deshacer', hacer: () => mandar(() => (previo ? tienda.guardarMov(previo) : tienda.borrarMov(mov.id)), { fallo: 'No se pudo deshacer' }) },
        { texto: sinCategoria && !previo ? 'Elegir categoría' : 'Editar', hacer: () => abrirHoja('mov', { id: mov.id }) },
      ],
    });
  }

  function borrarMov(id) {
    const mov = estado.movs.find((m) => m.id === id);
    if (!mov) return;
    const regreso = regresoDeFoco();
    mandar(() => tienda.borrarMov(id), { fallo: 'No se borró el movimiento' });
    avisar({
      regreso,
      texto: `Borrado: ${describir(mov).replace(/^./, (c) => c.toLowerCase())}${mov.msi ? `, con sus ${mov.msi} mensualidades` : ''}`,
      acciones: [{ texto: 'Deshacer', hacer: () => mandar(() => tienda.guardarMov(mov), { fallo: 'No se pudo recuperar' }) }],
    });
  }

  function limpiarCaptura() {
    ui.captura = '';
    ui.capturaCategoria = null;
    const campoCaptura = $('#captura');
    if (campoCaptura) campoCaptura.value = '';
  }

  function guardarCaptura() {
    const r = interpretar(ui.captura);
    const campoCaptura = $('#captura');
    if (!r) { campoCaptura.focus(); return; }
    const concepto = r.concepto ? mayus(r.concepto) : '';
    if (!r.ok) {
      abrirHoja('mov', {}, {
        tipo: r.tipo, signo: '1', monto: textoMonto(r.monto), concepto, categoria: r.categoria, catTocada: !!r.categoria, cuenta: r.cuenta || '', cuentaDestino: r.cuentaDestino || '',
        fecha: r.fecha, msi: r.msi ? String(r.msi) : '', verTodas: false, tecleado: true,
      });
      ui.hoja.sucio = true;
      limpiarCaptura();
      pintar();
      return;
    }
    const ahora = Date.now();
    registrarMov({
      id: N.nuevoId('m-'), tipo: r.tipo, monto: r.monto, fecha: r.fecha, cuenta: r.cuenta, cuentaDestino: r.cuentaDestino || null, categoria: r.categoria || null,
      concepto, msi: r.msi || 0, recId: null, recFecha: null, creado: ahora, mod: ahora,
    }, { tecleado: true });
    limpiarCaptura();
    pintar();
  }

  // ---------- Pagos fijos ----------

  /* Pagado antes de tiempo, el dinero salió hoy; si ya venció, se anota en su fecha. Se puede cambiar al editar. */
  const fechaDePago = (fecha) => (fecha < hoyF() ? fecha : hoyF());

  function registrarPago(recId, fecha) {
    const rec = estado.recurrentes.find((r) => r.id === recId);
    if (!rec) return;
    // Con una cuenta archivada, o antes de su fecha inicial, el pago no movería ningún saldo: eso se ve y se decide en la hoja.
    const suyas = [rec.cuenta].concat(rec.tipo === 'transferencia' ? rec.cuentaDestino : []).map(cuentaActiva);
    if (suyas.some((c) => !c || fechaDePago(fecha) < c.fechaInicial)) { cambiarPago(recId, fecha); return; }
    const ahora = Date.now();
    registrarMov({
      id: N.idOcurrencia(rec.id, fecha), tipo: rec.tipo, monto: rec.monto, fecha: fechaDePago(fecha), cuenta: rec.cuenta, cuentaDestino: rec.cuentaDestino || null,
      categoria: rec.categoria || null, concepto: rec.concepto, msi: 0, recId: rec.id, recFecha: fecha, creado: ahora, mod: ahora,
    });
  }

  function cambiarPago(recId, fecha) {
    const rec = estado.recurrentes.find((r) => r.id === recId);
    if (!rec) return;
    abrirHoja('mov', { recId, recFecha: fecha, nuevoId: N.idOcurrencia(rec.id, fecha) }, {
      tipo: rec.tipo, signo: '1', monto: textoMonto(rec.monto), concepto: rec.concepto, categoria: rec.categoria, catTocada: true,
      cuenta: cuentaActiva(rec.cuenta) ? rec.cuenta : '', cuentaDestino: cuentaActiva(rec.cuentaDestino) ? rec.cuentaDestino : '', fecha: fechaDePago(fecha), msi: '', verTodas: false,
    });
  }

  function pagarTarjeta(id) {
    const c = mapaCuentas().get(id);
    const t = tarjeta(c);
    const previo = recientes().find((m) => m.tipo === 'transferencia' && m.cuentaDestino === id);
    const origen = (previo && cuentasActivas().find((x) => x.id === previo.cuenta)) || cuentasActivas().find((x) => x.tipo === 'debito') || cuentasActivas().find((x) => !esDeuda(x.tipo));
    // Con el corte ya cubierto no se propone la deuda: traería mensualidades que todavía no tocan.
    const monto = t.porPagar == null ? t.deuda : t.porPagar;
    abrirHoja('mov', { pagar: id }, {
      tipo: 'transferencia', signo: '1', monto: monto ? textoMonto(monto) : '', concepto: `Pago de ${c.nombre}`, categoria: null, catTocada: true, cuenta: origen ? origen.id : '', cuentaDestino: id,
      fecha: hoyF(), msi: '', verTodas: false,
    });
  }

  // ---------- Presupuesto ----------

  /* Lo que el mes tiene puesto a su nombre, o null si hereda el de un mes anterior: es lo que hay que devolver al deshacer. */
  function topePropio(id, mes) {
    const vigencias = estado.presupuestos[id] || {};
    return Object.hasOwn(vigencias, mes) ? vigencias[mes] : null;
  }

  function ponerPresupuesto(id, mes, monto, b = {}) {
    const antes = topePropio(id, mes);
    const nombre = nombreCategoria(id);
    mandar(() => tienda.guardarPresupuesto(id, mes, monto), { fallo: `No se guardó el tope de ${nombre}` }).then((bien) => bien && avisar({
      texto: monto ? `${nombre}: hasta ${dinDe(b, monto)} al mes desde ${nombreMes(mes)}` : `${nombre} se queda sin tope desde ${nombreMes(mes)}`,
      acciones: [{ texto: 'Deshacer', hacer: () => mandar(() => tienda.guardarPresupuesto(id, mes, antes)) }],
    }));
  }

  // ==========================================================================
  // Archivos: bajar, copiar y leer
  // ==========================================================================

  let bajadas = null; // promesa de la capacidad; se pide al arrancar para no gastar el gesto del clic esperando

  /* En la app instalada de iPhone y iPad, un enlace de descarga puede abrir el archivo encima sin forma de regresar.
     Compartir deja guardarlo en Archivos. Solo ahí: Chrome no comparte .json aunque diga que sí. */
  async function compartir(nombre, texto, mime) {
    try {
      await raiz.navigator.share({ files: [new File([texto], nombre, { type: mime })] });
      avisar({ texto: `${nombre}, listo` });
    } catch (err) {
      if (!err || err.name !== 'AbortError') abrirHoja('copiar', { nombre, texto }); // AbortError: la persona lo cerró
    }
  }

  async function descargar(nombre, texto, mime) {
    if (raiz.claude) {
      const d = await bajadas;
      if (d) {
        try {
          await d.save({ filename: nombre, data: texto });
          avisar({ texto: `${nombre}, listo` });
          return;
        } catch (err) {
          if (err && err.code === 'declined') return;
          if (err && err.code === 'rate_limited') { avisar({ texto: 'Ya hay una descarga por confirmar. Espera un momento y vuelve a intentar.' }); return; }
        }
      }
      abrirHoja('copiar', { nombre, texto });
      return;
    }
    if (app().ios && app().instalada) { await compartir(nombre, texto, mime); return; }
    const url = URL.createObjectURL(new Blob([texto], { type: mime }));
    const a = doc.createElement('a');
    a.href = url;
    a.download = nombre;
    doc.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000); // Safari lo lee hasta que la persona acepta
    avisar({ texto: `${nombre}, descargado` });
  }

  function horaLocal() {
    const d = new Date();
    const dos = (n) => String(n).padStart(2, '0');
    return `${N.hoyLocal(d)}T${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;
  }
  const respaldar = () => {
    if (!estado) { avisar({ texto: 'Todavía no se abren tus datos.' }); return; }
    descargar(`finanzas-respaldo-${hoyF()}.json`, JSON.stringify(N.crearRespaldo(estado, horaLocal()), null, 1), 'application/json');
  };
  function exportarCSV() {
    // Desde Movimientos sale lo que se está viendo; desde Ajustes, todo.
    const movs = ui.vista === 'movimientos' ? Array.from(new Set(filasFiltradas().map((f) => f.mov))) : estado.movs;
    if (!movs.length) { avisar({ texto: 'No hay movimientos que exportar.' }); return; }
    descargar(`movimientos-${hoyF()}.csv`, N.aCSV(movs, { cuentas: estado.cuentas, categorias: estado.categorias }), 'text/csv;charset=utf-8');
  }

  /* Los bancos mexicanos suelen exportar en Windows-1252; leído como UTF-8 se pierden los acentos. */
  async function leerTexto(archivo) {
    const datos = await archivo.arrayBuffer();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(datos); } catch (_) { return new TextDecoder('windows-1252').decode(datos); }
  }

  async function recibirArchivo(clase, archivo) {
    if (!archivo || !ui.hoja) return;
    const hoja = ui.hoja;
    const texto = await leerTexto(archivo).catch(() => null);
    if (ui.hoja !== hoja) return;
    hoja.errores = {};
    if (texto == null) hoja.errores.archivo = 'No se pudo leer el archivo.';
    else if (clase === 'csv') recibirCSV(texto, archivo.name);
    else {
      let r;
      try { r = N.validarRespaldo(JSON.parse(texto)); } catch (_) { r = { ok: false, error: 'El archivo no es un respaldo válido.' }; }
      respaldoLeido = r.ok ? r : null;
      hoja.b.archivo = archivo.name;
      hoja.b.falla = r.ok ? '' : r.error || 'El archivo no es un respaldo válido.';
    }
    pintarHoja();
  }
  function recibirCSV(texto, nombre) {
    Object.assign(ui.hoja.b, { texto, archivo: nombre, marca: Date.now(), mapeo: {} });
    ui.hoja.sucio = true;
    const l = leerImporte(ui.hoja.b);
    if (!l || !l.filas.length) ui.hoja.errores.archivo = 'El archivo viene vacío.';
  }

  // ==========================================================================
  // Acciones
  // ==========================================================================

  function ir(vista, filtros) {
    if (filtros) { ui.filtros = Object.assign(filtrosLimpios(), filtros); ui.limite = 200; montada = ''; }
    if (raiz.location.hash === `#${vista}`) { ui.vista = vista; raiz.scrollTo(0, 0); pintar(); } else raiz.location.hash = vista;
  }

  function campoFuera(nombre, valor) {
    const n = $(`#f-${nombre}`);
    if (n) n.value = valor;
    ui.hoja.b[nombre] = valor;
    ui.hoja.sucio = true;
    delete ui.hoja.errores[nombre];
    pintarHoja();
  }

  function archivar(coleccion, id, guardar, sustantivo) {
    const x = estado[coleccion].find((y) => y.id === id);
    if (!x) return;
    const cambiada = Object.assign({}, x, { archivada: !x.archivada });
    cerrarHoja(true);
    mandar(() => tienda[guardar](cambiada), { fallo: `No se cambió ${x.nombre}` }).then((bien) => bien && avisar({
      texto: `${x.nombre}, ${cambiada.archivada ? 'archivada' : 'de vuelta'}${sustantivo && cambiada.archivada ? `. ${sustantivo}` : ''}`,
      acciones: [{ texto: 'Deshacer', hacer: () => mandar(() => tienda[guardar](x)) }],
    }));
  }

  function borrarFicha(coleccion, id, borrar, guardar) {
    const x = estado[coleccion].find((y) => y.id === id);
    if (!x) return;
    cerrarHoja(true);
    const regreso = regresoDeFoco();
    mandar(() => tienda[borrar](id), { fallo: `No se borró ${x.nombre || x.concepto}` }).then((bien) => bien && avisar({
      regreso, texto: `Borrado: ${x.nombre || x.concepto}`, acciones: [{ texto: 'Deshacer', hacer: () => mandar(() => tienda[guardar](x), { fallo: 'No se pudo recuperar' }) }],
    }));
  }

  const ACCIONES = {
    saltar: () => $('#contenido').focus(),
    agregar: () => abrirHoja('mov'),
    'abrir-mas': () => abrirHoja('mas'),
    ir: (d) => { cerrarHoja(true); ir(d.valor); },
    'cerrar-hoja': () => cerrarHoja(false),
    reintentar: async () => {
      const { error } = situacion;
      if (!error || !error.reintentar) return;
      if (error.general) { retomarTarea(error); return; }
      const bien = await error.reintentar();
      await unaVuelta();
      // Sin franja ya no hay qué reenviar: el cambio se descartó porque borraron en otro dispositivo lo que modificaba.
      if (bien === false && !situacion.error) avisar({ texto: 'Un cambio no se guardó: lo que modificaba ya no existe. Puede que lo hayas borrado en otro dispositivo.', tono: 'malo', dura: 0 });
    },

    mes: (d) => {
      const paso = Number(d.valor);
      const nuevo = paso ? N.sumarMesesMes(mesVista(), paso) : mesHoy();
      ui.mes = nuevo === mesHoy() ? '' : nuevo;
      pintar();
    },
    'ocultar-montos': () => mandar(() => tienda.guardarAjustes({ ocultarMontos: !oculto() })),
    alternar: (d) => { ui.abiertos[d.valor] = !ui.abiertos[d.valor]; pintar(); },

    'usar-ejemplo': (d) => { ui.captura = d.valor; const c = $('#captura'); c.value = d.valor; c.focus(); pintar(); },
    'categoria-captura': (d) => { ui.capturaCategoria = { id: d.valor, concepto: plano1(interpretar(ui.captura).concepto), texto: plano1(ui.captura) }; $('#captura').focus(); pintar(); },

    'ver-categoria': (d) => ir('movimientos', { categoria: d.id, mes: mesVista(), tipo: 'gasto' }),
    'ver-concepto': (d) => ir('movimientos', { texto: d.valor, tipo: 'gasto', mes: ui.rango === '1' ? mesVista() : TODOS }),
    'ver-cuenta': (d) => { cerrarHoja(true); ir('movimientos', { cuenta: d.id, mes: TODOS }); },
    'quitar-filtro': (d) => {
      if (d.valor === '*') ui.filtros = filtrosLimpios();
      else ui.filtros[d.valor] = '';
      $('#buscar').value = ui.filtros.texto;
      ui.limite = 200;
      pintar();
    },
    'buscar-todos': () => { ui.filtros.mes = TODOS; pintar(); },
    'ver-mas': () => { ui.limite += 200; pintar(); },

    'editar-mov': (d) => abrirHoja('mov', { id: d.id }),
    'duplicar-mov': (d) => { const m = estado.movs.find((x) => x.id === d.id); if (m) abrirHoja('mov', {}, Object.assign(borradorMov(m), { fecha: hoyF() })); },
    'borrar-mov': (d) => { cerrarHoja(true); borrarMov(d.id); },
    'ver-todas-categorias': () => { ui.hoja.b.verTodas = true; pintarHoja(); },
    'usar-concepto': (d) => {
      const m = estado.movs.find((x) => x.id === d.id);
      const { b } = ui.hoja;
      if (!m) return;
      if (m.categoria && mapaCategorias().has(m.categoria)) { b.categoria = m.categoria; b.catTocada = true; }
      if (m.tipo === b.tipo && cuentaActiva(m.cuenta)) { b.cuenta = m.cuenta; b.cuentaAuto = false; }
      if (b.tipo === 'transferencia' && cuentaActiva(m.cuentaDestino)) Object.assign(b, { cuentaDestino: m.cuentaDestino, destinoPrevio: '' });
      separarDestino(b);
      campoFuera('concepto', m.concepto);
    },
    'poner-fecha': (d) => campoFuera('fecha', d.valor),
    'poner-msi': (d) => campoFuera('msi', ui.hoja.b.msi === d.valor ? '' : d.valor),
    'usar-sugerido': (d) => { ui.hoja.b.tecleado = false; campoFuera('monto', textoMonto(Number(d.valor))); },

    'registrar-pago': (d) => registrarPago(d.id, d.fecha),
    'cambiar-pago': (d) => cambiarPago(d.id, d.fecha),
    'omitir-pago': (d) => {
      const rec = estado.recurrentes.find((r) => r.id === d.id);
      const regreso = regresoDeFoco();
      mandar(() => tienda.omitirOcurrencia(d.id, d.fecha), { fallo: 'No se omitió el pago' }).then((bien) => bien && avisar({
        regreso, texto: `${rec.concepto} del ${fechaCorta(d.fecha)}, omitido`, acciones: [{ texto: 'Deshacer', hacer: () => mandar(() => tienda.omitirOcurrencia(d.id, d.fecha, false)) }],
      }));
    },
    'pagar-tarjeta': (d) => pagarTarjeta(d.id),
    'nuevo-recurrente': () => abrirHoja('recurrente'),
    'editar-recurrente': (d) => abrirHoja('recurrente', { id: d.id }),
    'borrar-recurrente': (d) => borrarFicha('recurrentes', d.id, 'borrarRecurrente', 'guardarRecurrente'),

    'editar-presupuesto': (d) => abrirHoja('presupuesto', { id: d.id, mes: mesVista() }),
    'nuevo-presupuesto': () => abrirHoja('presupuesto', { id: null, mes: mesVista() }),
    'quitar-presupuesto': (d) => { const { mes } = ui.hoja.params; cerrarHoja(true); ponerPresupuesto(d.id, mes, 0); },
    sugerir: () => abrirHoja('sugerir', { mes: mesVista() }),

    'nueva-cuenta': () => abrirHoja('cuenta'),
    'editar-cuenta': (d) => abrirHoja('cuenta', { id: d.id }),
    'opciones-cuenta': (d) => abrirHoja('opciones', { id: d.id }),
    'actualizar-saldo': (d) => abrirHoja('saldo', { id: d.id }),
    'archivar-cuenta': (d) => archivar('cuentas', d.id, 'guardarCuenta', 'Ya no cuenta en tu patrimonio'),
    'borrar-cuenta': (d) => borrarFicha('cuentas', d.id, 'borrarCuenta', 'guardarCuenta'),

    'nueva-meta': () => abrirHoja('meta'),
    'editar-meta': (d) => abrirHoja('meta', { id: d.id }),
    'archivar-meta': (d) => archivar('metas', d.id, 'guardarMeta'),
    'borrar-meta': (d) => borrarFicha('metas', d.id, 'borrarMeta', 'guardarMeta'),
    aportar: (d) => abrirHoja('aporte', { id: d.id, signo: Number(d.valor) }),
    'borrar-aporte': (d) => {
      const meta = estado.metas.find((m) => m.id === d.id);
      const aporte = meta && meta.aportes[d.valor];
      if (!aporte) return;
      const regreso = regresoDeFoco();
      mandar(() => tienda.guardarAporte(d.id, d.valor, null), { fallo: 'No se borró' }).then((bien) => bien && avisar({ regreso, texto: `${aporte.monto < 0 ? 'Retiro' : 'Aporte'} borrado`, acciones: [{ texto: 'Deshacer', hacer: () => mandar(() => tienda.guardarAporte(d.id, d.valor, aporte)) }] }));
    },

    'nueva-categoria': (d) => abrirHoja('categoria', { tipo: d.valor }),
    'editar-categoria': (d) => abrirHoja('categoria', { id: d.id }),
    'archivar-categoria': (d) => archivar('categorias', d.id, 'guardarCategoria'),

    importar: () => abrirHoja('importar'),
    'exportar-csv': exportarCSV,
    respaldar,
    restaurar: () => abrirHoja('restaurar'),
    'borrar-todo': () => abrirHoja('borrar-todo'),
    copiar: async () => {
      const zona = $('#f-copia');
      try { await raiz.navigator.clipboard.writeText(zona.value); avisar({ texto: 'Copiado' }); cerrarHoja(true); } catch (_) { zona.focus(); zona.select(); }
    },
    'actualizar-app': () => {
      if (propia.situacion.error && propia.situacion.pendientes) {
        avisar({ texto: 'Hay un cambio sin guardar. Reinténtalo antes de actualizar.', tono: 'malo' });
        return;
      }
      // Recargar no debe llevarse lo que se estaba escribiendo.
      raiz.Instalacion.actualizar(() => {
        try { raiz.sessionStorage.setItem(INTERFAZ, JSON.stringify(fotoDeInterfaz())); } catch (_) { /* se recarga sin ella */ }
      });
      // La versión nueva espera a que la anterior termine lo que esté bajando.
      setTimeout(() => avisar({ texto: 'Está tardando. Cierra la app y ábrela otra vez para usar la versión nueva.' }), 8000);
    },
    'reintentar-app': () => { reintentando = true; avisar({ texto: 'Intentando…' }); raiz.Instalacion.registrar(); },
    'ver-en-ajustes': (d) => {
      ir('ajustes');
      setTimeout(() => { pintarYa(); const n = $(`[data-parte="${d.valor}"]`); if (!n) return; n.tabIndex = -1; (n.closest('section') || n).scrollIntoView(); n.focus({ preventScroll: true }); }, 50);
    },
    'buscar-version': async () => {
      avisar({ texto: 'Buscando…' });
      const hallado = await raiz.Instalacion.buscar();
      if (hallado === 'nueva') { avisar({ texto: 'Hay una versión nueva.', acciones: [{ texto: 'Actualizar', hacer: ACCIONES['actualizar-app'] }] }); return; }
      avisar({ texto: {
        incompleta: 'Hay una versión nueva, pero no bajó completa. Sigue la que tienes.',
        'al-dia': 'Ya tienes la versión más reciente.',
        'sin-conexion': 'No se pudo revisar. Revisa tu internet o intenta más tarde.',
      }[hallado] });
    },
    instalar: async () => {
      if (app().alojada) { await raiz.Instalacion.instalar(); return; }
      let r = 'failed';
      try { r = await escritorio.install.request(); } catch (_) { /* se avisa igual que si hubiera fallado */ }
      if (r === 'installed' || r === 'unavailable') { instalable = false; pintar(); }
      if (r === 'failed' || r === 'unavailable') avisar({ texto: 'No se pudo instalar desde aquí.' });
    },

    'alta-agregar': (d) => {
      const s = SUGERENCIAS_ALTA.find((x) => x.tipo === d.valor);
      const filas = alta().filas;
      filas.push({ tipo: d.valor, nombre: s && s.tipo === 'efectivo' ? s.nombre : '', monto: '' });
      pintarYa();
      const nuevo = $(`#alta-nombre-${filas.length - 1}`);
      if (nuevo) nuevo.focus();
    },
    'alta-quitar': (d) => { alta().filas.splice(Number(d.valor), 1); pintar(); },
    'ver-ejemplo': () => entrarEjemplo(),
    'salir-ejemplo': () => salirEjemplo(),
  };

  /* Firefox pregunta, así que se pide cuando la persona acaba de guardar algo suyo y se entiende para qué. */
  const protegerDatos = () => { if (app().alojada) raiz.Instalacion.proteger(); };

  function guardarAlta() {
    const a = alta();
    const filas = a.filas.filter((f) => f.nombre.trim() || String(f.monto).trim());
    a.error = '';
    if (!filas.length) a.error = 'Anota al menos una cuenta. Con el efectivo que traes basta para empezar.';
    else if (filas.some((f) => saldoDeFila(f) == null)) a.error = 'Hay un monto que no se entiende. Escríbelo como 1,234.50.';
    if (a.error) { pintar(); return; }
    protegerDatos();
    const ahora = Date.now();
    const cuentas = filas.map((f, i) => ({
      id: N.nuevoId('c-'), nombre: f.nombre.trim() || TIPOS_CUENTA[f.tipo].nombre, tipo: f.tipo, saldoInicial: saldoDeFila(f), fechaInicial: hoyF(),
      limite: null, diaCorte: null, diaPago: null, exigibleInicial: null, orden: i, archivada: false, creado: ahora + i,
    }));
    mandar(() => Promise.all(cuentas.map((c) => tienda.guardarCuenta(c))), { fallo: 'No se guardaron tus cuentas' }).then((bien) => { if (bien) ui.alta = null; });
    ir('inicio');
  }

  // ==========================================================================
  // Eventos
  // ==========================================================================

  function escuchar() {
    doc.addEventListener('click', (e) => {
      const n = e.target.closest('[data-accion]');
      if (n) {
        conTeclado = e.detail === 0;
        if (n.tagName === 'A') e.preventDefault();
        const f = ACCIONES[n.dataset.accion];
        if (f) f(n.dataset, n);
        return;
      }
      const ruta = e.target.closest('a[href^="#"]');
      if (ruta && ruta.hash === raiz.location.hash) { raiz.scrollTo(0, 0); }
    });

    const dlg = $('#hoja');
    let abajoEnFondo = false; // seleccionar texto y soltar fuera no debe cerrar la hoja
    dlg.addEventListener('pointerdown', (e) => { abajoEnFondo = e.target === dlg; });
    dlg.addEventListener('click', (e) => { if (e.target === dlg && abajoEnFondo && !HOJAS[ui.hoja.tipo].fija) cerrarHoja(false); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (ui.hoja && !HOJAS[ui.hoja.tipo].fija) cerrarHoja(false); });
    // Chrome cierra por su cuenta al segundo Esc aunque se cancele el primero.
    dlg.addEventListener('close', () => { if (ui.hoja && !dlg.open) { if (HOJAS[ui.hoja.tipo].fija) dlg.showModal(); else cerrarHoja(false); } });

    doc.addEventListener('submit', (e) => {
      e.preventDefault();
      const forma = e.target.dataset.forma;
      if (forma === 'captura') guardarCaptura();
      else if (forma === 'alta') guardarAlta();
      else if (forma === 'hoja') enviarHoja(e.submitter ? e.submitter.value : '');
    });

    doc.addEventListener('input', (e) => {
      const n = e.target;
      const d = n.dataset;
      const valor = n.type === 'checkbox' ? n.checked : n.value;
      if (d.campo && ui.hoja) {
        const hoja = ui.hoja;
        hoja.b[d.campo] = valor;
        if (d.campo === 'monto') hoja.b.tecleado = true;
        hoja.sucio = true;
        delete hoja.errores[d.campo];
        const def = HOJAS[hoja.tipo];
        if (def.alCambiar) def.alCambiar(d.campo, hoja.params, hoja.b);
        pintarHoja();
      } else if (d.fila && ui.hoja) {
        ui.hoja.b.filas[Number(d.indice)][d.fila] = valor;
        ui.hoja.sucio = true;
        ui.hoja.errores = {};
        pintarHoja();
      } else if (d.mapeo && ui.hoja) {
        ui.hoja.b.mapeo = Object.assign({}, ui.hoja.b.mapeo, { [d.mapeo]: d.mapeo === 'orden' ? valor : Number(valor) });
        ui.abiertos.columnas = true;
        pintarHoja();
      } else if (d.ui === 'captura') {
        ui.captura = valor;
        // Elegida cuando solo había un monto, no hay concepto con qué comparar: vale mientras se siga ese texto.
        const elegida = ui.capturaCategoria;
        if (!valor.trim() || (elegida && !elegida.concepto && !plano1(valor).startsWith(elegida.texto))) ui.capturaCategoria = null;
        poner($('[data-parte="previa"]'), vistaPreviaCaptura());
      } else if (d.ui === 'rango') {
        ui.rango = valor;
        pintar();
      } else if (d.filtro) {
        ui.filtros[d.filtro] = valor;
        ui.limite = 200;
        pintar();
      } else if (d.alta) {
        alta().filas[Number(d.indice)][d.alta] = valor;
        alta().error = '';
        pintar();
      }
    });

    doc.addEventListener('change', (e) => {
      const d = e.target.dataset;
      if (d.archivo) recibirArchivo(d.archivo, e.target.files[0]);
      else if (d.pegar && e.target.value.trim()) { recibirCSV(e.target.value, 'Texto pegado'); e.target.blur(); pintarHoja(); }
      else if (d.ajuste) mandar(() => tienda.guardarAjustes({ [d.ajuste]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
    });

    doc.addEventListener('toggle', (e) => { const clave = e.target.dataset && e.target.dataset.abierto; if (clave) ui.abiertos[clave] = e.target.open; }, true);
    // En las filas que se deslizan, el navegador da por visto lo que asoma apenas 32 px. Solo con teclado: al tocar, moverlas haría fallar el toque.
    doc.addEventListener('focusin', (e) => {
      if (e.target.matches(':focus-visible') && e.target.closest('.previa-ejemplos, .filtros-selectores, .deslizable')) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    doc.addEventListener('focusout', () => { if (porRepintar.size) { porRepintar.clear(); setTimeout(pintar, 0); } });

    let relojPresion = 0;
    const soltar = () => { clearTimeout(relojPresion); presionado = false; setTimeout(() => { if (enCola) pintarYa(); }, 0); };
    doc.addEventListener('pointerdown', (e) => {
      // La lista de un <select> se queda con el evento de soltar.
      if (e.button !== 0 || e.target.closest('select')) return;
      presionado = true;
      clearTimeout(relojPresion);
      relojPresion = setTimeout(soltar, 1000); // por si el evento de soltar no llega
    });
    ['pointerup', 'pointercancel'].forEach((tipo) => doc.addEventListener(tipo, soltar));

    doc.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || ui.hoja || $('#barra').hidden || !estado) return;
      if (e.target.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); abrirHoja('mov'); }
      if (e.key === '/') { e.preventDefault(); ir('movimientos'); setTimeout(() => { pintarYa(); $('#buscar').focus(); }, 0); }
    });

    raiz.addEventListener('hashchange', () => {
      if (raiz.location.hash === ATAJO_AGREGAR) {
        quitarAtajo();
        if (!ui.hoja && !enEjemplo && estado && estado.cuentas.length) abrirHoja('mov');
        return;
      }
      const vista = vistaDeRuta();
      if (!vista) return;
      ui.vista = vista;
      if (ui.hoja && !HOJAS[ui.hoja.tipo].fija) cerrarHoja(false);
      pintar();
      $('#contenido').focus({ preventScroll: true });
    });

    let diaVisto = hoyF();
    const revisarDia = () => { if (diaVisto !== hoyF()) { diaVisto = hoyF(); pintar(); } };
    doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') revisarDia(); });
    raiz.addEventListener('focus', revisarDia);
    setInterval(revisarDia, 60000);

    // Con el teclado del celular abierto, la hoja se queda en la parte visible.
    if (raiz.visualViewport) {
      const medir = () => {
        const v = raiz.visualViewport;
        const teclado = Math.max(0, raiz.innerHeight - v.height - v.offsetTop);
        doc.documentElement.style.setProperty('--teclado', `${teclado > 80 ? Math.round(teclado) : 0}px`);
      };
      raiz.visualViewport.addEventListener('resize', medir);
      raiz.visualViewport.addEventListener('scroll', medir);
    }
  }

  // ==========================================================================
  // Arranque
  // ==========================================================================

  const RUTAS = ['inicio', 'movimientos', 'presupuesto', 'cuentas', 'pagos', 'metas', 'analisis', 'ajustes'];
  function vistaDeRuta() {
    const r = raiz.location.hash.slice(1);
    return RUTAS.includes(r) ? r : r ? null : 'inicio';
  }

  /* Atajo del icono de la app instalada: abre directo la hoja de agregar. */
  const ATAJO_AGREGAR = '#agregar';
  const quitarAtajo = () => raiz.history.replaceState(null, '', `#${ui.vista}`);

  const propia = { tienda: null, estado: null, situacion };
  let hojaPorReabrir = null;

  function mostrarPropia() {
    tienda = propia.tienda;
    estado = propia.estado;
    situacion = propia.situacion;
    if (estado && !estado.cuentas.length && hojaPorReabrir && hojaPorReabrir.deAtajo) hojaPorReabrir = null;
    if (estado && estado.cuentas.length && hojaPorReabrir) {
      const x = hojaPorReabrir;
      hojaPorReabrir = null;
      try { abrirHoja(x.tipo, x.params, x.b); ui.hoja.sucio = !!x.sucio; } catch (err) { if (raiz.console) raiz.console.error(err); ui.hoja = null; }
    }
    pintar();
  }

  function entrarEjemplo() {
    enEjemplo = true;
    quitarAvisos();
    if (ui.hoja) cerrarHoja(true);
    let esta = null;
    esta = raiz.Almacen.ejemplo({
      alCambiar: (e) => { if (enEjemplo && (!esta || tienda === esta)) { estado = e; pintar(); } },
      alSituacion: (s) => { if (enEjemplo && (!esta || tienda === esta)) { situacion = s; pintar(); } },
    });
    tienda = esta;
    estado = esta.estado();
    situacion = { modo: 'ejemplo', fase: 'lista', pendientes: 0, desactualizado: false, error: null };
    Object.assign(ui, { mes: '', filtros: filtrosLimpios(), captura: '', capturaCategoria: null });
    montada = '';
    ir('inicio');
  }
  function salirEjemplo() {
    const vieja = tienda;
    enEjemplo = false;
    quitarAvisos();
    if (vieja && vieja.cerrar) vieja.cerrar();
    Object.assign(ui, { mes: '', filtros: filtrosLimpios(), captura: '', capturaCategoria: null });
    montada = '';
    mostrarPropia();
    ir('inicio');
  }

  function conectar() {
    const local = propia;
    raiz.Almacen.conectar({
      claude: raiz.claude,
      alCambiar: (e) => { local.estado = e; if (!enEjemplo) mostrarPropia(); },
      alSituacion: (s) => { local.situacion = s; if (!enEjemplo) mostrarPropia(); },
    }).then((t) => { local.tienda = t; if (!enEjemplo) mostrarPropia(); }, (err) => {
      local.situacion = { modo: null, fase: 'error', pendientes: 0, desactualizado: false, error: { codigo: 'interno', mensaje: (err && err.mensaje) || 'No se pudieron abrir tus datos.', reintentar: conectar } };
      if (!enEjemplo) mostrarPropia();
    });
  }

  /* Icono de la app instalada: la gráfica del mes sobre el color de la franja. */
  function dibujarIcono() {
    const c = doc.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = '#0b5d63';
    x.beginPath();
    if (x.roundRect) x.roundRect(12, 12, 232, 232, 52); else x.rect(12, 12, 232, 232);
    x.fill();
    x.strokeStyle = 'rgba(255,255,255,.28)';
    x.lineWidth = 4;
    [92, 136, 180].forEach((y) => { x.beginPath(); x.moveTo(52, y); x.lineTo(204, y); x.stroke(); });
    x.strokeStyle = '#ffffff';
    x.lineWidth = 15;
    x.lineCap = x.lineJoin = 'round';
    x.beginPath();
    [[54, 184], [92, 162], [124, 168], [158, 116], [196, 78]].forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
    x.stroke();
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.arc(196, 78, 17, 0, Math.PI * 2);
    x.fill();
    return c.toDataURL('image/png');
  }

  async function prepararEscritorio() {
    if (!raiz.claude) return;
    try {
      escritorio = await raiz.claude.use('desktop');
      if (!escritorio) return;
      if (escritorio.app && escritorio.app.dock) escritorio.app.dock.setIcon(dibujarIcono()).catch(() => {});
      if (escritorio.install && await escritorio.install.state() === 'available') { instalable = true; pintar(); }
    } catch (_) { /* la app funciona igual sin su versión de escritorio */ }
  }

  /* Se deja en sessionStorage antes de recargar con la versión nueva y se usa una sola vez. */
  const INTERFAZ = 'finanzas-personales/interfaz';
  function interfazGuardada() {
    try {
      const texto = raiz.sessionStorage.getItem(INTERFAZ);
      raiz.sessionStorage.removeItem(INTERFAZ);
      return JSON.parse(texto) || {};
    } catch (_) { return {}; }
  }

  let reintentando = false;
  function seguirInstalacion() {
    let dicho = false;
    raiz.Instalacion.alCambiar((i) => {
      if (i.recienLista && !dicho) { dicho = true; avisar({ texto: 'Lista para usarse sin internet.' }); }
      pintar();
      if (!reintentando || i.sinInternet === 'guardando') return;
      reintentando = false;
      if (i.sinInternet !== 'fallo') return;
      avisar({ texto: 'No se pudo. Revisa tu internet y vuelve a intentar.' });
      pintarYa();
      const n = $('[data-accion="reintentar-app"]');
      if (n && doc.activeElement === doc.body) n.focus({ preventScroll: true });
    });
  }

  /* Lo que se perdería al recargarse la página por una versión nueva. */
  const NO_SE_REABREN = ['tarea', 'restaurar', 'copiar', 'mas', 'borrar-todo'];
  function fotoDeInterfaz() {
    const x = ui.hoja;
    const cabe = x && !enEjemplo && !NO_SE_REABREN.includes(x.tipo) && !(x.b.texto && x.b.texto.length > 200000);
    return {
      vista: ui.vista, mes: ui.mes, filtros: ui.filtros, captura: ui.captura, rango: ui.rango, abiertos: ui.abiertos, alta: ui.alta, ejemplo: enEjemplo,
      hoja: cabe ? { tipo: x.tipo, params: x.params, b: x.b, sucio: x.sucio } : null,
    };
  }

  function arrancar(datos) {
    const d = datos && typeof datos === 'object' ? datos : {};
    ['mes', 'captura', 'rango'].forEach((k) => { if (typeof d[k] === 'string') ui[k] = d[k]; });
    if (d.filtros) Object.keys(ui.filtros).forEach((k) => { if (typeof d.filtros[k] === 'string') ui.filtros[k] = d.filtros[k]; });
    if (d.abiertos) ui.abiertos = Object.assign({}, d.abiertos);
    if (d.alta && Array.isArray(d.alta.filas)) ui.alta = d.alta;
    if (d.hoja && HOJAS[d.hoja.tipo]) hojaPorReabrir = d.hoja;
    ui.vista = (raiz.location.hash && vistaDeRuta()) || (RUTAS.includes(d.vista) ? d.vista : 'inicio');
    if (raiz.location.hash === ATAJO_AGREGAR) { quitarAtajo(); hojaPorReabrir = { tipo: 'mov', deAtajo: true }; }
    pintarYa();
    conectar();
    if (d.ejemplo) entrarEjemplo();
    prepararEscritorio();
  }

  function iniciar() {
    if (!N || !G || !raiz.Almacen) {
      $('#contenido').innerHTML = plano(h`<div class="espera"><h1>Finanzas personales</h1><p>Un archivo de la app no cargó. Recarga la página; tus datos no se tocan.</p></div>`);
      return;
    }
    escuchar();
    const hot = raiz.claude && raiz.claude.hot;
    if (raiz.claude) bajadas = Promise.resolve(raiz.claude.use('downloads')).catch(() => null);
    if (hot && hot.snapshot) hot.snapshot(fotoDeInterfaz);
    if (hot && hot.ready) hot.ready(arrancar);
    else arrancar((hot && hot.data) || (app().alojada ? interfazGuardada() : {}));
    if (app().alojada) seguirInstalacion();
  }

  raiz.App = { iniciar, ir };
  if (doc) iniciar();
})(typeof globalThis !== 'undefined' ? globalThis : this);
