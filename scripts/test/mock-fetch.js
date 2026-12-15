/* Test helper: replaces fetch() with canned answers so the collector can be
   tested without the internet. MOCK_BOOST multiplies scores (to fake a story rising). */
'use strict';

const boost = Number(process.env.MOCK_BOOST || 1);
const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
const xml = (s) => new Response(s, { status: 200, headers: { 'Content-Type': 'application/xml' } });
const ts = (iso) => Math.floor(new Date(iso) / 1000);

const fs = require('fs');
const countCall = (name) => process.env.MOCK_CALLS_FILE && fs.appendFileSync(process.env.MOCK_CALLS_FILE, `${name}\n`);

/* Fake GitHub Models: MOCK_AI=fail answers "too many requests". */
function fakeModel(init) {
  countCall('model');
  if (process.env.MOCK_AI === 'ok-text') return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/plain' } });
  if (process.env.MOCK_AI === 'fail') return new Response('{"error":"rate limited"}', { status: 429, headers: { 'retry-after': '0' } });
  const { stories } = JSON.parse(JSON.parse(init.body).messages[1].content);
  return json({ choices: [{ message: { content: JSON.stringify({ items: stories.map((st) => ({
    id: st.id,
    tldr: st.meme ? null : `In short: ${st.title}.`,
    why: st.meme ? null : 'It could change which tools people use.',
    verdict: !st.meme && st.comments ? 'Commenters are impressed but worried about cost.' : null,
    joke: st.meme ? 'It jokes that if the AI writes both, nobody checks anything.' : null,
  })) }) } }] });
}

const routes = {
  'models.github.ai': (u, init) => fakeModel(init),
  'hn.algolia.com': (u) => u.pathname.startsWith('/api/v1/items/')
    ? (countCall('hn-comments'), json({ children: [{ text: 'This is <i>impressive</i>.' }, { text: 'Too expensive though.' }] }))
    : u.searchParams.get('tags') === 'show_hn'
    ? json({ hits: [
      { objectID: '301', title: 'Show HN: I built a local AI agent that sorts my email', url: 'https://github.com/someone/mail-agent', points: 40 * boost, num_comments: 12, created_at: '2026-12-15T06:00:00Z', created_at_i: ts('2026-12-15T06:00:00Z') },
    ] })
    : json({ hits: [
      { objectID: '101', title: 'Gemini 3.5 released with a 2M token context window', url: 'https://blog.google/technology/ai/gemini-3-5/?utm_source=hn', points: 600 * boost, num_comments: 300 * boost, created_at: '2026-12-15T04:00:00Z' },
      { objectID: '102', title: 'A history of the bicycle', url: 'https://example.org/bikes', points: 300, num_comments: 50, created_at: '2026-12-15T03:00:00Z' },
      ...(String(process.env.NOW).startsWith('2026-12-16') ? [
        { objectID: '104', title: 'Open-weights coding model tops new benchmark', url: 'https://news.example.com/coder', points: 200, num_comments: 80, created_at: '2026-12-16T06:00:00Z' },
      ] : []),
      { objectID: '103', title: 'Leaked memo: OpenAI reportedly planning new device', url: 'https://news.example.com/leak', points: 150, num_comments: 90, created_at: '2026-12-14T20:00:00Z' },
    ] }),
  'dev.to': () => json([
    { id: 1, title: 'How to write better prompts for coding assistants', url: 'https://dev.to/a/prompts', description: 'Five habits that make AI coding tools more useful.', published_at: '2026-12-14T10:00:00Z', public_reactions_count: 80, comments_count: 14 },
    { id: 2, title: 'Gemini 3.5 released with 2M token context window!', url: 'https://dev.to/b/gemini', description: 'Quick notes on the release.', published_at: '2026-12-15T07:00:00Z', public_reactions_count: 10, comments_count: 2 },
  ]),
  'api.github.com': () => json({ items: [
    { id: 9, name: 'agent-kit', full_name: 'acme/agent-kit', description: 'A small framework for building AI agents', html_url: 'https://github.com/acme/agent-kit', stargazers_count: 1500, open_issues_count: 20, created_at: '2026-12-10T00:00:00Z', fork: false, archived: false },
  ] }),
  'programming.dev': () => json({ posts: [
    { post: { name: 'When the AI writes the tests and the code', url: 'https://programming.dev/pictrs/image/x.png', ap_id: 'https://programming.dev/post/1', published: '2026-12-15T05:00:00Z', nsfw: false }, counts: { score: 250 * boost, comments: 30 } },
    { post: { name: 'Tabs vs spaces again', url: null, ap_id: 'https://programming.dev/post/2', published: '2026-12-15T05:00:00Z', nsfw: false }, counts: { score: 500, comments: 80 } },
  ] }),
  'lemmy.world': () => { throw new TypeError('fetch failed'); },
  'sh.itjust.works': (u) => u.pathname.includes('/comment/list') ? json({ comments: [{ comment: { content: 'Ran it locally, works well.' } }] }) : json({ posts: [
    { post: { name: 'Gemini 3.5 context window test', url: 'https://blog.google/technology/ai/gemini-3-5', ap_id: 'https://sh.itjust.works/post/7', published: '2026-12-15T05:30:00Z' }, counts: { score: 40, comments: 9 } },
  ] }),
  'openai.com': () => xml(`<?xml version="1.0"?><rss version="2.0"><channel><title>OpenAI News</title>
    <item><title><![CDATA[Introducing a faster GPT model for developers]]></title><link>https://openai.com/index/faster-model/</link>
    <description><![CDATA[<p>Today we&#39;re releasing a <b>faster</b> model.</p>]]></description><pubDate>Mon, 14 Dec 2026 18:00:00 GMT</pubDate></item>
    <item><title>Old post</title><link>https://openai.com/index/old/</link><pubDate>Mon, 01 Jun 2026 18:00:00 GMT</pubDate></item>
    </channel></rss>`),
  'blog.google': () => new Response('nope', { status: 500 }),
  'deepmind.google': () => new Response('Forbidden', { status: 403 }),
  'research.google': () => xml('<html>not a feed</html>'),
  'huggingface.co': () => xml(`<?xml version="1.0"?><rss><channel>
    <item><title>Fine-tuning small language models on a laptop</title><link>https://huggingface.co/blog/small-ft</link><description>A practical guide.</description><pubDate>Sun, 13 Dec 2026 10:00:00 GMT</pubDate></item>
    </channel></rss>`),
  'microsoft.com': () => xml('<rss><channel></channel></rss>'),
  'blogs.nvidia.com': () => xml(`<rss><channel>
    <item><title>GeForce game night</title><link>https://blogs.nvidia.com/blog/games/</link><description>Games.</description><pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate></item>
    </channel></rss>`),
  'simonwillison.net': () => xml(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
    <entry><title>I tested five LLM coding agents on the same bug</title><link href="https://simonwillison.net/2026/Dec/14/agents/" rel="alternate"/><published>2026-12-14T15:00:00Z</published><summary>Hands-on comparison.</summary></entry>
    </feed>`),
};

globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const route = routes[u.hostname.replace(/^www\./, '')];
  if (!route) throw new TypeError(`fetch failed (no mock for ${u.hostname})`);
  return route(u, init);
};
