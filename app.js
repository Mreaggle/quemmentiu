'use strict';
/*
 * Em Contexto — feed de checagens do debate.
 * Interface inspirada em X (timeline, abas, ações, coluna lateral web) e Instagram (chips, barra inferior).
 * Todo texto remoto entra via DOM seguro (nunca innerHTML).
 */

// ---------------------------------------------------------------------------
// Configuração e estado
// ---------------------------------------------------------------------------
const main = document.querySelector('#main');
const sidebar = document.querySelector('#sidebar');
const statsRail = document.querySelector('#stats-rail');
const EVENT = 'debate-globo-2026-10-23';
const ARCHIVE = 'debate-band-2026-10-18';
const EVENTS = {
  [EVENT]: { tab: 'Globo · 23/10', title: 'Debate da Globo, 23 de outubro', short: 'Globo · 23/10' },
  [ARCHIVE]: { tab: 'Band · 18/10', title: 'Debate da Band, 18 de outubro (arquivo)', short: 'Band · 18/10' },
};
const EMPTY_FILTERS = () => ({ search: '', candidate: '', topic: '', source: '', verdict: '' });
const explicitEvent = new URLSearchParams(location.search).get('event') === ARCHIVE;
let savedMobileStats = false;
try { savedMobileStats = localStorage.getItem('em-contexto-mobile-stats') === 'open'; } catch {}
const state = {
  checks: [], sources: [], trends: [], trendsUpdatedAt: null, trendsExpanded: false, trendsStatus: null,
  snapshotFallback: null, activeCheck: null,
  searchFiltersOpen: false,
  event: null, updatedAt: null, collection: null, pending: null,
  filters: EMPTY_FILTERS(), limit: 1000, scroll: 0,
  eventId: explicitEvent ? ARCHIVE : EVENT,
  // Quando o debate da Globo ainda não tem checagens, mostramos o anterior automaticamente.
  fallback: false, liveCount: 0, liveAvailability: null,
  mobileStatsOpen: savedMobileStats,
  loaded: false, error: '', activeId: null, generation: 0,
};

// Grupos de classificação: usados para ícone, cor semântica e filtro. O rótulo exibido no post é sempre o original do veículo.
const VERDICT_GROUPS = {
  true: { name: 'Verdadeiro', icon: 'check' },
  false: { name: 'Falso', icon: 'x' },
  misleading: { name: 'Impreciso', icon: 'alert' },
  context: { name: 'Impreciso', icon: 'alert' },
  unsubstantiated: { name: 'Sem provas', icon: 'question' },
  other: { name: 'Outro', icon: 'question' },
};
const VERDICT_FILTERS = [
  ['true', 'Verdadeiro'],
  ['false', 'Falso'],
  ['imprecise', 'Impreciso'],
  ['unsubstantiated', 'Sem provas'],
];
const verdictFilterKey = kind => (kind === 'misleading' || kind === 'context') ? 'imprecise' : kind;
function verdictFilterOptions() { return state.checks.some(check => verdictKind(check) === 'other') ? [...VERDICT_FILTERS, ['other', 'Outro']] : VERDICT_FILTERS; }

const ICONS = {
  check: 'm5 12 4.5 4.5L19 7',
  x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  alert: 'M12 6.5v7M12 17.5v.01',
  question: 'M9.3 9.2a2.8 2.8 0 1 1 3.9 2.6c-.7.3-1.2 1-1.2 1.8v.6M12 17.5v.01',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  share: 'M12 15V4M7.5 8.5 12 4l4.5 4.5M5 13v7h14v-7',
  home: 'M4 10.5 12 4l8 6.5V20h-5.5v-6h-5v6H4z',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM16 16l4 4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z',
  sun: 'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8v.01',
  back: 'M19 12H5M11 6l-6 6 6 6',
  up: 'M12 19V5M6 11l6-6 6 6',
  chevronDown: 'm6 9 6 6 6-6',
  chevronUp: 'm18 15-6-6-6 6',
  close: 'M6 6l12 12M18 6 6 18',
  trend: 'm3 17 6-6 4 4 8-8M14 7h7v7',
};

const fmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const fmtDay = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
const SNAPSHOT_TIME = Date.parse('2026-10-24T03:15:05.000Z');

// ---------------------------------------------------------------------------
// Utilitários de DOM
// ---------------------------------------------------------------------------
function el(tag, attrs = {}, ...children) {
  const node = ['svg', 'circle', 'path'].includes(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.setAttribute('class', value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) if (child != null && child !== false) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  return node;
}
function icon(name, size = 20, stroke = 1.9) {
  return el('svg', { class: 'icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
    el('path', { d: ICONS[name] || ICONS.question, stroke: 'currentColor', 'stroke-width': stroke, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}
function replace(node, ...children) { node.replaceChildren(...children.flat().filter(child => child != null && child !== false)); }
function safeUrl(value) { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; } }
function external(content, url, attrs = {}) { const href = safeUrl(url); return href ? el('a', { ...attrs, href, target: '_blank', rel: 'noopener noreferrer' }, content) : el('span', attrs, content); }
function normalized(value) { return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
function announce(text) { document.querySelector('#announcement').textContent = text; }
function toast(text) { const node = document.querySelector('#toast'); node.textContent = text; node.hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => node.hidden = true, 3500); }
function focusHeading() { requestAnimationFrame(() => { const title = main.querySelector('h1'); if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); } }); }

// ---------------------------------------------------------------------------
// Datas
// ---------------------------------------------------------------------------
const isDateOnly = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
function date(value) {
  if (isDateOnly(value)) { const [y, m, d] = value.split('-'); return `${d}/${m}/${y} (horário não informado)`; }
  const d = new Date(value);
  return value && !Number.isNaN(d.getTime()) ? fmt.format(d) : 'Horário não informado';
}
/** Tempo curto estilo X: "agora", "8 min", "2 h", "19/10". */
function shortTime(value) {
  if (isDateOnly(value)) { const [, m, d] = value.split('-'); return `${d}/${m}`; }
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) return '';
  const diff = (SNAPSHOT_TIME - d.getTime()) / 1000;
  if (diff < 0) return fmtDay.format(d);
  if (diff < 60) return 'agora';
  if (diff < 3600) return Math.floor(diff / 60) + ' min';
  if (diff < 86400) return Math.floor(diff / 3600) + ' h';
  return fmtDay.format(d);
}
function timeNode(value, short = false) {
  const valid = value && !isDateOnly(value) && !Number.isNaN(new Date(value).getTime());
  return el('time', { datetime: valid ? value : null, title: date(value) }, short ? shortTime(value) : date(value));
}
function publicationLabel(check) { return check.dateScope === 'article' ? 'Matéria publicada: ' : 'Publicado na fonte: '; }

// ---------------------------------------------------------------------------
// Componentes visuais
// ---------------------------------------------------------------------------
// Fotos oficiais dos candidatos (servidas localmente em /avatars)
const CANDIDATE_PHOTOS = {
  'flavio bolsonaro': 'avatars/flavio-bolsonaro.jpg',
  'lula': 'avatars/lula.jpg',
  'luiz inacio lula da silva': 'avatars/lula.jpg',
};
function candidatePhoto(name) { return CANDIDATE_PHOTOS[normalized(name)] || null; }
function initials(name) {
  const words = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words.length === 1 ? words[0][0] : words[0][0] + words[words.length - 1][0]).toUpperCase();
}
function avatar(name, size = '') {
  const src = candidatePhoto(name);
  if (src) return el('span', { class: 'avatar has-photo ' + size, 'aria-hidden': 'true' }, el('img', { src, alt: '', loading: 'lazy', decoding: 'async' }));
  return el('span', { class: 'avatar ' + size, 'aria-hidden': 'true' }, initials(name));
}
function verdictKind(check) { const kind = check?.verdict?.kind; return VERDICT_GROUPS[kind] ? kind : 'other'; }
/** Selo de classificação: ícone + rótulo original do veículo (verde para FATO/Verdadeiro, vermelho para FAKE/Falso). */
function badge(check, large = false) {
  const kind = verdictKind(check);
  return el('span', { class: 'verdict ' + kind + (large ? ' large' : ''), title: VERDICT_GROUPS[kind].name },
    el('span', { class: 'verdict-icon' }, icon(VERDICT_GROUPS[kind].icon, large ? 18 : 14, 2.6)),
    check?.verdict?.label || 'Consulte a fonte');
}
function sourceShort(source) { return String(source?.name || 'Fonte').split('·')[0].trim(); }
function pageUrl(params = {}) {
  const url = new URL('./', document.baseURI);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  return url.pathname + url.search;
}
function checkUrl(id) {
  return pageUrl({ event: state.eventId === ARCHIVE && !state.fallback ? ARCHIVE : '', check: id });
}
function feedUrl(eventId = state.eventId) {
  return pageUrl({ event: eventId === ARCHIVE && !state.fallback ? ARCHIVE : '' });
}
function emptyBlock(title, text, action) { return el('section', { class: 'empty' }, el('h2', {}, title), text ? el('p', {}, text) : null, action); }

async function share(url, title) {
  const full = new URL(url, location.origin).href;
  try { if (navigator.share) { await navigator.share({ title, url: full }); return; } } catch (error) { if (error.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(full); toast('Link copiado.'); }
  catch { toast(full); }
}

// ---------------------------------------------------------------------------
// Sessão: preserva filtros e posição de leitura ao voltar do detalhe
// ---------------------------------------------------------------------------
function snapshot() {
  if (!state.activeId) state.scroll = window.scrollY;
  try { sessionStorage.setItem('em-contexto-feed', JSON.stringify({ filters: state.filters, limit: state.limit, scroll: state.scroll, eventId: state.eventId, fallback: state.fallback })); } catch {}
}
function restore() {
  try {
    const saved = JSON.parse(sessionStorage.getItem('em-contexto-feed') || 'null');
    if (!saved) return;
    if (!explicitEvent && saved.fallback && saved.eventId === ARCHIVE) { state.eventId = ARCHIVE; state.fallback = true; }
    if (saved.eventId !== state.eventId) return;
    for (const key of Object.keys(EMPTY_FILTERS())) state.filters[key] = typeof saved.filters?.[key] === 'string' ? saved.filters[key].slice(0, 500) : '';
    state.limit = 1000;
    state.scroll = Number.isFinite(saved.scroll) ? saved.scroll : 0;
  } catch {}
}

// ---------------------------------------------------------------------------
// Abas, chips, filtros e coluna lateral de estatísticas (desktop)
// ---------------------------------------------------------------------------
function renderTabs() {
  const tabs = document.querySelector('#tabs');
  tabs.hidden = !!state.activeId;
  replace(tabs, [EVENT, ARCHIVE].map(id => {
    const active = state.eventId === id;
    return el('button', { type: 'button', class: 'tab' + (active ? ' active' : ''), 'aria-current': active ? 'page' : null, onclick: () => { if (!active || state.fallback) switchEvent(id, true); else window.scrollTo({ top: 0, behavior: 'smooth' }); } },
      el('span', {}, EVENTS[id].tab, id === EVENT && state.liveCount && state.liveAvailability?.status === 'online' ? el('i', { class: 'live-dot', 'aria-label': 'ao vivo' }) : null));
  }));
}
function activeFilterCount() { return ['candidate', 'topic', 'source', 'verdict'].filter(key => state.filters[key]).length + (state.filters.search ? 1 : 0); }
function syncAllFilters() {
  state.limit = 20; snapshot();
  renderChips(); renderResults(); renderStatsRail(); renderMobileStats(); renderSearchPanel(false); renderSearchPill();
}
function setFilter(key, value) {
  state.filters[key] = state.filters[key] === value ? '' : value;
  syncAllFilters();
}
function setCandidateVerdictFilter(candidate, verdict) {
  const sameCandidate = state.filters.candidate === candidate;
  const sameVerdict = state.filters.verdict === verdict;
  if (sameCandidate && sameVerdict) {
    state.filters.candidate = '';
    state.filters.verdict = '';
  } else {
    state.filters.candidate = candidate;
    state.filters.verdict = verdict;
  }
  if (state.activeId) {
    state.activeId = null; history.pushState({}, '', feedUrl()); routePath = location.pathname + location.search;
    renderFeed();
  } else syncAllFilters();
}
function uniqueValues(key) { return [...new Set(state.checks.map(check => check[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')); }
function sourceOptions() { return [...new Map(state.checks.map(check => [check.source?.id, sourceShort(check.source)])).entries()].filter(([id]) => id); }
function chip(label, active, onclick, extra = '') { return el('button', { type: 'button', class: 'chip ' + extra + (active ? ' active' : ''), 'aria-pressed': String(active), onclick }, label); }

/**Permite arrastar horizontalmente com o mouse no desktop e rolar com a rodinha. */
function enableDragScroll(node) {
  let down = false, startX = 0, scrollLeft = 0, dragged = false;
  node.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    down = true; dragged = false; startX = e.clientX; scrollLeft = node.scrollLeft;
  });
  window.addEventListener('pointermove', e => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 5) { dragged = true; node.classList.add('dragging'); }
    if (dragged) node.scrollLeft = scrollLeft - dx;
  });
  const stop = () => { if (!down) return; down = false; setTimeout(() => node.classList.remove('dragging'), 0); };
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  node.addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
  node.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && node.scrollWidth > node.clientWidth) {
      node.scrollLeft += e.deltaY; e.preventDefault();
    }
  }, { passive: false });
}

/** Linha de chips rápidos (candidato + classificação). */
function renderChips() {
  const node = document.querySelector('#chips');
  if (!node) return;
  const anyFilter = activeFilterCount() > 0;
  replace(node,
    chip('Todos', !anyFilter, () => { state.filters = EMPTY_FILTERS(); syncAllFilters(); }),
    uniqueValues('candidate').map(name => chip([avatar(name, 'xs'), name], state.filters.candidate === name, () => setFilter('candidate', name), 'with-avatar')),
    el('span', { class: 'chip-sep', 'aria-hidden': 'true' }),
    verdictFilterOptions().map(([key, label]) => chip([el('span', { class: 'chip-icon ' + key }, icon(VERDICT_GROUPS[key === 'imprecise' ? 'misleading' : key].icon, 12, 3)), label], state.filters.verdict === key, () => setFilter('verdict', key), 'v-' + key)),
  );
}
function renderSearchPill() {
  const count = activeFilterCount();
  const text = document.querySelector('#search-pill-text');
  text.textContent = state.filters.search ? '“' + state.filters.search + '”' : count ? count + (count === 1 ? ' filtro ativo' : ' filtros ativos') : 'Buscar checagens';
  document.querySelector('#search-toggle').classList.toggle('has-filter', count > 0);
}

/** Calcula contagens de classificações por candidato. */
function candidateBreakdown(name) {
  const items = state.checks.filter(c => c.candidate === name);
  const total = items.length || 1;
  const counts = { true: 0, false: 0, imprecise: 0, unsubstantiated: 0, other: 0 };
  for (const item of items) {
    const k = verdictFilterKey(verdictKind(item));
    counts[k] = (counts[k] || 0) + 1;
  }
  return { items, total, counts };
}
function firstName(name) { return String(name || '').trim().split(/\s+/)[0] || name; }
function toggleMobileStats() {
  state.mobileStatsOpen = !state.mobileStatsOpen;
  try { localStorage.setItem('em-contexto-mobile-stats', state.mobileStatsOpen ? 'open' : 'closed'); } catch {}
  renderMobileStats();
}

/** Seção "Por candidato" no topo do feed mobile/tablet: começa recolhida em 1 linha e expande em 2 colunas lado a lado. */
function renderMobileStats() {
  const node = document.querySelector('#mobile-stats');
  if (!node) return;
  if (!state.loaded || !state.checks.length) { node.hidden = true; return; }
  node.hidden = false;
  const candidates = uniqueValues('candidate');
  const open = state.mobileStatsOpen;

  // Resumo compacto de 1 linha (sempre visível no cabeçalho do bloco)
  const summaryPills = candidates.map(name => {
    const { counts } = candidateBreakdown(name);
    return el('span', { class: 'mstat-mini' },
      avatar(name, 'xs'),
      el('strong', { class: 'mstat-mini-name' }, firstName(name)),
      el('span', { class: 'mstat-badge v-true', title: 'Fatos' }, String(counts.true)),
      el('span', { class: 'mstat-badge v-false', title: 'Fakes' }, String(counts.false)));
  });

  const headerBtn = el('button', {
    type: 'button',
    class: 'mstat-toggle',
    'aria-expanded': String(open),
    'aria-controls': 'mstat-body',
    onclick: toggleMobileStats,
  },
  open
    ? el('span', { class: 'mstat-title' }, 'Por candidato · ', el('span', { class: 'muted' }, EVENTS[state.eventId].short))
    : el('span', { class: 'mstat-summary' }, summaryPills),
  el('span', { class: 'mstat-action' },
    el('span', {}, open ? 'Esconder' : 'Detalhes'),
    icon(open ? 'chevronUp' : 'chevronDown', 16, 2.2)));

  if (!open) {
    replace(node, headerBtn);
    return;
  }

  // Corpo expandido: 2 colunas lado a lado (Flávio Bolsonaro | Lula)
  const cols = candidates.map(name => {
    const { items, total, counts } = candidateBreakdown(name);
    const candidateActive = state.filters.candidate === name && !state.filters.verdict;
    const rowBtn = (vKey, label, count, cls) => {
      const active = state.filters.candidate === name && state.filters.verdict === vKey;
      return el('button', {
        type: 'button',
        class: 'stat-pill ' + cls + (active ? ' active' : ''),
        'aria-pressed': String(active),
        onclick: () => setCandidateVerdictFilter(name, vKey),
      },
      el('span', { class: 'stat-pill-top' },
        el('span', { class: 'stat-dot ' + cls }),
        el('span', { class: 'stat-label' }, label)),
      el('strong', { class: 'stat-num' }, String(count)));
    };
    return el('div', { class: 'mstat-col' + (state.filters.candidate === name ? ' is-selected' : '') },
      el('button', {
        type: 'button',
        class: 'candidate-stat-head',
        'aria-pressed': String(candidateActive),
        onclick: () => { state.filters.verdict = ''; setFilter('candidate', name); },
      },
      avatar(name, 'sm'),
      el('div', { class: 'candidate-stat-meta' },
        el('strong', {}, firstName(name)),
        el('span', { class: 'muted small' }, `${items.length} checagens`))),
      el('div', { class: 'stat-bar', 'aria-hidden': 'true' },
        counts.true ? el('span', { class: 'stat-bar-seg v-true', style: `flex:${counts.true / total}` }) : null,
        counts.false ? el('span', { class: 'stat-bar-seg v-false', style: `flex:${counts.false / total}` }) : null,
        counts.imprecise ? el('span', { class: 'stat-bar-seg v-imprecise', style: `flex:${counts.imprecise / total}` }) : null,
        counts.unsubstantiated ? el('span', { class: 'stat-bar-seg v-unsubstantiated', style: `flex:${counts.unsubstantiated / total}` }) : null,
        counts.other ? el('span', { class: 'stat-bar-seg v-other', style: `flex:${counts.other / total}` }) : null),
      el('div', { class: 'mstat-rows' },
        rowBtn('true', 'Fatos', counts.true, 'v-true'),
        rowBtn('false', 'Fakes', counts.false, 'v-false'),
        rowBtn('imprecise', 'Imprecisos', counts.imprecise, 'v-imprecise'),
        rowBtn('unsubstantiated', 'Sem provas', counts.unsubstantiated, 'v-unsubstantiated'),
        counts.other ? rowBtn('other', 'Outro', counts.other, 'v-other') : null));
  });

  replace(node,
    headerBtn,
    el('div', { id: 'mstat-body', class: 'mstat-body' },
      el('div', { class: 'mstat-grid' }, cols),
      el('p', { class: 'mstat-hint' }, 'Toque em qualquer número para filtrar o feed.')));
}

/** Formata volume do Google Trends (ex.: 200000 -> "200 mil+", 2000000 -> "2 mi+"). */
function formatTrendVolume(vol) {
  const n = Number(vol) || 0;
  if (n >= 1000000) return `${Math.round(n / 1000000)} mi+ buscas`;
  if (n >= 1000) return `${Math.round(n / 1000)} mil+ buscas`;
  if (n > 0) return `${n}+ buscas`;
  return 'Em alta';
}

/** Card / bloco "Em alta no Google" (usado na coluna lateral web e dentro da Lupa no mobile). */
function trendsAreFresh(now = SNAPSHOT_TIME) {
  const updated = Date.parse(state.trendsUpdatedAt);
  return !state.snapshotFallback?.active && state.trendsStatus !== 'stale' && Number.isFinite(updated) && now >= updated && now - updated < 10 * 60 * 1000;
}
function renderTrendsCard() {
  if (!state.trends?.length) return null;
  const fresh = trendsAreFresh();
  const visible = state.trendsExpanded ? state.trends : state.trends.slice(0, 5);
  const rows = visible.map((item, idx) => {
    const ago = item.startedAt ? shortTime(item.startedAt) : '';
    const growth = item.growthPct ? `↑ ${item.growthPct >= 1000 ? '1.000%' : item.growthPct + '%'}` : null;
    return external(
      el('div', { class: 'trend-item' },
        el('div', { class: 'trend-meta' },
          el('span', { class: 'trend-rank' }, `${idx + 1} · ${item.tag || 'Eleições'}`),
          ago ? el('span', { class: 'muted' }, `· há ${ago.replace(/ min$/, ' min').replace(/ h$/, ' h')}`) : null,
          item.active && fresh ? el('span', { class: 'trend-active' }, '↗ Ativa') : null),
        el('strong', { class: 'trend-title' }, item.title),
        el('div', { class: 'trend-stats' },
          el('span', { class: 'trend-vol' }, formatTrendVolume(item.volume)),
          growth ? el('span', { class: 'trend-growth' }, growth) : null),
        item.related?.length ? el('p', { class: 'trend-related' }, item.related.join(' · ')) : null),
      item.url,
      { class: 'trend-link', title: 'Ver no Google Trends: ' + item.title }
    );
  });

  return el('div', { class: 'rail-card trends-card' },
    el('div', { class: 'rail-head' },
      el('h2', { class: 'rail-title trend-head-title' }, icon('trend', 18, 2.2), 'Em alta no Google'),
      el('span', { class: 'rail-sub' }, 'Brasil · 24h')),
    el('div', { class: 'trend-list' }, rows),
    state.trends.length > 5 ? el('button', {
      type: 'button',
      class: 'rail-clear',
      onclick: () => {
        state.trendsExpanded = !state.trendsExpanded;
        renderStatsRail();
        renderSearchPanel(false);
      },
    }, state.trendsExpanded ? 'Mostrar menos' : `Ver mais (${state.trends.length - 5})`) : null,
    el('p', { class: 'rail-note' }, (state.trendsUpdatedAt ? 'Atualizado: ' + date(state.trendsUpdatedAt) + '. ' : 'Data de atualização não informada. ') + (fresh ? 'Buscas no Google Brasil.' : 'Dados desatualizados; atividade não confirmada.')));
}

/** Coluna lateral (web/desktop): contagem de Fatos, Fakes e outras definições por candidato + Google Trends. */
function renderStatsRail() {
  if (!statsRail) return;
  if (!state.loaded || !state.checks.length) {
    replace(statsRail,
      el('div', { class: 'rail-card' }, el('h2', { class: 'rail-title' }, 'Resumo por candidato'), el('p', { class: 'muted small' }, state.loaded ? 'As contagens aparecerão quando houver checagens publicadas.' : 'Carregando contagens…')),
      renderTrendsCard());
    return;
  }
  const candidates = uniqueValues('candidate');
  const cards = candidates.map(name => {
    const { items, total, counts } = candidateBreakdown(name);
    const candidateActive = state.filters.candidate === name && !state.filters.verdict;
    const statBtn = (vKey, label, count, cls) => {
      const active = state.filters.candidate === name && state.filters.verdict === vKey;
      return el('button', {
        type: 'button',
        class: 'stat-pill ' + cls + (active ? ' active' : ''),
        'aria-pressed': String(active),
        title: `Filtrar ${name} · ${label}`,
        onclick: () => setCandidateVerdictFilter(name, vKey),
      },
      el('span', { class: 'stat-pill-top' },
        el('span', { class: 'stat-dot ' + cls }),
        el('span', { class: 'stat-label' }, label)),
      el('strong', { class: 'stat-num' }, String(count)));
    };
    return el('section', { class: 'candidate-stat-card' + (state.filters.candidate === name ? ' is-selected' : '') },
      el('button', {
        type: 'button',
        class: 'candidate-stat-head',
        'aria-pressed': String(candidateActive),
        title: candidateActive ? 'Mostrar todos os candidatos' : 'Filtrar checagens de ' + name,
        onclick: () => { state.filters.verdict = ''; setFilter('candidate', name); },
      },
      avatar(name, 'md'),
      el('div', { class: 'candidate-stat-meta' },
        el('strong', {}, name),
        el('span', { class: 'muted small' }, `${items.length} ${items.length === 1 ? 'checagem' : 'checagens'}`))),
      // Barra proporcional
      el('div', { class: 'stat-bar', 'aria-hidden': 'true' },
        counts.true ? el('span', { class: 'stat-bar-seg v-true', style: `flex:${counts.true / total}` }) : null,
        counts.false ? el('span', { class: 'stat-bar-seg v-false', style: `flex:${counts.false / total}` }) : null,
        counts.imprecise ? el('span', { class: 'stat-bar-seg v-imprecise', style: `flex:${counts.imprecise / total}` }) : null,
        counts.unsubstantiated ? el('span', { class: 'stat-bar-seg v-unsubstantiated', style: `flex:${counts.unsubstantiated / total}` }) : null,
        counts.other ? el('span', { class: 'stat-bar-seg v-other', style: `flex:${counts.other / total}` }) : null),
      // Grade de contagens clicáveis
      el('div', { class: 'stat-grid' },
        statBtn('true', 'Fatos', counts.true, 'v-true'),
        statBtn('false', 'Fakes', counts.false, 'v-false'),
        statBtn('imprecise', 'Imprecisos', counts.imprecise, 'v-imprecise'),
        statBtn('unsubstantiated', 'Sem provas', counts.unsubstantiated, 'v-unsubstantiated'),
        counts.other ? statBtn('other', 'Outro', counts.other, 'v-other') : null));
  });

  // Contagem por veículo
  const bySource = sourceOptions().map(([id, name]) => {
    const count = state.checks.filter(c => c.source?.id === id).length;
    const active = state.filters.source === id;
    return el('button', {
      type: 'button',
      class: 'rail-source-chip' + (active ? ' active' : ''),
      'aria-pressed': String(active),
      onclick: () => setFilter('source', id),
    }, el('span', {}, name), el('strong', {}, String(count)));
  });

  replace(statsRail,
    el('div', { class: 'rail-card' },
      el('div', { class: 'rail-head' },
        el('h2', { class: 'rail-title' }, 'Por candidato'),
        el('span', { class: 'rail-sub' }, EVENTS[state.eventId].short)),
      el('div', { class: 'candidate-stat-list' }, cards),
      activeFilterCount() > 0 ? el('button', {
        type: 'button',
        class: 'rail-clear',
        onclick: () => { state.filters = EMPTY_FILTERS(); syncAllFilters(); },
      }, 'Limpar filtros ativos') : null,
      el('div', { class: 'rail-sources' },
        el('h3', { class: 'rail-subtitle' }, 'Fontes neste debate'),
        el('div', { class: 'rail-source-list' }, bySource)),
      el('p', { class: 'rail-note' }, 'Contagem das checagens publicadas pelos veículos e iniciativas checadoras. Clique em qualquer número para filtrar o feed.')),
    renderTrendsCard());
}

function refreshSearchTrends() {
  const panel = document.querySelector('#search-panel');
  const region = document.querySelector('#search-trends');
  if (panel && !panel.hidden && region) replace(region, renderTrendsCard());
}

/** Painel de busca avançada: campo + botão recolhível de filtros + Em alta no Google (no mobile/tablet). */
function renderSearchPanel(refocus = false) {
  const panel = document.querySelector('#search-panel');
  if (panel.hidden && !refocus) return;
  const tagFilterCount = ['candidate', 'topic', 'source', 'verdict'].filter(key => state.filters[key]).length;
  const anyActive = activeFilterCount() > 0;
  const filtersOpen = state.searchFiltersOpen;

  const group = (title, key, options, extra = '') => options.length ? el('div', { class: 'filter-group' }, el('h3', {}, title), el('div', { class: 'chip-wrap' }, options.map(([value, label]) => chip(label, state.filters[key] === value, () => setFilter(key, value), extra)))) : null;
  const count = el('span', { id: 'result-count', class: 'panel-results' });
  const actionsBar = el('div', { class: 'panel-actions' },
    el('button', { class: 'text-button', type: 'button', onclick: () => { state.filters = EMPTY_FILTERS(); state.limit = 20; snapshot(); renderSearchPanel(false); renderResults(); renderChips(); renderStatsRail(); renderSearchPill(); } }, 'Limpar'),
    count,
    el('button', { class: 'button', type: 'submit' }, 'Ver resultados'));
  const updateCount = () => {
    const n = filteredChecks().length;
    count.textContent = state.loaded ? `${n} ${n === 1 ? 'checagem' : 'checagens'}` : '';
    actionsBar.hidden = !filtersOpen && !state.filters.search && !tagFilterCount;
  };
  const input = el('input', { id: 'search', name: 'search', type: 'search', placeholder: 'Declaração, candidato ou assunto', autocomplete: 'off', maxlength: 500, value: state.filters.search,
    oninput: event => { state.filters.search = event.target.value; state.limit = 20; snapshot(); renderResults(); renderChips(); renderStatsRail(); renderSearchPill(); updateCount(); } });

  const filterToggleBtn = el('button', {
    type: 'button',
    class: 'search-filter-toggle' + (tagFilterCount ? ' has-active' : ''),
    'aria-expanded': String(filtersOpen),
    onclick: () => {
      state.searchFiltersOpen = !state.searchFiltersOpen;
      renderSearchPanel(false);
    },
  },
  el('span', { class: 'sft-label' },
    tagFilterCount ? `Filtros selecionados (${tagFilterCount})` : 'Filtrar por fonte, tema ou selo'),
  el('span', { class: 'sft-action' },
    el('span', {}, filtersOpen ? 'Esconder' : 'Mostrar'),
    icon(filtersOpen ? 'chevronUp' : 'chevronDown', 16, 2.2)));

  replace(panel,
    el('form', { class: 'search-form', role: 'search', onsubmit: event => { event.preventDefault(); applySearch(); } },
      el('div', { class: 'search-field' }, icon('search', 20), el('label', { for: 'search', class: 'sr-only' }, 'Buscar'), input,
        el('button', { type: 'button', class: 'icon-button small', 'aria-label': 'Fechar busca', onclick: () => setPanel('search', false) }, icon('close', 18))),
      filterToggleBtn,
      filtersOpen ? el('div', { class: 'filter-groups' },
        group('Fonte', 'source', sourceOptions()),
        group('Tema', 'topic', uniqueValues('topic').map(v => [v, v])),
        group('Candidato', 'candidate', uniqueValues('candidate').map(v => [v, [avatar(v, 'xs'), v]]), 'with-avatar'),
        group('Classificação', 'verdict', verdictFilterOptions())) : null,
      actionsBar),
    el('div', { id: 'search-trends', class: 'search-trends' }, renderTrendsCard()));
  updateCount();
  if (refocus && window.innerWidth > 700) requestAnimationFrame(() => document.querySelector('#search')?.focus({ preventScroll: true }));
}
function applySearch() {
  if (state.activeId) { state.activeId = null; history.pushState({}, '', feedUrl()); routePath = location.pathname + location.search; renderFeed(); }
  setPanel('search', false);
  window.scrollTo({ top: 0, behavior: 'instant' });
  main.focus({ preventScroll: true });
}
function filteredChecks() {
  const query = normalized(state.filters.search);
  const f = state.filters;
  return state.checks.filter(check =>
    (!query || normalized([check.statement, check.summary, check.candidate, check.topic, check.source?.name].join(' ')).includes(query)) &&
    (!f.candidate || check.candidate === f.candidate) &&
    (!f.topic || check.topic === f.topic) &&
    (!f.source || check.source?.id === f.source) &&
    (!f.verdict || verdictFilterKey(verdictKind(check)) === f.verdict));
}

// ---------------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------------
function switchEvent(eventId, explicit = false) {
  snapshot(); resetEventProtection();
  state.eventId = eventId; state.fallback = false; state.checks = []; state.pending = null; state.loaded = false; state.error = '';
  state.filters = EMPTY_FILTERS(); state.limit = 1000; state.scroll = 0; state.activeId = null;
  history.pushState({}, '', feedUrl(eventId));
  routePath = location.pathname + location.search;
  renderFeed(); renderSearchPill();
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  loadFeed(false, !explicit);
}
function liveBanner() {
  // Mostrado enquanto o debate da Globo ainda não tem checagens e exibimos o arquivo.
  if (!state.fallback) return null;
  if (state.liveCount) {
    const online = state.liveAvailability?.status === 'online';
    return el('button', { type: 'button', class: 'pinned' + (online ? ' live' : ''), onclick: () => switchEvent(EVENT, true) },
      el('span', { class: 'pinned-icon' }, online ? el('i', { class: 'live-dot' }) : icon('info', 18)),
      el('span', { class: 'pinned-text' },
        el('strong', {}, 'Debate da Globo: ' + state.liveCount + (state.liveCount === 1 ? ' checagem' : ' checagens') + (online ? '' : ' preservadas')),
        el('span', {}, online ? 'Toque para acompanhar ao vivo' : 'Consulta indisponível. Consulte as fontes para atualizações.')),
      icon('arrow', 18));
  }
  return el('div', { class: 'pinned' },
    el('span', { class: 'pinned-icon', 'aria-hidden': 'true' }, '📺'),
    el('span', { class: 'pinned-text' }, el('strong', {}, 'Próximo debate: Globo, sexta 23/10'), el('span', {}, 'Após o Jornal Nacional. Enquanto isso, veja o debate anterior.')));
}
function renderFeed(restoreScroll = false) {
  state.activeId = null;
  document.body.classList.remove('is-detail');
  document.title = 'Quem mentiu? | ' + (state.eventId === ARCHIVE ? 'Debate da Band' : 'Debate da Globo');
  renderTabs();
  const chipsBar = el('div', { id: 'chips', class: 'chips', role: 'toolbar', 'aria-label': 'Filtros rápidos' });
  enableDragScroll(chipsBar);
  replace(main,
    el('h1', { class: 'sr-only' }, 'Checagens: ' + EVENTS[state.eventId].title),
    el('div', { id: 'snapshot-notice' }),
    el('div', { id: 'update-slot', class: 'update-slot' }),
    liveBanner(),
    el('section', { id: 'mobile-stats', class: 'mobile-stats', 'aria-label': 'Contagem por candidato' }),
    chipsBar,
    el('div', { id: 'results' }));
  renderChips(); renderResults(); renderStatsRail(); renderMobileStats(); renderUpdateSlot(); renderSidebar(); renderSearchPanel(false);
  if (restoreScroll) requestAnimationFrame(() => window.scrollTo({ top: state.scroll, left: 0, behavior: 'instant' }));
}
function renderResults() {
  const results = document.querySelector('#results');
  if (!results) return;
  const chipsNode = document.querySelector('#chips');
  if (chipsNode) chipsNode.hidden = !state.loaded || !state.checks.length;
  if (!state.loaded) { replace(results, skeleton()); return; }
  const checks = filteredChecks();
  if (!checks.length) {
    const hasFilters = activeFilterCount() > 0;
    const clear = () => { state.filters = EMPTY_FILTERS(); renderFeed(); renderSearchPill(); };
    if (hasFilters) return replace(results, emptyBlock('Nada encontrado', 'Tente outro termo ou limpe os filtros.', el('button', { class: 'button secondary', onclick: clear }, 'Limpar filtros')));
    if (state.error) return replace(results, emptyBlock('Não foi possível carregar', 'Confira sua conexão. Tentaremos de novo automaticamente.', el('button', { class: 'button', onclick: () => loadFeed(false) }, 'Tentar novamente')));
    if (state.eventId === EVENT) return replace(results, emptyBlock('Ainda sem checagens', 'O debate é sexta, 23/10, após o Jornal Nacional. As checagens aparecem aqui automaticamente.', el('button', { class: 'button secondary', onclick: () => switchEvent(ARCHIVE, true) }, 'Ver o debate anterior ', icon('arrow', 16))));
    return replace(results, emptyBlock('Sem checagens coletadas', 'Consulte o estado das fontes em “Sobre”.'));
  }
  const list = el('div', { class: 'feed-list' });
  for (const check of checks.slice(0, state.limit)) list.append(card(check));
  replace(results, list, checks.length > state.limit ? el('div', { class: 'feed-load' }, el('button', { class: 'button secondary', onclick: () => { state.limit += 20; renderResults(); snapshot(); } }, 'Carregar mais')) : el('p', { class: 'feed-end' }, '· fim ·'));
}
function skeleton() {
  return el('div', { class: 'skeleton', 'aria-label': 'Carregando checagens' }, [1, 2, 3].map(() =>
    el('div', { class: 'check-card' }, el('span', { class: 'avatar sk' }), el('div', { class: 'sk-lines' }, el('i', { style: 'width:40%' }), el('i', {}), el('i', { style: 'width:70%' }), el('i', { style: 'width:25%;height:22px' })))));
}
/** Post do feed: avatar, autor, tempo, fonte, declaração, selo, resumo e ações. */
function card(check) {
  const href = checkUrl(check.id);
  const open = event => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); openDetail(check.id, true); };
  const kind = verdictKind(check);
  const isAi = !!(check.isAi || check.source?.isAi || check.source?.id === 'checagemaovivo');
  return el('article', { class: 'check-card k-' + kind, onclick: event => { if (event.target.closest('a,button') || getSelection().toString()) return; openDetail(check.id, true); } },
    avatar(check.candidate),
    el('div', { class: 'card-body' },
      el('div', { class: 'card-head' },
        el('span', { class: 'candidate' }, check.candidate || 'Declaração'),
        check.topic && check.topic !== 'Geral' ? el('span', { class: 'muted' }, '· ' + check.topic) : null,
        el('span', { class: 'muted' }, '· ', timeNode(check.dateScope === 'article' ? (check.firstSeenAt || check.publishedAt) : (check.publishedAt || check.updatedAt || check.firstSeenAt), true)),
        el('span', { class: 'source-tag' + (isAi ? ' is-ai' : ''), title: isAi ? 'Checagem feita por Inteligência Artificial · checagemaovivo.org' : (check.source?.name || '') }, isAi ? '🤖 IA · ' + sourceShort(check.source) : sourceShort(check.source))),
      el('h2', { class: 'statement' }, el('a', { href, onclick: open }, check.statement || 'Leia a checagem na fonte')),
      el('div', { class: 'card-verdict' }, badge(check)),
      check.summary ? el('p', { class: 'summary' }, check.summary) : null,
      check.sourceMissingSince ? el('p', { class: 'notice small' }, 'Item não localizado na última leitura da fonte.') : null,
      el('div', { class: 'card-actions' },
        el('a', { class: 'action primary', href, onclick: open, 'aria-label': 'Entender a checagem: ' + (check.statement || '') }, icon('arrow', 18), el('span', {}, 'Entender')),
        external([icon('external', 17), el('span', {}, 'Fonte')], check.source?.url, { class: 'action', 'aria-label': 'Abrir apuração em ' + (check.source?.name || 'fonte original') }),
        el('button', { type: 'button', class: 'action', 'aria-label': 'Compartilhar checagem', onclick: () => share(href, check.statement || 'Checagem') }, icon('share', 17), el('span', {}, 'Compartilhar')))));
}

// ---------------------------------------------------------------------------
// Sobre / fontes (painel)
// ---------------------------------------------------------------------------
function sourceState(source) {
  if (state.snapshotFallback?.active) return 'Conteúdo arquivado · sem coleta';
  if (source.status === 'ok' || source.status === 'success' || source.status === 'partial') return 'Funcionando';
  if (['error', 'blocked', 'unavailable'].includes(source.status)) return 'Indisponível';
  if (source.status === 'stale') return 'Conteúdo preservado';
  return 'Aguardando coleta';
}
let sidebarView = null;
function renderSidebar() {
  if (!sidebarView) {
    const list = el('ul', { class: 'source-list' });
    const empty = el('p', {}, 'Consultando…');
    const sync = el('p', { class: 'source-info' });
    sidebarView = { list, empty, sync, rows: new Map() };
    replace(sidebar,
      el('section', { class: 'side-section' }, el('h2', {}, 'Fontes'), list, empty),
      el('section', { class: 'side-section', id: 'metodologia' }, el('h2', {}, 'Como funciona'),
        el('ol', { class: 'method-list' }, el('li', {}, 'Reunimos checagens de veículos profissionais e checagens por IA (sinalizadas com selo 🤖 IA).'), el('li', {}, 'A classificação é sempre a da fonte original, com link.'), el('li', {}, 'Não emitimos vereditos próprios.'))),
      el('div', { id: 'connection-notice' }), sync);
  }
  const { list, empty, sync, rows } = sidebarView;
  const retained = new Set();
  for (const source of state.sources) {
    const key = source.id || source.name;
    retained.add(key);
    let row = rows.get(key);
    if (!row) {
      const link = el('a', { class: 'source-name', target: '_blank', rel: 'noopener noreferrer' });
      const status = el('span', { class: 'source-info' });
      const dot = el('span', { class: 'status-dot', 'aria-hidden': 'true' });
      const node = el('li', {}, avatar(sourceShort(source), 'sm'), el('div', {}, link, status), dot);
      row = { node, link, status, dot };
      rows.set(key, row);
      list.append(node);
    }
    const status = sourceState(source);
    row.link.textContent = source.name || source.id;
    const href = safeUrl(source.url);
    if (href) row.link.setAttribute('href', href); else row.link.removeAttribute('href');
    row.status.textContent = status + (source.lastSuccessAt ? ' · ' + shortTime(source.lastSuccessAt) : '');
    row.dot.setAttribute('class', 'status-dot ' + (status === 'Funcionando' ? 'ok' : ''));
  }
  for (const [key, row] of rows) if (!retained.has(key)) {
    const hadFocus = row.node.contains(document.activeElement);
    row.node.remove(); rows.delete(key);
    if (hadFocus) document.querySelector('#about-close')?.focus({ preventScroll: true });
  }
  list.hidden = !state.sources.length;
  empty.hidden = !!state.sources.length;
  empty.textContent = state.error ? 'Não foi possível consultar as fontes.' : 'Consultando…';
  sync.textContent = state.updatedAt ? 'Última sincronização: ' + date(state.updatedAt) : 'Atualiza a cada 25 segundos.';
  renderConnection();
}
function renderConnection() {
  renderSnapshotNotice();
  const alertCount = state.sources.filter(source => ['error', 'blocked', 'unavailable', 'stale'].includes(source.status)).length + (!navigator.onLine || state.error || state.snapshotFallback?.active ? 1 : 0);
  for (const counter of document.querySelectorAll('.source-alert-count')) { counter.hidden = !alertCount; counter.textContent = alertCount; }
  document.querySelector('#about-toggle')?.setAttribute('aria-label', 'Sobre e fontes' + (alertCount ? ', ' + alertCount + ' avisos' : ''));
  const node = document.querySelector('#connection-notice');
  if (!node) return;
  node.replaceChildren();
  const down = state.sources.filter(source => ['error', 'blocked', 'unavailable'].includes(source.status));
  if (down.length) node.append(el('p', { class: 'notice small' }, 'Indisponível: ' + down.map(s => s.name || s.id).join(', ') + '. Consulte as fontes originais.'));
  if (!navigator.onLine || state.error) node.append(el('p', { class: 'notice small', role: 'status' }, !navigator.onLine ? 'Sem conexão. O conteúdo carregado continua disponível.' : 'A atualização falhou. Mantivemos o último conteúdo.'));
}

// ---------------------------------------------------------------------------
// Atualização automática (novas checagens ficam em espera até o leitor tocar)
// ---------------------------------------------------------------------------
function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalValue(value[key])]));
  return value;
}
function canonicalSet(items) { return [...new Set((Array.isArray(items) ? items : []).map(item => JSON.stringify(canonicalValue(item))))].sort(); }
// Notification equality describes editorial content, not collection/revision bookkeeping.
// Revision remains in isOlderCheck so canonicalization cannot permit an older fallback.
function editorialFingerprint(checks) {
  return JSON.stringify(checks.map(c => ({
    id: c.id, eventId: c.eventId, candidate: c.candidate, topic: c.topic,
    statement: c.statement, summary: c.summary, verdict: canonicalValue(c.verdict),
    source: canonicalValue(c.source), explanation: canonicalValue(c.explanation),
    evidence: canonicalSet(c.evidence), relatedIds: canonicalSet(c.relatedIds),
    archived: c.archived, publishedAt: c.publishedAt, sourceMissingSince: c.sourceMissingSince,
  })).sort((a, b) => String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
}
function renderUpdateSlot() {
  const detailSlot = document.querySelector('#detail-update');
  if (detailSlot) detailSlot.replaceChildren();
  if (detailSlot && state.pending) {
    const previous = state.activeCheck?.id === state.activeId ? state.activeCheck : state.checks.find(c => c.id === state.activeId);
    const current = state.pending.checks.find(c => c.id === state.activeId);
    if (current && (!previous || editorialFingerprint([current]) !== editorialFingerprint([previous])))
      detailSlot.replaceChildren(el('div', { class: 'notice' }, 'Há uma versão atualizada desta checagem. ', el('button', { class: 'text-button', onclick: () => { const id = state.activeId; applyPayload(state.pending); state.pending = null; openDetail(id); } }, 'Atualizar')));
  }
  const node = document.querySelector('#update-slot');
  if (!node) return;
  node.replaceChildren();
  if (!state.pending) return;
  const newCount = state.pending.checks.filter(c => !state.checks.some(old => old.id === c.id)).length;
  node.append(el('button', { class: 'new-checks', onclick: () => { applyPayload(state.pending); state.pending = null; state.limit = 20; state.scroll = 0; renderFeed(); window.scrollTo({ top: 0, behavior: 'smooth' }); announce('Feed atualizado.'); } },
    icon('up', 16, 2.4), newCount ? `${newCount} ${newCount === 1 ? 'nova checagem' : 'novas checagens'}` : 'Há correções nas checagens · Atualizar'));
}
// Keep the latest origin content separate from what the reader has chosen to display.
// A fallback is evidence of unavailability, never evidence that an older version is new.
const originFeeds = new Map();
const knownChecks = new Map();
let eventEpoch = 0;
let liveProbeSequence = 0;
function resetEventProtection() {
  eventEpoch++; liveProbeSequence++;
  state.activeCheck = null; state.pending = null; state.snapshotFallback = null;
  state.liveAvailability = null; state.liveCount = 0;
}
function checkKey(check, eventId = state.eventId) { return (check.eventId || eventId) + ':' + check.id; }
function isOlderCheck(incoming, known) {
  const a = Number(incoming.revision), b = Number(known.revision);
  if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0 && a !== b) return a < b;
  for (const field of ['updatedAt', 'collectedAt', 'lastSeenAt']) {
    const first = Date.parse(incoming[field]), previous = Date.parse(known[field]);
    if (Number.isFinite(first) && Number.isFinite(previous) && first !== previous) return first < previous;
  }
  return false;
}
function rememberCheck(check, origin, eventId = state.eventId) {
  const key = checkKey(check, eventId), known = knownChecks.get(key);
  if (known && ((!origin && known.origin) || isOlderCheck(check, known.check))) return known.check;
  const copy = { ...check };
  delete copy.fallback;
  knownChecks.set(key, { check: copy, origin });
  return copy;
}
function seedKnownContent(eventId = state.eventId) {
  const pendingOrigin = state.pending && !state.pending.fallback?.active ? state.pending : null;
  if (!originFeeds.has(eventId)) {
    const seed = pendingOrigin || (!state.snapshotFallback?.active && state.loaded ? { checks: state.checks, updatedAt: state.updatedAt } : null);
    if (seed && seed.checks.every(check => !check.eventId || check.eventId === eventId)) {
      const checks = seed.checks.map(check => rememberCheck(check, true, eventId));
      originFeeds.set(eventId, { ...seed, checks });
    }
  }
  if (!state.snapshotFallback?.active) for (const check of state.checks) if (!check.eventId || check.eventId === eventId) rememberCheck(check, true, eventId);
  if (pendingOrigin) for (const check of pendingOrigin.checks) if (!check.eventId || check.eventId === eventId) rememberCheck(check, true, eventId);
  if (state.activeCheck && !state.activeCheck.fallback?.active && (!state.activeCheck.eventId || state.activeCheck.eventId === eventId)) rememberCheck(state.activeCheck, true, eventId);
}
function protectFeed(payload, eventId = state.eventId) {
  seedKnownContent(eventId);
  if (!payload.fallback?.active) {
    const previous = originFeeds.get(eventId);
    const incomingAt = Date.parse(payload.updatedAt), previousAt = Date.parse(previous?.updatedAt);
    if (previous && Number.isFinite(incomingAt) && Number.isFinite(previousAt) && incomingAt < previousAt) return { ...payload, checks: previous.checks.map(check => knownChecks.get(checkKey(check, eventId))?.check || check) };
    const checks = payload.checks.map(check => rememberCheck(check, true, eventId));
    const protectedPayload = { ...payload, checks };
    originFeeds.set(eventId, protectedPayload);
    return protectedPayload;
  }
  const origin = originFeeds.get(eventId);
  const originRecords = [...knownChecks.entries()].filter(([key, value]) => key.startsWith(eventId + ':') && value.origin).map(([, value]) => value.check);
  const checks = origin
    ? origin.checks.map(check => knownChecks.get(checkKey(check, eventId))?.check || check)
    : payload.checks.map(check => rememberCheck(check, false, eventId));
  for (const check of originRecords) if (!checks.some(item => item.id === check.id)) checks.push(check);
  const retained = !!origin || originRecords.length > 0 || checks.some(check => { const incoming = payload.checks.find(item => item.id === check.id); return !incoming || isOlderCheck(incoming, check) || editorialFingerprint([check]) !== editorialFingerprint([incoming]); });
  return { ...payload, checks, updatedAt: retained ? (origin?.updatedAt || state.updatedAt) : payload.updatedAt,
    fallback: { ...payload.fallback, active: true, retained } };
}
function knownDetail(id, eventId = state.eventId) {
  seedKnownContent(eventId);
  return knownChecks.get(eventId + ':' + id)?.check || null;
}
function protectDetail(check) {
  const eventId = check.eventId || state.eventId;
  seedKnownContent(eventId);
  const previous = knownChecks.get(checkKey(check, eventId));
  const chosen = rememberCheck(check, !check.fallback?.active, eventId);
  if (check.fallback?.active) return { ...chosen, fallback: { ...check.fallback, active: true, retained: !!previous?.origin || !!check.fallback.retained || isOlderCheck(check, chosen) || editorialFingerprint([chosen]) !== editorialFingerprint([check]) } };
  return chosen;
}
function applyMetadata(payload) {
  if (Object.hasOwn(payload, 'trendsStatus')) state.trendsStatus = payload.trendsStatus || null;
  state.sources = Array.isArray(payload.sources) ? payload.sources : [];
  state.snapshotFallback = payload.fallback?.active ? { active: true, snapshotAt: payload.fallback.snapshotAt || null, retained: !!payload.fallback.retained } : null;
  if (Array.isArray(payload.trends)) {
    state.trends = payload.trends;
    state.trendsUpdatedAt = payload.trendsUpdatedAt || null;
    state.trendsStatus = payload.trendsStatus || null;
  }
}
function renderSnapshotNotice() {
  const node = document.querySelector('#snapshot-notice');
  if (!node) return;
  node.replaceChildren();
  if (state.snapshotFallback?.active) node.append(el('p', { class: 'notice small', role: 'status' },
    state.snapshotFallback.retained ? 'A coleta automática está indisponível. Mantivemos o último conteúdo carregado. Consulte a fonte original para atualizações.' : 'Conteúdo arquivado' + (state.snapshotFallback.snapshotAt ? ' de ' + date(state.snapshotFallback.snapshotAt) : '') + '. A coleta automática está indisponível. Consulte a fonte original para atualizações.'));
}
function applyPayload(payload) {
  payload = protectFeed(payload);
  state.checks = payload.checks.filter(c => c && typeof c.id === 'string');
  applyMetadata(payload);
  state.event = payload.event; state.updatedAt = payload.updatedAt; state.collection = payload.collection;
  state.loaded = true; state.error = '';
}
const STATIC_FEEDS = {
  [EVENT]: 'data/feed-globo.json',
  [ARCHIVE]: 'data/feed-band.json',
};
const staticFeedCache = new Map();
async function staticFeed(eventId) {
  if (!STATIC_FEEDS[eventId]) throw new Error('Evento inexistente');
  if (!staticFeedCache.has(eventId)) {
    const response = await fetch(new URL(STATIC_FEEDS[eventId], document.baseURI), { cache: 'force-cache', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    staticFeedCache.set(eventId, await response.json());
  }
  return staticFeedCache.get(eventId);
}
async function fetchJson(url) {
  const request = new URL(url, location.origin);
  if (request.pathname === '/api/feed') {
    const eventId = request.searchParams.get('event') || EVENT;
    return structuredClone(await staticFeed(eventId));
  }
  const match = request.pathname.match(/^\/api\/checks\/([^/]+)$/);
  if (match) {
    let id;
    try { id = decodeURIComponent(match[1]); } catch { id = match[1]; }
    for (const eventId of [state.eventId, EVENT, ARCHIVE]) {
      const payload = await staticFeed(eventId);
      const check = payload.checks.find(item => item.id === id);
      if (check) return structuredClone(check);
    }
    throw new Error('Checagem inexistente');
  }
  throw new Error('Recurso inexistente');
}
/**
 * Carrega o feed do evento atual.
 * allowFallback: se o debate da Globo estiver vazio, mostra o arquivo (sem mudar a URL).
 */
async function loadFeed(background = true, allowFallback = false) {
  const eventId = state.eventId;
  const generation = ++state.generation;
  try {
    let payload = await fetchJson('/api/feed?event=' + encodeURIComponent(eventId));
    if (generation !== state.generation || eventId !== state.eventId) return;
    if (!Array.isArray(payload.checks)) throw new Error('Resposta inválida');
    if (eventId === EVENT) { liveProbeSequence++; updateLiveAvailability(payload.checks.length, { status: payload.fallback?.active ? 'snapshot' : 'online', snapshotAt: payload.fallback?.snapshotAt || null }); }
    payload = protectFeed(payload, eventId);
    if (allowFallback && eventId === EVENT && !payload.checks.length) {
      resetEventProtection(); state.fallback = true; state.eventId = ARCHIVE; applyMetadata(payload);
      return loadFeed(false);
    }
    const changed = state.loaded && editorialFingerprint(payload.checks) !== editorialFingerprint(state.checks);
    const currentDetail = state.activeId && payload.checks.find(check => check.id === state.activeId);
    const detailChanged = currentDetail && state.activeCheck?.id === state.activeId && editorialFingerprint([currentDetail]) !== editorialFingerprint([state.activeCheck]);
    if ((background && changed) || detailChanged) {
      const alreadyPending = state.pending && editorialFingerprint(state.pending.checks) === editorialFingerprint(payload.checks);
      state.pending = payload;
      if (!state.loaded && state.activeCheck) { state.checks = payload.checks.map(check => check.id === state.activeCheck.id ? state.activeCheck : check); state.loaded = true; }
      applyMetadata(payload); state.error = '';
      renderUpdateSlot(); renderSidebar(); renderStatsRail(); refreshSearchTrends();
      if (!alreadyPending) announce('Há novas checagens ou correções disponíveis.');
    } else {
      const wasLoaded = state.loaded;
      state.pending = null;
      applyPayload(payload);
      if (!state.activeId) { if (!background || !wasLoaded) renderFeed(); else { renderUpdateSlot(); renderSidebar(); renderStatsRail(); renderMobileStats(); refreshSearchTrends(); } }
      else { renderUpdateSlot(); renderSidebar(); renderStatsRail(); renderMobileStats(); refreshSearchTrends(); }
    }
  } catch {
    if (generation !== state.generation) return;
    state.error = 'Não foi possível consultar o servidor.'; state.loaded = true;
    if (eventId === EVENT) { liveProbeSequence++; updateLiveAvailability(state.liveCount, { status: 'unavailable' }); }
    if (!state.activeId) { if (!background) renderFeed(); else { renderConnection(); renderResults(); renderStatsRail(); } }
  }
  if (state.fallback) checkLive();
}
/** Enquanto mostramos o arquivo, verifica se o debate da Globo já tem checagens. */
function updateLiveAvailability(count, availability) {
  const changed = count !== state.liveCount || availability.status !== state.liveAvailability?.status || availability.snapshotAt !== state.liveAvailability?.snapshotAt;
  const resumed = availability.status === 'online' && state.liveAvailability?.status !== 'online';
  state.liveCount = count;
  state.liveAvailability = availability;
  if (!changed) return;
  renderTabs();
  if (!state.activeId) { const old = main.querySelector('.pinned'); const fresh = liveBanner(); if (old && fresh) old.replaceWith(fresh); }
  if (count && availability.status === 'online' && resumed) announce('O debate da Globo tem checagens disponíveis para acompanhar.');
}
async function checkLive() {
  const probe = ++liveProbeSequence, epoch = eventEpoch, eventId = state.eventId, generation = state.generation;
  const current = () => probe === liveProbeSequence && epoch === eventEpoch && eventId === state.eventId && generation === state.generation;
  try {
    const payload = await fetchJson('/api/feed?event=' + EVENT);
    if (!current()) return;
    const count = Array.isArray(payload.checks) ? payload.checks.length : 0;
    updateLiveAvailability(count, { status: payload.fallback?.active ? 'snapshot' : 'online', snapshotAt: payload.fallback?.snapshotAt || null });
  } catch { if (current()) updateLiveAvailability(state.liveCount, { status: 'unavailable', snapshotAt: state.liveAvailability?.snapshotAt || null }); }
}

// ---------------------------------------------------------------------------
// Página de detalhe
// ---------------------------------------------------------------------------
function section(id, emoji, title, cls, ...children) {
  return el('section', { id, class: 'detail-section ' + cls }, el('h2', {}, el('span', { class: 'emoji', 'aria-hidden': 'true' }, emoji), title), ...children);
}
function detailTop() {
  return el('div', { class: 'detail-top' },
    el('a', { class: 'icon-button', href: feedUrl(), onclick: backToFeed, 'aria-label': 'Voltar ao feed' }, icon('back', 20)),
    el('strong', {}, 'Checagem'));
}
async function openDetail(id, push = false) {
  seedKnownContent();
  if (push) { snapshot(); history.pushState({ fromFeed: true }, '', checkUrl(id)); routePath = location.pathname + location.search; window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }
  state.activeId = id;
  document.body.classList.add('is-detail');
  renderTabs();
  replace(main, detailTop(), skeleton());
  let check;
  try { check = await fetchJson('/api/checks/' + encodeURIComponent(id)); if (!check || typeof check.id !== 'string') throw new Error('Inválido'); }
  catch (error) {
    if (state.activeId !== id) return;
    const retained = knownDetail(id);
    if (retained) {
      if ((retained.eventId || state.eventId) === EVENT) { liveProbeSequence++; updateLiveAvailability(state.liveCount, { status: error.fallbackActive ? 'snapshot' : 'unavailable' }); }
      renderDetail({ ...retained, fallback: { active: true, retained: true } });
      return;
    }
    replace(main, detailTop(), emptyBlock('Não foi possível abrir esta checagem', 'O endereço pode não existir ou a conexão caiu.', el('button', { class: 'button', onclick: () => openDetail(id) }, 'Tentar novamente')));
    return;
  }
  if (state.activeId !== id) return;
  if (check.eventId === EVENT || (!check.eventId && state.eventId === EVENT)) { liveProbeSequence++; updateLiveAvailability(state.liveCount, { status: check.fallback?.active ? 'snapshot' : 'online', snapshotAt: check.fallback?.snapshotAt || null }); }
  renderDetail(protectDetail(check));
}
function backToFeed(event) {
  if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  event?.preventDefault();
  if (history.state?.fromFeed) history.back();
  else { history.replaceState({}, '', feedUrl()); routePath = location.pathname + location.search; renderFeed(true); }
}
function renderDetail(check) {
  if (check.eventId && check.eventId !== state.eventId) {
    resetEventProtection();
    state.eventId = check.eventId === ARCHIVE ? ARCHIVE : EVENT; state.fallback = false;
    state.loaded = false; state.checks = []; state.scroll = 0; loadFeed(false);
  }
  check = protectDetail(check);
  state.activeCheck = check;
  state.snapshotFallback = check.fallback?.active ? { active: true, snapshotAt: check.fallback.snapshotAt || null, retained: !!check.fallback.retained } : null;
  document.title = 'Quem mentiu? | ' + (check.statement || 'Checagem');
  const explanation = Array.isArray(check.explanation) ? check.explanation.filter(p => p && p.text) : [];
  const evidence = Array.isArray(check.evidence) ? check.evidence : [];
  const archive = check.archived || check.eventId === ARCHIVE;
  const kind = verdictKind(check);
  const sourceName = check.source?.name || 'a fonte original';
  const why = explanation.length
    ? explanation.flatMap(part => [part.title && part.title !== 'Trecho da apuração' ? el('h3', {}, part.title) : null, el('p', {}, part.text)])
    : [el('p', {}, check.summary || 'Consulte a apuração original para ler a justificativa completa.')];

  replace(main,
    detailTop(),
    el('div', { id: 'snapshot-notice' }),
    el('div', { id: 'detail-update' }),
    el('article', { class: 'detail' },
      el('div', { class: 'detail-author' }, avatar(check.candidate, 'lg'),
        el('div', {}, el('strong', {}, check.candidate || 'Declaração checada'),
          el('span', { class: 'muted' }, [check.topic && check.topic !== 'Geral' ? check.topic + ' · ' : '', archive ? 'Debate da Band, 18/10' : 'Debate da Globo, 23/10'].join('')))),
      el('h1', { class: 'detail-statement' }, check.statement || 'Entenda esta checagem'),

      // Veredito em destaque
      el('div', { class: 'verdict-card k-' + kind },
        el('span', { class: 'verdict-card-label' }, '🔎 Resultado'),
        badge(check, true),
        el('p', {}, 'Classificação de ', external(sourceName, check.source?.url), '.')),

      (check.isAi || check.source?.isAi || check.source?.id === 'checagemaovivo') ? el('div', { class: 'ai-notice-banner' },
        el('strong', {}, '🤖 Checagem gerada por Inteligência Artificial'),
        el('p', {}, 'Esta verificação foi gerada em tempo real por modelos de inteligência artificial do site ', external('checagemaovivo.org', 'https://checagemaovivo.org/'), ' com base em fontes públicas e dados oficiais.')) : null,

      check.sourceMissingSince ? el('p', { class: 'notice small' }, 'Este item não foi localizado na última leitura da fonte. Consulte a apuração original.') : null,

      section('entenda', '🧩', 'Entenda o motivo', 'section-why',
        check.excerpt ? el('p', { class: 'section-note' }, 'Trecho da apuração original') : null, ...why),
      evidence.length ? section('evidencias', '📊', 'O que mostram os dados', 'section-evidence',
        el('ul', { class: 'evidence-list' }, evidence.map(item => el('li', {}, external(item.label || item.title || 'Consultar evidência', item.url), item.text && item.text !== 'Referência citada pela fonte' ? el('p', {}, item.text) : null)))) : null,
      el('div', { id: 'outras-fontes' }),
      section('fontes', '🔗', 'Leia a apuração completa', 'section-source',
        el('p', {}, 'Contexto, dados e ressalvas no veículo responsável.'),
        el('div', { class: 'detail-actions' },
          external([el('span', {}, 'Abrir em ' + sourceShort(check.source)), icon('external', 16)], check.source?.url, { class: 'button' }),
          el('button', { class: 'button secondary', onclick: () => share(location.href, document.title) }, icon('share', 16), 'Compartilhar'))),
      el('p', { class: 'detail-footnote' }, publicationLabel(check) + date(check.publishedAt) + (check.updatedAt ? ' · Atualizado: ' + date(check.updatedAt) : '') + ' · Horário de Brasília. O Quem mentiu? não emite veredito próprio.')));
  renderHistory(check);
  focusHeading(); renderSidebar(); renderStatsRail(); renderComparisons(check);
}
async function renderComparisons(check) {
  const ids = Array.isArray(check.relatedIds) ? [...new Set(check.relatedIds.filter(id => typeof id === 'string' && id !== check.id))].slice(0, 10) : [];
  if (!ids.length) return;
  const results = await Promise.allSettled(ids.map(id => fetchJson('/api/checks/' + encodeURIComponent(id))));
  if (state.activeId !== check.id) return;
  const node = document.querySelector('#outras-fontes');
  if (!node) return;
  const valid = results.filter(r => r.status === 'fulfilled').map(r => r.value).filter(o => o.eventId === check.eventId && o.id !== check.id);
  if (!valid.length) return;
  node.replaceWith(section('outras-fontes', '📰', 'Outras fontes', 'section-compare',
    el('p', { class: 'section-note' }, 'A mesma declaração, segundo outros veículos.'),
    el('div', { class: 'compare-list' }, valid.map(other => el('div', { class: 'compare-item' },
      el('strong', {}, sourceShort(other.source)), badge(other),
      other.summary ? el('p', {}, other.summary) : null,
      external(['Ver apuração ', icon('external', 14)], other.source?.url, { class: 'text-link' }))))));
}
function renderHistory(check) {
  const revisions = Array.isArray(check.revisions) ? check.revisions.filter(r => r.verdict?.label !== check.verdict?.label || r.statement !== check.statement) : [];
  if (!revisions.length) return;
  const details = el('details', { class: 'detail-history' }, el('summary', {}, 'Histórico de alterações (' + revisions.length + ')'));
  for (const revision of [...revisions].reverse()) details.append(el('div', { class: 'history-entry' },
    el('h3', {}, 'Versão de ' + date(revision.at)),
    revision.verdict?.label ? el('p', {}, 'Classificação anterior: ' + revision.verdict.label) : null,
    revision.statement ? el('p', {}, 'Declaração anterior: ' + revision.statement) : null));
  main.querySelector('.detail')?.append(details);
}

// ---------------------------------------------------------------------------
// Painéis, tema e navegação
// ---------------------------------------------------------------------------
let panelReturnFocus = null;
let activePanelName = null;
function panelFocusables(panel) {
  return [...panel.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter(node => !node.closest('[hidden]') && node.getClientRects().length > 0);
}
function focusPanel(panel, last = false) {
  const nodes = panelFocusables(panel);
  (last ? nodes[nodes.length - 1] : nodes[0])?.focus({ preventScroll: true });
  if (!nodes.length) panel.focus({ preventScroll: true });
}
function setPanel(name, open) {
  if (open && !activePanelName) panelReturnFocus = document.activeElement;
  activePanelName = open ? name : null;
  for (const key of ['search', 'about']) {
    const panel = document.querySelector('#' + key + '-panel');
    const visible = key === name && open;
    panel.hidden = !visible;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('tabindex', '-1');
    if (visible) panel.setAttribute('aria-modal', 'true'); else panel.removeAttribute('aria-modal');
    document.querySelector('#' + key + '-toggle')?.setAttribute('aria-expanded', String(visible));
  }
  document.querySelector('#scrim').hidden = !open;
  document.body.classList.toggle('panel-open', open);
  if (open) {
    if (name === 'search') renderSearchPanel(false);
    requestAnimationFrame(() => { if (activePanelName === name) focusPanel(document.querySelector('#' + name + '-panel')); });
  } else {
    const target = panelReturnFocus;
    panelReturnFocus = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
    else document.querySelector('#' + name + '-toggle')?.focus({ preventScroll: true });
  }
}
function reflectTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  for (const button of [document.querySelector('#theme-toggle'), document.querySelector('#nav-theme')]) {
    button.replaceChildren(icon(dark ? 'sun' : 'moon', 22));
    button.setAttribute('aria-pressed', String(dark));
    button.setAttribute('aria-label', dark ? 'Ativar modo claro' : 'Ativar modo escuro');
  }
  document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#000000' : '#ffffff');
}
function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('em-contexto-theme', next); } catch {}
  reflectTheme();
}
function goHome() {
  setPanel('search', false);
  if (state.activeId) backToFeed();
  else if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'smooth' });
  else switchEvent(EVENT);
}
function initializeChrome() {
  document.querySelector('#search-toggle').addEventListener('click', () => setPanel('search', document.querySelector('#search-panel').hidden));
  document.querySelector('#about-toggle').addEventListener('click', () => setPanel('about', document.querySelector('#about-panel').hidden));
  document.querySelector('#nav-search').addEventListener('click', () => setPanel('search', true));
  document.querySelector('#nav-about').addEventListener('click', () => setPanel('about', document.querySelector('#about-panel').hidden));
  document.querySelector('#nav-home').prepend(icon('home', 24));
  document.querySelector('#nav-search').prepend(icon('search', 24));
  document.querySelector('#nav-about').prepend(icon('info', 24));
  document.querySelector('#nav-home').addEventListener('click', goHome);
  document.querySelector('#scrim').addEventListener('click', () => setPanel(activePanelName || 'search', false));
  const about = document.querySelector('#about-panel');
  about.prepend(el('div', { class: 'panel-heading' }, el('h2', {}, 'Sobre e fontes'), el('button', { id: 'about-close', class: 'icon-button small', 'aria-label': 'Fechar', onclick: () => setPanel('about', false) }, icon('close', 18))));
  document.addEventListener('focusin', event => { if (activePanelName) { const panel = document.querySelector('#' + activePanelName + '-panel'); if (!panel.contains(event.target)) focusPanel(panel); } });
  document.addEventListener('keydown', event => {
    if (event.key === 'Tab' && activePanelName) {
      const panel = document.querySelector('#' + activePanelName + '-panel');
      const nodes = panelFocusables(panel);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (!nodes.length || !panel.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last) || (event.shiftKey && (document.activeElement === first || document.activeElement === panel))) { event.preventDefault(); focusPanel(panel, event.shiftKey); }
      return;
    }
    if (event.key === 'Escape') { for (const key of ['search', 'about']) if (!document.querySelector('#' + key + '-panel').hidden) { event.preventDefault(); setPanel(key, false); break; } }
    if (event.key === '/' && !event.target.closest('input,textarea')) { event.preventDefault(); setPanel('search', true); }
  });
  document.querySelector('#theme-toggle').addEventListener('click', toggleTheme);
  document.querySelector('#nav-theme').addEventListener('click', toggleTheme);
  document.querySelector('.brand').addEventListener('click', event => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); goHome(); });
  reflectTheme();
}
function route() {
  const params = new URLSearchParams(location.search);
  const id = params.get('check');
  if (id) { openDetail(id); return; }
  state.activeId = null;
  const wantArchive = params.get('event') === ARCHIVE;
  const eventId = wantArchive ? ARCHIVE : (state.fallback ? ARCHIVE : EVENT);
  if (state.eventId !== eventId) { resetEventProtection(); state.eventId = eventId; state.loaded = false; loadFeed(false, !wantArchive); }
  renderFeed(true);
}

let routePath = location.pathname + location.search;
window.addEventListener('popstate', () => { const next = location.pathname + location.search; if (next === routePath) return; routePath = next; route(); });
window.addEventListener('online', () => { renderConnection(); loadFeed(true); });
window.addEventListener('offline', renderConnection);
window.addEventListener('pagehide', snapshot);

initializeChrome(); restore(); renderSidebar(); renderSearchPill(); route();
loadFeed(false, !explicitEvent && !state.fallback);
setInterval(() => { if (document.visibilityState === 'visible') { loadFeed(true); renderStatsRail(); refreshSearchTrends(); } }, 25000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadFeed(true); });
