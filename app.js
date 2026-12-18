/* AI News Reader: the main app logic. Three more files add to it:
   mine.js (personal tools: notes, shelf, predictions, backup),
   extras.js (spoken briefing, prices, "explain the joke", jargon radar) and
   reddit.js (the Reddit tab and the "On Reddit" links; links only).

   It reads files from the data/ folder (made by the collector on GitHub)
   and keeps everything personal ON THIS DEVICE ONLY, in localStorage:
   saved stories, read marks, settings and the time of your last visit.

   Sections: settings · state · data · glossary terms · story helpers · cards ·
   feed · catch up · read marks · history · saved · learn · pop-ups · views ·
   events · start */

'use strict';

const CATEGORIES = ['All', 'News', 'Models', 'Tips', 'Tools', 'Memes', 'How people use it'];

// CSS-friendly name for a category, e.g. "How people use it" -> "how-people-use-it".
const catClass = (c) => c.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const KEYS = {
  saved: 'ainews.saved',
  read: 'ainews.read',
  settings: 'ainews.settings',
  lastVisit: 'ainews.lastVisit',
  prevVisit: 'ainews.prevVisit', // kept in sessionStorage for this visit
  mine: 'ainews.mine', //               notes, tags, saved date, "did it matter" answers
  tries: 'ainews.tries', //             "Things to try" shelf
  predictions: 'ainews.predictions',
  terms: 'ainews.terms', //             words you looked up or marked as understood
  lastBackup: 'ainews.lastBackup',
  restored: 'ainews.restored', //       sessionStorage, just after restoring a backup
  // Old keys from the first version, read once to keep your choices.
  oldLayout: 'ainews.layout',
  oldTheme: 'ainews.theme',
};

const $ = (sel) => document.querySelector(sel);

function readStore(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value && typeof value === 'object' ? value : fallback;
  } catch {
    return fallback;
  }
}

/* ================================================================ settings */

const DEFAULT_SETTINGS = { textSize: 'normal', layout: 'cards', level: 'beginner', theme: 'auto', sort: 'hot', highlights: 'on' };

function loadSettings() {
  const saved = readStore(KEYS.settings, {});
  const settings = { ...DEFAULT_SETTINGS, ...saved };
  if (!saved.layout && localStorage.getItem(KEYS.oldLayout)) settings.layout = localStorage.getItem(KEYS.oldLayout);
  if (!saved.theme && localStorage.getItem(KEYS.oldTheme)) settings.theme = localStorage.getItem(KEYS.oldTheme);
  return settings;
}

const LEVEL_HELP = {
  beginner: 'Every technical term is underlined, and each story shows a TL;DR and why it matters.',
  intermediate: 'Only harder terms are underlined. Stories show a TL;DR and why it matters.',
  advanced: 'No underlines and no "why it matters". Stories show the full summary.',
};

function applySettings() {
  const s = state.settings;
  const root = document.documentElement;
  root.dataset.text = s.textSize;
  if (s.theme === 'light' || s.theme === 'dark') root.dataset.theme = s.theme;
  else delete root.dataset.theme;

  for (const group of document.querySelectorAll('[data-setting]')) {
    for (const btn of group.querySelectorAll('button')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.value === s[group.dataset.setting]));
    }
  }
  $('#level-help').textContent = LEVEL_HELP[s.level] || '';
  $('#sort').value = s.sort;
}

function changeSetting(name, value) {
  state.settings[name] = value;
  localStorage.setItem(KEYS.settings, JSON.stringify(state.settings));
  applySettings();
  if (name === 'level') buildTermMatcher();
  if (name === 'highlights') matterCache = null;
  if (name !== 'theme' && name !== 'textSize') renderAll();
}

/* ================================================================ state */

const state = {
  items: [],
  updated: null,
  glossary: [],
  termIndex: new Map(), // lower-case word or alias -> glossary entry
  termRegex: null,
  category: 'All',
  query: '',
  catchup: false,
  window: 'latest', //           time window: latest, day, week or month
  windows: null, //              top stories of the last 7 and 30 days, loaded when first needed
  windowsFailed: false,
  settings: loadSettings(),
  saved: readStore(KEYS.saved, {}),
  read: readStore(KEYS.read, {}),
  known: new Map(), // every story shown so far, by id (feed, history, saved)
  view: 'feed',
  loaded: false,
  loadFailed: false,
  prevVisit: null,
  history: { index: null, digests: null, search: null, mode: 'days' },
};

/* ================================================================ data */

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

  if (feed.status !== 'fulfilled') return false;
  state.items = (feed.value.items || []).filter((i) => i && i.id && i.title);
  state.updated = feed.value.updated || null;
  remember(state.items);
  return true;
}

function remember(items) {
  for (const item of items) state.known.set(item.id, item);
}

/* ================================================================ glossary terms */

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Which glossary levels get underlined for each "My level" setting.
const UNDERLINED_LEVELS = {
  beginner: ['basic', 'intermediate', 'advanced'],
  intermediate: ['intermediate', 'advanced'],
  advanced: [],
};

function buildTermMatcher() {
  state.termIndex.clear();
  const levels = UNDERLINED_LEVELS[state.settings.level] || UNDERLINED_LEVELS.beginner;
  for (const entry of state.glossary) {
    if (!levels.includes(entry.level || 'basic') || isUnderstood(entry.term)) continue;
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
   Each glossary entry is only underlined once per story, to keep it tidy. */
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

/* ================================================================ story helpers */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('aria-') || k === 'role') node.setAttribute(k, v);
    else node[k] = v;
  }
  node.append(...children.filter((c) => c != null && c !== false));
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

function formatDate(value, withTime = false) {
  if (!value) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
  if (isNaN(d)) return String(value);
  const date = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return withTime ? `${date}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : date;
}

function formatCount(n) {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);
}

// Points and comments, leaving out GitHub (stars and issues aren't discussion).
function totals(item) {
  let score = 0;
  let comments = 0;
  for (const l of item.links || []) {
    if (/github/i.test(l.source || l.sourceId || '')) continue;
    score += l.score || 0;
    comments += l.comments || 0;
  }
  return { score, comments };
}

function firstSentence(text) {
  const t = String(text || '').trim();
  const m = t.match(/^.{20,220}?[.!?](?=\s|$)/);
  if (m) return m[0];
  return t.length > 220 ? `${t.slice(0, 220).replace(/\s+\S*$/, '')}…` : t;
}

// Shown when there's no summary at all.
function fallbackSummary(item) {
  const links = item.links || [];
  if (!links.length) return '';
  const { score, comments } = totals(item);
  const where = links.length > 1 ? `${links.length} places` : links[0].source;
  return `No summary yet. Discussed on ${where}: ${formatCount(score)} points and ${formatCount(comments)} comments.`;
}

/* Each note comes from the AI when available, otherwise from simple rules.
   Returns { text, ai } so the card can show the little "AI" marker. */

function tldrOf(item) {
  if (item.ai_summary) return { text: item.ai_summary, ai: true };
  const text = firstSentence(item.summary) || fallbackSummary(item);
  return text ? { text, ai: false } : null;
}

function whyOf(item) {
  if (item.why_it_matters) return { text: item.why_it_matters, ai: true };
  const source = (item.source || '').split(' · ')[0];
  const byType = {
    'official announcement': `Official news${source ? ` from ${source}` : ''}. Check whether it's available to you yet.`,
    'unverified claim': 'Not confirmed. Treat it as a rumour until an official source agrees.',
    'independent test': 'Someone actually tested it. That often tells you more than launch claims.',
  };
  const byCategory = {
    Models: 'A new or updated AI model. Models decide what your AI tools can do.',
    Tools: 'A tool you could try. Check the price and whether it fits what you do.',
    Tips: 'A practical tip you can use straight away.',
    'How people use it': 'A real example of someone using AI. Good for ideas.',
    Memes: 'Just for fun.',
    News: 'Worth knowing about if you follow AI.',
  };
  const text = byType[item.sourceType] || byCategory[item.category];
  return text ? { text, ai: false } : null;
}

function verdictOf(item) {
  if (item.ai_verdict) return { text: item.ai_verdict, ai: true };
  const { score, comments } = totals(item);
  if (comments < 10) return null;
  const ratio = comments / Math.max(score, 1);
  let text;
  if (ratio >= 1) text = 'Heated debate: more comments than upvotes.';
  else if (score >= 300) text = comments >= 100 ? 'Very popular and widely discussed.' : 'Very popular with readers.';
  else if (ratio >= 0.5) text = 'Lots of discussion.';
  else text = 'Some interest from readers.';
  return { text, ai: false };
}

/* Hype meter: how much to trust a story, from its source-type label. */
const HYPE = {
  confirmed: { icon: '✅', label: 'Confirmed', explain: 'Confirmed: this comes from the company or lab itself, in an official announcement. It may still be marketing, but it really happened.' },
  tested: { icon: '🔬', label: 'Tested', explain: 'Tested: someone independent tried it out or measured it, for example with benchmarks or hands-on testing.' },
  chatter: { icon: '💬', label: 'Chatter', explain: 'Chatter: people discussing it online. Useful for opinions, but not proof of anything.' },
  unverified: { icon: '⚠️', label: 'Unverified', explain: 'Unverified: a rumour, leak or "reportedly" story. It might be true, but nobody official has confirmed it.' },
  hype: { icon: '🎈', label: 'Hype alert', explain: 'Hype alert: an unconfirmed story that lots of people are excited about. Be careful: popular rumours are often wrong or exaggerated.' },
};

function hypeOf(item) {
  switch (item.sourceType) {
    case 'official announcement': return 'confirmed';
    case 'independent test': return 'tested';
    case 'unverified claim': return (item.peakHeat || item.heat || 0) >= 50 ? 'hype' : 'unverified';
    case 'community reaction': return 'chatter';
    default: return null;
  }
}

/* ================================================================ cards */

const aiMark = () => el('span', { class: 'ai-mark', title: 'Written by AI (GitHub Models)' }, 'AI');

function isRead(item) {
  return Boolean(state.read[item.id]);
}

function saveButton(item, compact) {
  const isSaved = Boolean(state.saved[item.id]);
  return el('button', {
    type: 'button',
    class: 'save-btn',
    'aria-pressed': String(isSaved),
    'aria-label': isSaved ? `Remove "${item.title}" from saved` : `Save "${item.title}"`,
    dataset: { save: item.id, compact: compact ? '1' : '' },
  }, compact ? (isSaved ? '★' : '☆') : (isSaved ? '★ Saved' : '☆ Save'));
}

function readButton(item, compact) {
  const read = isRead(item);
  return el('button', {
    type: 'button',
    class: 'read-btn',
    'aria-pressed': String(read),
    'aria-label': read ? `Mark "${item.title}" as unread` : `Mark "${item.title}" as read`,
    title: read ? 'Read. Tap to mark as unread.' : 'Mark as read',
    dataset: { readToggle: item.id, compact: compact ? '1' : '' },
  }, read && !compact ? '✓ Read' : '✓');
}

function articleLink(item, label, cls) {
  const url = safeUrl(item.url);
  return url
    ? el('a', { class: cls, href: url, target: '_blank', rel: 'noopener noreferrer', dataset: { readId: item.id } }, label)
    : null;
}

// "On:" row: one link per source, with its points and comments, then "On Reddit".
function sourceLinks(item) {
  const links = (item.links || []).filter((l) => safeUrl(l.discussUrl || l.url));
  const reddit = redditStoryLink(item);
  if (!links.length) return reddit ? el('div', { class: 'sources' }, reddit) : null;
  const row = el('div', { class: 'sources' }, el('span', { class: 'muted' }, links.length > 1 ? 'On: ' : 'From: '));
  links.forEach((l, i) => {
    const counts = [l.score ? `${formatCount(l.score)} pts` : '', l.comments ? `${formatCount(l.comments)} 💬` : '']
      .filter(Boolean).join(' · ');
    if (i) row.append(' · ');
    row.append(
      el('a', { href: safeUrl(l.discussUrl || l.url), target: '_blank', rel: 'noopener noreferrer', dataset: { readId: item.id } }, l.source),
      counts ? el('span', { class: 'muted' }, ` (${counts})`) : null);
  });
  if (reddit) row.append(' · ', reddit);
  return row;
}

function badges(item, rank) {
  const category = CATEGORIES.includes(item.category) ? item.category : 'News';
  const hypeKey = hypeOf(item);
  const hype = hypeKey ? HYPE[hypeKey] : null;
  return el('div', { class: 'card-top' },
    rank ? el('span', { class: 'rank' }, `#${rank}`) : null,
    el('span', { class: `tag tag-${catClass(category)}` }, category),
    hype ? el('button', {
      type: 'button',
      class: `hype hype-${hypeKey}`,
      dataset: { hype: hypeKey },
      'aria-label': `Hype meter: ${hype.label}. Tap to learn more.`,
    }, `${hype.icon} ${hype.label}`) : null,
    item.trending ? el('span', { class: 'badge-trending', title: 'Rising fast' }, '🔥 Trending') : null,
    likelyToMatter(item) ? el('span', { class: 'badge-matter', title: 'Like stories that mattered to you before ("Did it matter?" answers)' }, '⭐ For you') : null,
    !rank && isNew(item) ? el('span', { class: 'badge-new' }, 'New') : null);
}

function metaLine(item) {
  const heatValue = item.peakHeat ?? item.heat;
  const heat = typeof heatValue === 'number'
    ? el('span', { class: 'heat', title: 'Heat: how much attention this story is getting (0 to 100)' }, `🌡 ${heatValue}`)
    : null;
  const date = formatDate(item.date);
  return el('div', { class: 'meta' }, date, heat && date ? ' · ' : '', heat);
}

function renderItem(item, layout, rank) {
  const level = state.settings.level;
  const cls = `card${isRead(item) ? ' read' : ''}`;
  const seen = new Set();

  if (layout === 'links') {
    const hypeKey = hypeOf(item);
    return el('article', { class: cls },
      el('div', { class: 'link-main' },
        el('h3', {}, rank ? `#${rank} ` : '', articleLink(item, item.title) || item.title),
        el('div', { class: 'meta' },
          el('span', { class: `tag tag-${catClass(item.category || 'News')}` }, item.category || 'News'), ' ',
          hypeKey ? `${HYPE[hypeKey].icon} ` : '', item.trending ? '🔥 ' : '',
          [(item.source || '').split(' · ')[0], formatDate(item.date)].filter(Boolean).join(' · '))),
      saveButton(item, true));
  }

  const title = el('h3', {}, withTerms(item.title, seen));
  const tldr = tldrOf(item);

  if (layout === 'compact') {
    return el('article', { class: `${cls} compact` },
      badges(item, rank),
      title,
      tldr ? el('p', { class: 'tldr clamp' }, withTerms(tldr.text, seen), tldr.ai ? aiMark() : null) : null,
      el('div', { class: 'card-actions' },
        metaLine(item),
        el('div', { class: 'action-group' }, readButton(item, true), tryButton(item, true), saveButton(item, true), articleLink(item, 'Open ↗', 'btn small'))));
  }

  const verdict = verdictOf(item);
  const verdictLine = verdict
    ? el('p', { class: 'verdict' }, '💬 ', verdict.text, verdict.ai ? aiMark() : null)
    : null;

  let body = null;
  if (level === 'advanced' && item.summary) {
    body = el('p', {}, withTerms(item.summary, seen));
  } else if (tldr) {
    body = el('p', { class: `tldr${item.summary || item.ai_summary ? '' : ' muted'}` },
      el('strong', {}, 'TL;DR '), withTerms(tldr.text, seen), tldr.ai ? aiMark() : null);
  }

  const why = level !== 'advanced' ? whyOf(item) : null;
  const whyLine = why
    ? el('p', { class: 'why' }, el('strong', {}, 'Why it matters: '), withTerms(why.text, seen), why.ai ? aiMark() : null)
    : null;

  return el('article', { class: cls },
    badges(item, rank),
    title,
    verdictLine,
    body,
    whyLine,
    metaLine(item),
    sourceLinks(item),
    jokeButton(item),
    el('div', { class: 'card-actions' },
      el('div', { class: 'action-group' }, saveButton(item, false), tryButton(item, false), readButton(item, false)),
      articleLink(item, 'Read article ↗', 'btn')));
}

function renderList(container, items, emptyText, { ranked = false } = {}) {
  const layout = state.settings.layout;
  container.classList.toggle('links', layout === 'links');
  remember(items);
  if (!items.length) {
    container.replaceChildren(emptyMessage(emptyText));
    return;
  }
  container.replaceChildren(...items.map((item, i) => renderItem(item, layout, ranked ? i + 1 : 0)));
}

/* ================================================================ feed */

const byDate = (a, b) => String(b.published || b.date).localeCompare(String(a.published || a.date));

// Hottest: heat, plus a small personal lift from your "Did it matter?" answers.
const SORTERS = {
  hot: (a, b) => ((b.heat || 0) + personalBoost(b)) - ((a.heat || 0) + personalBoost(a)) || byDate(a, b),
  new: byDate,
  discussed: (a, b) => totals(b).comments - totals(a).comments || (b.heat || 0) - (a.heat || 0),
};

function matchesQuery(item, q) {
  if (!q) return true;
  return [item.title, item.summary, item.ai_summary, item.source, item.category, item.sourceType]
    .join(' ')
    .toLowerCase()
    .includes(q);
}

/* ================================================================ time windows
   Latest: the feed as collected (last few days). 24 hours: stories from the
   last day. 7 days and 30 days: the top stories of that period, from
   data/top-windows.json, which the collector rebuilds every run. */

const WINDOW_HOURS = { day: 24 };

async function loadWindows() {
  if (state.windows || state.windowsFailed) return;
  try {
    state.windows = (await loadJSON('data/top-windows.json')).windows || {};
  } catch {
    state.windowsFailed = true;
  }
  if (state.view === 'feed') renderFeed();
}

function windowItems() {
  const w = state.window;
  if (w === 'day') {
    const since = Date.now() - WINDOW_HOURS.day * 3600 * 1000;
    return state.items.filter((i) => new Date(i.published || i.firstSeen || i.date) >= since);
  }
  if (w === 'week' || w === 'month') {
    if (!state.windows) return null; // still loading
    const win = state.windows[w];
    // Rank by the heat each story reached at its peak, not its heat today.
    return win ? win.items.map((i) => ({ ...i, heat: i.peakHeat ?? i.heat })) : [];
  }
  return state.items;
}

function renderWindowPicker() {
  for (const btn of document.querySelectorAll('[data-window]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.window === state.window));
  }
  const note = $('#window-note');
  const win = state.windows && state.windows[state.window];
  if ((state.window === 'week' || state.window === 'month') && win) {
    note.textContent = `Top stories from ${formatDate(win.from)} to ${formatDate(win.to)}, by how hot they got.`;
  } else if (state.window === 'day') {
    note.textContent = 'Stories published in the last 24 hours.';
  } else {
    note.textContent = '';
  }
  note.hidden = !note.textContent;
}

function setWindow(w) {
  state.window = w;
  state.catchup = false;
  if (w === 'week' || w === 'month') loadWindows();
  renderFeed();
  window.scrollTo(0, 0);
}

function renderFeed() {
  renderReminders();
  renderCatchupBanner();
  renderWindowPicker();
  for (const btn of document.querySelectorAll('#chips .chip')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.category === state.category));
  }
  $('#updated').textContent = state.updated ? `Updated ${formatDate(state.updated, true)}` : '';

  if (state.loadFailed) {
    $('#feed-list').replaceChildren(
      emptyMessage('Could not load the news feed. Check your connection and try again.'));
    return;
  }
  const q = state.query.trim().toLowerCase();
  let items = state.catchup ? newItems() : windowItems();
  if (!items) {
    $('#feed-list').replaceChildren(emptyMessage(state.windowsFailed
      ? 'Could not load the top stories. Are you offline? They work offline once opened.'
      : 'Loading the top stories…'));
    return;
  }
  items = items.filter((i) =>
    (state.category === 'All' || i.category === state.category) && matchesQuery(i, q));
  items = [...items].sort(SORTERS[state.settings.sort] || SORTERS.hot);
  renderList($('#feed-list'), items,
    !state.loaded ? 'Loading the latest stories…'
      : state.catchup ? 'You\'re all caught up.'
        : state.window === 'week' || state.window === 'month' ? (state.windows && state.windows[state.window]
          ? 'No stories match. Try another category or search.'
          : 'No top stories yet. They appear after the next collection.')
          : state.window === 'day' && !windowItems().length ? 'No new stories in the last 24 hours. Try 7 days.'
            : 'No stories match. Try another category or search.');
}

/* ================================================================ catch up */

function setupVisits() {
  // The previous visit is remembered for this whole session, so reloading
  // the page doesn't make the "new since your last visit" stories vanish.
  let prev = sessionStorage.getItem(KEYS.prevVisit);
  if (prev === null) {
    prev = localStorage.getItem(KEYS.lastVisit) || '';
    sessionStorage.setItem(KEYS.prevVisit, prev);
  }
  localStorage.setItem(KEYS.lastVisit, new Date().toISOString());
  state.prevVisit = prev ? new Date(prev) : null;
}

function isNew(item) {
  return Boolean(state.prevVisit && item.firstSeen && new Date(item.firstSeen) > state.prevVisit && !isRead(item));
}

function newItems() {
  return state.items.filter(isNew);
}

function renderCatchupBanner() {
  const banner = $('#catchup');
  const count = state.loaded ? newItems().length : 0;
  if (state.catchup) {
    banner.hidden = false;
    banner.replaceChildren(
      el('span', {}, `Catching up: ${count} new ${count === 1 ? 'story' : 'stories'} since ${formatDate(state.prevVisit.toISOString(), true)}`),
      el('button', { type: 'button', class: 'btn-ghost small', dataset: { catchup: 'off' } }, 'Show all'));
    return;
  }
  if (!count) {
    banner.hidden = true;
    return;
  }
  banner.hidden = false;
  banner.replaceChildren(
    el('span', {}, `✨ ${count} new since your last visit`),
    el('button', { type: 'button', class: 'btn small', dataset: { catchup: 'on' } }, 'Catch me up'));
}

/* ================================================================ read marks */

function markRead(id, read = true) {
  if (read) state.read[id] = Date.now();
  else delete state.read[id];
  localStorage.setItem(KEYS.read, JSON.stringify(state.read));
}

function pruneReadMarks() {
  // Forget read marks older than 120 days, so storage doesn't grow forever.
  const cutoff = Date.now() - 120 * 24 * 3600 * 1000;
  let changed = false;
  for (const [id, when] of Object.entries(state.read)) {
    if (when < cutoff) {
      delete state.read[id];
      changed = true;
    }
  }
  if (changed) localStorage.setItem(KEYS.read, JSON.stringify(state.read));
}

/* Updates one story's Save and Read buttons wherever it's shown,
   without redrawing whole lists (so the page doesn't jump). */
function refreshButtons(id) {
  const item = state.known.get(id) || state.saved[id];
  if (!item) return;
  const sel = CSS.escape(id);
  for (const btn of document.querySelectorAll(`[data-save="${sel}"]`)) {
    btn.replaceWith(saveButton(item, btn.dataset.compact === '1'));
  }
  for (const btn of document.querySelectorAll(`[data-read-toggle="${sel}"]`)) {
    btn.replaceWith(readButton(item, btn.dataset.compact === '1'));
  }
  for (const node of document.querySelectorAll(`[data-read-id="${sel}"], [data-save="${sel}"]`)) {
    const card = node.closest('.card');
    if (card) card.classList.toggle('read', isRead(item));
  }
  renderCatchupBanner();
}

/* ================================================================ history */

async function openHistoryHome() {
  const body = $('#history-body');
  state.history.mode = 'days';
  $('#history-search').value = '';
  if (!state.history.index) {
    body.replaceChildren(emptyMessage('Loading past days…'));
    try {
      state.history.index = await loadJSON('data/archive/index.json');
    } catch {
      body.replaceChildren(emptyMessage('Could not load the history. Offline, it only works for days you\'ve opened before.'));
      return;
    }
  }
  if (state.history.mode !== 'days') return; // the user moved on while loading
  const days = state.history.index.days || [];
  if (!days.length) {
    body.replaceChildren(emptyMessage('No history yet. It builds up one day at a time.'));
    return;
  }
  body.replaceChildren(
    el('h3', { class: 'section-title' }, 'Past days'),
    el('div', { class: 'day-list' }, ...days.map((d) => el('button', { type: 'button', class: 'day', dataset: { day: d.date } },
      el('span', {}, new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })),
      el('span', { class: 'muted small' }, `${d.count} ${d.count === 1 ? 'story' : 'stories'} ›`)))));
}

function historyHeader(title, subtitle) {
  return el('div', { class: 'history-head' },
    el('button', { type: 'button', class: 'btn-ghost small', dataset: { historyBack: '1' } }, '← Back'),
    el('div', {}, el('h3', { class: 'section-title' }, title), subtitle ? el('div', { class: 'muted small' }, subtitle) : null));
}

async function openDay(day) {
  const body = $('#history-body');
  state.history.mode = 'day';
  $('#history-search').value = '';
  body.replaceChildren(emptyMessage('Loading…'));
  window.scrollTo(0, 0);
  try {
    const data = await loadJSON(`data/archive/${day}.json`);
    const list = el('div', { class: 'list' });
    body.replaceChildren(historyHeader(formatDate(day), `${(data.items || []).length} ${(data.items || []).length === 1 ? 'story' : 'stories'}, hottest first`), list);
    renderList(list, data.items || [], 'Nothing saved for this day.');
  } catch {
    body.replaceChildren(historyHeader(formatDate(day)), emptyMessage('Could not load this day. Are you offline?'));
  }
}

async function openDigest(type, key) {
  const body = $('#history-body');
  state.history.mode = 'digest';
  body.replaceChildren(emptyMessage('Loading…'));
  window.scrollTo(0, 0);
  try {
    if (!state.history.digests) state.history.digests = await loadJSON('data/digests/index.json');
    const options = (state.history.digests.digests || []).filter((d) => d.type === type);
    if (!options.length) throw new Error('none yet');
    const chosen = options.find((d) => d.key === key) || options[0];
    const data = await loadJSON(`data/digests/${chosen.key}.json`);
    const picker = el('select', { class: 'digest-picker', 'aria-label': `Choose a ${type}`, dataset: { digestType: type } },
      ...options.map((d) => el('option', { value: d.key, selected: d.key === chosen.key }, d.label)));
    const list = el('div', { class: 'list' });
    body.replaceChildren(
      historyHeader(`🏆 Top 10 of the ${type}`, `${formatDate(chosen.from)} to ${formatDate(chosen.to)}`),
      picker, list);
    renderList(list, data.items || [], 'No stories yet.', { ranked: true });
  } catch {
    body.replaceChildren(historyHeader(`Top 10 of the ${type}`), emptyMessage('No Top 10 yet. It appears after the next collection.'));
  }
}

let searchTimer = null;

async function searchHistory(query) {
  const body = $('#history-body');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return openHistoryHome();
  state.history.mode = 'search';

  if (!state.history.search) {
    body.replaceChildren(emptyMessage('Loading the archive…'));
    try {
      if (!state.history.index) state.history.index = await loadJSON('data/archive/index.json');
      const months = [...new Set((state.history.index.days || []).map((d) => d.date.slice(0, 7)))];
      const results = await Promise.allSettled(months.map((m) => loadJSON(`data/archive/search-${m}.json`)));
      state.history.search = results
        .filter((r) => r.status === 'fulfilled')
        .flatMap((r) => r.value.items || []);
    } catch {
      body.replaceChildren(emptyMessage('Could not load the archive. Are you offline?'));
      return;
    }
  }
  if ($('#history-search').value.trim().toLowerCase() !== query.trim().toLowerCase()) return; // typed more since

  // Each row is [id, date, title, category, heat, url].
  const hits = state.history.search.filter((row) => {
    const title = String(row[2]).toLowerCase();
    return words.every((w) => title.includes(w));
  });
  const shown = hits.slice(0, 100);
  body.replaceChildren(
    el('p', { class: 'muted small' }, hits.length
      ? `${hits.length} ${hits.length === 1 ? 'story' : 'stories'} found${hits.length > shown.length ? ', showing the newest 100' : ''}. Tap a date to open that day.`
      : 'Nothing found in the archive.'),
    el('div', { class: 'list links' }, ...shown.map(([id, date, title, category, heat, url]) => el('article', { class: `card${state.read[id] ? ' read' : ''}` },
      el('div', { class: 'link-main' },
        el('h3', {}, safeUrl(url) ? el('a', { href: safeUrl(url), target: '_blank', rel: 'noopener noreferrer', dataset: { readId: id } }, title) : title),
        el('div', { class: 'meta' },
          el('span', { class: `tag tag-${catClass(category || 'News')}` }, category || 'News'), ' ',
          el('button', { type: 'button', class: 'link-btn', dataset: { day: date } }, formatDate(date)),
          ` · 🌡 ${heat}`))))));
}

/* ================================================================ saved
   Saving, notes, tags and the rest of the Mine tab live in mine.js. */

/* ================================================================ learn */

function termId(term) {
  return 'term-' + term.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

const LEVEL_NAMES = { basic: 'Basic', intermediate: 'Intermediate', advanced: 'Advanced' };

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
      el('dt', {}, e.term, ' ', el('span', { class: 'level-pill' }, LEVEL_NAMES[e.level || 'basic']),
        isUnderstood(e.term) ? el('button', { type: 'button', class: 'known-pill', dataset: { underlineAgain: e.term }, title: 'You marked this as understood. Tap to underline it again.' }, '✓ Known ↩') : null),
      el('dd', {}, e.explanation),
      extra.length ? el('dd', { class: 'aka' }, `Also: ${extra.join(', ')}`) : null);
  }));
}

/* ================================================================ pop-ups */

let currentTerm = null;
let lastFocus = null;

// body can be plain text or a ready-made piece of page (a DOM node).
function openSheet(title, body, { term = null } = {}) {
  currentTerm = term;
  lastFocus = document.activeElement;
  $('#sheet-title').textContent = title;
  if (typeof body === 'string') $('#sheet-body').replaceChildren(el('p', {}, body));
  else $('#sheet-body').replaceChildren(body);
  $('#sheet-learn').hidden = !term;
  $('#sheet-know').hidden = !term;
  $('#settings').hidden = true;
  $('#sheet').hidden = false;
  $('#sheet-backdrop').hidden = false;
  $('#sheet-close').focus();
}

function openTerm(termName, { count = true } = {}) {
  const entry = state.glossary.find((e) => e.term === termName);
  if (!entry) return;
  if (count) recordTermTap(entry.term);
  openSheet(entry.term, entry.explanation, { term: entry });
}

function openSettings() {
  lastFocus = document.activeElement;
  $('#sheet').hidden = true;
  $('#settings').hidden = false;
  $('#sheet-backdrop').hidden = false;
  $('#settings-close').focus();
}

function closeSheets() {
  $('#sheet').hidden = true;
  $('#settings').hidden = true;
  $('#sheet-backdrop').hidden = true;
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}

function goToTerm(entry) {
  closeSheets();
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

/* ================================================================ views */

function renderAll() {
  renderFeed();
  renderMine();
  renderGlossary();
  renderLearnExtras();
  if (state.view === 'history') rerenderHistory();
}

// Re-opens whatever History was showing, e.g. after changing the layout.
function rerenderHistory() {
  const q = $('#history-search').value.trim();
  if (q) return searchHistory(q);
  if (state.history.mode === 'digest') {
    const picker = document.querySelector('.digest-picker');
    if (picker) return openDigest(picker.dataset.digestType, picker.value);
  }
  if (state.history.mode === 'day') {
    const day = document.querySelector('#history-body .history-head');
    if (day && state.history.lastDay) return openDay(state.history.lastDay);
  }
  return openHistoryHome();
}

function showView(view) {
  state.view = view;
  for (const v of ['feed', 'history', 'reddit', 'saved', 'learn']) {
    $(`#view-${v}`).hidden = v !== view;
  }
  for (const tab of document.querySelectorAll('.tab')) {
    if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (view === 'history' && state.history.mode === 'days') openHistoryHome();
  if (view === 'reddit') renderReddit();
  window.scrollTo(0, 0);
}

/* ================================================================ events */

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

  $('#sort').addEventListener('change', (e) => changeSetting('sort', e.target.value));

  document.querySelector('.tabbar').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab) showView(tab.dataset.view);
  });

  $('#history-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => searchHistory(e.target.value), 250);
  });

  // One listener for buttons and links anywhere in the page.
  document.addEventListener('click', (e) => {
    const t = e.target;
    const save = t.closest('[data-save]');
    if (save) return toggleSave(save.dataset.save);

    const readToggle = t.closest('[data-read-toggle]');
    if (readToggle) {
      const id = readToggle.dataset.readToggle;
      markRead(id, !state.read[id]);
      return refreshButtons(id);
    }

    // Opening a story's link marks it as read (the link still opens).
    const readLink = t.closest('a[data-read-id]');
    if (readLink) {
      markRead(readLink.dataset.readId, true);
      setTimeout(() => refreshButtons(readLink.dataset.readId), 300);
      return;
    }

    // Underlined words in stories count as look-ups; chips in Learn don't.
    const term = t.closest('[data-term]');
    if (term) return openTerm(term.dataset.term, { count: term.classList.contains('term') });

    const hype = t.closest('[data-hype]');
    if (hype) {
      const h = HYPE[hype.dataset.hype];
      return openSheet(`${h.icon} ${h.label}`, h.explain);
    }

    const win = t.closest('[data-window]');
    if (win) return setWindow(win.dataset.window);

    const catchup = t.closest('[data-catchup]');
    if (catchup) {
      state.catchup = catchup.dataset.catchup === 'on';
      state.window = 'latest';
      state.category = 'All';
      renderFeed();
      return window.scrollTo(0, 0);
    }

    const setting = t.closest('[data-setting] button');
    if (setting) return changeSetting(setting.parentElement.dataset.setting, setting.dataset.value);

    const day = t.closest('[data-day]');
    if (day) {
      state.history.lastDay = day.dataset.day;
      return openDay(day.dataset.day);
    }

    const digest = t.closest('[data-digest]');
    if (digest) {
      $('#history-search').value = '';
      return openDigest(digest.dataset.digest);
    }

    if (t.closest('[data-history-back]')) return openHistoryHome();
  });

  document.addEventListener('change', (e) => {
    const picker = e.target.closest('.digest-picker');
    if (picker) openDigest(picker.dataset.digestType, picker.value);
  });

  $('#learn-search').addEventListener('input', renderGlossary);
  $('#settings-btn').addEventListener('click', openSettings);
  $('#settings-close').addEventListener('click', closeSheets);
  $('#sheet-close').addEventListener('click', closeSheets);
  $('#sheet-backdrop').addEventListener('click', closeSheets);
  $('#sheet-learn').addEventListener('click', () => currentTerm && goToTerm(currentTerm));
  $('#sheet-know').addEventListener('click', () => {
    if (!currentTerm) return;
    const term = currentTerm.term;
    closeSheets();
    setUnderstood(term, true);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#sheet-backdrop').hidden) closeSheets();
  });
}

/* ================================================================ start */

async function start() {
  applySettings();
  setupVisits();
  pruneReadMarks();
  setupEvents();
  startMine();
  startExtras();
  setupReddit();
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

// Wait until mine.js, extras.js and reddit.js have loaded too.
document.addEventListener('DOMContentLoaded', start);
