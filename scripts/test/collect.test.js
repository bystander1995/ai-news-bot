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

function run(now, boost = 1) {
  return execFileSync(process.execPath, ['--require', path.join(__dirname, 'mock-fetch.js'), path.join(ROOT, 'scripts', 'collect.js')], {
    env: { ...process.env, DATA_DIR: dataDir, NOW: now, MOCK_BOOST: String(boost), GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '' },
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

  const index = read('archive/index.json');
  assert.strictEqual(index.days[0].date, '2026-12-15');
  const day = read('archive/2026-12-15.json');
  assert.strictEqual(day.items.length, feed.items.length);
  assert.ok(fs.statSync(path.join(dataDir, 'archive/2026-12-15.json')).size < 50000, 'archive day file stays small');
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
});

test('next day goes into a new archive file', () => {
  run('2026-12-16T09:00:00Z');
  const index = read('archive/index.json');
  assert.deepStrictEqual(index.days.map((d) => d.date), ['2026-12-16', '2026-12-15']);
  const day = read('archive/2026-12-16.json');
  assert.deepStrictEqual(day.items.map((i) => i.title), ['Open-weights coding model tops new benchmark']);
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
