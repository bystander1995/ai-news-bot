/* Run with:  node --test scripts/test/
   Runs the collector twice against sample data and checks the results. */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainews-test-'));
// Start from an old-style example feed (items without "links"), which must be replaced.
// Never use the repo's live data/feed.json here: it changes every few hours.
fs.writeFileSync(path.join(dataDir, 'feed.json'), JSON.stringify({
  updated: '2026-12-01T09:00:00Z',
  items: [{ id: 'example-1', category: 'Models', title: 'New open-weights model uses a mixture of experts to cut running costs', summary: 'Example.', source: 'Example', date: '2026-12-01', url: 'https://example.com/moe' }],
}));

// A small glossary and price tracker, so the jargon radar and staleness check have something to use.
fs.writeFileSync(path.join(dataDir, 'glossary.json'), JSON.stringify({ terms: [{ term: 'Large language model (LLM)', aliases: ['LLMs'], explanation: 'x' }] }));
fs.writeFileSync(path.join(dataDir, 'tracker.json'), JSON.stringify({ staleAfterDays: 60, prices: [
  { provider: 'Fresh', model: 'A', input: 1, output: 2, lastChecked: '2026-12-10' },
  { provider: 'Old', model: 'B', input: 1, output: 2, lastChecked: '2026-09-01' },
  { provider: 'Later', model: 'C', input: null, output: null, lastChecked: null },
  { provider: 'Intro', model: 'D', input: 1, output: 2, lastChecked: '2026-12-10', validUntil: '2026-12-14' },
] }));

const callsFile = path.join(dataDir, 'calls.txt');
const calls = (name) => (fs.existsSync(callsFile) ? fs.readFileSync(callsFile, 'utf8').split('\n').filter((l) => l === name).length : 0);

function run(now, boost = 1, extraEnv = {}) {
  return execFileSync(process.execPath, ['--require', path.join(__dirname, 'mock-fetch.js'), path.join(ROOT, 'scripts', 'collect.js')], {
    env: {
      ...process.env, DATA_DIR: dataDir, NOW: now, MOCK_BOOST: String(boost), GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '',
      GITHUB_TOKEN: 'test-token', MOCK_CALLS_FILE: callsFile, PACE_MS: '1', ...extraEnv,
    },
    encoding: 'utf8',
  });
}
const read = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'));

test('first run builds the feed, merges duplicates and logs failures', () => {
  const out = run('2026-12-15T09:00:00Z');
  const feed = read('feed.json');
  const titles = feed.items.map((i) => i.title);

  assert.ok(!titles.some((t) => /mixture of experts to cut/.test(t)), 'example items are replaced');
  assert.ok(!titles.includes('A history of the bicycle'), 'non-AI HN story filtered out');
  assert.ok(!titles.includes('Tabs vs spaces again'), 'non-AI Lemmy post filtered out');
  assert.ok(!titles.includes('GeForce game night'), 'non-AI NVIDIA post filtered out');
  assert.ok(!titles.includes('Old post'), 'old RSS posts skipped');

  const gemini = feed.items.filter((i) => /Gemini 3\.5/.test(i.title));
  assert.strictEqual(gemini.length, 1, 'Gemini story from HN, DEV and Lemmy is merged into one item');
  const ids = new Set(gemini[0].links.map((l) => l.sourceId));
  assert.deepStrictEqual([...ids].sort(), ['devto', 'hackernews', 'lemmy-localllama']);
  assert.strictEqual(gemini[0].category, 'Models');

  const byTitle = (re) => feed.items.find((i) => re.test(i.title));
  assert.strictEqual(byTitle(/faster GPT/).sourceType, 'official announcement');
  assert.strictEqual(byTitle(/faster GPT/).summary, "Today we're releasing a faster model.");
  assert.strictEqual(byTitle(/Leaked memo/).sourceType, 'unverified claim');
  assert.strictEqual(byTitle(/I tested five/).sourceType, 'independent test');
  assert.strictEqual(byTitle(/local AI agent/).category, 'How people use it');
  assert.strictEqual(byTitle(/AI writes the tests/).category, 'Memes');
  assert.strictEqual(byTitle(/agent-kit/).category, 'Tools');
  assert.strictEqual(byTitle(/better prompts/).category, 'Tips');

  for (const i of feed.items) {
    assert.ok(i.heat >= 0 && i.heat <= 100, 'heat between 0 and 100');
    assert.ok(i.links.length >= 1);
    assert.ok('ai_summary' in i && 'why_it_matters' in i, 'optional AI fields present');
  }
  assert.ok(gemini[0].heat >= Math.max(...feed.items.map((i) => i.heat)) - 0.001, 'most-discussed story is hottest');
  assert.ok(gemini[0].trending, 'fast-rising story is trending');

  const log = read('run-log.json');
  const status = Object.fromEntries(log.sources.map((s) => [s.id, s.status]));
  assert.strictEqual(status.reddit, 'off');
  assert.strictEqual(status['lemmy-tech'], 'failed');
  assert.strictEqual(status.deepmind, 'failed');
  assert.strictEqual(status['google-research'], 'failed');
  assert.strictEqual(status.hackernews, 'ok');
  assert.match(log.sources.find((s) => s.id === 'deepmind').reason, /403/);
  assert.match(out, /Done:/);

  // AI notes
  assert.strictEqual(gemini[0].ai_summary, `In short: ${gemini[0].title}.`);
  assert.strictEqual(gemini[0].why_it_matters, 'It could change which tools people use.');
  assert.strictEqual(gemini[0].ai_verdict, 'Commenters are impressed but worried about cost.', 'verdict from HN comments');
  assert.strictEqual(byTitle(/faster GPT/).ai_verdict, null, 'no comments, no verdict');
  assert.strictEqual(byTitle(/AI writes the tests/).ai_summary, null, 'memes get no TL;DR');
  assert.match(byTitle(/AI writes the tests/).ai_joke, /jokes that/, 'memes get a joke explanation');
  assert.strictEqual(log.ai.status, 'ok');
  assert.ok(calls('model') >= 1 && calls('model') <= 2, 'stories are sent in batches');
  assert.ok(calls('hn-comments') >= 1);

  const index = read('archive/index.json');
  assert.strictEqual(index.days[0].date, '2026-12-15');
  const day = read('archive/2026-12-15.json');
  assert.strictEqual(day.items.length, feed.items.length);
  assert.ok(fs.statSync(path.join(dataDir, 'archive/2026-12-15.json')).size < 50000, 'archive day file stays small');
  assert.ok(day.items.find((i) => i.ai_summary), 'archive keeps AI notes');

  // Search file and digests
  const search = read('archive/search-2026-12.json');
  assert.deepStrictEqual(search.fields, ['id', 'date', 'title', 'category', 'heat', 'url']);
  assert.strictEqual(search.items.length, day.items.length);
  const week = read('digests/2026-W51.json');
  assert.strictEqual(week.type, 'week');
  assert.strictEqual(week.from, '2026-12-14');
  assert.strictEqual(week.to, '2026-12-20');
  assert.ok(week.items.length > 0 && week.items.length <= 10);
  assert.ok(week.items[0].peakHeat >= week.items[week.items.length - 1].peakHeat, 'sorted by heat');
  const month = read('digests/2026-12.json');
  assert.strictEqual(month.label, 'December 2026');
  assert.deepStrictEqual(read('digests/index.json').digests.map((d) => d.key).sort(), ['2026-12', '2026-W51']);

  // Price tracker: an old price is flagged in the run log.
  assert.deepStrictEqual(log.tracker.stale, ['Old B', 'Intro D'], 'old prices and ended introductory prices are flagged');
  assert.deepStrictEqual(log.tracker.unchecked, ['Later C'], 'rows with no price yet are not called stale');
  assert.ok(read('glossary-candidates.json').terms, 'jargon radar file written');
});

test('jargon radar finds repeated unexplained acronyms only', () => {
  const { findGlossaryCandidates } = require('../extras');
  const items = [
    { title: 'New RLHF trick beats LLMs on MMLU', summary: 'The CEO said the AI uses RLHF.', url: 'https://a' },
    { title: 'RLHF explained', summary: 'Why MMLU scores and LLMs matter. H100 prices fall.', url: 'https://b' },
    { title: 'MCP servers are everywhere', summary: 'H100 again.', url: 'https://c' },
  ];
  const found = findGlossaryCandidates(items, [{ term: 'Large language model (LLM)', aliases: ['LLMs'] }]);
  assert.deepStrictEqual(found.map((f) => [f.term, f.count]), [['MMLU', 2], ['RLHF', 2]]);
  assert.strictEqual(found[1].example.url, 'https://a');
});

test('second run keeps history, updates counts and spots a rising meme', () => {
  const before = read('feed.json');
  run('2026-12-15T12:00:00Z', 4); // three hours later, scores x4
  const feed = read('feed.json');
  assert.strictEqual(feed.items.length, before.items.length, 'no duplicates created on re-run');
  const meme = feed.items.find((i) => /AI writes the tests/.test(i.title));
  const oldMeme = before.items.find((i) => i.id === meme.id);
  assert.strictEqual(meme.firstSeen, oldMeme.firstSeen, 'first-seen time kept');
  assert.ok(meme.engagement > oldMeme.engagement);
  assert.ok(meme.trending, 'meme whose score quadrupled is trending');
  const gemini = feed.items.find((i) => /Gemini 3\.5/.test(i.title));
  assert.ok(gemini.ai_summary, 'AI notes are kept from the last run');
});

test('when the AI limit is reached, the run still succeeds without new notes', () => {
  const before = calls('model');
  run('2026-12-16T09:00:00Z', 1, { MOCK_AI: 'fail' });
  assert.ok(calls('model') > before, 'tried the model');
  const feed = read('feed.json');
  const coder = feed.items.find((i) => /coding model/.test(i.title));
  assert.strictEqual(coder.ai_summary, null);
  assert.strictEqual(read('run-log.json').ai.status, 'failed');
  assert.match(read('run-log.json').ai.reason, /429/);
});

test('a plain "OK" reply from GitHub Models is explained in the log', () => {
  run('2026-12-16T09:30:00Z', 1, { MOCK_AI: 'ok-text' });
  const ai = read('run-log.json').ai;
  assert.strictEqual(ai.status, 'failed');
  assert.match(ai.reason, /may not be switched on/);
});

test('AI switched off in sources.json makes no AI calls', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'sources.json'), 'utf8'));
  cfg.ai.enabled = false;
  const cfgFile = path.join(dataDir, 'no-ai-sources.json');
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
  const before = calls('model');
  run('2026-12-16T10:00:00Z', 1, { SOURCES_FILE: cfgFile });
  assert.strictEqual(calls('model'), before);
  assert.strictEqual(read('run-log.json').ai.status, 'off');
});

test('next day goes into a new archive file', () => {
  run('2026-12-16T09:00:00Z');
  const index = read('archive/index.json');
  assert.deepStrictEqual(index.days.map((d) => d.date), ['2026-12-16', '2026-12-15']);
  const day = read('archive/2026-12-16.json');
  assert.deepStrictEqual(day.items.map((i) => i.title), ['Open-weights coding model tops new benchmark']);

  // Top of the last 7 and 30 days covers both days, with no duplicates, hottest first.
  const top = read('top-windows.json').windows;
  assert.strictEqual(top.week.from, '2026-12-10');
  assert.strictEqual(top.week.to, '2026-12-16');
  assert.strictEqual(top.month.from, '2026-11-17');
  const ids = top.week.items.map((i) => i.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'no duplicates');
  assert.ok(top.week.items.some((i) => /coding model/.test(i.title)) && top.week.items.some((i) => /Gemini 3\.5/.test(i.title)), 'both days included');
  assert.ok(top.week.items[0].peakHeat >= top.week.items[top.week.items.length - 1].peakHeat, 'hottest first');
  assert.ok(top.week.items.length <= 60);
  assert.strictEqual(read('archive/2026-12-15.json').items.length, index.days[1].count);
});

test('a run where every source fails keeps the previous feed', () => {
  const before = fs.readFileSync(path.join(dataDir, 'feed.json'), 'utf8');
  const cfg = path.join(dataDir, 'broken-sources.json');
  fs.writeFileSync(cfg, JSON.stringify({ sources: [{ id: 'x', name: 'Broken', type: 'rss', enabled: true, url: 'https://nowhere.invalid/feed' }] }));
  execFileSync(process.execPath, ['--require', path.join(__dirname, 'mock-fetch.js'), path.join(ROOT, 'scripts', 'collect.js')], {
    env: { ...process.env, DATA_DIR: dataDir, SOURCES_FILE: cfg, NOW: '2026-12-16T12:00:00Z' }, encoding: 'utf8' });
  assert.strictEqual(fs.readFileSync(path.join(dataDir, 'feed.json'), 'utf8'), before);
  assert.strictEqual(read('run-log.json').sources[0].status, 'failed');
});
