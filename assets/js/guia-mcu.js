/* ==========================================================================
   Guía del MCU — /laboratorio/guia-mcu/
   Lee /assets/data/mcu.json y arma la lista, los filtros y la ficha.
   Los títulos con "opcional: true" vienen de otros universos de Marvel y solo
   se muestran con el interruptor "Otros universos".
   Lo visto y las preferencias se guardan en localStorage.
   ========================================================================== */
(function () {
  'use strict';

  var KEY_VISTOS = 'ot-mcu-vistos';
  var KEY_PREFS = 'ot-mcu-prefs';
  var COLORES = { 1: 'var(--f1)', 2: 'var(--f2)', 3: 'var(--f3)', 4: 'var(--f4)', 5: 'var(--f5)', 6: 'var(--f6)' };
  var COLOR_OTROS = 'var(--otros)';

  var $ = function (id) { return document.getElementById(id); };
  var datos, porId = {}, refs = {}, mcu = [], ordenEstreno = [], ordenCrono = [], inicioFase = {};
  var vistos = new Set(leer(KEY_VISTOS, []));
  var prefs = Object.assign({ orden: 'estreno', otros: false }, leer(KEY_PREFS, {}));
  var estado = {
    orden: prefs.orden === 'crono' ? 'crono' : 'estreno',
    otros: prefs.otros === true,
    fase: 'todas', tipo: 'todos', personaje: '', mostrar: 'todos'
  };
  var fichaActual = null;

  /* ---------- almacenamiento ---------- */
  function leer(k, def) {
    try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; }
  }
  function guardar(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* modo privado o sin espacio */ }
  }
  function guardarPrefs() { prefs.orden = estado.orden; prefs.otros = estado.otros; guardar(KEY_PREFS, prefs); }

  /* ---------- utilidades ---------- */
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }
  function icono(nombre, cls) {
    var s = el('span', 'material-symbols-outlined' + (cls ? ' ' + cls : ''), nombre);
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
  function fecha(iso, opts) {
    var p = iso.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString('es-MX', opts || { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function color(t) { return t.opcional ? COLOR_OTROS : COLORES[t.fase]; }
  function visible(t) { return !t.opcional || estado.otros; }
  /* Títulos que cuentan con el interruptor actual */
  function base() { return datos.titulos.filter(visible); }
  function lista() { return (estado.orden === 'crono' ? ordenCrono : ordenEstreno).filter(visible); }
  /* Número del título: solo los del MCU llevan número (así no cambia al prender el interruptor) */
  function posicion(t, orden) {
    if (t.opcional) return null;
    return (orden === 'crono' ? ordenCrono : ordenEstreno).filter(function (x) { return !x.opcional; }).indexOf(t) + 1;
  }
  function numero(t, orden) { return t.opcional ? '+' : pad(posicion(t, orden)); }
  /* Fase en la que cae un título por su fecha (para ubicar los opcionales en el orden de estreno) */
  function grupoEstreno(t) {
    if (!t.opcional) return t.fase;
    var g = 0;
    Object.keys(inicioFase).forEach(function (f) { if (inicioFase[f] <= t.estreno && +f > g) g = +f; });
    return g;
  }

  /* ---------- carga ---------- */
  // La URL lleva la versión del build para no usar un JSON viejo de la caché
  fetch($('mcu-guia').getAttribute('data-datos') || '/assets/data/mcu.json')
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(iniciar)
    .catch(function () {
      $('mcu-cargando').textContent = 'No se pudieron cargar los datos. Intenta recargar la página.';
    });

  function iniciar(d) {
    datos = d;
    d.titulos.forEach(function (t) { porId[t.id] = t; refs[t.id] = []; });
    vistos.forEach(function (id) { if (!porId[id]) vistos.delete(id); });
    d.titulos.forEach(function (t) {
      t.conexiones.forEach(function (c) { refs[c.id].push({ id: t.id, nota: c.nota }); });
    });
    mcu = d.titulos.filter(function (t) { return !t.opcional; });
    mcu.forEach(function (t) {
      if (!inicioFase[t.fase] || t.estreno < inicioFase[t.fase]) inicioFase[t.fase] = t.estreno;
    });
    // Estreno: por fase y luego por fecha; los opcionales caen en la fase vigente cuando se estrenaron
    ordenEstreno = d.titulos.slice().sort(function (a, b) {
      return (grupoEstreno(a) - grupoEstreno(b)) || (a.estreno < b.estreno ? -1 : a.estreno > b.estreno ? 1 : 0);
    });
    ordenCrono = d.titulos.slice().sort(function (a, b) { return a.crono - b.crono; });

    $('mcu-corte').textContent = fecha(d.corte);
    $('mcu-nota').textContent = d.nota;
    $('mcu-otros-cuenta').textContent = d.titulos.length - mcu.length;
    // Sin títulos opcionales en los datos, el interruptor no tiene caso
    if (d.titulos.length === mcu.length) { estado.otros = false; $('mcu-otros').closest('.mcu-control').hidden = true; }

    construirFiltros();
    conectarEventos();
    render();
    abrirDesdeHash();
  }

  /* ---------- filtros (se rehacen al cambiar el interruptor) ---------- */
  function boton(attr, valor, texto, cuenta, colorDot) {
    var b = el('button', 'mcu-btn');
    b.type = 'button';
    b.setAttribute('data-' + attr, valor);
    if (colorDot) { var dot = el('i', 'dot'); dot.style.background = colorDot; b.appendChild(dot); }
    b.appendChild(document.createTextNode(texto));
    if (cuenta != null) b.appendChild(el('span', 'count', String(cuenta)));
    return b;
  }

  function construirFiltros() {
    var titulos = base();
    var fases = $('mcu-fases'), tipos = $('mcu-tipos'), sel = $('mcu-personaje');
    fases.textContent = ''; tipos.textContent = '';

    fases.appendChild(boton('fase', 'todas', 'Todas', titulos.length));
    Object.keys(datos.fases).forEach(function (f) {
      var n = mcu.filter(function (t) { return String(t.fase) === f; }).length;
      fases.appendChild(boton('fase', f, f, n, COLORES[f]));
    });
    if (estado.otros) {
      var b = boton('fase', 'otros', 'Otros universos', datos.titulos.length - mcu.length, COLOR_OTROS);
      b.classList.add('mcu-btn--otros');
      fases.appendChild(b);
    }

    tipos.appendChild(boton('tipo', 'todos', 'Todos', titulos.length));
    Object.keys(datos.tipos).forEach(function (k) {
      var n = titulos.filter(function (t) { return t.tipo === k; }).length;
      if (n) tipos.appendChild(boton('tipo', k, datos.tipos[k], n));
    });

    // Personajes de los títulos visibles, ordenados por número de apariciones
    var cuenta = {};
    titulos.forEach(function (t) { t.personajes.forEach(function (p) { cuenta[p] = (cuenta[p] || 0) + 1; }); });
    while (sel.options.length > 1) sel.remove(1);
    Object.keys(cuenta)
      .sort(function (a, b) { return cuenta[b] - cuenta[a] || datos.personajes[a].localeCompare(datos.personajes[b], 'es'); })
      .forEach(function (p) {
        var o = el('option', null, datos.personajes[p] + ' (' + cuenta[p] + ')');
        o.value = p;
        sel.appendChild(o);
      });

    // Si un filtro ya no tiene sentido con el interruptor actual, se suelta
    if (estado.fase === 'otros' && !estado.otros) estado.fase = 'todas';
    if (estado.personaje && !cuenta[estado.personaje]) estado.personaje = '';
    if (estado.tipo !== 'todos' && !titulos.some(function (t) { return t.tipo === estado.tipo; })) estado.tipo = 'todos';

    construirBarra();
  }

  function gruposBarra() {
    var g = Object.keys(datos.fases).map(function (f) {
      return { id: f, nombre: datos.fases[f], color: COLORES[f], titulos: mcu.filter(function (t) { return String(t.fase) === f; }) };
    });
    if (estado.otros) g.push({ id: 'otros', nombre: 'Otros universos', color: COLOR_OTROS, titulos: datos.titulos.filter(function (t) { return t.opcional; }) });
    return g;
  }

  function construirBarra() {
    var barra = $('mcu-barra'), ley = $('mcu-barra-leyenda');
    barra.textContent = ''; ley.textContent = '';
    gruposBarra().forEach(function (g) {
      var seg = el('div', 'mcu-barra-seg' + (g.id === 'otros' ? ' mcu-barra-seg--otros' : ''));
      seg.style.flex = g.titulos.length + ' 1 0';
      var fill = el('span');
      fill.style.background = g.color;
      fill.style.width = '0%';
      fill.setAttribute('data-barra', g.id);
      seg.appendChild(fill);
      barra.appendChild(seg);

      var l = el('span', 'mcu-leyenda');
      var i = el('i' , g.id === 'otros' ? 'otros' : null); i.style.background = g.color;
      l.appendChild(i);
      l.appendChild(el('span', null, g.nombre));
      var c = el('span'); c.setAttribute('data-leyenda', g.id);
      l.appendChild(c);
      ley.appendChild(l);
    });
  }

  function actualizarProgreso() {
    var titulos = base();
    var total = titulos.length;
    var v = titulos.filter(function (t) { return vistos.has(t.id); }).length;
    $('mcu-vistos').textContent = v;
    $('mcu-total').textContent = total;
    $('mcu-pct').textContent = Math.round((v / total) * 100) + '%';
    $('mcu-reset').hidden = vistos.size === 0;
    gruposBarra().forEach(function (g) {
      var vf = g.titulos.filter(function (t) { return vistos.has(t.id); }).length;
      document.querySelector('[data-barra="' + g.id + '"]').style.width = (g.titulos.length ? (vf / g.titulos.length) * 100 : 0) + '%';
      document.querySelector('[data-leyenda="' + g.id + '"]').textContent = vf + '/' + g.titulos.length;
    });
  }

  /* ---------- eventos ---------- */
  function conectarEventos() {
    $('mcu-orden').addEventListener('click', function (e) {
      var b = e.target.closest('[data-orden]'); if (!b) return;
      estado.orden = b.getAttribute('data-orden');
      guardarPrefs();
      render();
    });
    $('mcu-otros').addEventListener('click', function () {
      estado.otros = !estado.otros;
      guardarPrefs();
      construirFiltros();
      render();
      if (fichaActual) pintarFicha(fichaActual);
    });
    $('mcu-fases').addEventListener('click', function (e) {
      var b = e.target.closest('[data-fase]'); if (!b) return;
      estado.fase = b.getAttribute('data-fase'); render();
    });
    $('mcu-tipos').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tipo]'); if (!b) return;
      estado.tipo = b.getAttribute('data-tipo'); render();
    });
    $('mcu-estado').addEventListener('click', function (e) {
      var b = e.target.closest('[data-estado]'); if (!b) return;
      estado.mostrar = b.getAttribute('data-estado'); render();
    });
    $('mcu-personaje').addEventListener('change', function (e) {
      estado.personaje = e.target.value; render();
    });
    $('mcu-limpiar').addEventListener('click', function () {
      estado.fase = 'todas'; estado.tipo = 'todos'; estado.personaje = ''; estado.mostrar = 'todos';
      render();
    });
    $('mcu-reset').addEventListener('click', function () {
      if (!window.confirm('¿Borrar todos los títulos marcados como vistos?')) return;
      vistos.clear(); guardar(KEY_VISTOS, []);
      render(); if (fichaActual) pintarFicha(fichaActual);
    });

    $('mcu-lista').addEventListener('click', function (e) {
      var v = e.target.closest('[data-visto]');
      if (v) { alternarVisto(v.getAttribute('data-visto')); return; }
      var a = e.target.closest('[data-abrir]');
      if (a) abrirFicha(a.getAttribute('data-abrir'));
    });

    var dlg = $('mcu-ficha');
    $('ficha-cerrar').addEventListener('click', cerrarFicha);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) cerrarFicha(); });
    dlg.addEventListener('close', alCerrar);
    $('ficha-visto').addEventListener('click', function () { if (fichaActual) alternarVisto(fichaActual.id); });
    $('ficha-prev').addEventListener('click', function () { moverFicha(-1); });
    $('ficha-next').addEventListener('click', function () { moverFicha(1); });
    $('ficha-personajes').addEventListener('click', function (e) {
      var b = e.target.closest('[data-personaje]'); if (!b) return;
      var p = b.getAttribute('data-personaje');
      // Si el personaje solo existe en otros universos, se prende el interruptor
      if (!estado.otros && !mcu.some(function (t) { return t.personajes.indexOf(p) !== -1; })) {
        estado.otros = true; guardarPrefs();
      }
      estado.fase = 'todas'; estado.tipo = 'todos'; estado.mostrar = 'todos';
      construirFiltros();
      estado.personaje = p;
      cerrarFicha(); render();
      $('mcu-controles').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    dlg.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ir]'); if (b) abrirFicha(b.getAttribute('data-ir'));
    });
    window.addEventListener('hashchange', abrirDesdeHash);
  }

  function alternarVisto(id) {
    if (vistos.has(id)) vistos.delete(id); else vistos.add(id);
    guardar(KEY_VISTOS, Array.from(vistos));
    render(true);
    if (fichaActual) pintarFicha(fichaActual);
  }

  /* ---------- render de la lista ---------- */
  function filtrar(t) {
    if (!visible(t)) return false;
    if (estado.fase === 'otros') { if (!t.opcional) return false; }
    else if (estado.fase !== 'todas' && (t.opcional || String(t.fase) !== estado.fase)) return false;
    if (estado.tipo !== 'todos' && t.tipo !== estado.tipo) return false;
    if (estado.personaje && t.personajes.indexOf(estado.personaje) === -1) return false;
    if (estado.mostrar === 'vistos' && !vistos.has(t.id)) return false;
    if (estado.mostrar === 'pendientes' && vistos.has(t.id)) return false;
    return true;
  }

  function marcarBotones(contenedor, attr, valor) {
    Array.prototype.forEach.call($(contenedor).querySelectorAll('[data-' + attr + ']'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-' + attr) === valor ? 'true' : 'false');
    });
  }

  function encabezado(g) {
    var div = el('div', 'mcu-grupo');
    var i = el('i');
    if (g === 0) {
      i.className = 'otros'; i.style.background = COLOR_OTROS;
      div.appendChild(i);
      div.appendChild(el('h2', null, 'Antes del MCU'));
      div.appendChild(el('span', null, 'Otros universos'));
    } else {
      i.style.background = COLORES[g];
      div.appendChild(i);
      div.appendChild(el('h2', null, datos.fases[g]));
      div.appendChild(el('span', null, datos.sagas[g <= 3 ? 'infinito' : 'multiverso']));
    }
    return div;
  }

  function render(conservarFoco) {
    marcarBotones('mcu-orden', 'orden', estado.orden);
    marcarBotones('mcu-fases', 'fase', estado.fase);
    marcarBotones('mcu-tipos', 'tipo', estado.tipo);
    marcarBotones('mcu-estado', 'estado', estado.mostrar);
    $('mcu-otros').setAttribute('aria-checked', estado.otros ? 'true' : 'false');
    var sel = $('mcu-personaje');
    sel.value = estado.personaje;
    sel.classList.toggle('activo', !!estado.personaje);

    var foco = conservarFoco && document.activeElement && document.activeElement.getAttribute('data-visto');

    var cont = $('mcu-lista');
    cont.textContent = '';
    var items = lista().filter(filtrar);
    var frag = document.createDocumentFragment();
    var grupoActual = null;

    items.forEach(function (t) {
      if (estado.orden === 'estreno') {
        var g = grupoEstreno(t);
        if (g !== grupoActual) { grupoActual = g; frag.appendChild(encabezado(g)); }
      }
      frag.appendChild(tarjeta(t));
    });

    if (!items.length) frag.appendChild(el('p', 'mcu-vacio', 'Ningún título coincide con estos filtros.'));
    cont.appendChild(frag);

    var filtrado = estado.fase !== 'todas' || estado.tipo !== 'todos' || estado.personaje || estado.mostrar !== 'todos';
    $('mcu-limpiar').hidden = !filtrado;
    var txt = items.length + (items.length === 1 ? ' título' : ' títulos');
    if (filtrado) txt += ' de ' + base().length;
    txt += ' · Orden ' + (estado.orden === 'crono' ? 'cronológico' : 'de estreno');
    $('mcu-resultado').textContent = txt;

    if (foco) { var f = cont.querySelector('[data-visto="' + foco + '"]'); if (f) f.focus(); }
    actualizarProgreso();
  }

  function tarjeta(t) {
    var visto = vistos.has(t.id);
    var art = el('article', 'mcu-card' + (visto ? ' visto' : '') + (t.opcional ? ' opcional' : ''));

    var bloque = el('div', 'mcu-card-bloque');
    if (!t.opcional) bloque.style.background = COLORES[t.fase];
    bloque.appendChild(el('span', 'mcu-card-num', numero(t, estado.orden)));
    bloque.appendChild(el('span', 'mcu-card-anio', t.estreno.slice(0, 4)));
    art.appendChild(bloque);

    var cuerpo = el('div', 'mcu-card-cuerpo');
    if (t.opcional) {
      var tag = el('span', 'mcu-card-tag', 'Otro universo');
      cuerpo.appendChild(tag);
      cuerpo.appendChild(el('span', 'mcu-card-meta', datos.tipos[t.tipo] + ' · ' + t.universo));
    } else {
      cuerpo.appendChild(el('span', 'mcu-card-meta', datos.tipos[t.tipo] + ' · Fase ' + t.fase));
    }
    cuerpo.appendChild(el('h3', 'mcu-card-titulo', t.titulo));
    if (t.original !== t.titulo) cuerpo.appendChild(el('span', 'mcu-card-orig', t.original));
    if (t.opcional) cuerpo.appendChild(el('span', 'mcu-card-amb', t.integracion));
    else if (estado.orden === 'crono') cuerpo.appendChild(el('span', 'mcu-card-amb', t.ambientada));
    art.appendChild(cuerpo);

    var abrir = el('button', 'mcu-card-abrir');
    abrir.type = 'button';
    abrir.setAttribute('data-abrir', t.id);
    abrir.appendChild(el('span', 'sr-only', 'Ver ficha: ' + t.titulo + (t.opcional ? ' (otro universo)' : '')));
    art.appendChild(abrir);

    var v = el('button', 'mcu-card-visto');
    v.type = 'button';
    v.setAttribute('data-visto', t.id);
    v.setAttribute('aria-pressed', visto ? 'true' : 'false');
    v.setAttribute('aria-label', 'Visto: ' + t.titulo);
    v.title = visto ? 'Quitar de vistos' : 'Marcar como visto';
    var chk = el('span', 'mcu-check');
    chk.appendChild(icono('check'));
    v.appendChild(chk);
    art.appendChild(v);

    return art;
  }

  /* ---------- ficha ---------- */
  function abrirDesdeHash() {
    var id = decodeURIComponent(location.hash.slice(1));
    if (id && porId[id]) abrirFicha(id, true);
    else if (!id && $('mcu-ficha').open) $('mcu-ficha').close();
  }

  function abrirFicha(id, desdeHash) {
    var t = porId[id]; if (!t) return;
    fichaActual = t;
    pintarFicha(t);
    var dlg = $('mcu-ficha');
    if (!dlg.open) {
      if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
      document.body.classList.add('mcu-modal-abierto');
    }
    dlg.scrollTop = 0;
    if (!desdeHash && location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
    $('ficha-cerrar').focus();
  }

  function cerrarFicha() {
    var dlg = $('mcu-ficha');
    if (dlg.open) { if (typeof dlg.close === 'function') dlg.close(); else { dlg.removeAttribute('open'); alCerrar(); } }
  }

  function alCerrar() {
    document.body.classList.remove('mcu-modal-abierto');
    var id = fichaActual && fichaActual.id;
    fichaActual = null;
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (id) {
      var b = document.querySelector('[data-abrir="' + id + '"]');
      if (b) b.focus({ preventScroll: false });
    }
  }

  function moverFicha(paso) {
    if (!fichaActual) return;
    var l = lista(), i = l.indexOf(fichaActual);
    if (i === -1) return;
    if (l[i + paso]) abrirFicha(l[i + paso].id);
  }

  function filaConexion(id, nota) {
    var t = porId[id];
    var li = el('li');
    var b = el('button', 'mcu-conexion' + (t.opcional ? ' opcional' : ''));
    b.type = 'button';
    b.setAttribute('data-ir', id);
    var i = el('i', t.opcional ? 'otros' : null); i.style.background = color(t);
    b.appendChild(i);
    var txt = el('span');
    var s = el('strong', null, t.titulo);
    if (t.opcional) s.appendChild(el('span', 'visto-tag', 'Otro universo'));
    if (vistos.has(id)) s.appendChild(el('span', 'visto-tag', 'Visto'));
    txt.appendChild(s);
    txt.appendChild(el('small', null, nota + ' · ' + t.estreno.slice(0, 4)));
    b.appendChild(txt);
    b.appendChild(icono('east'));
    li.appendChild(b);
    return li;
  }

  function pintarFicha(t) {
    var visto = vistos.has(t.id);
    var banda = $('ficha-banda');
    banda.classList.toggle('opcional', !!t.opcional);
    banda.style.background = t.opcional ? '' : COLORES[t.fase];
    $('ficha-kicker').textContent = t.opcional ? 'Otro universo · Opcional' : datos.fases[t.fase] + ' · ' + datos.sagas[t.saga];
    $('ficha-num').textContent = numero(t, estado.orden);
    $('ficha-titulo').textContent = t.titulo;
    $('ficha-original').textContent = t.original !== t.titulo ? t.original : '';
    $('ficha-original').hidden = t.original === t.titulo;
    $('ficha-sinopsis').textContent = t.sinopsis;

    var bv = $('ficha-visto');
    bv.setAttribute('aria-pressed', visto ? 'true' : 'false');
    $('ficha-visto-txt').textContent = visto ? 'Visto' : 'Marcar como visto';

    var filas = t.opcional ? [
      ['Tipo', datos.tipos[t.tipo]],
      ['Estreno', fecha(t.estreno)],
      ['Universo', t.universo],
      ['Ambientada', t.ambientada],
      ['Cómo se conecta con el MCU', t.integracion, true]
    ] : [
      ['Tipo', datos.tipos[t.tipo]],
      ['Estreno', fecha(t.estreno)],
      ['Orden de estreno', '#' + posicion(t, 'estreno') + ' de ' + mcu.length],
      ['Orden cronológico', '#' + posicion(t, 'crono') + ' de ' + mcu.length],
      ['Ambientada', t.ambientada],
      ['Saga', datos.sagas[t.saga]]
    ];
    var dl = $('ficha-datos'); dl.textContent = '';
    filas.forEach(function (par) {
      var d = el('div', par[2] ? 'col-span-2' : null);
      d.appendChild(el('dt', null, par[0]));
      d.appendChild(el('dd', null, par[1]));
      dl.appendChild(d);
    });

    var pj = $('ficha-personajes'); pj.textContent = '';
    t.personajes.forEach(function (p) {
      var b = el('button', 'mcu-chip' + (estado.personaje === p ? ' activo' : ''), datos.personajes[p]);
      b.type = 'button';
      b.setAttribute('data-personaje', p);
      b.title = 'Ver todos los títulos con ' + datos.personajes[p];
      pj.appendChild(b);
    });

    var cx = $('ficha-conexiones'); cx.textContent = '';
    var propias = t.conexiones.filter(function (c) { return visible(porId[c.id]) || t.opcional; });
    propias.forEach(function (c) { cx.appendChild(filaConexion(c.id, c.nota)); });
    $('ficha-conexiones-wrap').hidden = !propias.length;
    $('ficha-conexiones-titulo').textContent = t.opcional ? 'Dónde aparece en el MCU' : 'Conexiones';

    // Títulos que apuntan a este (solo los visibles) y que no están ya en sus conexiones
    var ids = t.conexiones.map(function (c) { return c.id; });
    var rs = refs[t.id].filter(function (r) { return ids.indexOf(r.id) === -1 && visible(porId[r.id]); });
    var rl = $('ficha-refs'); rl.textContent = '';
    rs.sort(function (a, b) { return porId[a.id].crono - porId[b.id].crono; })
      .forEach(function (r) { rl.appendChild(filaConexion(r.id, r.nota)); });
    $('ficha-refs-wrap').hidden = !rs.length;

    var l = lista(), i = l.indexOf(t);
    var prev = i > 0 ? l[i - 1] : null, next = i !== -1 ? l[i + 1] : null;
    $('ficha-prev').disabled = !prev;
    $('ficha-next').disabled = !next;
    $('ficha-prev-txt').textContent = prev ? prev.titulo : 'Anterior';
    $('ficha-next-txt').textContent = next ? next.titulo : 'Siguiente';
    var modo = estado.orden === 'crono' ? 'cronológico' : 'de estreno';
    $('ficha-prev').setAttribute('aria-label', prev ? 'Anterior en orden ' + modo + ': ' + prev.titulo : 'Sin anterior');
    $('ficha-next').setAttribute('aria-label', next ? 'Siguiente en orden ' + modo + ': ' + next.titulo : 'Sin siguiente');
  }
})();
