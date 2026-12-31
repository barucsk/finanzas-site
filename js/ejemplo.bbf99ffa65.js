/*
 * Ejemplo: datos ficticios para ver la app llena antes de capturar los propios.
 *
 * Son los seis meses completos anteriores a `hoy` y lo que va del actual. Cada mes tiene su propia
 * semilla, así que el mismo día siempre da lo mismo y al día siguiente solo se agrega lo nuevo.
 * Los montos se sortean primero; el recorrido día por día decide después con qué se paga, para
 * que ni la cuenta ni el efectivo queden en negativo.
 */
(function (raiz) {
  'use strict';

  const Nucleo = raiz.Nucleo || (typeof require === 'function' ? require('./nucleo.js') : null);

  const MESES_ANTES = 6;
  const pesos = (n) => Math.round(n * 100);

  const EFECTIVO = 'ej-efectivo';
  const DEBITO = 'ej-debito';
  const AHORRO = 'ej-ahorro';
  const NU = 'ej-nu';
  const TIENDA = 'ej-liverpool';

  const NOMINA = pesos(17000);

  function sorteo(texto) {
    let s = 2166136261;
    for (let i = 0; i < texto.length; i++) s = Math.imul(s ^ texto.charCodeAt(i), 16777619) >>> 0;
    const azar = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const entero = (a, b) => a + Math.floor(azar() * (b - a + 1));
    return {
      entero,
      uno: (lista) => lista[entero(0, lista.length - 1)],
      // Precio de caja, con centavos de .00, .50 o .90.
      precio: (a, b) => entero(a, b - 1) * 100 + [0, 0, 50, 90][entero(0, 3)],
      cerrado: (a, b, paso) => entero(Math.ceil(a / paso), Math.floor(b / paso)) * paso * 100,
      varios(lista, n) {
        const resto = [...lista];
        const elegidos = [];
        while (elegidos.length < n && resto.length) elegidos.push(resto.splice(entero(0, resto.length - 1), 1)[0]);
        return elegidos;
      },
    };
  }

  function diaDeSemana(fecha) {
    const { a, m, d } = Nucleo.partes(fecha);
    return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  }

  function cuentas(inicio) {
    const base = { fechaInicial: inicio, limite: null, diaCorte: null, diaPago: null, exigibleInicial: null, archivada: false };
    return [
      { id: DEBITO, nombre: 'BBVA nómina', tipo: 'debito', saldoInicial: pesos(21480.35) },
      { id: EFECTIVO, nombre: 'Efectivo', tipo: 'efectivo', saldoInicial: pesos(740) },
      { id: AHORRO, nombre: 'Ahorro', tipo: 'ahorro', saldoInicial: pesos(26500) },
      { id: NU, nombre: 'Nu', tipo: 'credito', saldoInicial: -pesos(4380.5), limite: pesos(35000), diaCorte: 14, diaPago: 4, exigibleInicial: pesos(4380.5) },
      { id: TIENDA, nombre: 'Liverpool', tipo: 'credito', saldoInicial: -pesos(1240), limite: pesos(40000), diaCorte: 27, diaPago: 17, exigibleInicial: pesos(1240) },
    ].map((c, i) => ({ ...base, ...c, orden: i + 1, creado: momento(inicio, 8, i) }));
  }

  function recurrentes(primerMes) {
    const inicio = (dia) => primerMes + '-' + dia;
    const base = { tipo: 'gasto', cuentaDestino: null, frecuencia: 'mensual', fin: null, omitidas: {}, activa: true, pausada: null };
    return [
      { id: 'ej-nomina', tipo: 'ingreso', concepto: 'Nómina', monto: NOMINA, cuenta: DEBITO, categoria: 'i-nomina', frecuencia: 'quincenal', inicio: inicio('01') },
      { id: 'ej-renta', concepto: 'Renta', monto: pesos(9500), cuenta: DEBITO, categoria: 'g-casa', inicio: inicio('01') },
      { id: 'ej-gimnasio', concepto: 'Gimnasio', monto: pesos(599), cuenta: NU, categoria: 'g-salud', inicio: inicio('05') },
      { id: 'ej-internet', concepto: 'Internet Totalplay', monto: pesos(549), cuenta: DEBITO, categoria: 'g-servicios', inicio: inicio('08') },
      { id: 'ej-celular', concepto: 'Plan Telcel', monto: pesos(399), cuenta: NU, categoria: 'g-servicios', inicio: inicio('12') },
      { id: 'ej-streaming', concepto: 'Netflix', monto: pesos(249), cuenta: NU, categoria: 'g-suscripciones', inicio: inicio('17') },
      { id: 'ej-luz', concepto: 'Luz CFE', monto: pesos(780), cuenta: DEBITO, categoria: 'g-servicios', frecuencia: 'bimestral', inicio: inicio('20') },
    ].map((r, i) => ({ ...base, ...r, creado: momento(inicio('01'), 9, i) }));
  }

  // En UTC a propósito: el orden y el valor no deben depender del huso de quien mira.
  function momento(fecha, hora, segundo) {
    const { a, m, d } = Nucleo.partes(fecha);
    return Date.UTC(a, m - 1, d, hora, 0, segundo);
  }

  // Todo lo que pasaría en el mes completo, sin decidir todavía si alcanza.
  function planDelMes(mes, indice, fijos) {
    const { entero, uno, precio, cerrado, varios } = sorteo('finanzas ' + mes);
    const plan = [];
    const diciembre = mes.endsWith('-12');
    const dias = Array.from({ length: Nucleo.diasDelMes(mes) }, (_, i) => Nucleo.sumarDias(Nucleo.primerDia(mes), i));
    const caen = (...semana) => dias.filter((f) => semana.includes(diaDeSemana(f)));
    const dia = (n) => dias[Math.min(n, dias.length) - 1];
    const gasto = (fecha, hora, concepto, categoria, monto, cuenta, extra) =>
      plan.push({ fecha, hora, tipo: 'gasto', concepto, categoria, monto, cuenta, ...extra });
    const ingreso = (fecha, hora, concepto, categoria, monto, cuenta) =>
      plan.push({ fecha, hora, tipo: 'ingreso', concepto, categoria, monto, cuenta });

    for (const rec of fijos) {
      for (const fecha of Nucleo.ocurrencias(rec, dias[0], dias[dias.length - 1])) {
        const monto = rec.id === 'ej-luz' ? precio(690, 860) : rec.monto;
        plan.push({ fecha, hora: rec.tipo === 'ingreso' ? 6 : 8, tipo: rec.tipo, concepto: rec.concepto, categoria: rec.categoria, monto, cuenta: rec.cuenta, rec });
      }
    }

    for (const f of varios(caen(6), 4)) gasto(f, 12, uno(['Soriana', 'Chedraui', 'Walmart', 'Bodega Aurrera']), 'g-super', precio(640, 1240), DEBITO);
    for (const f of varios(caen(0, 3), entero(3, 4))) gasto(f, 11, uno(['Frutas y verduras', 'Mercado', 'Tortillería y pollería']), 'g-super', cerrado(120, 290, 5), EFECTIVO);
    for (const f of varios(dias, 3)) gasto(f, 20, 'Oxxo', 'g-super', precio(38, 135), EFECTIVO);

    for (const f of varios(caen(1, 2, 3, 4, 5), entero(6, 7))) gasto(f, 14, uno(['Comida corrida', 'Tacos', 'Tortas', 'Fonda']), 'g-comida', cerrado(85, 165, 5), EFECTIVO);
    for (const f of varios(caen(5, 6, 0), entero(3, 4))) gasto(f, 21, uno(['Cena con amigos', 'Pizza', 'Sushi', 'Hamburguesas', 'Rappi']), 'g-comida', precio(260, 560), NU);
    for (const f of varios(dias, entero(3, 4))) gasto(f, 9, uno(['Café', 'Café y pan', 'Starbucks']), 'g-comida', precio(55, 105), NU);

    for (const f of varios(dias, entero(3, 4))) gasto(f, 19, uno(['Uber', 'Uber', 'DiDi']), 'g-transporte', precio(74, 185), NU);
    gasto(dia(entero(2, 6)), 7, 'Recarga de Metro', 'g-transporte', pesos(100), EFECTIVO);
    for (const n of [entero(4, 7), entero(13, 17), entero(23, 27)]) gasto(dia(n), 18, uno(['Gasolina', 'Gasolina Pemex']), 'g-auto', cerrado(620, 820, 10), NU);
    gasto(dia(entero(8, 26)), 13, 'Estacionamiento', 'g-auto', cerrado(35, 80, 5), EFECTIVO);

    for (const f of varios(dias, entero(1, 2))) gasto(f, 17, uno(['Farmacia Guadalajara', 'Farmacia del Ahorro', 'Farmacias Similares']), 'g-salud', precio(85, 390), NU);
    for (const f of varios(dias, entero(1, 2))) gasto(f, 22, uno(['Mercado Libre', 'Amazon']), 'g-compras', precio(219, 780), NU);
    if (indice % 2) gasto(uno(caen(6, 0)), 16, 'Ropa Liverpool', 'g-compras', precio(599, 1290), TIENDA);
    gasto(uno(caen(5, 6, 0)), 19, uno(['Cinépolis', 'Cinemex']), 'g-entretenimiento', precio(185, 330), NU);
    if (entero(0, 1) && !diciembre) gasto(dia(entero(9, 28)), 17, uno(['Libros', 'Boliche', 'Museo y café']), 'g-entretenimiento', precio(160, 420), NU);
    gasto(dia(entero(18, 24)), 12, 'Croquetas', 'g-mascotas', precio(610, 690), DEBITO);
    gasto(uno(caen(6)), 11, 'Corte de pelo', 'g-otros', pesos(180), EFECTIVO);
    gasto(dia(16), 10, 'Apoyo a mi mamá', 'g-familia', pesos(1500), DEBITO);

    if (indice % 3 === 1) ingreso(dia(22), 12, 'Reembolso de viáticos', 'i-reembolsos', precio(480, 920), DEBITO);
    if (indice % 3 === 2) ingreso(dia(11), 18, 'Trabajo extra', 'i-honorarios', cerrado(1800, 2800, 100), DEBITO);
    if (indice === 2) gasto(dia(11), 17, 'Pantalla', 'g-compras', pesos(11988), TIENDA, { msi: 12 });
    if (indice === 3) plan.push({ fecha: dia(18), hora: 22, tipo: 'ajuste', concepto: 'Ajuste de efectivo', monto: -pesos(45), cuenta: EFECTIVO });
    if (indice === 4) gasto(dia(20), 13, 'Colchón', 'g-compras', pesos(8994), TIENDA, { msi: 6 });
    // Un imprevisto el día 1 del mes en curso: siempre hay una categoría excedida que mirar.
    if (indice === MESES_ANTES) gasto(dia(1), 17, 'Veterinario', 'g-mascotas', pesos(1150), DEBITO);
    if (diciembre) {
      ingreso(dia(18), 7, 'Aguinaldo', 'i-aguinaldo', NOMINA, DEBITO);
      plan.push({ fecha: dia(19), hora: 9, tipo: 'transferencia', concepto: 'Ahorro del aguinaldo', monto: pesos(9000), cuenta: DEBITO, cuentaDestino: AHORRO });
      gasto(dia(20), 18, 'Regalos de Navidad', 'g-regalos', precio(1200, 1900), NU);
    }

    const alDia = { tipo: 'transferencia', cuenta: DEBITO };
    plan.push({ ...alDia, fecha: dia(2), hora: 9, concepto: 'Pago de tarjeta Nu', cuentaDestino: NU, pagaTarjeta: true });
    plan.push({ ...alDia, fecha: dia(16), hora: 9, concepto: 'Pago de tarjeta Liverpool', cuentaDestino: TIENDA, pagaTarjeta: true });
    plan.push({ ...alDia, fecha: dia(3), hora: 10, concepto: 'Retiro de cajero', cuentaDestino: EFECTIVO, retiro: true });
    plan.push({ ...alDia, fecha: dia(17), hora: 10, concepto: 'Retiro de cajero', cuentaDestino: EFECTIVO, retiro: true });
    plan.push({ ...alDia, fecha: dia(16), hora: 11, concepto: 'Ahorro del mes', cuentaDestino: AHORRO, monto: pesos(5000) });
    plan.push({ fecha: dias[dias.length - 1], hora: 23, tipo: 'ingreso', concepto: 'Rendimientos', categoria: 'i-intereses', cuenta: AHORRO, rendimiento: true });

    return plan
      .map((e, i) => ({ ...e, id: 'ej-' + mes.replace('-', '') + '-' + String(i + 1).padStart(2, '0') }))
      .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.hora - b.hora));
  }

  function recorrer(plan, listaCuentas, hoy) {
    const porId = new Map(listaCuentas.map((c) => [c.id, c]));
    const saldo = new Map(listaCuentas.map((c) => [c.id, c.saldoInicial]));
    const movs = [];

    const montoDe = (e) => {
      if (e.pagaTarjeta) return Nucleo.estadoTarjeta(porId.get(e.cuentaDestino), movs, e.fecha).porPagar;
      if (e.retiro) return Math.max(5, Math.ceil((pesos(1900) - saldo.get(EFECTIVO)) / pesos(100))) * pesos(100);
      if (e.rendimiento) return Math.round(saldo.get(AHORRO) * 0.0058);
      return e.monto;
    };

    for (const e of plan) {
      if (e.fecha > hoy) break;
      // Lo fijo que toca hoy se deja sin registrar para poder probar el botón.
      if (e.rec && e.fecha === hoy) continue;
      const monto = montoDe(e);
      if (!monto) continue;
      let { cuenta } = e;
      // Sin efectivo se paga con débito, y sin débito con la tarjeta.
      if (e.tipo === 'gasto' && cuenta === EFECTIVO && saldo.get(EFECTIVO) < monto) cuenta = DEBITO;
      if (e.tipo === 'gasto' && cuenta === DEBITO && !e.rec && saldo.get(DEBITO) - monto < pesos(500)) cuenta = NU;

      const creado = momento(e.fecha, e.hora, movs.length % 60);
      movs.push({
        id: e.rec ? Nucleo.idOcurrencia(e.rec.id, e.fecha) : e.id,
        tipo: e.tipo,
        monto,
        fecha: e.fecha,
        cuenta,
        cuentaDestino: e.cuentaDestino || null,
        categoria: e.categoria || null,
        concepto: e.concepto,
        msi: e.msi || 0,
        recId: e.rec ? e.rec.id : null,
        recFecha: e.rec ? e.fecha : null,
        creado,
        mod: creado,
      });
      for (const id of [cuenta, e.cuentaDestino]) {
        if (id) saldo.set(id, saldo.get(id) + Nucleo.efectoEnCuenta(movs[movs.length - 1], id));
      }
    }
    return movs;
  }

  // El tope del mes en curso cubre lo que falta por pasar en él, salvo en mascotas, que ya se excedió.
  function presupuestos(primerMes, mesActual, planActual) {
    const topes = {
      'g-casa': 9500, 'g-super': 5200, 'g-comida': 3000, 'g-transporte': 750,
      'g-auto': 2500, 'g-servicios': 1900, 'g-entretenimiento': 700, 'g-mascotas': 900,
    };
    const resultado = Object.create(null);
    for (const cat of Object.keys(topes)) {
      resultado[cat] = { [primerMes]: pesos(topes[cat]) };
      if (cat === 'g-mascotas') continue;
      const previsto = planActual.reduce((s, e) => s + (e.tipo === 'gasto' && e.categoria === cat ? e.monto : 0), 0);
      if (previsto > pesos(topes[cat])) resultado[cat][mesActual] = Math.ceil(previsto / pesos(100)) * pesos(100);
    }
    return resultado;
  }

  function metas(meses, hoy) {
    const inicio = Nucleo.primerDia(meses[0]);
    const aportes = (lista) => {
      const mapa = {};
      lista.filter((x) => x[0] <= hoy).forEach(([fecha, monto], i) => { mapa['a' + (i + 1)] = { fecha, monto: pesos(monto) }; });
      return mapa;
    };
    const cadaMes = (desde, monto) => meses.slice(desde).map((mes) => [mes + '-16', monto]);
    const base = { archivada: false, creado: momento(inicio, 10, 0) };
    return [
      { ...base, id: 'ej-fondo', nombre: 'Fondo de emergencia', objetivo: pesos(60000), fechaLimite: null, aportes: aportes([[inicio, 14000], ...cadaMes(0, 2000)]) },
      {
        ...base,
        id: 'ej-playa',
        nombre: 'Vacaciones en la playa',
        objetivo: pesos(18000),
        fechaLimite: Nucleo.ultimoDia(Nucleo.sumarMesesMes(Nucleo.mesDe(hoy), 5)),
        aportes: aportes([...cadaMes(0, 1500).slice(0, 5), [meses[4] + '-24', -600], ...cadaMes(5, 1500)]),
        creado: base.creado + 1000,
      },
    ];
  }

  function generar(hoy = Nucleo.hoyLocal()) {
    const mesActual = Nucleo.mesDe(hoy);
    const meses = Array.from({ length: MESES_ANTES + 1 }, (_, i) => Nucleo.sumarMesesMes(mesActual, i - MESES_ANTES));
    const listaCuentas = cuentas(Nucleo.primerDia(meses[0]));
    const fijos = recurrentes(meses[0]);
    const planes = meses.map((mes, i) => planDelMes(mes, i, fijos));
    return {
      cuentas: listaCuentas,
      movs: recorrer([].concat(...planes), listaCuentas, hoy),
      categorias: Nucleo.combinarCategorias([]),
      presupuestos: presupuestos(meses[0], mesActual, planes[MESES_ANTES]),
      recurrentes: fijos,
      metas: metas(meses, hoy),
      ajustes: { moneda: 'MXN', ocultarMontos: false },
    };
  }

  const api = { generar };
  raiz.Ejemplo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
