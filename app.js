/* AI News Reader: all the app logic lives in this one file.
   It reads data/feed.json and data/glossary.json, and keeps your saved
   items and settings on this device only (in localStorage). */

'use strict';

const CATEGORIES = ['All', 'News', 'Models', 'Tips', 'Tools', 'Memes', 'How people use it'];

// CSS-friendly name for a category, e.g. "How people use it" -> "how-people-use-it".
const catClass = (c) => c.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const KEYS = {
  saved: 'ainews.saved',
  layout: 'ainews.layout',
  theme: 'ainews.theme',
};

const state = {
  items: [],
  updated: null,
  glossary: [],
  termIndex: new Map(), // lower-case word or alias -> glossary entry
  termRegex: null,
  category: 'All',
  query: '',
  layout: localStorage.getItem(KEYS.layout) || 'cards',
  saved: loadSaved(),
  view: 'feed',
  loaded: false,
};

const $ = (sel) => document.querySelector(sel);

/* ---------- Storage helpers ---------- */

function loadSaved() {
  try {
    const data = JSON.parse(localStorage.getItem(KEYS.saved));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function persistSaved() {
  localStorage.setItem(KEYS.saved, JSON.stringify(state.saved));
}

/* ---------- Theme (auto / light / dark) ---------- */

const THEME_ICONS = { auto: '◐', light: '☀', dark: '☾' };

function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.dataset.theme = theme;
  } else {
    delete document.documentElement.dataset.theme;
    theme = 'auto';
  }
  const btn = $('#theme-toggle');
  btn.textContent = THEME_ICONS[theme];
  btn.setAttribute('aria-label', `Theme: ${theme}. Tap to change.`);
  btn.title = `Theme: ${theme}`;
}

function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  const current = localStorage.getItem(KEYS.theme) || 'auto';
  const next = order[(order.indexOf(current) + 1) % order.length];
  localStorage.setItem(KEYS.theme, next);
  applyTheme(next);
}

/* ---------- Loading data ---------- */

async function loadJSON(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.json();
}

async function loadData() {
  const [feed, glossary] = await Promise.allSettled([
    loadJSON('data/feed.json'),
    loadJSON('data/glossary.json'),
  ]);

  if (glossary.status === 'fulfilled') {
    state.glossary = (glossary.value.terms || [])
      .filter((t) => t && t.term && t.explanation)
      .sort((a, b) => a.term.localeCompare(b.term));
    buildTermMatcher();
  }

  if (feed.status === 'fulfilled') {
    state.items = (feed.value.items || [])
      .filter((i) => i && i.id && i.title)
      // Hottest first when the collector has scored items, otherwise newest first.
      .sort((a, b) => (b.heat || 0) - (a.heat || 0) || String(b.date).localeCompare(String(a.date)));
    state.updated = feed.value.updated || null;
  } else {
    return false;
  }
  return true;
}

/* ---------- Glossary matching ---------- */

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTermMatcher() {
  state.termIndex.clear();
  for (const entry of state.glossary) {
    for (const word of [entry.term, ...(entry.aliases || [])]) {
      state.termIndex.set(word.toLowerCase(), entry);
    }
  }
  // Longest phrases first, so "AI agent" wins over "agent".
  const words = [...state.termIndex.keys()].sort((a, b) => b.length - a.length);
  state.termRegex = words.length
    ? new RegExp(`(?<![\\w-])(${words.map(escapeRegex).join('|')})(?![\\w-])`, 'gi')
    : null;
}

/* Turns plain text into text + tappable term buttons.
   Each glossary entry is only underlined once per item, to keep it tidy. */
function withTerms(text, seen) {
  const frag = document.createDocumentFragment();
  if (!state.termRegex) {
    frag.append(text);
    return frag;
  }
  let last = 0;
  for (const match of text.matchAll(state.termRegex)) {
    const entry = state.termIndex.get(match[0].toLowerCase());
    if (!entry || seen.has(entry)) continue;
    seen.add(entry);
    frag.append(text.slice(last, match.index));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'term';
    btn.textContent = match[0];
    btn.dataset.term = entry.term;
    btn.setAttribute('aria-label', `${match[0]}: tap for explanation`);
    frag.append(btn);
    last = match.index + match[0].length;
  }
  frag.append(text.slice(last));
  return frag;
}

/* ---------- Rendering helpers ---------- */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('aria-') || k === 'role') node.setAttribute(k, v);
    else node[k] = v;
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

function emptyMessage(text) {
  return el('p', { class: 'empty' }, text);
}

function safeUrl(url) {
  try {
    const u = new URL(url, location.href);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

function formatDate(value) {
  if (!value) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
  if (isNaN(d)) return String(value);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function saveButton(item, compact) {
  const isSaved = Boolean(state.saved[item.id]);
  const btn = el('button', {
    type: 'button',
    class: 'save-btn',
    'aria-pressed': String(isSaved),
    'aria-label': isSaved ? `Remove "${item.title}" from saved` : `Save "${item.title}"`,
    dataset: { save: item.id },
  });
  btn.textContent = compact ? (isSaved ? '★' : '☆') : (isSaved ? '★ Saved' : '☆ Save');
  return btn;
}

function formatCount(n) {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);
}

// "No summary" fallback, built from the popularity numbers.
function fallbackSummary(item) {
  const links = item.links || [];
  const score = links.reduce((t, l) => t + (l.score || 0), 0);
  const comments = links.reduce((t, l) => t + (l.comments || 0), 0);
  if (!links.length) return '';
  const where = links.length > 1 ? `${links.length} places` : links[0].source;
  return `No summary yet. Discussed on ${where}: ${formatCount(score)} points and ${formatCount(comments)} comments.`;
}

// "Also on" row: one link per source, with its points and comments.
function sourceLinks(item) {
  const links = (item.links || []).filter((l) => safeUrl(l.discussUrl || l.url));
  if (!links.length) return null;
  const row = el('div', { class: 'sources' }, el('span', { class: 'muted' }, links.length > 1 ? 'On: ' : 'From: '));
  links.forEach((l, i) => {
    const counts = [l.score ? `${formatCount(l.score)} pts` : '', l.comments ? `${formatCount(l.comments)} 💬` : '']
      .filter(Boolean).join(' · ');
    if (i) row.append(' · ');
    row.append(el('a', { href: safeUrl(l.discussUrl || l.url), target: '_blank', rel: 'noopener noreferrer' },
      l.source), counts ? el('span', { class: 'muted' }, ` (${counts})`) : null);
  });
  return row;
}

function renderItem(item, layout) {
  const url = safeUrl(item.url);
  const category = CATEGORIES.includes(item.category) ? item.category : 'News';
  const tag = el('span', { class: `tag tag-${catClass(category)}` }, category);
  const trending = item.trending ? el('span', { class: 'badge-trending', title: 'Rising fast right now' }, '🔥 Trending') : null;
  const heat = typeof item.heat === 'number'
    ? el('span', { class: 'heat', title: 'Heat: how much attention this story is getting (0 to 100)' }, `🌡 ${item.heat}`)
    : null;
  const metaText = [item.links ? '' : item.source, formatDate(item.date)].filter(Boolean).join(' · ');
  const meta = el('div', { class: 'meta' }, metaText, heat && metaText ? ' · ' : '', heat);
  const titleLink = url
    ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, item.title)
    : document.createTextNode(item.title);

  if (layout === 'links') {
    return el('article', { class: 'card' },
      el('div', { class: 'link-main' },
        el('h3', {}, titleLink),
        el('div', { class: 'meta' }, tag, ' ', trending ? '🔥 ' : '', [item.source, formatDate(item.date)].filter(Boolean).join(' · '))),
      saveButton(item, true));
  }

  // In card view the title is plain text with tappable terms;
  // the "Read article" button is the link.
  const seen = new Set();
  const title = el('h3', {}, withTerms(item.title, seen));
  const summaryText = item.summary || fallbackSummary(item);
  const summary = summaryText ? el('p', { class: item.summary ? '' : 'muted' }, withTerms(summaryText, seen)) : null;

  const actions = el('div', { class: 'card-actions' },
    saveButton(item, false),
    url ? el('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Read article ↗') : null);

  return el('article', { class: 'card' },
    el('div', { class: 'card-top' }, tag, trending), title, summary, meta, sourceLinks(item), actions);
}

function renderList(container, items, layout, emptyText) {
  container.classList.toggle('links', layout === 'links');
  if (!items.length) {
    container.replaceChildren(emptyMessage(emptyText));
    return;
  }
  container.replaceChildren(...items.map((i) => renderItem(i, layout)));
}

/* ---------- Views ---------- */

function matchesQuery(item, q) {
  if (!q) return true;
  return [item.title, item.summary, item.source, item.category, item.sourceType]
    .join(' ')
    .toLowerCase()
    .includes(q);
}

function renderFeed() {
  if (state.loadFailed) {
    $('#feed-list').replaceChildren(
      emptyMessage('Could not load the news feed. Check your connection and try again.'));
    return;
  }
  const q = state.query.trim().toLowerCase();
  const items = state.items.filter((i) =>
    (state.category === 'All' || i.category === state.category) && matchesQuery(i, q));
  renderList($('#feed-list'), items, state.layout,
    state.loaded ? 'No stories match. Try another category or search.' : 'Loading the latest stories…');

  for (const btn of document.querySelectorAll('#chips .chip')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.category === state.category));
  }
  for (const btn of document.querySelectorAll('.segmented button')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.layout === state.layout));
  }
  $('#updated').textContent = state.updated ? `Updated ${formatDate(state.updated)}` : '';
}

function renderSaved() {
  const items = Object.values(state.saved)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  renderList($('#saved-list'), items, state.layout,
    'Nothing saved yet. Tap ☆ Save on any story to keep it here.');
}

function renderGlossary() {
  const q = $('#learn-search').value.trim().toLowerCase();
  const list = $('#glossary-list');
  const entries = state.glossary.filter((e) =>
    !q || [e.term, e.explanation, ...(e.aliases || [])].join(' ').toLowerCase().includes(q));
  if (!entries.length) {
    list.replaceChildren(emptyMessage(state.glossary.length ? 'No terms match.' : 'Glossary could not be loaded.'));
    return;
  }
  list.replaceChildren(...entries.map((e) => {
    const extra = (e.aliases || []).filter((a) => a.toLowerCase() !== e.term.toLowerCase());
    return el('div', { id: termId(e.term) },
      el('dt', {}, e.term),
      el('dd', {}, e.explanation),
      extra.length ? el('dd', { class: 'aka' }, `Also: ${extra.join(', ')}`) : null);
  }));
}

function termId(term) {
  return 'term-' + term.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function renderAll() {
  renderFeed();
  renderSaved();
  renderGlossary();
}

function showView(view) {
  state.view = view;
  for (const v of ['feed', 'saved', 'learn']) {
    $(`#view-${v}`).hidden = v !== view;
  }
  for (const tab of document.querySelectorAll('.tab')) {
    if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}

/* ---------- Glossary pop-up ---------- */

let currentTerm = null;
let lastFocus = null;

function openSheet(termName) {
  const entry = state.glossary.find((e) => e.term === termName);
  if (!entry) return;
  currentTerm = entry;
  lastFocus = document.activeElement;
  $('#sheet-title').textContent = entry.term;
  $('#sheet-body').textContent = entry.explanation;
  $('#sheet').hidden = false;
  $('#sheet-backdrop').hidden = false;
  $('#sheet-close').focus();
}

function closeSheet() {
  $('#sheet').hidden = true;
  $('#sheet-backdrop').hidden = true;
  if (lastFocus) lastFocus.focus();
}

function goToTerm(entry) {
  closeSheet();
  $('#learn-search').value = '';
  renderGlossary();
  showView('learn');
  const node = document.getElementById(termId(entry.term));
  if (node) {
    node.scrollIntoView({ block: 'center' });
    node.classList.add('flash');
    setTimeout(() => node.classList.remove('flash'), 1600);
  }
}

/* ---------- Events ---------- */

function toggleSave(id) {
  if (state.saved[id]) {
    delete state.saved[id];
  } else {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    // Store a full copy, so saved items stay even after the feed changes.
    state.saved[id] = { ...item };
  }
  persistSaved();
  renderFeed();
  renderSaved();
}

function setupEvents() {
  $('#chips').append(...CATEGORIES.map((c) =>
    el('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', dataset: { category: c } }, c)));

  $('#chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    state.category = chip.dataset.category;
    renderFeed();
  });

  $('#search').addEventListener('input', (e) => {
    state.query = e.target.value;
    renderFeed();
  });

  document.querySelector('.segmented').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-layout]');
    if (!btn) return;
    state.layout = btn.dataset.layout;
    localStorage.setItem(KEYS.layout, state.layout);
    renderFeed();
    renderSaved();
  });

  document.querySelector('.tabbar').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab) showView(tab.dataset.view);
  });

  // One listener for Save buttons and glossary terms anywhere in the page.
  document.addEventListener('click', (e) => {
    const save = e.target.closest('[data-save]');
    if (save) return toggleSave(save.dataset.save);
    const term = e.target.closest('.term[data-term]');
    if (term) return openSheet(term.dataset.term);
  });

  $('#learn-search').addEventListener('input', renderGlossary);
  $('#theme-toggle').addEventListener('click', cycleTheme);
  $('#sheet-close').addEventListener('click', closeSheet);
  $('#sheet-backdrop').addEventListener('click', closeSheet);
  $('#sheet-learn').addEventListener('click', () => currentTerm && goToTerm(currentTerm));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet();
  });
}

/* ---------- Start ---------- */

async function start() {
  applyTheme(localStorage.getItem(KEYS.theme) || 'auto');
  setupEvents();
  renderFeed();
  state.loaded = await loadData();
  state.loadFailed = !state.loaded;
  renderAll();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('Service worker not registered:', err);
    });
  }
}

start();
