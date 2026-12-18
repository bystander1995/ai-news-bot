/* AI News Reader: Reddit (links only). Loaded after app.js.

   Reddit no longer lets apps read its posts for free (RSS ended on
   13 Nov 2026 and new API access closed on 31 Oct 2026), so this tab only
   LINKS to Reddit: nothing is downloaded from it. Tapping a subreddit opens
   its top posts for the chosen time in the Reddit app (or the website).

   The list of subreddits is data/subreddits.json: edit it to add or remove one.

   Sections: links · Reddit tab · "On Reddit" button · events */

'use strict';

/* ================================================================ links */

const REDDIT = 'https://www.reddit.com';

const REDDIT_WINDOWS = [
  { key: 'hot', label: 'Hot now' },
  { key: 'day', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'year', label: 'This year' },
  { key: 'all', label: 'All time' },
];

const redditState = { groups: null, failed: false, window: 'week', query: '' };

const cleanSub = (name) => String(name).replace(/^\/?r\//i, '').replace(/[^A-Za-z0-9_]/g, '');

function subredditUrl(name, win) {
  const sub = encodeURIComponent(cleanSub(name));
  return win === 'hot' ? `${REDDIT}/r/${sub}/hot/` : `${REDDIT}/r/${sub}/top/?t=${win}`;
}

function redditSearchUrl(query, win = 'all') {
  const params = new URLSearchParams({ q: query });
  if (win !== 'hot') {
    params.set('sort', 'top');
    params.set('t', win);
  }
  return `${REDDIT}/search/?${params}`;
}

/* ================================================================ Reddit tab */

async function loadSubreddits() {
  if (redditState.groups || redditState.failed) return;
  try {
    const data = await loadJSON('data/subreddits.json');
    redditState.groups = (data.groups || [])
      .map((g) => ({ name: g.name, subreddits: (g.subreddits || []).filter((s) => s && cleanSub(s.name)) }))
      .filter((g) => g.subreddits.length);
  } catch {
    redditState.failed = true;
  }
}

async function renderReddit() {
  const box = $('#reddit-list');
  if (!box) return;
  for (const btn of document.querySelectorAll('[data-reddit-window]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.redditWindow === redditState.window));
  }
  if (!redditState.groups && !redditState.failed) {
    box.replaceChildren(emptyMessage('Loading…'));
    await loadSubreddits();
  }
  if (!redditState.groups) {
    box.replaceChildren(emptyMessage('Could not load the list of subreddits. Are you offline?'));
    return;
  }
  const win = REDDIT_WINDOWS.find((w) => w.key === redditState.window) || REDDIT_WINDOWS[2];
  const q = redditState.query.trim().toLowerCase();
  const groups = redditState.groups.map((g) => ({
    name: g.name,
    subreddits: g.subreddits.filter((s) => !q || `${s.name} ${s.about || ''} ${g.name}`.toLowerCase().includes(q)),
  })).filter((g) => g.subreddits.length);

  const searchRow = q
    ? el('a', { class: 'btn reddit-search-all', href: redditSearchUrl(redditState.query.trim(), win.key), target: '_blank', rel: 'noopener noreferrer' },
      `🔎 Search all of Reddit for "${redditState.query.trim()}" (${win.label.toLowerCase()}) ↗`)
    : null;

  box.replaceChildren(
    ...(searchRow ? [searchRow] : []),
    ...(groups.length ? groups.map((g) => el('section', { class: 'reddit-group' },
      el('h3', { class: 'section-title' }, `${g.name} (${g.subreddits.length})`),
      el('div', { class: 'list' }, ...g.subreddits.map((s) => {
        const name = cleanSub(s.name);
        return el('a', {
          class: 'card reddit-card', href: subredditUrl(name, win.key), target: '_blank', rel: 'noopener noreferrer',
          'aria-label': `r/${name}: ${win.label.toLowerCase()}. ${s.about || ''}`,
        },
        el('div', { class: 'reddit-name' }, el('strong', {}, `r/${name}`), el('span', { class: 'muted small' }, `${win.label} ↗`)),
        s.about ? el('p', { class: 'reddit-about' }, s.about) : null);
      })))) : [emptyMessage('No subreddits match.')]));
}

/* ================================================================ "On Reddit" button
   On each story: searches Reddit for the story's title, to find the discussion. */

function redditStoryLink(item) {
  const title = String(item.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title) return null;
  return el('a', {
    class: 'reddit-link', href: redditSearchUrl(title), target: '_blank', rel: 'noopener noreferrer',
    title: 'Search Reddit for this story', 'aria-label': `Search Reddit for "${title}"`,
  }, '🔎 On Reddit');
}

/* ================================================================ events */

function setupReddit() {
  document.addEventListener('click', (e) => {
    const win = e.target.closest('[data-reddit-window]');
    if (!win) return;
    redditState.window = win.dataset.redditWindow;
    renderReddit();
  });
  $('#reddit-search').addEventListener('input', (e) => {
    redditState.query = e.target.value;
    renderReddit();
  });
}
