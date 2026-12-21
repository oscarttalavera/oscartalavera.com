---
layout: custom
title: Laboratorio
description: Proyectos menores, herramientas personales y experimentos de Oscar Talavera.
permalink: /laboratorio
---

{% assign proyectos = site.data.laboratorio %}

<!-- Hero -->
<section class="pt-36 md:pt-40 pb-20 md:pb-32 px-6 lg:px-24" id="laboratorio-hero">
  <div class="flex flex-col md:flex-row justify-between md:items-end mb-12 md:mb-16 gap-6">
    <div>
      <span class="text-[10px] uppercase tracking-[0.5em] text-white/40 block mb-4 italic">Archivo personal</span>
      <h1 class="text-5xl md:text-7xl font-black uppercase tracking-tighter">Laboratorio</h1>
    </div>
    <p class="text-zinc-500 text-sm max-w-xs uppercase tracking-widest leading-loose">
      Proyectos menores, herramientas personales y experimentos. Algunos terminados, otros apenas una idea.
    </p>
  </div>

  <!-- Filtros por estado (solo aparecen si hay más de un estado) -->
  <div class="hidden flex-wrap gap-2 mb-12" id="lab-filters" role="group" aria-label="Filtrar proyectos por estado">
    <button type="button" class="lab-filter-btn active" data-filter="all" aria-pressed="true">Todos <span class="count">{{ proyectos.size }}</span></button>
  </div>

  <!-- Grid de proyectos -->
  <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-0" id="lab-grid">
    {% for p in proyectos %}
    {% assign estado = p.estado | default: 'idea' %}
    <article class="lab-card group border border-white/10 -mt-px -ml-px p-8 md:p-10 relative flex flex-col min-h-[320px] transition-colors duration-500{% if p.url %} hover:bg-white hover:text-black{% endif %}" data-estado="{{ estado }}">
      <div class="flex justify-between items-start gap-4 mb-10">
        <span class="material-symbols-outlined text-4xl text-white/70{% if p.url %} group-hover:text-black{% endif %} transition-colors" aria-hidden="true">{{ p.icono | default: 'science' }}</span>
        <span class="lab-estado lab-estado--{{ estado | slugify }}">{{ estado }}</span>
      </div>

      {% if p.tipo %}
      <span class="text-[10px] font-bold uppercase tracking-widest text-zinc-500{% if p.url %} group-hover:text-zinc-600{% endif %} transition-colors mb-3">{{ p.tipo }}</span>
      {% endif %}
      <h2 class="text-2xl font-bold mb-4{% if p.url %} group-hover:underline decoration-1 underline-offset-8{% endif %}">{{ p.titulo }}</h2>
      <p class="text-zinc-400{% if p.url %} group-hover:text-zinc-600{% endif %} transition-colors font-light leading-relaxed text-sm flex-1">{{ p.descripcion }}</p>

      <div class="mt-8 text-[10px] uppercase tracking-widest font-bold flex items-center gap-2">
        {% if p.url %}
        <span>{% if p.externo %}Abrir{% else %}Explorar{% endif %}</span>
        <span class="material-symbols-outlined text-base" aria-hidden="true">north_east</span>
        {% else %}
        <span class="text-white/30">Próximamente</span>
        {% endif %}
      </div>

      {% if p.url %}
      <a href="{{ p.url }}" class="absolute inset-0 z-10"{% if p.externo %} target="_blank" rel="noopener noreferrer"{% endif %}><span class="sr-only">Abrir: {{ p.titulo }}</span></a>
      {% endif %}
    </article>
    {% endfor %}
  </div>

  {% if proyectos.size == 0 or proyectos == nil %}
  <div class="border border-white/10 p-16 text-center">
    <p class="text-zinc-500 uppercase tracking-widest text-sm">Próximamente</p>
  </div>
  {% endif %}
</section>

<style>
.lab-filter-btn {
  padding: 0.5rem 1.25rem;
  border: 1px solid rgba(255,255,255,0.15);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: #a1a1aa;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}
.lab-filter-btn .count { opacity: 0.5; margin-left: 0.35rem; }
.lab-filter-btn:hover { border-color: #fff; color: #fff; }
.lab-filter-btn.active { background: #fff; color: #000; border-color: #fff; }

.lab-estado {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  padding: 0.25rem 0.5rem;
  border: 1px solid rgba(255,255,255,0.15);
  color: #a1a1aa;
  white-space: nowrap;
}
.lab-estado--listo { background: #fff; color: #000; border-color: #fff; }
.lab-estado--en-desarrollo { color: #fff; border-color: #fff; }
.lab-estado--pausado { color: #52525b; border-style: dashed; }
.lab-card:hover .lab-estado { border-color: rgba(0,0,0,0.2); }
.lab-card:hover .lab-estado--listo { background: #000; color: #fff; }
.lab-card[hidden] { display: none; }
</style>

<script>
document.addEventListener('DOMContentLoaded', function () {
  var bar = document.getElementById('lab-filters');
  var cards = Array.prototype.slice.call(document.querySelectorAll('.lab-card'));
  if (!bar || cards.length === 0) return;

  /* Estados en el orden en que aparecen; sin filtros si todos comparten estado */
  var order = [], counts = {};
  cards.forEach(function (card) {
    var e = card.dataset.estado;
    if (!counts[e]) { counts[e] = 0; order.push(e); }
    counts[e]++;
  });
  if (order.length < 2) return;

  order.forEach(function (e) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'lab-filter-btn';
    b.dataset.filter = e;
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = e.charAt(0).toUpperCase() + e.slice(1) + ' <span class="count">' + counts[e] + '</span>';
    bar.appendChild(b);
  });
  bar.classList.remove('hidden'); bar.classList.add('flex');

  bar.addEventListener('click', function (ev) {
    var btn = ev.target.closest('.lab-filter-btn');
    if (!btn) return;
    var value = btn.dataset.filter;
    bar.querySelectorAll('.lab-filter-btn').forEach(function (b) {
      var on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    cards.forEach(function (card) {
      card.hidden = !(value === 'all' || card.dataset.estado === value);
    });
  });
});
</script>
