/* ==========================================================================
   Mapa UFC — globo ortográfico en canvas (d3-geo + topojson)
   Lee /assets/data/ufc-peleadores.json, agrupa por ciudad y dibuja un punto
   dorado por ciudad. Arrastrar gira, rueda/pellizco acerca, tocar abre la ficha.
   ========================================================================== */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var raiz = $('ufc-mapa');
  if (!raiz || !window.d3 || !window.topojson) {
    if ($('ufc-estado')) $('ufc-estado').textContent = 'No se pudo cargar el globo';
    return;
  }

  var ROJO = '#ef2b2d';
  var ORDEN_DIV = ['Peso completo', 'Peso semicompleto', 'Peso medio', 'Peso welter', 'Peso ligero', 'Peso pluma', 'Peso gallo', 'Peso mosca', 'Peso gallo femenil', 'Peso mosca femenil', 'Peso paja femenil'];
  var REGIONES = [
    { nombre: 'Norteamérica', lon: -98, lat: 38 },
    { nombre: 'Sudamérica', lon: -58, lat: -16 },
    { nombre: 'Europa', lon: 15, lat: 50 },
    { nombre: 'África', lon: 20, lat: 4 },
    { nombre: 'Asia', lon: 92, lat: 36 },
    { nombre: 'Oceanía', lon: 145, lat: -27 }
  ];
  var ATLAS = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/';
  var K_MIN = 1, K_MAX = 60;   // a 60× se separan ciudades vecinas (Río, São Paulo, Daguestán)
  var reducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var canvas = $('ufc-canvas'), ctx = canvas.getContext('2d');
  var caja = $('ufc-globo'), tip = $('ufc-tip');
  var inBuscar = $('ufc-buscar'), selDiv = $('ufc-division'), selPais = $('ufc-pais');
  var btnLimpiar = $('ufc-limpiar'), lista = $('ufc-resultados');

  /* Estado del globo ------------------------------------------------------- */
  var W = 0, H = 0, dpr = 1, R = 0;          // tamaño en px CSS y radio base
  var rot = [100, -25, 0];                    // arranca mirando a América
  var k = 1;                                  // acercamiento
  var proj = d3.geoOrthographic().clipAngle(90).precision(0.6);
  var path = d3.geoPath(proj, ctx);
  var tierraBaja = null, tierraAlta = null;   // 110m al moverse, 50m en reposo
  var girando = !reducido;                    // giro automático
  var moviendo = false, idleTimer = 0;
  var transicion = null;
  var visibles = [];                          // puntos dibujados en el último cuadro
  var seleccion = null, destacado = null, hover = null;
  var fondo = document.createElement('canvas'), claveFondo = '';   // capa de esfera y continentes

  /* Datos ------------------------------------------------------------------ */
  var peleadores = [], ciudades = [], porCiudad = {};

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function fmt(n) { return n.toLocaleString('es-MX'); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* Tamaño ----------------------------------------------------------------- */
  function medir() {
    var r = caja.getBoundingClientRect();
    W = Math.max(200, Math.round(r.width));
    H = W;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    R = W / 2 * 0.86;
    pedirDibujo();
  }

  /* Dibujo ----------------------------------------------------------------- */
  var dibujoPendiente = false;
  function pedirDibujo() {
    if (dibujoPendiente) return;
    dibujoPendiente = true;
    requestAnimationFrame(cuadro);
  }

  var ultimo = 0;
  function cuadro(t) {
    dibujoPendiente = false;
    var dt = ultimo ? Math.min(64, t - ultimo) : 16;
    ultimo = t;
    if (transicion) avanzarTransicion(t);
    else if (girando) rot[0] = (rot[0] + dt * 0.004) % 360;
    dibujar();
    if (transicion || girando) pedirDibujo();
    else ultimo = 0;
  }

  // Escala de los puntos según el tamaño del globo y el acercamiento
  // Tamaño fijo en pantalla: depende del tamaño del globo, no del acercamiento
  function escalaPuntos() { return clamp(R / 270, 0.62, 1.25); }
  function radioPunto(n) { return (2 + Math.sqrt(n) * 1.15) * escalaPuntos(); }

  function dibujar() {
    if (!W) return;
    var cx = W / 2, cy = H / 2, rr = R * k;
    proj.scale(rr).translate([cx, cy]).rotate(rot).clipExtent([[0, 0], [W, H]]);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Órbita punteada; al acercar sirve de lente: el globo no sale de ese círculo
    var lente = R * 1.12;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = ROJO;
    ctx.lineWidth = 1;
    ctx.setLineDash([2.5, 7]);
    ctx.beginPath();
    ctx.arc(cx, cy, lente, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, lente - 3, 0, 2 * Math.PI);
    ctx.clip();

    // Esfera y continentes van a un canvas aparte: el contorno fino (50m) es caro,
    // así que solo se vuelve a trazar cuando cambia la vista, no al pasar sobre un punto.
    // el contorno fino solo cuando el globo está quieto y se ve grande (en globos chicos 110m basta)
    var tierra = (!moviendo && !girando && !transicion && rr > 420 && tierraAlta) || tierraBaja;
    var clave = [rot[0], rot[1], k, W, dpr, tierra === tierraAlta ? 'a' : tierra ? 'b' : '-'].join('|');
    if (clave !== claveFondo) {
      claveFondo = clave;
      fondo.width = canvas.width;
      fondo.height = canvas.height;
      var fctx = fondo.getContext('2d');
      fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var fpath = d3.geoPath(proj, fctx);
      // Esfera: casi negra, con un brillo mínimo para intuir el borde
      var gEsfera = fctx.createRadialGradient(cx - rr * 0.35, cy - rr * 0.4, rr * 0.1, cx, cy, rr);
      gEsfera.addColorStop(0, 'rgba(255,255,255,0.035)');
      gEsfera.addColorStop(1, 'rgba(255,255,255,0.005)');
      fctx.beginPath();
      fpath({ type: 'Sphere' });
      fctx.fillStyle = gEsfera;
      fctx.fill();
      // Continentes con luz lateral desde arriba a la izquierda
      if (tierra) {
        var gTierra = fctx.createRadialGradient(cx - rr * 0.5, cy - rr * 0.55, 0, cx - rr * 0.2, cy - rr * 0.2, rr * 1.45);
        gTierra.addColorStop(0, '#6a6e75');
        gTierra.addColorStop(0.4, '#3d4045');
        gTierra.addColorStop(0.75, '#212326');
        gTierra.addColorStop(1, '#0e0f10');
        fctx.beginPath();
        fpath(tierra);
        fctx.fillStyle = gTierra;
        fctx.fill();
      }
    }
    ctx.drawImage(fondo, 0, 0, W, H);

    // Puntos
    var centro = [-rot[0], -rot[1]];
    visibles = [];
    for (var i = 0; i < ciudades.length; i++) {
      var c = ciudades[i];
      if (!c.n) continue;
      var d = d3.geoDistance(c.coord, centro);
      if (d > Math.PI / 2 - 0.02) continue;      // del otro lado del globo
      var p = proj(c.coord);
      if (!p || Math.hypot(p[0] - cx, p[1] - cy) > lente - 4) continue;   // fuera de la lente
      visibles.push({ c: c, x: p[0], y: p[1], r: radioPunto(c.n), a: clamp((Math.PI / 2 - d) / 0.18, 0, 1) });
    }
    visibles.sort(function (a, b) { return a.c.n - b.c.n; });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var halo = 2.8 * escalaPuntos();
    for (var j = 0; j < visibles.length; j++) {
      var v = visibles[j];
      ctx.globalAlpha = v.a;
      // halo
      ctx.beginPath();
      ctx.arc(v.x, v.y, v.r + halo, 0, 2 * Math.PI);
      ctx.strokeStyle = 'rgba(239,43,45,0.75)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // punto
      ctx.beginPath();
      ctx.arc(v.x, v.y, v.r, 0, 2 * Math.PI);
      ctx.fillStyle = ROJO;
      ctx.fill();
      if (v.c === seleccion || v.c === hover) {
        ctx.beginPath();
        ctx.arc(v.x, v.y, v.r + 7, 0, 2 * Math.PI);
        ctx.strokeStyle = v.c === seleccion ? '#fff' : 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (v.c.n >= 6 && v.r >= 6.5) {
        ctx.fillStyle = '#fff';
        ctx.font = '800 ' + Math.round(Math.min(12, v.r * 0.95)) + 'px Inter, sans-serif';
        ctx.fillText(v.c.n, v.x, v.y + 0.5);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    if (hover) moverTip();
  }

  /* Movimiento ------------------------------------------------------------- */
  function marcarMovimiento() {
    moviendo = true;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { moviendo = false; pedirDibujo(); }, 180);
  }
  function detenerGiro() {
    girando = false;
    transicion = null;
  }
  function normLon(a) { return ((a % 360) + 540) % 360 - 180; }

  function irA(lon, lat, kDestino) {
    girando = false;
    var r0 = rot.slice(), k0 = k;
    var r1 = [r0[0] + normLon(-lon - r0[0]), clamp(-lat, -80, 80), 0];
    var k1 = kDestino == null ? k : clamp(kDestino, K_MIN, K_MAX);
    if (reducido) { rot = r1; k = k1; transicion = null; pedirDibujo(); return; }
    var dist = Math.hypot(r1[0] - r0[0], r1[1] - r0[1]);
    transicion = { t0: performance.now(), dur: clamp(650 + dist * 5 + Math.abs(Math.log(k1 / k0)) * 160, 700, 1900), r0: r0, r1: r1, k0: k0, k1: k1 };
    pedirDibujo();
  }
  function avanzarTransicion(t) {
    var tr = transicion, u = clamp((t - tr.t0) / tr.dur, 0, 1), e = d3.easeCubicInOut(u);
    rot = [tr.r0[0] + (tr.r1[0] - tr.r0[0]) * e, tr.r0[1] + (tr.r1[1] - tr.r0[1]) * e, 0];
    // escala geométrica (de 1× a 60× se ve parejo) y, en trayectos largos, se aleja a medio camino
    var kGeo = tr.k0 * Math.pow(tr.k1 / tr.k0, e);
    var dist = Math.abs(tr.r1[0] - tr.r0[0]) + Math.abs(tr.r1[1] - tr.r0[1]);
    var lejos = Math.min(1, dist / 90);
    var baja = Math.sin(Math.PI * e) * (lejos * Math.log(Math.max(tr.k0, tr.k1)) + 0.3 * lejos);
    k = clamp(kGeo * Math.exp(-baja), K_MIN * 0.85, K_MAX);
    marcarMovimiento();
    if (u >= 1) { transicion = null; k = tr.k1; }
  }

  function zoomPor(f) {
    detenerGiro();
    k = clamp(k * f, K_MIN, K_MAX);
    marcarMovimiento();
    pedirDibujo();
  }

  /* Puntero: arrastre, pellizco, toque y hover ----------------------------- */
  var punteros = new Map(), gesto = null;

  canvas.addEventListener('pointerdown', function (e) {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* puntero ya liberado */ }
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    detenerGiro();
    limpiarRegion();
    if (punteros.size === 1) {
      gesto = { tipo: 'arrastre', x0: e.clientX, y0: e.clientY, t0: performance.now(), movido: 0 };
    } else if (punteros.size === 2) {
      var ps = Array.from(punteros.values());
      gesto = { tipo: 'pellizco', d0: Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y), k0: k, movido: 99 };
    }
    canvas.classList.add('is-arrastrando');
  });

  canvas.addEventListener('pointermove', function (e) {
    if (!punteros.has(e.pointerId)) {
      if (e.pointerType === 'mouse') revisarHover(e);
      return;
    }
    var prev = punteros.get(e.pointerId);
    var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!gesto) return;
    if (gesto.tipo === 'arrastre' && punteros.size === 1) {
      gesto.movido += Math.abs(dx) + Math.abs(dy);
      var grados = 180 / (Math.PI * R * k);
      rot[0] += dx * grados;
      rot[1] = clamp(rot[1] - dy * grados, -85, 85);
    } else if (gesto.tipo === 'pellizco' && punteros.size >= 2) {
      var ps = Array.from(punteros.values());
      var d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      if (gesto.d0 > 0) k = clamp(gesto.k0 * d / gesto.d0, K_MIN, K_MAX);
    }
    ocultarTip();
    marcarMovimiento();
    pedirDibujo();
  });

  function soltar(e) {
    if (!punteros.has(e.pointerId)) return;
    punteros.delete(e.pointerId);
    if (gesto && gesto.tipo === 'arrastre' && e.type === 'pointerup' && gesto.movido < 8 && performance.now() - gesto.t0 < 600) {
      var r = canvas.getBoundingClientRect();
      var v = buscarPunto(e.clientX - r.left, e.clientY - r.top, e.pointerType === 'mouse' ? 6 : 12);
      if (v) abrirFicha(v.c, null, false);
    }
    if (punteros.size === 0) { gesto = null; canvas.classList.remove('is-arrastrando'); }
    else if (punteros.size === 1) {
      var p = Array.from(punteros.values())[0];
      gesto = { tipo: 'arrastre', x0: p.x, y0: p.y, t0: 0, movido: 99 };
    }
  }
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', soltar);
  canvas.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') ocultarTip(); });

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    limpiarRegion();
    zoomPor(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0018)));
  }, { passive: false });

  canvas.addEventListener('keydown', function (e) {
    var paso = 12 / k, usado = true;
    if (e.key === 'ArrowLeft') rot[0] += paso;
    else if (e.key === 'ArrowRight') rot[0] -= paso;
    else if (e.key === 'ArrowUp') rot[1] = clamp(rot[1] - paso, -85, 85);
    else if (e.key === 'ArrowDown') rot[1] = clamp(rot[1] + paso, -85, 85);
    else if (e.key === '+' || e.key === '=') k = clamp(k * 1.3, K_MIN, K_MAX);
    else if (e.key === '-' || e.key === '_') k = clamp(k / 1.3, K_MIN, K_MAX);
    else usado = false;
    if (usado) { e.preventDefault(); detenerGiro(); limpiarRegion(); marcarMovimiento(); pedirDibujo(); }
  });

  $('ufc-zoom-mas').addEventListener('click', function () { zoomPor(2); });
  $('ufc-zoom-menos').addEventListener('click', function () { zoomPor(1 / 2); });

  function buscarPunto(x, y, holgura) {
    var mejor = null, md = Infinity;
    for (var i = visibles.length - 1; i >= 0; i--) {
      var v = visibles[i];
      var d = Math.hypot(v.x - x, v.y - y);
      if (d <= v.r + holgura && d < md) { md = d; mejor = v; }
    }
    return mejor;
  }
  function revisarHover(e) {
    var r = canvas.getBoundingClientRect();
    var v = buscarPunto(e.clientX - r.left, e.clientY - r.top, 4);
    var c = v ? v.c : null;
    canvas.classList.toggle('is-sobre-punto', !!c);
    if (c !== hover) { hover = c; pedirDibujo(); }
    if (!c) ocultarTip(); else moverTip();
  }
  function moverTip() {
    var v = null;
    for (var i = 0; i < visibles.length; i++) if (visibles[i].c === hover) { v = visibles[i]; break; }
    if (!v) { ocultarTip(); return; }
    tip.innerHTML = esc(hover.ciudad) + '<span>' + hover.n + '</span>';
    tip.style.left = v.x + 'px';
    tip.style.top = (v.y - v.r) + 'px';
    tip.hidden = false;
  }
  function ocultarTip() {
    tip.hidden = true;
    if (hover) { hover = null; canvas.classList.remove('is-sobre-punto'); pedirDibujo(); }
  }

  /* Regiones --------------------------------------------------------------- */
  var regionActiva = -1, pildoras = $('ufc-pildoras');
  REGIONES.forEach(function (rg, i) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ufc-pildora';
    b.textContent = rg.nombre;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', function () { elegirRegion(i); });
    pildoras.appendChild(b);
  });
  function elegirRegion(i) {
    regionActiva = (i + REGIONES.length) % REGIONES.length;
    var bs = pildoras.children;
    for (var j = 0; j < bs.length; j++) bs[j].setAttribute('aria-pressed', j === regionActiva ? 'true' : 'false');
    var b = bs[regionActiva];
    if (b && pildoras.scrollWidth > pildoras.clientWidth) {
      pildoras.scrollTo({ left: b.offsetLeft - (pildoras.clientWidth - b.offsetWidth) / 2, behavior: reducido ? 'auto' : 'smooth' });
    }
    var rg = REGIONES[regionActiva];
    irA(rg.lon, rg.lat, 1);
  }
  function limpiarRegion() {
    if (regionActiva < 0) return;
    regionActiva = -1;
    Array.prototype.forEach.call(pildoras.children, function (b) { b.setAttribute('aria-pressed', 'false'); });
  }
  $('ufc-reg-ant').addEventListener('click', function () { elegirRegion(regionActiva < 0 ? REGIONES.length - 1 : regionActiva - 1); });
  $('ufc-reg-sig').addEventListener('click', function () { elegirRegion(regionActiva < 0 ? 0 : regionActiva + 1); });

  /* Ficha ------------------------------------------------------------------ */
  function abrirFicha(c, peleador, girar) {
    seleccion = c;
    destacado = peleador || null;
    var aprox = c.precision === 'pais' ? ' · <b>Ubicación aproximada</b>' : c.precision === 'region' ? ' · <b>Región</b>' : '';
    $('ufc-ficha-ciudad').textContent = c.ciudad;
    $('ufc-ficha-meta').innerHTML = esc(c.pais) + ' · ' + c.n + (c.n === 1 ? ' peleador' : ' peleadores') + aprox;
    $('ufc-ficha-lista').innerHTML = c.lista.map(function (p) {
      var perfil = p.tapology || p.ufc;   // Tapology primero; UFC.com de respaldo
      var nombre = perfil
        ? '<a class="p-nombre" href="' + esc(perfil) + '" target="_blank" rel="noopener noreferrer" title="Perfil en ' + (p.tapology ? 'Tapology' : 'UFC.com') + '">' + esc(p.nombre) + '<span class="material-symbols-outlined" aria-hidden="true">north_east</span></a>'
        : '<span class="p-nombre">' + esc(p.nombre) + '</span>';
      return '<li' + (p === destacado ? ' class="is-destacado"' : '') + '>' + nombre +
        (p.apodo ? '<span class="p-apodo">“' + esc(p.apodo) + '”</span>' : '') +
        '<span class="p-meta"><span>' + esc(p.division) + '</span><span class="p-record">' + esc(p.record) + '</span></span></li>';
    }).join('');
    var ficha = $('ufc-ficha');
    ficha.hidden = false;
    var li = ficha.querySelector('.is-destacado');
    if (li) { var ul = li.parentNode; ul.scrollTop = Math.max(0, li.offsetTop - ul.offsetTop - ul.clientHeight / 2 + li.offsetHeight / 2); }
    if (girar) irA(c.coord[0], c.coord[1], Math.max(k, 6));
    else { detenerGiro(); pedirDibujo(); }
    // que el encabezado de la ficha quede a la vista (en escritorio el globo es sticky y no se pierde)
    var r = ficha.getBoundingClientRect();
    if (r.top > window.innerHeight - 140 || r.bottom < 80) {
      ficha.scrollIntoView({ behavior: reducido ? 'auto' : 'smooth', block: 'nearest' });
    }
  }
  function cerrarFicha() {
    seleccion = null; destacado = null;
    $('ufc-ficha').hidden = true;
    pedirDibujo();
  }
  $('ufc-ficha-cerrar').addEventListener('click', cerrarFicha);

  /* Filtros ---------------------------------------------------------------- */
  function filtros() { return { div: selDiv.value, pais: selPais.value, q: norm(inBuscar.value.trim()) }; }
  function pasa(p, f, conBusqueda) {
    if (f.div && p.division !== f.div) return false;
    if (f.pais && p.pais !== f.pais) return false;
    if (conBusqueda && f.q && p._busca.indexOf(f.q) === -1) return false;
    return true;
  }
  function aplicar() {
    var f = filtros(), total = 0, nCiudades = 0, paises = {};
    ciudades.forEach(function (c) {
      c.lista = c.peleadores.filter(function (p) { return pasa(p, f, true); });
      c.n = c.lista.length;
      if (c.n) { nCiudades++; total += c.n; paises[c.pais] = 1; }
    });
    document.querySelector('[data-stat="peleadores"]').textContent = fmt(total);
    document.querySelector('[data-stat="ciudades"]').textContent = fmt(nCiudades);
    document.querySelector('[data-stat="paises"]').textContent = fmt(Object.keys(paises).length);
    $('ufc-vacio').hidden = total > 0;
    btnLimpiar.disabled = !(f.div || f.pais || f.q);
    if (seleccion) {
      if (seleccion.n) abrirFicha(seleccion, destacado && seleccion.lista.indexOf(destacado) >= 0 ? destacado : null, false);
      else cerrarFicha();
    }
    pedirDibujo();
  }
  function encuadrar() {
    var pts = ciudades.filter(function (c) { return c.n; }).map(function (c) { return c.coord; });
    if (!pts.length) return;
    var mp = { type: 'MultiPoint', coordinates: pts };
    var cen = d3.geoCentroid(mp);
    var lejos = 0;
    pts.forEach(function (p) { lejos = Math.max(lejos, d3.geoDistance(p, cen)); });
    irA(cen[0], cen[1], clamp(0.75 / Math.max(lejos, 0.01), 1, 30));
  }

  selDiv.addEventListener('change', aplicar);
  selPais.addEventListener('change', function () { limpiarRegion(); aplicar(); if (selPais.value) encuadrar(); });
  btnLimpiar.addEventListener('click', function () {
    inBuscar.value = ''; selDiv.value = ''; selPais.value = '';
    cerrarLista(); cerrarFicha(); aplicar();
    irA(-rot[0], 20, 1);
  });

  /* Búsqueda --------------------------------------------------------------- */
  var activo = -1, resultados = [];
  function cerrarLista() { lista.hidden = true; inBuscar.setAttribute('aria-expanded', 'false'); activo = -1; }
  function pintarLista() {
    var f = filtros();
    if (!f.q) { cerrarLista(); return; }
    resultados = peleadores.filter(function (p) { return pasa(p, f, true); })
      .sort(function (a, b) { return (a._nom.indexOf(f.q) === 0 ? 0 : 1) - (b._nom.indexOf(f.q) === 0 ? 0 : 1) || a.nombre.localeCompare(b.nombre, 'es'); })
      .slice(0, 12);
    lista.innerHTML = resultados.length ? resultados.map(function (p, i) {
      return '<li><button type="button" role="option" id="ufc-r' + i + '" data-i="' + i + '" aria-selected="false"><span class="r-nombre">' + esc(p.nombre) +
        '</span><span class="r-meta">' + esc(p.ciudad) + ' · ' + esc(p.division.replace('Peso ', '')) + '</span></button></li>';
    }).join('') : '<li class="r-vacio">Sin resultados</li>';
    lista.hidden = false;
    inBuscar.setAttribute('aria-expanded', 'true');
    activo = -1;
  }
  function marcar(i) {
    var bs = lista.querySelectorAll('button');
    bs.forEach(function (b, j) { b.setAttribute('aria-selected', j === i ? 'true' : 'false'); });
    if (bs[i]) { bs[i].scrollIntoView({ block: 'nearest' }); inBuscar.setAttribute('aria-activedescendant', bs[i].id); }
    activo = i;
  }
  function elegirPeleador(p) {
    cerrarLista();
    var c = porCiudad[p._ciudad];
    if (c) { limpiarRegion(); abrirFicha(c, p, true); }
  }
  var tBusca;
  inBuscar.addEventListener('input', function () {
    clearTimeout(tBusca);
    tBusca = setTimeout(function () { aplicar(); pintarLista(); }, 120);
  });
  inBuscar.addEventListener('focus', function () { if (inBuscar.value.trim()) pintarLista(); });
  inBuscar.addEventListener('keydown', function (e) {
    var n = resultados.length;
    if (lista.hidden || !n) { if (e.key === 'Escape') { inBuscar.value = ''; aplicar(); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); marcar((activo + 1) % n); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); marcar((activo - 1 + n) % n); }
    else if (e.key === 'Enter') { e.preventDefault(); elegirPeleador(resultados[activo < 0 ? 0 : activo]); }
    else if (e.key === 'Escape') cerrarLista();
  });
  lista.addEventListener('mousedown', function (e) { e.preventDefault(); });
  lista.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-i]');
    if (b) elegirPeleador(resultados[+b.dataset.i]);
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('#ufc-resultados') && e.target !== inBuscar) cerrarLista();
  });

  $('ufc-azar').addEventListener('click', function () {
    var f = filtros();
    var pool = peleadores.filter(function (p) { return pasa(p, f, true); });
    if (!pool.length) pool = peleadores;
    var p = pool[Math.floor(Math.random() * pool.length)];
    if (p) elegirPeleador(p);
  });

  /* Carga ------------------------------------------------------------------ */
  function json(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }); }

  new ResizeObserver(medir).observe(caja);
  medir();

  Promise.all([json(raiz.getAttribute('data-datos')), json(ATLAS + 'land-110m.json')]).then(function (res) {
    var data = res[0], topo = res[1];
    tierraBaja = topojson.feature(topo, topo.objects.land);
    var meta = data.meta || {};
    document.querySelector('[data-meta="corte"]').textContent = meta.corte_texto || meta.corte || '—';
    document.querySelector('[data-meta="revision"]').textContent = meta.revision_texto || '—';

    peleadores = data.peleadores;
    var cuentaDiv = {}, cuentaPais = {};
    peleadores.forEach(function (p) {
      var key = p.lat.toFixed(4) + ',' + p.lng.toFixed(4);
      p._ciudad = key;
      p._nom = norm(p.nombre);
      p._busca = norm(p.nombre + ' ' + (p.apodo || ''));
      if (!porCiudad[key]) {
        porCiudad[key] = { ciudad: p.ciudad, pais: p.pais, precision: p.precision, coord: [p.lng, p.lat], peleadores: [], lista: [], n: 0 };
        ciudades.push(porCiudad[key]);
      }
      porCiudad[key].peleadores.push(p);
      cuentaDiv[p.division] = (cuentaDiv[p.division] || 0) + 1;
      cuentaPais[p.pais] = (cuentaPais[p.pais] || 0) + 1;
    });
    ciudades.forEach(function (c) {
      c.peleadores.sort(function (a, b) { return ORDEN_DIV.indexOf(a.division) - ORDEN_DIV.indexOf(b.division) || a.nombre.localeCompare(b.nombre, 'es'); });
    });
    ORDEN_DIV.filter(function (d) { return cuentaDiv[d]; }).forEach(function (d) {
      selDiv.add(new Option(d + ' (' + cuentaDiv[d] + ')', d));
    });
    Object.keys(cuentaPais).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (pais) {
      selPais.add(new Option(pais + ' (' + cuentaPais[pais] + ')', pais));
    });

    $('ufc-estado').hidden = true;
    aplicar();

    // Costas más finas para cuando el globo está quieto
    json(ATLAS + 'land-50m.json').then(function (t) {
      tierraAlta = topojson.feature(t, t.objects.land);
      pedirDibujo();
    }).catch(function () { /* con 110m basta */ });
  }).catch(function (err) {
    console.warn('Mapa UFC: no se pudieron cargar los datos', err);
    $('ufc-estado').textContent = 'No se pudieron cargar los datos';
  });
})();
