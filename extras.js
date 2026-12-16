/* AI News Reader: extras (Phase 4, plus the Learn tab's jargon radar).
   Loaded after app.js and mine.js.

   - Spoken briefing: the phone reads out today's top stories (title and TL;DR)
     using its own built-in text-to-speech. Free, and works offline.
   - Price and release tracker: model prices from data/tracker.json, which is
     filled in by hand from official pricing pages, with "last checked" dates.
   - "Explain the joke" on meme cards: an AI explanation if the collector made
     one, otherwise a simple guess at the type of joke from its words.
   - Learn extras: new words you looked up this week, words you marked as
     understood, and words in the news the glossary doesn't explain yet.

   Sections: briefing · prices · explain the joke · learn extras · events */

'use strict';

/* ================================================================ briefing */

const BRIEFING_SIZE = 8;

const briefing = {
  stories: [],
  index: 0,
  playing: false,
  run: 0, // bumps on every stop, so late "finished" events from old speech are ignored
};

const canSpeak = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

function pickVoice() {
  const voices = speechSynthesis.getVoices();
  const lang = (navigator.language || 'en-GB').toLowerCase();
  return voices.find((v) => v.lang.toLowerCase() === lang)
    || voices.find((v) => v.lang.toLowerCase().startsWith('en'))
    || null;
}

function briefingText(item, n) {
  const tldr = tldrOf(item);
  const summary = tldr && tldr.text && !/^No summary yet/.test(tldr.text) ? ` ${tldr.text}` : '';
  return `Story ${n}. ${item.title}.${summary}`;
}

function startBriefing() {
  if (!canSpeak()) return;
  briefing.stories = [...state.items].sort((a, b) => (b.heat || 0) - (a.heat || 0)).slice(0, BRIEFING_SIZE);
  if (!briefing.stories.length) return;
  briefing.index = 0;
  $('#briefing').hidden = false;
  document.body.classList.add('has-player');
  speakFrom(0, true);
}

function speakFrom(index, withIntro = false) {
  speechSynthesis.cancel();
  const run = ++briefing.run;
  briefing.index = index;
  briefing.playing = true;
  renderBriefing();

  const parts = [];
  if (withIntro) {
    const when = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    parts.push({ text: `Here's your AI briefing for ${when}. ${briefing.stories.length} stories.`, index });
  }
  // One short utterance per story: long ones get cut off on some Android phones.
  for (let i = index; i < briefing.stories.length; i++) parts.push({ text: briefingText(briefing.stories[i], i + 1), index: i });
  parts.push({ text: 'That\'s the briefing. Open the app for the details.', index: briefing.stories.length - 1, last: true });

  const voice = pickVoice();
  for (const part of parts) {
    const u = new SpeechSynthesisUtterance(part.text);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    }
    u.rate = 1;
    u.onstart = () => {
      if (run !== briefing.run) return;
      briefing.index = part.index;
      renderBriefing();
    };
    u.onend = () => {
      if (run !== briefing.run || !part.last) return;
      briefing.playing = false;
      briefing.index = 0;
      renderBriefing(true);
    };
    speechSynthesis.speak(u);
  }
}

/* Pausing speech is unreliable on Android, so "Pause" stops and remembers
   which story it was on; "Play" starts that story again from its beginning. */
function pauseBriefing() {
  briefing.run++;
  briefing.playing = false;
  speechSynthesis.cancel();
  renderBriefing();
}

function stopBriefing() {
  briefing.run++;
  briefing.playing = false;
  speechSynthesis.cancel();
  $('#briefing').hidden = true;
  document.body.classList.remove('has-player');
}

function renderBriefing(finished = false) {
  const story = briefing.stories[briefing.index];
  $('#briefing-now').textContent = finished
    ? 'Briefing finished.'
    : story ? `${briefing.index + 1} of ${briefing.stories.length}: ${story.title}` : '';
  const play = $('#briefing-play');
  play.textContent = briefing.playing ? '⏸ Pause' : '▶ Play';
  play.setAttribute('aria-label', briefing.playing ? 'Pause the briefing' : 'Play the briefing');
  $('#briefing-next').disabled = briefing.index >= briefing.stories.length - 1;
}

/* ================================================================ prices */

const tracker = { data: null, failed: false, loading: null };

function loadTracker() {
  if (!tracker.loading) {
    tracker.loading = loadJSON('data/tracker.json')
      .then((d) => { tracker.data = d; })
      .catch(() => { tracker.failed = true; });
  }
  return tracker.loading;
}

function money(n) {
  if (n == null) return '–';
  return `$${n < 1 ? n.toFixed(2) : Number.isInteger(n) ? n : n.toFixed(2)}`;
}

function daysSince(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  return isNaN(d) ? Infinity : Math.floor((Date.now() - d) / 86400000);
}

async function renderPrices() {
  const box = $('#prices-body');
  if (!box) return;
  if (!tracker.data && !tracker.failed) {
    box.replaceChildren(emptyMessage('Loading prices…'));
    await loadTracker();
  }
  if (!tracker.data) {
    box.replaceChildren(emptyMessage('Could not load the price list. Are you offline? It works offline once it has been opened.'));
    return;
  }
  const staleDays = tracker.data.staleAfterDays || 60;
  const rows = tracker.data.prices || [];
  const providers = [...new Set(rows.map((r) => r.provider))];

  const priceCard = (r) => {
    const priced = r.input != null || r.output != null;
    const age = r.lastChecked ? daysSince(r.lastChecked) : Infinity;
    const url = safeUrl(r.url);
    return el('div', { class: 'price-row' },
      el('div', { class: 'price-name' }, el('strong', {}, r.model), r.note ? el('div', { class: 'muted small' }, r.note) : null),
      priced
        ? el('div', { class: 'price-nums' },
          el('span', {}, el('span', { class: 'muted small' }, 'In '), money(r.input)),
          el('span', {}, el('span', { class: 'muted small' }, 'Out '), money(r.output)))
        : el('div', { class: 'price-nums muted small' }, 'Not checked yet'),
      el('div', { class: 'price-foot small' },
        priced && r.validUntil && today() > r.validUntil
          ? el('span', { class: 'stale' }, `⚠️ Price ended ${formatDate(r.validUntil)}: check the official page`)
          : priced && age > staleDays
          ? el('span', { class: 'stale' }, `⚠️ May be out of date (checked ${formatDate(r.lastChecked)})`)
          : el('span', { class: 'muted' }, r.lastChecked ? `Checked ${formatDate(r.lastChecked)}` : ''),
        url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Official prices ↗') : null));
  };

  const releases = tracker.data.releases || [];
  box.replaceChildren(
    el('p', { class: 'muted small' }, 'US dollars per 1 million tokens (about 750,000 words). "In" is what you send to the AI, "Out" is what it writes back, which usually costs more. Prices are typed in by hand from each company\'s official page, so always check there before you pay for anything.'),
    ...providers.map((p) => el('section', { class: 'card price-card' },
      el('h3', { class: 'section-title' }, p),
      ...rows.filter((r) => r.provider === p).map(priceCard))),
    el('h3', { class: 'section-title' }, '🚀 Expected launches'),
    releases.length
      ? el('div', { class: 'list' }, ...releases.map((r) => el('article', { class: 'card' },
        el('strong', {}, r.name), r.provider ? ` (${r.provider})` : '',
        el('div', { class: 'meta' }, `Expected: ${r.expected || 'not announced'}${r.lastChecked ? ` · checked ${formatDate(r.lastChecked)}` : ''}`),
        safeUrl(r.url) ? el('a', { href: safeUrl(r.url), target: '_blank', rel: 'noopener noreferrer', class: 'small' }, 'Announcement ↗') : null)))
      : el('p', { class: 'muted small' }, 'No officially announced launch dates right now. Only launches a company has announced itself are listed here, not rumours.'));
}

/* ================================================================ explain the joke */

const JOKE_TYPES = [
  { words: /\b(replac|job|jobs|junior|hire|hiring|fired|layoff|unemploy|career)/i, type: 'Will AI take our jobs?', explain: 'A joke about AI replacing people at work. Programmers laugh at it because the fear is real, but AI still needs a lot of help to do the job well.' },
  { words: /\b(bug|bugs|debug|test|tests|review|prod|production|deploy|refactor|legacy|stack ?overflow|compile|error)/i, type: 'AI-written code', explain: 'A joke about code written by AI. It often looks right but hides mistakes, and someone still has to check it, test it and fix it.' },
  { words: /\b(hallucinat|confident|confidently|wrong|made up|lie|lies|lying|sorry|apolog)/i, type: 'Confidently wrong AI', explain: 'A joke about AI sounding sure of itself while being wrong, or apologising and then making the same mistake again.' },
  { words: /\b(hype|agi|startup|wrapper|investor|vc|funding|billion|valuation|ceo|marketing|buzzword|blockchain)/i, type: 'Hype', explain: 'A joke about AI hype: companies sticking "AI" on everything, or big promises that don\'t match what the product really does.' },
  { words: /\b(prompt|prompts|please|ask|asked|chatgpt|claude|gemini|copilot)/i, type: 'Talking to chatbots', explain: 'A joke about the strange ways people have to word their requests to get a chatbot to do what they want.' },
  { words: /\b(gpu|gpus|cost|costs|bill|token|tokens|expensive|price|cloud|compute|electric|power)/i, type: 'Cost of AI', explain: 'A joke about how expensive AI is to run: the chips, the electricity and the bills that pile up.' },
  { words: /\b(vibe|vibes)/i, type: 'Vibe coding', explain: 'A joke about "vibe coding": letting the AI write everything without really understanding the result, which works until it suddenly doesn\'t.' },
];

function guessJoke(item) {
  const text = `${item.title} ${item.summary || ''}`;
  return JOKE_TYPES.find((j) => j.words.test(text))
    || { type: 'Programmer humour', explain: 'An in-joke from programmers about working with AI. It often pokes fun at the gap between what AI promises and what it\'s like to use every day.' };
}

// Glossary words found in the meme, even ones you've marked as understood.
function termsIn(text) {
  const lower = text.toLowerCase();
  return state.glossary.filter((e) => [e.term, ...(e.aliases || [])].some((w) =>
    new RegExp(`(?<![\\w-])${escapeRegex(w.toLowerCase())}(?![\\w-])`).test(lower)));
}

function jokeButton(item) {
  if (item.category !== 'Memes') return null;
  return el('button', { type: 'button', class: 'btn-ghost small joke-btn', dataset: { joke: item.id } }, '🤔 Explain the joke');
}

function explainJoke(id) {
  const item = state.known.get(id) || state.saved[id];
  if (!item) return;
  const guess = guessJoke(item);
  const terms = termsIn(`${item.title} ${item.summary || ''}`);
  const discuss = (item.links || []).map((l) => safeUrl(l.discussUrl || l.url)).find(Boolean) || safeUrl(item.url);

  const body = el('div', {},
    el('p', { class: 'muted small' }, `"${item.title}"`),
    item.ai_joke
      ? el('p', {}, item.ai_joke, aiMark())
      : el('p', {}, el('strong', {}, `Type of joke: ${guess.type}. `), guess.explain),
    item.ai_joke ? null : el('p', { class: 'muted small' }, 'This is a simple guess from the words in the post. An AI explanation appears here when one is available.'),
    terms.length
      ? el('p', {}, 'Words in it: ', ...terms.flatMap((e, i) => [i ? ', ' : '', el('button', { type: 'button', class: 'term', dataset: { term: e.term } }, e.term)]))
      : null,
    discuss ? el('p', {}, el('a', { href: discuss, target: '_blank', rel: 'noopener noreferrer' }, 'See the post and what people said ↗')) : null);
  openSheet('🤔 Explain the joke', body);
}

/* ================================================================ learn extras */

let candidates = null;

async function loadCandidates() {
  if (candidates) return candidates;
  try {
    candidates = (await loadJSON('data/glossary-candidates.json')).terms || [];
  } catch {
    candidates = [];
  }
  return candidates;
}

function renderRadar() {
  const box = $('#radar');
  if (!box) return;
  const recent = newWordsThisWeek();
  const known = mine.terms.understood.filter((t) => state.glossary.some((e) => e.term === t));
  box.replaceChildren(
    el('h3', { class: 'section-title' }, '📡 New words this week'),
    recent.length
      ? el('div', { class: 'tag-row' }, ...recent.map((w) => el('button', { type: 'button', class: 'term-chip', dataset: { term: w.term } },
        w.term, w.count > 1 ? el('span', { class: 'muted' }, ` ×${w.count}`) : null)))
      : el('p', { class: 'muted small' }, 'Words you look up in stories appear here. Tap an underlined word in the feed to start.'),
    known.length
      ? el('details', { class: 'known' },
        el('summary', {}, `Words you know (${known.length}): not underlined any more`),
        el('div', { class: 'tag-row' }, ...known.map((t) => el('button', {
          type: 'button', class: 'term-chip', dataset: { underlineAgain: t }, 'aria-label': `Underline ${t} again`,
        }, t, ' ↩'))),
        el('p', { class: 'muted small' }, 'Tap a word to underline it again.'))
      : null);
}

async function renderCandidates() {
  const box = $('#candidates');
  if (!box) return;
  const list = (await loadCandidates()).filter((c) => !state.glossary.some((e) =>
    [e.term, ...(e.aliases || [])].some((w) => w.toLowerCase() === c.term.toLowerCase())));
  box.hidden = !list.length;
  box.replaceChildren(
    el('h3', { class: 'section-title' }, '🆕 Words in the news we don\'t explain yet'),
    el('p', { class: 'muted small' }, 'Found automatically in recent stories. Tap one to see where it came up.'),
    el('div', { class: 'tag-row' }, ...list.map((c) => {
      const url = safeUrl(c.example && c.example.url);
      return url
        ? el('a', { class: 'term-chip', href: url, target: '_blank', rel: 'noopener noreferrer', title: c.example.title }, c.term, el('span', { class: 'muted' }, ` ×${c.count}`))
        : el('span', { class: 'term-chip' }, c.term);
    })));
}

function showLearnSection(section) {
  for (const s of ['words', 'prices']) $(`#learn-${s}`).hidden = s !== section;
  for (const btn of document.querySelectorAll('[data-learn-section]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.learnSection === section));
  }
  if (section === 'prices') renderPrices();
}

function renderLearnExtras() {
  renderRadar();
  renderCandidates();
}

/* ================================================================ events */

function setupExtrasEvents() {
  document.addEventListener('click', (e) => {
    const t = e.target;
    const joke = t.closest('[data-joke]');
    if (joke) return explainJoke(joke.dataset.joke);

    const learn = t.closest('[data-learn-section]');
    if (learn) return showLearnSection(learn.dataset.learnSection);
  });

  if (!canSpeak()) return; // the briefing button stays hidden
  $('#briefing-btn').hidden = false;
  $('#briefing-btn').addEventListener('click', startBriefing);
  $('#briefing-play').addEventListener('click', () => (briefing.playing ? pauseBriefing() : speakFrom(briefing.index)));
  $('#briefing-next').addEventListener('click', () => speakFrom(Math.min(briefing.index + 1, briefing.stories.length - 1)));
  $('#briefing-stop').addEventListener('click', stopBriefing);
  // Voices load late on some phones; asking once early helps.
  speechSynthesis.getVoices();
  window.addEventListener('pagehide', () => speechSynthesis.cancel());
}

function startExtras() {
  setupExtrasEvents();
  showLearnSection('words');
}
