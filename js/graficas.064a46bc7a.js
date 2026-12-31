/* Gráficas en SVG dibujadas al ancho real de su contenedor.
   Reciben números ya calculados: aquí solo hay geometría, ejes y lectura con cruz. */
(function (raiz) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const vivas = new WeakMap(); // contenedor -> { pintar, observador, huella }

  // ---------- Piezas ----------

  function nodo(nombre, atributos, texto) {
    const n = document.createElementNS(NS, nombre);
    for (const k in atributos) n.setAttribute(k, atributos[k]);
    if (texto != null) n.textContent = texto;
    return n;
  }

  function caja(clase, texto) {
    const n = document.createElement('div');
    n.className = clase;
    if (texto != null) n.textContent = texto;
    return n;
  }

  /* Marcas redondas (1, 2, 2.5, 5 x 10^n) que cubren [min, max]. `unidad` permite pensar en pesos con datos en centavos. */
  function escalaRedonda(min, max, cuantas, unidad) {
    const u = unidad || 1;
    const a = Math.min(0, min / u);
    let b = Math.max(0, max / u);
    if (a === b) b = a + 1;
    const bruto = (b - a) / Math.max(1, cuantas);
    const base = Math.pow(10, Math.floor(Math.log10(bruto)));
    const paso = [1, 2, 2.5, 5, 10].map((m) => m * base).find((p) => p >= bruto - 1e-9) || 10 * base;
    const marcas = [];
    const desde = Math.floor(a / paso + 1e-9);
    const hasta = Math.ceil(b / paso - 1e-9);
    for (let i = desde; i <= hasta; i++) marcas.push(Math.round(i * paso * 1e6) / 1e6 * u);
    return { min: marcas[0], max: marcas[marcas.length - 1], marcas };
  }

  /* Trazo por segmentos: un null corta la línea en lugar de caer a cero. */
  function trazo(valores, x, y) {
    let d = '';
    let abierto = false;
    valores.forEach((v, i) => {
      if (v == null) { abierto = false; return; }
      d += (abierto ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1);
      abierto = true;
    });
    return d;
  }

  function columna(x, y, ancho, alto, haciaAbajo) {
    const r = Math.min(4, ancho / 2, alto);
    if (alto <= 0) return '';
    if (haciaAbajo) {
      return `M${x} ${y}h${ancho}v${alto - r}q0 ${r} ${-r} ${r}h${-(ancho - 2 * r)}q${-r} 0 ${-r} ${-r}z`;
    }
    return `M${x} ${y + alto}v${-(alto - r)}q0 ${-r} ${r} ${-r}h${ancho - 2 * r}q${r} 0 ${r} ${r}v${alto - r}z`;
  }

  function leyenda(series, marca) {
    const l = caja('g-leyenda');
    series.forEach((s) => {
      const i = caja('g-leyenda-item');
      i.append(caja(`g-clave g-clave-${marca} g-${s.clase}`), document.createTextNode(s.nombre));
      l.append(i);
    });
    return l;
  }

  /* Lectura: cruz o banda que salta a la posición más cercana, con puntero, dedo o flechas. */
  function lectura(op) {
    const { el, svg, n, xDe, indiceDe, marcar, desmarcar, contenido } = op;
    const globo = caja('g-globo');
    globo.hidden = true;
    el.append(globo);
    let actual = -1;

    function mostrar(i) {
      if (i < 0 || i >= n) return;
      if (i !== actual) {
        actual = i;
        globo.replaceChildren(...contenido(i));
        marcar(i);
      }
      globo.hidden = false;
      const ancho = el.clientWidth;
      const x = xDe(i);
      const mitad = globo.offsetWidth;
      const izquierda = x + 14 + mitad <= ancho ? x + 14 : Math.max(0, x - 14 - mitad);
      globo.style.transform = `translate(${Math.round(izquierda)}px, 0)`;
    }
    function ocultar() {
      actual = -1;
      globo.hidden = true;
      desmarcar();
    }
    const desdeEvento = (e) => mostrar(indiceDe(e.clientX - svg.getBoundingClientRect().left));

    svg.addEventListener('pointermove', desdeEvento);
    svg.addEventListener('pointerdown', desdeEvento);
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') ocultar(); });
    svg.addEventListener('blur', ocultar);
    svg.addEventListener('keydown', (e) => {
      const salto = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (salto) {
        e.preventDefault();
        mostrar(Math.max(0, Math.min(n - 1, actual < 0 ? (salto > 0 ? 0 : n - 1) : actual + salto)));
      } else if (e.key === 'Home') { e.preventDefault(); mostrar(0); }
      else if (e.key === 'End') { e.preventDefault(); mostrar(n - 1); }
      else if (e.key === 'Escape') ocultar();
    });
  }

  function filaGlobo(clase, valor, nombre) {
    const f = caja('g-globo-fila');
    const v = document.createElement('strong');
    v.textContent = valor;
    f.append(caja(`g-clave g-clave-linea g-${clase}`), v, document.createTextNode(nombre));
    return f;
  }

  function lienzo(el, op, ancho, alto) {
    const svg = nodo('svg', {
      width: ancho, height: alto, viewBox: `0 0 ${ancho} ${alto}`,
      role: 'img', tabindex: '0', class: 'g-svg', 'aria-label': op.descripcion || '',
    });
    el.append(svg);
    return svg;
  }

  /* Ancho que necesita la etiqueta más larga del eje, medido y no supuesto. */
  function anchoEje(svg, textos) {
    let mayor = 0;
    textos.forEach((t) => {
      const n = nodo('text', { class: 'g-eje', x: 0, y: -100 }, t);
      svg.append(n);
      mayor = Math.max(mayor, n.getComputedTextLength ? n.getComputedTextLength() : t.length * 7);
      n.remove();
    });
    return Math.ceil(mayor);
  }

  function rejilla(svg, escala, y, x0, x1, formatoEje) {
    escala.marcas.forEach((m) => {
      const yy = Math.round(y(m)) + 0.5;
      svg.append(nodo('line', { x1: x0, x2: x1, y1: yy, y2: yy, class: m === 0 ? 'g-base' : 'g-rejilla' }));
      svg.append(nodo('text', { x: x0 - 8, y: yy + 4, 'text-anchor': 'end', class: 'g-eje' }, formatoEje(m)));
    });
  }

  // ---------- Líneas ----------

  /* op: { etiquetas, marcasX:[{i,texto}], series:[{nombre, valores, clase, area, final}], referencia:{valor, texto, nombre},
           formato, formatoEje, unidad, alto, descripcion, conLeyenda } */
  function pintarLineas(el, op) {
    const ancho = Math.max(220, el.clientWidth);
    const alto = op.alto || 260;
    const n = op.etiquetas.length;
    el.replaceChildren();
    if (op.conLeyenda !== false && op.series.length > 1) el.append(leyenda(op.series, 'linea'));
    const marco = caja('g-marco');
    el.append(marco);

    const todos = op.series.flatMap((s) => s.valores).filter((v) => v != null);
    if (op.referencia) todos.push(op.referencia.valor);
    const escala = escalaRedonda(Math.min(0, ...todos), Math.max(0, ...todos), alto < 200 ? 3 : 4, op.unidad);

    const svg = lienzo(marco, op, ancho, alto);
    const x0 = anchoEje(svg, escala.marcas.map(op.formatoEje)) + 10;
    const x1 = ancho - 10;
    const y0 = 18;
    const y1 = alto - 26;
    const x = (i) => (n === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (n - 1));
    const y = (v) => y1 - ((y1 - y0) * (v - escala.min)) / (escala.max - escala.min);

    rejilla(svg, escala, y, x0, x1, op.formatoEje);
    op.marcasX.forEach((m, k) => {
      const ancla = k === 0 && m.i === 0 ? 'start' : m.i === n - 1 ? 'end' : 'middle';
      svg.append(nodo('text', { x: x(m.i) + (ancla === 'end' ? 6 : ancla === 'start' ? -3 : 0), y: alto - 6, 'text-anchor': ancla, class: 'g-eje' }, m.texto));
    });

    let nota = null; // lo que ocupa el texto de la referencia
    if (op.referencia) {
      const yr = y(op.referencia.valor);
      const { texto } = op.referencia;
      const largo = anchoEje(svg, [texto]);
      svg.append(nodo('line', { x1: x0, x2: x1, y1: yr, y2: yr, class: 'g-referencia' }));
      // Va en una orilla, sobre la raya o debajo, donde ninguna línea la cruce; si en ningún lado cabe, pasa a la leyenda.
      nota = [x0 + 4, x1 - largo].flatMap((a) => [yr - 7, yr + 17].map((yy) => ({ a, b: a + largo, y: yy })))
        .find((l) => l.y > 11 && l.y < y1 - 2 && !cruzan(l.a - 3, l.b + 3, l.y - 12, l.y + 5));
      if (nota) svg.append(nodo('text', { x: nota.a, y: nota.y, class: 'g-nota' }, texto));
      else marco.before(leyenda([{ clase: 'ref', nombre: texto }], 'linea'));
    }

    /* Si alguna serie pasa por esa caja, vista por tramos y no solo en sus puntos. */
    function cruzan(a, b, arriba, abajo) {
      return op.series.some((s) => s.valores.some((v, i) => {
        const w = s.valores[i + 1];
        if (v == null || w == null || x(i + 1) < a || x(i) > b) return false;
        const en = (px) => y(v) + ((y(w) - y(v)) * (px - x(i))) / (x(i + 1) - x(i));
        const p = en(Math.max(a, x(i)));
        const q = en(Math.min(b, x(i + 1)));
        return Math.max(p, q) > arriba && Math.min(p, q) < abajo;
      }));
    }

    // Primero el contexto, encima la serie que importa.
    const enOrden = op.series.slice().sort((a, b) => (a.clase === 'contexto' ? -1 : 0) - (b.clase === 'contexto' ? -1 : 0));
    const finales = [];
    const remates = [];
    enOrden.forEach((s) => {
      const ultimo = s.valores.reduce((u, v, i) => (v == null ? u : i), -1);
      if (ultimo < 0) return;
      const primero = s.valores.findIndex((v) => v != null);
      if (s.area && ultimo > primero) {
        svg.append(nodo('path', {
          d: `${trazo(s.valores, x, y)}L${x(ultimo).toFixed(1)} ${y(0)}L${x(primero).toFixed(1)} ${y(0)}Z`,
          class: `g-area g-${s.clase}`,
        }));
      }
      svg.append(nodo('path', { d: trazo(s.valores, x, y), class: `g-linea g-${s.clase}` }));
      svg.append(nodo('circle', { cx: x(ultimo), cy: y(s.valores[ultimo]), r: 5, class: `g-punto g-${s.clase}` }));
      remates.push({ s, x: x(ultimo), y: y(s.valores[ultimo]) });
      if (s.final) finales.push({ s, x: x(ultimo), y: y(s.valores[ultimo]) });
    });

    // Etiquetas al final de cada línea: la principal siempre; la de contexto solo si no choca con nada.
    const principal = finales.find((f) => f.s.clase !== 'contexto');
    const contexto = finales.find((f) => f.s.clase === 'contexto');
    // Si las dos líneas terminan juntas, dos etiquetas serían ruido: basta la leyenda.
    if (principal && contexto && Math.abs(principal.x - contexto.x) < 110 && Math.abs(principal.y - contexto.y) < 44) finales.splice(finales.indexOf(contexto), 1);
    const yRef = op.referencia ? y(op.referencia.valor) : -99;
    const tapa = (yy, yLinea) => yLinea > yy - 15 && yLinea < yy + 5;
    const estorbos = (yy, a, b) => (ocupadas.some((o) => Math.abs(o.y - yy) < 17 && a < o.b && b > o.a) ? 10 : 0) + (tapa(yy, yRef) ? 4 : 0)
      + (op.series.some((s) => s.valores.some((v, i) => v != null && x(i) >= a - 4 && x(i) <= b + 4 && tapa(yy, y(v)))) ? 5 : 0);
    // Una cifra pegada al punto de la otra línea se lee como si fuera de ella.
    const ajena = (yy, f) => remates.some((r) => r.s !== f.s && Math.abs(r.x - f.x) < 60 && Math.abs(yy - 5 - r.y) < Math.abs(yy - 5 - f.y));
    const ocupadas = nota ? [nota] : [];
    finales.sort((a, b) => (a.s.clase === 'contexto' ? 1 : 0) - (b.s.clase === 'contexto' ? 1 : 0)).forEach((f) => {
      const largo = f.s.final.length * 7.6;
      const alFinal = f.x + largo / 2 > x1;
      const alInicio = f.x - largo / 2 < x0;
      const ancla = alFinal ? 'end' : alInicio ? 'start' : 'middle';
      const tx = alFinal ? x1 + 6 : alInicio ? Math.max(f.x, x0 + 2) : f.x;
      const a = ancla === 'end' ? tx - largo : ancla === 'start' ? tx : tx - largo / 2;
      const candidatos = [f.y - 12, f.y + 24, f.y - 26, f.y + 38].filter((yy) => yy > 11 && yy < y1 - 2).map((yy) => ({ yy, peso: estorbos(yy, a, a + largo) + (ajena(yy, f) ? 20 : 0) })).sort((p, q) => p.peso - q.peso);
      if (!candidatos.length || (candidatos[0].peso && f.s.clase === 'contexto')) return;
      const { yy } = candidatos[0];
      ocupadas.push({ a, b: a + largo, y: yy });
      svg.append(nodo('text', { x: tx, y: yy, 'text-anchor': ancla, class: `g-final${f.s.clase === 'contexto' ? ' g-final-contexto' : ''}` }, f.s.final));
    });

    const cruz = nodo('line', { y1: y0 - 6, y2: y1, class: 'g-cruz', visibility: 'hidden' });
    const puntos = enOrden.map((s) => nodo('circle', { r: 5, class: `g-punto g-${s.clase}`, visibility: 'hidden' }));
    svg.append(cruz, ...puntos);
    svg.append(nodo('rect', { x: x0 - 6, y: 0, width: x1 - x0 + 12, height: alto, class: 'g-toque' }));

    lectura({
      el: marco, svg, n, xDe: x,
      indiceDe: (px) => Math.max(0, Math.min(n - 1, Math.round(((px - x0) / (x1 - x0)) * (n - 1)))),
      marcar(i) {
        cruz.setAttribute('x1', x(i));
        cruz.setAttribute('x2', x(i));
        cruz.setAttribute('visibility', 'visible');
        enOrden.forEach((s, k) => {
          const v = s.valores[i];
          puntos[k].setAttribute('visibility', v == null ? 'hidden' : 'visible');
          if (v == null) return;
          puntos[k].setAttribute('cx', x(i));
          puntos[k].setAttribute('cy', y(v));
        });
      },
      desmarcar() {
        cruz.setAttribute('visibility', 'hidden');
        puntos.forEach((p) => p.setAttribute('visibility', 'hidden'));
      },
      contenido(i) {
        const filas = op.series.filter((s) => s.valores[i] != null).map((s) => filaGlobo(s.clase, op.formato(s.valores[i]), s.nombre));
        if (op.referencia) filas.push(filaGlobo('ref', op.formato(op.referencia.valor), op.referencia.nombre));
        return [caja('g-globo-titulo', op.etiquetas[i]), ...filas];
      },
    });
  }

  // ---------- Columnas agrupadas ----------

  /* op: { etiquetas, etiquetasLargas, series:[{nombre, valores, clase}], formato, formatoEje, unidad, alto, descripcion, notas(i)->[{valor,nombre}] } */
  function pintarColumnas(el, op) {
    const ancho = Math.max(220, el.clientWidth);
    const alto = op.alto || 280;
    const n = op.etiquetas.length;
    el.replaceChildren();
    if (op.series.length > 1) el.append(leyenda(op.series, 'caja'));
    const marco = caja('g-marco');
    el.append(marco);

    const todos = op.series.flatMap((s) => s.valores);
    const escala = escalaRedonda(Math.min(0, ...todos), Math.max(0, ...todos), 4, op.unidad);
    const svg = lienzo(marco, op, ancho, alto);
    const x0 = anchoEje(svg, escala.marcas.map(op.formatoEje)) + 10;
    const x1 = ancho - 2;
    const y0 = 14;
    const y1 = alto - 26;
    const y = (v) => y1 - ((y1 - y0) * (v - escala.min)) / (escala.max - escala.min);
    const paso = (x1 - x0) / n;
    const m = op.series.length;
    const grueso = Math.max(3, Math.min(20, Math.floor((paso * 0.62 - 2 * (m - 1)) / m)));
    const anchoGrupo = grueso * m + 2 * (m - 1);
    const centro = (i) => x0 + paso * (i + 0.5);

    const banda = nodo('rect', { y: y0 - 6, height: y1 - y0 + 6, width: Math.max(0, paso - 2), class: 'g-banda', visibility: 'hidden' });
    svg.append(banda);
    rejilla(svg, escala, y, x0, x1, op.formatoEje);

    const cadaCuantas = paso < 30 ? 2 : 1;
    op.etiquetas.forEach((t, i) => {
      if ((n - 1 - i) % cadaCuantas) return;
      svg.append(nodo('text', { x: centro(i), y: alto - 6, 'text-anchor': 'middle', class: `g-eje${i === n - 1 ? ' g-eje-hoy' : ''}` }, t));
    });

    const grupos = op.etiquetas.map((_, i) => {
      const g = nodo('g', { class: 'g-grupo' });
      op.series.forEach((s, k) => {
        const v = s.valores[i];
        if (!v) return;
        const izq = Math.round(centro(i) - anchoGrupo / 2 + k * (grueso + 2));
        const arriba = Math.min(y(v), y(0));
        g.append(nodo('path', { d: columna(izq, arriba, grueso, Math.max(1, Math.abs(y(v) - y(0))), v < 0), class: `g-barra g-${s.clase}` }));
      });
      svg.append(g);
      return g;
    });
    svg.append(nodo('rect', { x: x0, y: 0, width: x1 - x0, height: alto, class: 'g-toque' }));

    lectura({
      el: marco, svg, n, xDe: centro,
      indiceDe: (px) => Math.max(0, Math.min(n - 1, Math.floor((px - x0) / paso))),
      marcar(i) {
        banda.setAttribute('x', x0 + paso * i + 1);
        banda.setAttribute('visibility', 'visible');
        grupos.forEach((g, k) => g.classList.toggle('g-atenuado', k !== i));
      },
      desmarcar() {
        banda.setAttribute('visibility', 'hidden');
        grupos.forEach((g) => g.classList.remove('g-atenuado'));
      },
      contenido(i) {
        const filas = op.series.map((s) => filaGlobo(s.clase, op.formato(s.valores[i]), s.nombre));
        const notas = (op.notas ? op.notas(i) : []).map((x2) => filaGlobo('nota', x2.valor, x2.nombre));
        return [caja('g-globo-titulo', (op.etiquetasLargas || op.etiquetas)[i]), ...filas, ...notas];
      },
    });
  }

  // ---------- Montaje ----------

  /* Vuelve a dibujar solo si cambian los datos o el ancho; así una foto nueva no borra la lectura en curso. */
  function montar(el, op, pintar) {
    const huella = JSON.stringify([op.etiquetas, op.series, op.referencia, op.alto, op.descripcion, op.formatoEje(12345600)]);
    const previa = vivas.get(el);
    if (previa && previa.huella === huella) return;
    if (previa) previa.observador.disconnect();
    let anchoPrevio = 0;
    const redibujar = () => {
      if (!el.clientWidth || el.clientWidth === anchoPrevio) return;
      anchoPrevio = el.clientWidth;
      pintar(el, op);
    };
    const observador = new ResizeObserver(redibujar);
    vivas.set(el, { huella, observador });
    redibujar();
    observador.observe(el);
    // Los textos se midieron con la letra de respaldo: al llegar la buena miden otra cosa y se cortarían o chocarían.
    if (document.fonts && document.fonts.status === 'loading') {
      document.fonts.ready.then(() => { if (vivas.get(el).observador === observador) { anchoPrevio = 0; redibujar(); } });
    }
  }

  const api = {
    lineas: (el, op) => montar(el, op, pintarLineas),
    columnas: (el, op) => montar(el, op, pintarColumnas),
    escalaRedonda,
  };
  raiz.Graficas = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
