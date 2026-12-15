/* AI News Reader: personal tools (Phase 3). Loaded after app.js.

   Everything here is stored ON THIS DEVICE ONLY, in localStorage:
   - notes and tags on saved stories, and when you saved them
   - the "Things to try" shelf
   - "Did it matter?" answers, used to gently lift similar stories in Hottest
   - your predictions and how they turned out
   - which glossary words you tapped and which you marked "I understand this"
   - backup: download all of it as one file, and restore it on any phone

   Sections: storage · saved notes and tags · things to try · did it matter ·
   predictions · jargon radar · reminders · backup · Mine tab · events */

'use strict';

const DAY_MS = 24 * 3600 * 1000;

const mine = {
  meta: readStore(KEYS.mine, {}), //            id -> { savedAt, note, tags, matter, askAfter }
  tries: readStore(KEYS.tries, {}), //          id -> { item, status, addedAt, updatedAt }
  predictions: readStore(KEYS.predictions, { list: [] }),
  terms: readStore(KEYS.terms, { taps: {}, understood: [] }),
  section: 'saved', //                          which part of the Mine tab is open
  tag: null, //                                 tag filter in Saved
  editing: null, //                             id of the saved story whose note is open
  backupMessage: null, //                       last message shown in Backup
};

/* ================================================================ storage */

function saveMine(which) {
  const key = { meta: KEYS.mine, tries: KEYS.tries, predictions: KEYS.predictions, terms: KEYS.terms }[which];
  localStorage.setItem(key, JSON.stringify(mine[which]));
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

// Saved stories from the first version have no "saved on" date: start the clock now.
function migrateSaved() {
  let changed = false;
  for (const id of Object.keys(state.saved)) {
    if (!mine.meta[id]) {
      mine.meta[id] = { savedAt: Date.now() };
      changed = true;
    }
  }
  if (changed) saveMine('meta');
}

/* ================================================================ saved notes and tags */

function toggleSave(id) {
  if (state.saved[id]) {
    const meta = mine.meta[id];
    if (meta && meta.note && !confirm('Remove this story from Saved? Your note on it will be deleted too.')) return;
    delete state.saved[id];
    delete mine.meta[id];
  } else {
    const item = state.known.get(id) || (mine.tries[id] && mine.tries[id].item);
    if (!item) return;
    // Store a full copy, so saved items stay even after the feed changes.
    state.saved[id] = { ...item };
    mine.meta[id] = { savedAt: Date.now() };
  }
  localStorage.setItem(KEYS.saved, JSON.stringify(state.saved));
  saveMine('meta');
  matterCache = null;
  refreshButtons(id);
  renderSaved();
}

function allTags() {
  const tags = new Set();
  for (const id of Object.keys(state.saved)) for (const t of (mine.meta[id] && mine.meta[id].tags) || []) tags.add(t);
  return [...tags].sort((a, b) => a.localeCompare(b));
}

function parseTags(text) {
  return [...new Set(String(text).split(',').map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean))].slice(0, 10);
}

const MATTER_LABELS = { yes: '👍 It mattered', bit: '🤏 Mattered a bit', no: '👎 Didn\'t matter' };

function noteBlock(item) {
  const meta = mine.meta[item.id] || {};
  if (mine.editing === item.id) {
    return el('form', { class: 'note-editor', dataset: { noteForm: item.id } },
      el('label', { class: 'small muted', htmlFor: `note-${item.id}` }, 'Your note'),
      el('textarea', { id: `note-${item.id}`, name: 'note', rows: 3, maxLength: 2000, placeholder: 'Why you saved it, what to do next…', value: meta.note || '' }),
      el('label', { class: 'small muted', htmlFor: `tags-${item.id}` }, 'Tags (separate with commas)'),
      el('input', { id: `tags-${item.id}`, name: 'tags', type: 'text', placeholder: 'e.g. work, try later', value: (meta.tags || []).join(', '), autocomplete: 'off' }),
      el('div', { class: 'row' },
        el('button', { type: 'submit', class: 'btn small' }, 'Save note'),
        el('button', { type: 'button', class: 'btn-ghost small', dataset: { noteCancel: item.id } }, 'Cancel')));
  }
  const saved = meta.savedAt ? `Saved ${formatDate(new Date(meta.savedAt).toISOString())}` : '';
  return el('div', { class: 'mine-extra' },
    meta.note ? el('p', { class: 'note' }, '📝 ', meta.note) : null,
    meta.tags && meta.tags.length
      ? el('div', { class: 'tag-row' }, ...meta.tags.map((t) => el('button', { type: 'button', class: 'mytag', dataset: { tagFilter: t } }, `#${t}`)))
      : null,
    el('div', { class: 'row row-between' },
      el('span', { class: 'muted small' }, [saved, meta.matter ? MATTER_LABELS[meta.matter] : ''].filter(Boolean).join(' · ')),
      el('button', { type: 'button', class: 'btn-ghost small', dataset: { noteEdit: item.id } }, meta.note || (meta.tags && meta.tags.length) ? '✏️ Edit note' : '✏️ Add note')));
}

function renderSaved() {
  const box = $('#mine-saved');
  if (!box) return;
  const q = ($('#saved-search') && $('#saved-search').value.trim().toLowerCase()) || '';
  const tags = allTags();
  if (mine.tag && !tags.includes(mine.tag)) mine.tag = null;

  let items = Object.values(state.saved).filter((item) => {
    const meta = mine.meta[item.id] || {};
    if (mine.tag && !(meta.tags || []).includes(mine.tag)) return false;
    if (!q) return true;
    return [item.title, item.summary, item.source, item.category, meta.note, (meta.tags || []).join(' ')]
      .join(' ').toLowerCase().includes(q);
  });
  items.sort((a, b) => ((mine.meta[b.id] || {}).savedAt || 0) - ((mine.meta[a.id] || {}).savedAt || 0)
    || String(b.date).localeCompare(String(a.date)));

  $('#saved-tags').replaceChildren(...(tags.length
    ? [null, ...tags].map((t) => el('button', { type: 'button', class: 'chip small-chip', 'aria-pressed': String(mine.tag === t), dataset: { tagFilter: t || '' } }, t ? `#${t}` : 'All'))
    : []));

  const list = $('#saved-list');
  renderList(list, items, Object.keys(state.saved).length
    ? 'No saved stories match.'
    : 'Nothing saved yet. Tap ☆ Save on any story to keep it here. You can then add notes and tags.');
  for (const card of list.querySelectorAll('.card')) {
    const id = card.querySelector('[data-save]') && card.querySelector('[data-save]').dataset.save;
    const item = id && state.saved[id];
    if (item) card.append(noteBlock(item));
  }
  $('#mine-count-saved').textContent = Object.keys(state.saved).length || '';
  if (mine.editing) {
    const box2 = document.querySelector(`[data-note-form="${CSS.escape(mine.editing)}"] textarea`);
    if (box2 && document.activeElement !== box2) box2.focus();
  }
}

/* ================================================================ things to try */

const TRY_STATUS = {
  todo: { label: 'To try', icon: '🧪' },
  tried: { label: 'Tried', icon: '👀' },
  worked: { label: 'Worked', icon: '✅' },
  failed: { label: 'Didn\'t work', icon: '❌' },
};

function tryButton(item, compact) {
  const onShelf = Boolean(mine.tries[item.id]);
  return el('button', {
    type: 'button',
    class: 'try-btn',
    'aria-pressed': String(onShelf),
    'aria-label': onShelf ? `Remove "${item.title}" from Things to try` : `Add "${item.title}" to Things to try`,
    title: onShelf ? 'On your "Things to try" shelf. Tap to remove.' : 'Add to "Things to try"',
    dataset: { tryToggle: item.id, compact: compact ? '1' : '' },
  }, compact ? '🧪' : (onShelf ? '🧪 On shelf' : '🧪 Try'));
}

function refreshTryButtons(id) {
  const item = state.known.get(id) || (mine.tries[id] && mine.tries[id].item) || state.saved[id];
  if (!item) return;
  for (const btn of document.querySelectorAll(`[data-try-toggle="${CSS.escape(id)}"]`)) {
    btn.replaceWith(tryButton(item, btn.dataset.compact === '1'));
  }
}

function toggleTry(id) {
  if (mine.tries[id]) {
    delete mine.tries[id];
  } else {
    const item = state.known.get(id) || state.saved[id];
    if (!item) return;
    // A small copy is enough for the shelf.
    const { id: itemId, title, url, category, source, date, summary, ai_summary } = item;
    mine.tries[id] = { item: { id: itemId, title, url, category, source, date, summary, ai_summary }, status: 'todo', addedAt: Date.now(), updatedAt: Date.now() };
  }
  saveMine('tries');
  refreshTryButtons(id);
  renderTries();
}

function setTryStatus(id, status) {
  if (!mine.tries[id] || !TRY_STATUS[status]) return;
  mine.tries[id].status = status;
  mine.tries[id].updatedAt = Date.now();
  saveMine('tries');
  renderTries();
}

function renderTries() {
  const box = $('#mine-tries');
  if (!box) return;
  const entries = Object.values(mine.tries);
  const counts = Object.fromEntries(Object.keys(TRY_STATUS).map((s) => [s, entries.filter((e) => e.status === s).length]));
  $('#mine-count-tries').textContent = counts.todo || '';

  if (!entries.length) {
    box.replaceChildren(emptyMessage('Your shelf is empty. Tap 🧪 Try on a story about a tool, tip or model you want to try out.'));
    return;
  }
  const groups = Object.entries(TRY_STATUS).map(([status, info]) => {
    const list = entries.filter((e) => e.status === status).sort((a, b) => b.updatedAt - a.updatedAt);
    if (!list.length) return null;
    return el('section', { class: 'try-group' },
      el('h3', { class: 'section-title' }, `${info.icon} ${info.label} (${list.length})`),
      ...list.map(({ item, status: current }) => el('article', { class: 'card try-card' },
        el('div', { class: 'row row-between' },
          el('span', { class: `tag tag-${catClass(item.category || 'News')}` }, item.category || 'News'),
          el('button', { type: 'button', class: 'btn-ghost small', 'aria-label': `Remove "${item.title}" from the shelf`, dataset: { tryToggle: item.id } }, '✕')),
        el('h3', {}, safeUrl(item.url)
          ? el('a', { href: safeUrl(item.url), target: '_blank', rel: 'noopener noreferrer', dataset: { readId: item.id } }, item.title)
          : item.title),
        el('div', { class: 'segmented try-status', role: 'group', 'aria-label': 'How did it go?' },
          ...Object.entries(TRY_STATUS).map(([s, i]) => el('button', {
            type: 'button', 'aria-pressed': String(s === current), dataset: { tryStatus: s, tryId: item.id },
          }, i.label))))));
  });
  const done = counts.worked + counts.failed;
  box.replaceChildren(
    el('p', { class: 'muted small' }, `${counts.todo} to try · ${counts.tried} tried · ${counts.worked} worked · ${counts.failed} didn't work`
      + (done ? ` · ${Math.round((counts.worked / done) * 100)}% success` : '')),
    ...groups.filter(Boolean));
}

/* ================================================================ did it matter

   30 days after you save a story, the app asks if it turned out to matter.
   Your answers build a small score per category and per source. In Hottest,
   stories like the ones that mattered get a small lift and a ⭐ mark. */

const MATTER_VALUE = { yes: 1, bit: 0.5, no: -0.5 };
const MATTER_MIN_ANSWERS = 3;

function highlightsOn() {
  return state.settings.highlights !== 'off';
}

let matterCache = null;

function matterScores() {
  if (matterCache) return matterCache;
  const cats = {};
  const sources = {};
  let answers = 0;
  for (const [id, meta] of Object.entries(mine.meta)) {
    const item = state.saved[id];
    if (!item || !meta.matter) continue;
    answers++;
    const v = MATTER_VALUE[meta.matter] || 0;
    cats[item.category] = (cats[item.category] || 0) + v;
    for (const s of String(item.source || '').split(' · ').filter(Boolean)) sources[s] = (sources[s] || 0) + v;
  }
  matterCache = { cats, sources, answers };
  return matterCache;
}

// Extra heat (between -10 and +15) for stories like ones that mattered to you.
function personalBoost(item) {
  if (!highlightsOn()) return 0;
  const { cats, sources, answers } = matterScores();
  if (answers < MATTER_MIN_ANSWERS) return 0;
  const cat = cats[item.category] || 0;
  const src = Math.max(0, ...String(item.source || '').split(' · ').map((s) => sources[s] || 0));
  return Math.max(-10, Math.min(15, Math.round((cat + src) * 3)));
}

function likelyToMatter(item) {
  return personalBoost(item) >= 5;
}

function dueCheckIns() {
  if (!highlightsOn()) return [];
  const now = Date.now();
  return Object.entries(mine.meta)
    .filter(([id, m]) => state.saved[id] && !m.matter && m.savedAt && now - m.savedAt >= 30 * DAY_MS && (!m.askAfter || m.askAfter <= now))
    .map(([id, m]) => ({ item: state.saved[id], meta: m }))
    .sort((a, b) => a.meta.savedAt - b.meta.savedAt);
}

function answerMatter(id, answer) {
  const meta = mine.meta[id];
  if (!meta) return;
  if (answer === 'later') meta.askAfter = Date.now() + 7 * DAY_MS;
  else meta.matter = answer;
  saveMine('meta');
  matterCache = null;
  renderFeed();
  renderSaved();
}

/* ================================================================ predictions */

const RESULT_LABELS = { right: '✅ Right', partly: '🤏 Partly', wrong: '❌ Wrong' };
const RESULT_VALUE = { right: 1, partly: 0.5, wrong: 0 };

function addPrediction(text, checkOn) {
  text = String(text).trim().slice(0, 500);
  if (!text) return false;
  mine.predictions.list.push({
    id: `p${Date.now().toString(36)}`,
    text,
    made: today(),
    checkOn: /^\d{4}-\d{2}-\d{2}$/.test(checkOn) ? checkOn : addDays(today(), 90),
    result: null,
  });
  saveMine('predictions');
  return true;
}

function findPrediction(id) {
  return mine.predictions.list.find((p) => p.id === id);
}

function resolvePrediction(id, result) {
  const p = findPrediction(id);
  if (!p) return;
  if (result === 'later') p.checkOn = addDays(today(), 7);
  else if (result === 'reopen') p.result = null;
  else if (RESULT_LABELS[result]) {
    p.result = result;
    p.resolvedOn = today();
  }
  saveMine('predictions');
  renderPredictions();
  renderFeed();
}

function deletePrediction(id) {
  if (!confirm('Delete this prediction?')) return;
  mine.predictions.list = mine.predictions.list.filter((p) => p.id !== id);
  saveMine('predictions');
  renderPredictions();
  renderFeed();
}

function duePredictions() {
  const t = today();
  return mine.predictions.list.filter((p) => !p.result && p.checkOn <= t).sort((a, b) => a.checkOn.localeCompare(b.checkOn));
}

function predictionScore() {
  const done = mine.predictions.list.filter((p) => p.result);
  if (!done.length) return null;
  const points = done.reduce((t, p) => t + (RESULT_VALUE[p.result] || 0), 0);
  return { checked: done.length, percent: Math.round((points / done.length) * 100) };
}

function resultButtons(p) {
  return el('div', { class: 'row wrap' },
    ...Object.entries(RESULT_LABELS).map(([r, label]) =>
      el('button', { type: 'button', class: 'btn-ghost small', dataset: { predict: r, predictId: p.id } }, label)),
    el('button', { type: 'button', class: 'btn-ghost small', dataset: { predict: 'later', predictId: p.id } }, 'Ask in a week'));
}

function renderPredictions() {
  const box = $('#mine-predictions');
  if (!box) return;
  const dateInput = $('#prediction-date');
  if (dateInput && !dateInput.value) dateInput.value = addDays(today(), 90);
  if (dateInput) dateInput.min = addDays(today(), 1);

  const score = predictionScore();
  const t = today();
  const open = mine.predictions.list.filter((p) => !p.result).sort((a, b) => a.checkOn.localeCompare(b.checkOn));
  const done = mine.predictions.list.filter((p) => p.result).sort((a, b) => String(b.resolvedOn).localeCompare(String(a.resolvedOn)));
  $('#mine-count-predictions').textContent = duePredictions().length || '';

  const row = (p) => el('article', { class: `card prediction${p.result ? ' done' : ''}` },
    el('p', { class: 'prediction-text' }, `🔮 ${p.text}`),
    el('div', { class: 'meta' }, `Made ${formatDate(p.made)} · `, p.result
      ? `${RESULT_LABELS[p.result]} (checked ${formatDate(p.resolvedOn)})`
      : (p.checkOn <= t ? el('strong', {}, 'Due now') : `Check on ${formatDate(p.checkOn)}`)),
    !p.result && p.checkOn <= t ? resultButtons(p) : null,
    el('div', { class: 'row' },
      p.result ? el('button', { type: 'button', class: 'link-btn small', dataset: { predict: 'reopen', predictId: p.id } }, 'Change answer') : null,
      el('button', { type: 'button', class: 'link-btn small danger', dataset: { predictDelete: p.id } }, 'Delete')));

  box.replaceChildren(
    el('p', { class: 'score' }, score
      ? `Your score: right ${score.percent}% of the time (${score.checked} checked; "partly" counts as half).`
      : 'No predictions checked yet. Your score appears after the first one is due.'),
    open.length ? el('h3', { class: 'section-title' }, `Waiting (${open.length})`) : null,
    ...open.map(row),
    done.length ? el('h3', { class: 'section-title' }, `Checked (${done.length})`) : null,
    ...done.map(row),
    !mine.predictions.list.length ? emptyMessage('No predictions yet. Write one above, for example "An open model will beat the top closed model by June".') : null);
}

/* ================================================================ jargon radar */

function isUnderstood(term) {
  return mine.terms.understood.includes(term);
}

function recordTermTap(term) {
  const now = Date.now();
  const entry = mine.terms.taps[term] || { first: now, count: 0 };
  entry.count++;
  entry.last = now;
  mine.terms.taps[term] = entry;
  saveMine('terms');
}

function setUnderstood(term, understood) {
  const list = mine.terms.understood.filter((t) => t !== term);
  if (understood) list.push(term);
  mine.terms.understood = list;
  saveMine('terms');
  buildTermMatcher();
  renderAll();
}

function newWordsThisWeek() {
  const weekAgo = Date.now() - 7 * DAY_MS;
  return Object.entries(mine.terms.taps)
    .filter(([, t]) => t.first >= weekAgo)
    .sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last)
    .map(([term, t]) => ({ term, count: t.count }));
}

/* ================================================================ reminders (feed) */

function renderReminders() {
  const box = $('#reminders');
  if (!box) return;
  const cards = [];

  const prediction = duePredictions()[0];
  if (prediction) {
    cards.push(el('div', { class: 'reminder' },
      el('p', {}, el('strong', {}, '🔮 Prediction check: '), `On ${formatDate(prediction.made)} you predicted: "${prediction.text}". Were you right?`),
      resultButtons(prediction)));
  }

  const checkIn = dueCheckIns()[0];
  if (checkIn) {
    const days = Math.round((Date.now() - checkIn.meta.savedAt) / DAY_MS);
    cards.push(el('div', { class: 'reminder' },
      el('p', {}, el('strong', {}, '🤔 Did it matter? '), `${days} days ago you saved "${checkIn.item.title}". Looking back, did it matter to you?`),
      el('div', { class: 'row wrap' },
        el('button', { type: 'button', class: 'btn-ghost small', dataset: { matter: 'yes', matterId: checkIn.item.id } }, '👍 Yes'),
        el('button', { type: 'button', class: 'btn-ghost small', dataset: { matter: 'bit', matterId: checkIn.item.id } }, '🤏 A bit'),
        el('button', { type: 'button', class: 'btn-ghost small', dataset: { matter: 'no', matterId: checkIn.item.id } }, '👎 No'),
        el('button', { type: 'button', class: 'link-btn small', dataset: { matter: 'later', matterId: checkIn.item.id } }, 'Ask later'))));
  }
  box.hidden = !cards.length;
  box.replaceChildren(...cards);
}

/* ================================================================ backup */

const BACKUP_KEYS = ['saved', 'read', 'settings', 'mine', 'tries', 'predictions', 'terms'];

function downloadBackup() {
  const data = {};
  for (const k of BACKUP_KEYS) {
    const raw = localStorage.getItem(KEYS[k]);
    if (raw) data[k] = JSON.parse(raw);
  }
  const backup = { app: 'ai-news-reader', version: 1, exportedAt: new Date().toISOString(), data };
  const blob = new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: `ai-news-backup-${today()}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  localStorage.setItem(KEYS.lastBackup, new Date().toISOString());
  renderBackup('✅ Backup downloaded. Keep the file somewhere safe, such as Google Drive or email it to yourself.');
}

async function restoreBackup(file) {
  let backup;
  try {
    backup = JSON.parse(await file.text());
  } catch {
    return renderBackup('⚠️ That file isn\'t a backup from this app (it couldn\'t be read).');
  }
  if (!backup || backup.app !== 'ai-news-reader' || !backup.data || typeof backup.data !== 'object') {
    return renderBackup('⚠️ That file isn\'t a backup from this app.');
  }
  const when = backup.exportedAt ? formatDate(backup.exportedAt, true) : 'an unknown date';
  if (!confirm(`Restore the backup from ${when}? This replaces your saved stories, notes, shelf, predictions and settings on this phone.`)) {
    return renderBackup('Restore cancelled. Nothing was changed.');
  }
  for (const k of BACKUP_KEYS) {
    const value = backup.data[k];
    if (value && typeof value === 'object') localStorage.setItem(KEYS[k], JSON.stringify(value));
    else localStorage.removeItem(KEYS[k]);
  }
  sessionStorage.setItem(KEYS.restored, '1');
  location.reload();
}

function renderBackup(message) {
  const status = $('#backup-status');
  if (!status) return;
  if (message) mine.backupMessage = message;
  message = mine.backupMessage;
  const last = localStorage.getItem(KEYS.lastBackup);
  const counts = [
    `${Object.keys(state.saved).length} saved`,
    `${Object.keys(mine.tries).length} on the shelf`,
    `${mine.predictions.list.length} predictions`,
  ].join(' · ');
  status.replaceChildren(
    message ? el('p', { class: 'backup-msg' }, message) : null,
    el('p', { class: 'muted small' }, `On this phone: ${counts}.`),
    el('p', { class: 'muted small' }, last ? `Last backup: ${formatDate(last, true)}.` : 'No backup made yet on this phone.'));
}

/* ================================================================ Mine tab */

function showMineSection(section) {
  mine.section = section;
  for (const s of ['saved', 'tries', 'predictions', 'backup']) {
    $(`#mine-${s}-wrap`).hidden = s !== section;
  }
  for (const btn of document.querySelectorAll('[data-mine-section]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.mineSection === section));
  }
}

function renderMine() {
  renderSaved();
  renderTries();
  renderPredictions();
  renderBackup();
}

/* ================================================================ events */

function setupMineEvents() {
  document.addEventListener('click', (e) => {
    const t = e.target;
    const section = t.closest('[data-mine-section]');
    if (section) return showMineSection(section.dataset.mineSection);

    const tryToggle = t.closest('[data-try-toggle]');
    if (tryToggle) return toggleTry(tryToggle.dataset.tryToggle);

    const tryStatus = t.closest('[data-try-status]');
    if (tryStatus) return setTryStatus(tryStatus.dataset.tryId, tryStatus.dataset.tryStatus);

    const tagFilter = t.closest('[data-tag-filter]');
    if (tagFilter) {
      mine.tag = tagFilter.dataset.tagFilter || null;
      if (state.view !== 'saved') showView('saved');
      showMineSection('saved');
      return renderSaved();
    }

    const noteEdit = t.closest('[data-note-edit]');
    if (noteEdit) {
      mine.editing = noteEdit.dataset.noteEdit;
      return renderSaved();
    }
    if (t.closest('[data-note-cancel]')) {
      mine.editing = null;
      return renderSaved();
    }

    const matter = t.closest('[data-matter]');
    if (matter) return answerMatter(matter.dataset.matterId, matter.dataset.matter);

    const predict = t.closest('[data-predict]');
    if (predict) return resolvePrediction(predict.dataset.predictId, predict.dataset.predict);

    const predictDelete = t.closest('[data-predict-delete]');
    if (predictDelete) return deletePrediction(predictDelete.dataset.predictDelete);

    const underline = t.closest('[data-underline-again]');
    if (underline) return setUnderstood(underline.dataset.underlineAgain, false);

    if (t.closest('#backup-download')) return downloadBackup();
    if (t.closest('#backup-restore')) return $('#backup-file').click();
  });

  document.addEventListener('submit', (e) => {
    const noteForm = e.target.closest('[data-note-form]');
    if (noteForm) {
      e.preventDefault();
      const id = noteForm.dataset.noteForm;
      const meta = mine.meta[id] || (mine.meta[id] = { savedAt: Date.now() });
      meta.note = noteForm.elements.note.value.trim().slice(0, 2000);
      meta.tags = parseTags(noteForm.elements.tags.value);
      saveMine('meta');
      mine.editing = null;
      return renderSaved();
    }
    if (e.target.id === 'prediction-form') {
      e.preventDefault();
      if (addPrediction($('#prediction-text').value, $('#prediction-date').value)) {
        $('#prediction-text').value = '';
        $('#prediction-date').value = '';
        renderPredictions();
        renderFeed();
      }
    }
  });

  $('#saved-search').addEventListener('input', renderSaved);
  $('#backup-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) restoreBackup(file);
  });
}

function startMine() {
  migrateSaved();
  setupMineEvents();
  showMineSection('saved');
  if (sessionStorage.getItem(KEYS.restored)) {
    sessionStorage.removeItem(KEYS.restored);
    showView('saved');
    showMineSection('backup');
    renderBackup('✅ Backup restored.');
  }
}
