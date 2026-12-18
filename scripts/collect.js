#!/usr/bin/env node
/* News collector. GitHub Actions runs this every few hours.

   What it does, in order:
   1. Reads sources.json and fetches every enabled source (RSS or official API).
      A source that fails is skipped, and the reason is written to data/run-log.json.
   2. Keeps only AI-related items (for general sources).
   3. Merges duplicates: the same story from several places becomes one item
      with all its links and combined popularity.
   4. Works out each item's category, source-type label, heat score and Trending flag.
   5. Writes data/feed.json (latest stories), data/archive/YYYY-MM-DD.json (one
      small file per day) and data/archive/index.json (list of days).
   6. Writes data/top-windows.json: the top stories of the last 7 and 30 days.
   7. Lists words in the news the glossary doesn't explain yet
      (data/glossary-candidates.json) and checks how old the price tracker is.

   No passwords or keys live in this file. Optional keys come from GitHub
   Actions secrets via environment variables. */

'use strict';

const fs = require('fs');
const path = require('path');
const { isAboutAI, pickCategory, pickSourceType, CATEGORIES } = require('./rules');
const { enrich } = require('./enrich');
const { findGlossaryCandidates, checkTracker } = require('./extras');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const CONFIG_FILE = process.env.SOURCES_FILE || path.join(ROOT, 'sources.json');
const NOW = process.env.NOW ? new Date(process.env.NOW) : new Date();
const HOUR = 3600 * 1000;

const REPO = process.env.GITHUB_REPOSITORY;
const USER_AGENT = `ai-news-reader-bot/1.0${REPO ? ` (+https://github.com/${REPO})` : ''}`;

/* ---------------------------------------------------------------- helpers */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PACE_MS = Number(process.env.PACE_MS || 1500); // pause between requests to the same site

async function request(url, { headers = {}, method = 'GET', body } = {}, retried = false) {
  const res = await fetch(url, {
    method,
    body,
    headers: { 'User-Agent': USER_AGENT, ...headers },
    signal: AbortSignal.timeout(20000),
    redirect: 'follow',
  });
  // "Too many requests": wait as long as the site asks (up to 30s), then try once more.
  if (res.status === 429 && !retried) {
    const header = res.headers.get('retry-after');
    const wait = Math.min(30, header != null && !isNaN(Number(header)) ? Number(header) : 10);
    await sleep(wait * 1000);
    return request(url, { headers, method, body }, true);
  }
  if (!res.ok) {
    const hint = res.status === 403 || res.status === 429 ? ' (blocked or rate-limited)' : '';
    throw new Error(`HTTP ${res.status}${hint} from ${new URL(url).host}`);
  }
  return res;
}

const getJSON = async (url, opts) => (await request(url, { ...opts, headers: { Accept: 'application/json', ...(opts && opts.headers) } })).json();
const getText = async (url, opts) => (await request(url, opts)).text();

function decodeEntities(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function cleanText(s, max = 300) {
  if (!s) return '';
  let t = decodeEntities(String(s));
  t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  t = decodeEntities(t).replace(/\s+/g, ' ').trim();
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return t;
}

function toISO(value) {
  if (value == null || value === '') return null;
  const d = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  return isNaN(d) ? null : d.toISOString();
}

/* Turns links that point to the same page into the same text,
   e.g. removes "www.", tracking codes and trailing slashes. */
function canonicalUrl(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    u.hostname = u.hostname.replace(/^(www|m|mobile)\./, '');
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|ref$|ref_src$|source$|fbclid$|gclid$|mc_|s$|si$)/i.test(key)) u.searchParams.delete(key);
    }
    let p = u.pathname.replace(/\/+$/, '');
    if (u.hostname === 'arxiv.org') p = p.replace(/^\/pdf\//, '/abs/').replace(/v\d+$/, '').replace(/\.pdf$/, '');
    if (u.hostname === 'youtube.com' && u.searchParams.get('v')) return `youtube.com/watch?v=${u.searchParams.get('v')}`;
    if (u.hostname === 'youtu.be') return `youtube.com/watch?v=${p.slice(1)}`;
    const q = u.searchParams.toString();
    return `${u.hostname}${p}${q ? `?${q}` : ''}`.toLowerCase();
  } catch {
    return null;
  }
}

const STOP = new Set('the a an and or of to in on for with is are was be by at from as it its this that how why what new your you our we i my vs via into about after over can will just now'.split(' '));

function titleTokens(title) {
  return new Set(
    String(title).toLowerCase().replace(/[^a-z0-9.+\- ]/g, ' ').split(/\s+/)
      .filter((w) => w.length > 1 && !STOP.has(w)));
}

function similarity(a, b) {
  if (a.size < 3 || b.size < 3) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
}

function hashId(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/* ---------------------------------------------------------------- fetchers
   Each fetcher returns a list of "raw" entries:
   { title, url, discussUrl, summary, published, score, comments } */

const fetchers = {
  async hackernews(src) {
    return fetchHN(src, 'story');
  },

  async 'hackernews-show'(src) {
    return fetchHN(src, 'show_hn');
  },

  async devto(src) {
    const seen = new Set();
    const out = [];
    for (const [n, tag] of (src.tags || ['ai']).entries()) {
      if (n) await sleep(PACE_MS); // be gentle: DEV limits how fast we can ask
      const list = await getJSON(`https://dev.to/api/articles?tag=${encodeURIComponent(tag)}&top=${src.days || 2}&per_page=${src.perTag || 15}`);
      for (const a of list) {
        const reactions = a.public_reactions_count || a.positive_reactions_count || 0;
        if (seen.has(a.id) || reactions < (src.minReactions ?? 5)) continue;
        seen.add(a.id);
        out.push({
          title: a.title,
          url: a.url,
          summary: a.description,
          published: a.published_at,
          score: a.public_reactions_count || a.positive_reactions_count || 0,
          comments: a.comments_count || 0,
        });
      }
    }
    return out;
  },

  async github(src) {
    const token = process.env.GITHUB_TOKEN;
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const since = new Date(NOW - (src.days || 10) * 24 * HOUR).toISOString().slice(0, 10);
    const seen = new Set();
    const out = [];
    for (const topic of src.topics || ['llm']) {
      const q = `topic:${topic} created:>${since} stars:>=${src.minStars || 50}`;
      const data = await getJSON(
        `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${src.perTopic || 6}`,
        { headers });
      for (const r of data.items || []) {
        if (seen.has(r.id) || r.fork || r.archived) continue;
        seen.add(r.id);
        out.push({
          title: `${r.name || r.full_name}: ${cleanText(r.description || 'New AI project', 80)}`,
          url: r.html_url,
          summary: cleanText(r.description || '') +
            ` ${r.stargazers_count.toLocaleString('en')} stars since ${r.created_at.slice(0, 10)}.`,
          // No "published" date: a project is dated from when we first spot it,
          // so one that becomes popular a week after it was created still counts as fresh.
          score: r.stargazers_count,
          comments: r.open_issues_count || 0,
        });
      }
    }
    return out;
  },

  async reddit(src) {
    const id = process.env.REDDIT_CLIENT_ID;
    const secret = process.env.REDDIT_CLIENT_SECRET;
    if (!id || !secret) {
      throw new Skip('no approved Reddit app: add REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET secrets (see the note in sources.json)');
    }
    const tokenRes = await getJSON('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      body: 'grant_type=client_credentials',
      headers: {
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });
    const headers = { Authorization: `Bearer ${tokenRes.access_token}` };
    const out = [];
    for (const sub of src.subreddits || []) {
      const data = await getJSON(`https://oauth.reddit.com/r/${encodeURIComponent(sub)}/top?t=day&limit=25`, { headers });
      for (const { data: p } of data.data.children) {
        if (p.stickied || p.over_18) continue;
        out.push({
          title: p.title,
          url: p.is_self ? `https://www.reddit.com${p.permalink}` : p.url,
          discussUrl: `https://www.reddit.com${p.permalink}`,
          summary: cleanText(p.selftext),
          published: toISO(p.created_utc),
          score: p.score,
          comments: p.num_comments,
          category: /humor|memes/i.test(sub) ? 'Memes' : undefined,
        });
      }
    }
    return out;
  },

  async lemmy(src) {
    const base = `https://${src.instance}`;
    const data = await getJSON(
      `${base}/api/v3/post/list?community_name=${encodeURIComponent(src.community)}&sort=${src.sort || 'TopDay'}&limit=30&type_=All`);
    return (data.posts || [])
      .filter((p) => !p.post.nsfw && !p.post.removed && !p.post.deleted)
      .map(({ post, counts }) => ({
        title: post.name,
        url: post.url || post.ap_id,
        discussUrl: post.ap_id,
        summary: cleanText(post.body),
        published: post.published,
        score: counts ? counts.score : 0,
        comments: counts ? counts.comments : 0,
      }));
  },

  async rss(src) {
    const xml = await getText(src.url, { headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' } });
    const items = parseFeed(xml);
    if (!items.length) throw new Error('feed was empty or not RSS/Atom');
    const cutoff = NOW - (src.days || 7) * 24 * HOUR;
    return items.filter((i) => !i.published || new Date(i.published) >= cutoff).slice(0, 20);
  },

  async bluesky(src) {
    const out = [];
    for (const actor of src.accounts || []) {
      const data = await getJSON(
        `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(actor)}&limit=20&filter=posts_no_replies`);
      for (const { post } of data.feed || []) {
        const text = post.record && post.record.text;
        if (!text) continue;
        const rkey = post.uri.split('/').pop();
        const link = post.embed && post.embed.external && post.embed.external.uri;
        out.push({
          title: firstLine(text),
          url: link || `https://bsky.app/profile/${post.author.handle}/post/${rkey}`,
          discussUrl: `https://bsky.app/profile/${post.author.handle}/post/${rkey}`,
          summary: cleanText(text),
          published: post.record.createdAt,
          score: (post.likeCount || 0) + (post.repostCount || 0),
          comments: post.replyCount || 0,
          label: `Bluesky @${post.author.handle}`,
        });
      }
    }
    return out;
  },

  async mastodon(src) {
    const out = [];
    for (const acct of src.accounts || []) {
      const [user, server] = acct.replace(/^@/, '').split('@');
      if (!user || !server) throw new Error(`"${acct}" should look like name@server`);
      const account = await getJSON(`https://${server}/api/v1/accounts/lookup?acct=${encodeURIComponent(user)}`);
      const statuses = await getJSON(`https://${server}/api/v1/accounts/${account.id}/statuses?limit=20&exclude_replies=true&exclude_reblogs=true`);
      for (const s of statuses) {
        const text = cleanText(s.content, 500);
        if (!text) continue;
        out.push({
          title: firstLine(text),
          url: (s.card && s.card.url) || s.url,
          discussUrl: s.url,
          summary: cleanText(text),
          published: s.created_at,
          score: (s.favourites_count || 0) + (s.reblogs_count || 0),
          comments: s.replies_count || 0,
          label: `Mastodon @${user}`,
        });
      }
    }
    return out;
  },
};

class Skip extends Error {}

function firstLine(text) {
  const line = cleanText(text, 1000).split(/(?<=[.!?])\s|\n/)[0];
  return cleanText(line, 110);
}

async function fetchHN(src, tag) {
  const since = Math.floor((NOW - (src.hours || 36) * HOUR) / 1000);
  const params = new URLSearchParams({
    tags: tag,
    numericFilters: `created_at_i>${since},points>=${src.minPoints || 10}`,
    hitsPerPage: '500',
  });
  const data = await getJSON(`https://hn.algolia.com/api/v1/search_by_date?${params}`);
  return (data.hits || []).map((h) => {
    const discussUrl = `https://news.ycombinator.com/item?id=${h.objectID}`;
    return {
      title: (h.title || '').replace(/^Show HN:\s*/i, ''),
      url: h.url || discussUrl,
      discussUrl,
      summary: cleanText(h.story_text) || '',
      published: h.created_at,
      score: h.points || 0,
      comments: h.num_comments || 0,
    };
  });
}

/* Minimal RSS + Atom reader (no extra packages needed). */
function parseFeed(xml) {
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  return blocks.map((b) => {
    const tag = (name) => {
      const m = b.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
      return m ? m[1].trim() : '';
    };
    let link = decodeEntities(tag('link'));
    if (!link || link.startsWith('<')) {
      const alt = b.match(/<link\b[^>]*rel=["']alternate["'][^>]*>/i) || b.match(/<link\b[^>]*href=[^>]*>/i);
      const href = alt && alt[0].match(/href=["']([^"']+)["']/i);
      link = href ? decodeEntities(href[1]) : '';
    }
    if (!link) link = decodeEntities(tag('guid'));
    return {
      title: cleanText(tag('title'), 200),
      url: link.trim(),
      summary: cleanText(tag('description') || tag('summary') || tag('content') || tag('content:encoded')),
      published: toISO(decodeEntities(tag('pubDate') || tag('published') || tag('updated') || tag('dc:date'))),
      score: 0,
      comments: 0,
    };
  }).filter((i) => i.title && /^https?:\/\//.test(i.url));
}

/* ---------------------------------------------------------------- merging */

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/* Writes JSON with one item per line: small files, readable changes on GitHub. */
function writeJSON(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const { items, ...rest } = obj;
  let out;
  if (Array.isArray(items)) {
    const head = JSON.stringify(rest).slice(0, -1);
    const body = items.map((i) => JSON.stringify(i)).join(',\n');
    out = `${head}${head.length > 1 ? ',' : ''}"items":[\n${body}\n]}\n`;
  } else {
    out = JSON.stringify(obj, null, 2) + '\n';
  }
  fs.writeFileSync(file, out);
}

/* Removes tracking codes (utm_source and friends) from a link we show. */
function stripTracking(url) {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|mc_)/i.test(key)) u.searchParams.delete(key);
    }
    return u.href;
  } catch {
    return url;
  }
}

function linkFromRaw(raw, src) {
  raw.url = stripTracking(raw.url);
  return {
    sourceId: src.id,
    source: raw.label || src.name,
    url: raw.url,
    ...(raw.discussUrl && raw.discussUrl !== raw.url ? { discussUrl: raw.discussUrl } : {}),
    score: Math.max(0, Number(raw.score) || 0),
    comments: Math.max(0, Number(raw.comments) || 0),
  };
}

function linkKey(link) {
  return `${link.sourceId}|${canonicalUrl(link.discussUrl || link.url)}`;
}

/* Puts every raw entry into an existing item when it's the same story,
   otherwise starts a new item. */
function mergeAll(previousItems, batches, sourcesById) {
  const items = previousItems.map((i) => ({ ...i, links: i.links.map((l) => ({ ...l })), _tokens: titleTokens(i.title) }));
  const byUrl = new Map();
  const index = (item) => {
    for (const l of item.links) {
      for (const u of [l.url, l.discussUrl]) {
        const c = u && canonicalUrl(u);
        if (c) byUrl.set(c, item);
      }
    }
  };
  items.forEach(index);

  for (const { src, entries } of batches) {
    for (const raw of entries) {
      const link = linkFromRaw(raw, src);
      const canon = canonicalUrl(raw.url);
      const discussCanon = raw.discussUrl && canonicalUrl(raw.discussUrl);
      let item = (canon && byUrl.get(canon)) || (discussCanon && byUrl.get(discussCanon));

      if (!item) {
        // No shared link: look for a story with almost the same title.
        const tokens = titleTokens(raw.title);
        let best = 0;
        let bestItem = null;
        for (const candidate of items) {
          const s = similarity(tokens, candidate._tokens);
          if (s > best) { best = s; bestItem = candidate; }
        }
        item = best >= 0.6 ? bestItem : null;
      }

      if (!item) {
        item = {
          id: `${(raw.published || NOW.toISOString()).slice(0, 10)}-${slug(raw.title)}-${hashId(canon || raw.title)}`,
          title: raw.title,
          summary: raw.summary || '',
          url: raw.url,
          published: raw.published || NOW.toISOString(),
          firstSeen: NOW.toISOString(),
          links: [],
          _tokens: titleTokens(raw.title),
          _hints: [],
        };
        items.push(item);
      }

      const key = linkKey(link);
      const existing = item.links.find((l) => linkKey(l) === key);
      if (existing) Object.assign(existing, link);
      else item.links.push(link);

      item._hints = item._hints || [];
      item._hints.push({ category: raw.category || src.category, sourceType: src.sourceType, official: src.sourceType === 'official announcement' });
      item._seenThisRun = true;

      // Prefer an official page, then a real article over a discussion page, and a longer summary.
      if (src.sourceType === 'official announcement') item.url = raw.url;
      if (!item.summary || (raw.summary && raw.summary.length > item.summary.length && !item._officialSummary)) {
        item.summary = raw.summary || item.summary;
      }
      if (src.sourceType === 'official announcement') {
        item.title = raw.title;
        item.summary = raw.summary || item.summary;
        item._officialSummary = true;
      }
      if (raw.published && raw.published < item.published) item.published = raw.published;
      index(item);
    }
  }
  return items;
}

/* ---------------------------------------------------------------- scoring */

function engagement(item, sourcesById) {
  let e = 0;
  for (const l of item.links) {
    const w = (sourcesById[l.sourceId] && sourcesById[l.sourceId].weight) || 1;
    e += (l.score + 1.5 * l.comments) * w;
  }
  return Math.round(e);
}

function scoreItems(items, sourcesById, previousRun, settings) {
  const hoursSinceLastRun = previousRun ? Math.max(0.5, (NOW - new Date(previousRun)) / HOUR) : null;

  for (const item of items) {
    const hints = item._hints || [];
    const sourceCats = [...new Set(hints.map((h) => h.category).filter(Boolean))];
    const sourceTypes = [...new Set(hints.map((h) => h.sourceType).filter(Boolean))];
    // Keep earlier labels if this run saw no new hints (e.g. the item dropped off a source).
    if (hints.length || !item.category) {
      item.category = pickCategory(item.title, item.summary, sourceCats);
      if (item.sourceType !== 'official announcement') {
        item.sourceType = pickSourceType(item.title, item.summary, sourceTypes);
      }
    }
    if (!CATEGORIES.includes(item.category)) item.category = 'News';

    const e = engagement(item, sourcesById);
    const distinctSources = new Set(item.links.map((l) => l.sourceId)).size;
    const ageHours = Math.max(0, (NOW - new Date(item.published)) / HOUR);
    const base = item.sourceType === 'official announcement' ? 20 : 0;
    const raw = 22 * Math.log10(1 + e) + 12 * (distinctSources - 1) + base;
    const decay = Math.pow(0.5, ageHours / 48);
    item.heat = Math.min(100, Math.round(raw * decay));

    // How fast is it gaining attention? Compare with the last run when we can.
    const previousE = typeof item.engagement === 'number' ? item.engagement : null;
    item._velocity = previousE != null && hoursSinceLastRun && !item._isNewThisRun
      ? (e - previousE) / hoursSinceLastRun
      : e / Math.max(ageHours, 2);
    item.engagement = e;
    item._ageHours = ageHours;
  }

  // Trending: the fastest risers from the last two days, above a minimum speed.
  const candidates = items
    .filter((i) => i._ageHours <= 48 && i._velocity >= settings.trendingMinPerHour)
    .sort((a, b) => b._velocity - a._velocity)
    .slice(0, settings.trendingMax);
  const trendingIds = new Set(candidates.map((i) => i.id));
  for (const item of items) item.trending = trendingIds.has(item.id);
}

/* ---------------------------------------------------------------- output */

const DAY = (iso) => iso.slice(0, 10);

function publicItem(item) {
  const sources = [...new Set(item.links.map((l) => l.source))];
  return {
    id: item.id,
    title: item.title,
    summary: item.summary,
    url: item.url,
    category: item.category,
    sourceType: item.sourceType,
    source: sources.join(' · '),
    date: DAY(item.published),
    published: item.published,
    firstSeen: item.firstSeen,
    heat: item.heat,
    trending: item.trending,
    engagement: item.engagement,
    links: item.links,
    // AI-written notes (GitHub Models). Empty when AI is off or hasn't reached
    // this story; the app then uses simple rules instead.
    ai_summary: item.ai_summary || null,
    why_it_matters: item.why_it_matters || null,
    ai_verdict: item.ai_verdict || null,
    ai_joke: item.ai_joke || null,
    ai_model: item.ai_model || null,
  };
}

function archiveItem(item) {
  return {
    id: item.id,
    title: item.title,
    summary: cleanText(item.summary, 160),
    url: item.url,
    category: item.category,
    sourceType: item.sourceType,
    source: [...new Set(item.links.map((l) => l.source))].join(' · '),
    date: DAY(item.published),
    heat: item.heat,
    peakHeat: Math.max(item.heat, item.peakHeat || 0),
    trending: item.trending || item.wasTrending || false,
    links: item.links.map((l) => ({ source: l.source, url: l.discussUrl || l.url, score: l.score, comments: l.comments })),
    ...(item.ai_summary ? { ai_summary: item.ai_summary } : {}),
    ...(item.why_it_matters ? { why_it_matters: item.why_it_matters } : {}),
    ...(item.ai_verdict ? { ai_verdict: item.ai_verdict } : {}),
    ...(item.ai_joke ? { ai_joke: item.ai_joke } : {}),
  };
}

function updateArchive(items, settings) {
  const archiveDir = path.join(DATA_DIR, 'archive');
  const byDay = new Map();
  for (const item of items) {
    const day = DAY(item.firstSeen);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(item);
  }
  for (const [day, dayItems] of byDay) {
    const file = path.join(archiveDir, `${day}.json`);
    const existing = readJSON(file, { items: [] });
    const map = new Map((existing.items || []).map((i) => [i.id, i]));
    for (const item of dayItems) {
      const old = map.get(item.id);
      const next = archiveItem(item);
      if (old) {
        next.peakHeat = Math.max(next.peakHeat, old.peakHeat || 0);
        next.trending = next.trending || Boolean(old.trending);
      }
      map.set(item.id, next);
    }
    const list = [...map.values()].sort((a, b) => b.peakHeat - a.peakHeat).slice(0, settings.archiveMaxPerDay);
    writeJSON(file, { date: day, items: list });
  }

  // Rebuild the list of days from the files that exist.
  const days = fs.existsSync(archiveDir)
    ? fs.readdirSync(archiveDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse()
    : [];
  const index = days.map((f) => {
    const d = readJSON(path.join(archiveDir, f), { items: [] });
    return { date: f.slice(0, 10), count: (d.items || []).length };
  });
  writeJSON(path.join(archiveDir, 'index.json'), { updated: NOW.toISOString(), days: index });

  const touchedDays = [...byDay.keys()];
  updateSearchFiles(archiveDir, touchedDays);
  updateDigests(archiveDir, touchedDays);
  updateTopWindows(archiveDir);
}

/* Top stories of the last 7 and 30 days, for the feed's time window buttons.
   One small file, so the app doesn't have to open a month of day files. */
const TOP_WINDOW_SIZE = 60;

function updateTopWindows(archiveDir) {
  const today = DAY(NOW.toISOString());
  const since = (days) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (days - 1));
    return d.toISOString().slice(0, 10);
  };
  const windows = {};
  for (const [key, days] of [['week', 7], ['month', 30]]) {
    const from = since(days);
    const best = new Map();
    for (const day of daysInArchive(archiveDir).filter((d) => d >= from && d <= today)) {
      for (const item of readDay(archiveDir, day)) {
        const old = best.get(item.id);
        if (!old || (item.peakHeat || 0) > (old.peakHeat || 0)) best.set(item.id, item);
      }
    }
    windows[key] = {
      from,
      to: today,
      items: [...best.values()].sort((a, b) => (b.peakHeat || 0) - (a.peakHeat || 0)).slice(0, TOP_WINDOW_SIZE),
    };
  }
  writeJSON(path.join(DATA_DIR, 'top-windows.json'), { updated: NOW.toISOString(), windows });
}

function readDay(archiveDir, day) {
  return readJSON(path.join(archiveDir, `${day}.json`), { items: [] }).items || [];
}

function daysInArchive(archiveDir) {
  return fs.readdirSync(archiveDir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .map((f) => f.slice(0, 10))
    .sort();
}

/* One small search file per month: just enough to find a story
   (id, date, title, category, peak heat, link). */
function updateSearchFiles(archiveDir, touchedDays) {
  const months = new Set(touchedDays.map((d) => d.slice(0, 7)));
  const allDays = daysInArchive(archiveDir);
  for (const month of months) {
    const rows = [];
    for (const day of allDays.filter((d) => d.startsWith(month))) {
      for (const i of readDay(archiveDir, day)) rows.push([i.id, day, i.title, i.category, i.peakHeat || i.heat || 0, i.url]);
    }
    rows.sort((a, b) => b[1].localeCompare(a[1]) || b[4] - a[4]);
    writeJSON(path.join(archiveDir, `search-${month}.json`), { month, fields: ['id', 'date', 'title', 'category', 'heat', 'url'], items: rows });
  }
}

/* ISO week, e.g. 2026-W51 (weeks start on Monday). */
function isoWeek(day) {
  const d = new Date(`${day}T00:00:00Z`);
  const weekday = (d.getUTCDay() + 6) % 7;
  const monday = new Date(d - weekday * 24 * HOUR);
  const thursday = new Date(+monday + 3 * 24 * HOUR);
  const year = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week1Monday = new Date(jan4 - ((jan4.getUTCDay() + 6) % 7) * 24 * HOUR);
  const week = Math.round((monday - week1Monday) / (7 * 24 * HOUR)) + 1;
  const sunday = new Date(+monday + 6 * 24 * HOUR);
  return { key: `${year}-W${String(week).padStart(2, '0')}`, from: DAY(monday.toISOString()), to: DAY(sunday.toISOString()) };
}

function monthInfo(day) {
  const [y, m] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { key: day.slice(0, 7), from: `${day.slice(0, 7)}-01`, to: `${day.slice(0, 7)}-${String(last).padStart(2, '0')}` };
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/* "Top 10" for each week and month, by the highest heat a story reached. */
function updateDigests(archiveDir, touchedDays) {
  const digestDir = path.join(DATA_DIR, 'digests');
  const allDays = daysInArchive(archiveDir);
  const periods = new Map();
  for (const day of touchedDays) {
    const w = isoWeek(day);
    const m = monthInfo(day);
    periods.set(w.key, { ...w, type: 'week', label: `Week of ${Number(w.from.slice(8))} ${MONTH_NAMES[Number(w.from.slice(5, 7)) - 1]} ${w.from.slice(0, 4)}` });
    periods.set(m.key, { ...m, type: 'month', label: `${MONTH_NAMES[Number(m.key.slice(5)) - 1]} ${m.key.slice(0, 4)}` });
  }
  for (const p of periods.values()) {
    const seen = new Set();
    const items = allDays
      .filter((d) => d >= p.from && d <= p.to)
      .flatMap((d) => readDay(archiveDir, d))
      .sort((a, b) => (b.peakHeat || 0) - (a.peakHeat || 0))
      .filter((i) => !seen.has(i.id) && seen.add(i.id))
      .slice(0, 10);
    writeJSON(path.join(digestDir, `${p.key}.json`), { key: p.key, type: p.type, label: p.label, from: p.from, to: p.to, items });
  }
  const index = fs.readdirSync(digestDir)
    .filter((f) => /^\d{4}-(W\d{2}|\d{2})\.json$/.test(f))
    .map((f) => {
      const d = readJSON(path.join(digestDir, f), {});
      return { key: d.key, type: d.type, label: d.label, from: d.from, to: d.to };
    })
    .sort((a, b) => b.from.localeCompare(a.from) || a.type.localeCompare(b.type));
  writeJSON(path.join(digestDir, 'index.json'), { updated: NOW.toISOString(), digests: index });
}

function writeSummary(log) {
  const lines = [
    `## News collection: ${log.itemCount} stories in feed`,
    '',
    '| Source | Result | Items |',
    '| --- | --- | --- |',
    ...log.sources.map((s) => `| ${s.name} | ${s.status === 'ok' ? '✅ ok' : s.status === 'off' ? '⚪ off' : `⚠️ ${s.status}: ${s.reason}`} | ${s.count ?? ''} |`),
    '',
    `Price tracker: ${log.tracker ? (log.tracker.stale && log.tracker.stale.length ? `⚠️ ${log.tracker.stale.length} price(s) need updating (not checked for over ${log.tracker.staleDays} days, or an introductory price ended): ${log.tracker.stale.join(', ')}` : log.tracker.status) : 'not checked'}`,
    '',
    `AI notes: ${log.ai ? `${log.ai.status}${log.ai.written != null ? ` (${log.ai.written} stories)` : ''}${log.ai.reason ? `: ${log.ai.reason}` : ''}` : 'not run'}`,
  ];
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  }
  // Messages on the run's page in GitHub: one summary, plus a warning per problem.
  // (GitHub shows at most 10 of each kind, so they're kept few.)
  if (process.env.GITHUB_ACTIONS) {
    const ok = log.sources.filter((s) => s.status === 'ok').map((s) => `${s.name} ${s.count}`);
    console.log(`::notice title=${log.itemCount} stories in feed::Worked: ${ok.join(' · ') || 'none'}`);
    for (const s of log.sources) {
      if (s.status === 'ok' || s.status === 'off') continue;
      console.log(`::warning title=${s.name} ${s.status}::${String(s.reason).replace(/\r?\n/g, ' ')}`);
    }
    if (log.ai && (log.ai.status === 'failed' || log.ai.status === 'partial')) {
      console.log(`::warning title=AI notes ${log.ai.status}::${String(log.ai.reason).replace(/\r?\n/g, ' ')} (the app uses simple rules instead)`);
    }
    if (log.tracker && log.tracker.stale && log.tracker.stale.length) {
      console.log(`::warning title=Price tracker may be out of date::${log.tracker.stale.length} price(s) need updating (not checked for over ${log.tracker.staleDays} days, or an introductory price ended). Update them and lastChecked in data/tracker.json after checking the official pages.`);
    }
  }
}

/* ---------------------------------------------------------------- main */

async function main() {
  const started = Date.now();
  const config = readJSON(CONFIG_FILE, null);
  if (!config || !Array.isArray(config.sources)) throw new Error(`Could not read ${CONFIG_FILE}`);
  const settings = {
    feedDays: 4, feedMax: 150, archiveMaxPerDay: 200, trendingMax: 8, trendingMinPerHour: 15,
    ...(config.settings || {}),
  };
  const sourcesById = Object.fromEntries(config.sources.map((s) => [s.id, s]));

  const log = { ranAt: NOW.toISOString(), sources: [] };
  const batches = [];

  for (const src of config.sources) {
    const entry = { id: src.id, name: src.name };
    log.sources.push(entry);
    if (!src.enabled) {
      Object.assign(entry, { status: 'off' });
      continue;
    }
    const fetcher = fetchers[src.type];
    if (!fetcher) {
      Object.assign(entry, { status: 'skipped', reason: `unknown type "${src.type}"` });
      continue;
    }
    try {
      let entries = await fetcher(src);
      const fetched = entries.length;
      const needsFilter = src.aiFilter ?? ['hackernews', 'hackernews-show', 'lemmy', 'bluesky', 'mastodon', 'reddit'].includes(src.type);
      if (needsFilter) entries = entries.filter((e) => isAboutAI(`${e.title} ${e.summary || ''}`));
      entries = entries.filter((e) => e.title && /^https?:\/\//.test(e.url));
      batches.push({ src, entries });
      Object.assign(entry, { status: 'ok', count: entries.length, fetched });
      console.log(`✓ ${src.name}: ${entries.length} items (of ${fetched})`);
    } catch (err) {
      const status = err instanceof Skip ? 'skipped' : 'failed';
      Object.assign(entry, { status, reason: err.name === 'TimeoutError' ? 'timed out after 20s' : err.message });
      console.log(`✗ ${src.name}: ${status}: ${entry.reason}`);
    }
  }

  // Previous feed: keep stories from earlier runs so history and counts carry on.
  const previous = readJSON(path.join(DATA_DIR, 'feed.json'), { items: [] });
  const previousItems = (previous.items || []).filter((i) => Array.isArray(i.links) && i.links.length);
  const previousIds = new Set(previousItems.map((i) => i.id));

  let items = mergeAll(previousItems, batches, sourcesById);
  for (const item of items) item._isNewThisRun = !previousIds.has(item.id);
  scoreItems(items, sourcesById, previous.updated && previousItems.length ? previous.updated : null, settings);

  // The feed: recent stories only, hottest first.
  const cutoff = NOW - settings.feedDays * 24 * HOUR;
  items = items.filter((i) => new Date(i.firstSeen) >= cutoff || new Date(i.published) >= cutoff);
  items.sort((a, b) => b.heat - a.heat || String(b.published).localeCompare(String(a.published)));

  for (const item of items) {
    item.peakHeat = Math.max(item.heat, item.peakHeat || 0);
    item.wasTrending = item.trending || item.wasTrending || false;
  }

  const anySourceWorked = log.sources.some((s) => s.status === 'ok');
  if (!anySourceWorked) {
    log.itemCount = previousItems.length;
    log.durationSeconds = Math.round((Date.now() - started) / 1000);
    writeJSON(path.join(DATA_DIR, 'run-log.json'), log);
    writeSummary(log);
    console.log('No source worked this time. The previous feed was kept unchanged.');
    return log;
  }

  const feedItems = items.slice(0, settings.feedMax);

  // AI notes for new popular stories (free GitHub Models). Never stops the run.
  try {
    log.ai = await enrich(feedItems, config.ai, { request, now: NOW });
  } catch (err) {
    log.ai = { status: 'failed', reason: err.message };
  }
  console.log(`AI notes: ${log.ai.status}${log.ai.written != null ? `, ${log.ai.written} written in ${log.ai.requests} requests` : ''}${log.ai.reason ? ` (${log.ai.reason})` : ''}`);
  writeJSON(path.join(DATA_DIR, 'feed.json'), {
    updated: NOW.toISOString(),
    items: feedItems.map((i) => ({ ...publicItem(i), peakHeat: i.peakHeat, wasTrending: i.wasTrending })),
  });
  updateArchive(feedItems, settings);

  // Jargon radar and price tracker check. Extras: never stop the run.
  try {
    const glossary = readJSON(path.join(DATA_DIR, 'glossary.json'), { terms: [] });
    const candidates = findGlossaryCandidates(feedItems, glossary.terms || []);
    writeJSON(path.join(DATA_DIR, 'glossary-candidates.json'), { updated: NOW.toISOString(), terms: candidates });
    log.glossaryCandidates = candidates.length;
  } catch (err) {
    log.glossaryCandidates = `failed: ${err.message}`;
  }
  log.tracker = checkTracker(readJSON(path.join(DATA_DIR, 'tracker.json'), null), NOW);

  log.itemCount = feedItems.length;
  log.durationSeconds = Math.round((Date.now() - started) / 1000);
  writeJSON(path.join(DATA_DIR, 'run-log.json'), log);
  writeSummary(log);
  console.log(`Done: ${feedItems.length} stories in the feed, ${feedItems.filter((i) => i.trending).length} trending.`);
  return log;
}

if (require.main === module) {
  main().catch((err) => {
    // Only a broken config or a bug ends up here; single sources never stop the run.
    console.error(err);
    process.exit(1);
  });
}

module.exports = { main, parseFeed, canonicalUrl, titleTokens, similarity, cleanText, updateTopWindows };
