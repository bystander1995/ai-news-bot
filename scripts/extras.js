/* Extras for the collector (Phase 3 and 4).

   1. Jargon radar: finds short "techy" words (acronyms like RLHF or MCP) that
      keep turning up in the news but that the glossary doesn't explain yet.
      The app shows them in Learn as "Words in the news we don't explain yet",
      so you know which words to add to data/glossary.json.

   2. Price tracker check: data/tracker.json is filled in by hand from official
      pricing pages. Each price has a "lastChecked" date. This warns in the
      run log when a price hasn't been checked for a while. */

'use strict';

// Acronyms that aren't jargon worth explaining (countries, job titles, companies, units, shouting).
const STOPLIST = new Set(`
AI US USA UK EU UN CEO CTO CFO COO VP HR PR IT TV PC OK HN AMA TIL PSA ELI5 FAQ
NEW THE AND FOR NOW WOW OMG LOL WTF IMO IMHO TLDR TL DR DIY FYI ASAP ETA RIP
NVIDIA INTEL IBM AMD MIT NYT BBC CNN FTC SEC DOJ FBI NSA NASA WSJ NHS ABC CBS NBC
AM PM AD BC II III IV VI VII VIII IX XI XII
GB MB TB KB
`.trim().split(/\s+/));

const ACRONYM = /\b[A-Z][A-Z0-9]{1,5}(?:s)?\b/g;
const HOW_MANY = 25;

function knownWords(glossaryTerms) {
  const known = new Set();
  for (const t of glossaryTerms || []) {
    for (const w of [t.term, ...(t.aliases || [])]) {
      if (!w) continue;
      known.add(w.toLowerCase());
      // "Large language model (LLM)" style: also know the bit in brackets.
      const inBrackets = w.match(/\(([^)]+)\)/);
      if (inBrackets) known.add(inBrackets[1].toLowerCase());
    }
  }
  return known;
}

/* items: feed items. Returns [{ term, count, example: { title, url } }],
   most frequent first. A word must appear in at least 2 different stories. */
function findGlossaryCandidates(items, glossaryTerms) {
  const known = knownWords(glossaryTerms);
  const found = new Map();
  for (const item of items) {
    const text = `${item.title || ''} ${item.summary || ''}`;
    const inThisStory = new Set();
    for (const m of text.matchAll(ACRONYM)) {
      let word = m[0];
      // "LLMs" -> "LLM", but leave words like "AWS" alone.
      if (/[A-Z0-9]s$/.test(word)) word = word.slice(0, -1);
      if (word.length < 2 || /\d/.test(word)) continue; // skip codes like H100, M4, A3B
      if (STOPLIST.has(word) || known.has(word.toLowerCase())) continue;
      inThisStory.add(word);
    }
    for (const word of inThisStory) {
      const entry = found.get(word) || { term: word, count: 0, example: { title: item.title, url: item.url } };
      entry.count++;
      found.set(word, entry);
    }
  }
  return [...found.values()]
    .filter((e) => e.count >= 2)
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .slice(0, HOW_MANY);
}

/* tracker: contents of data/tracker.json (or null). */
function checkTracker(tracker, now = new Date()) {
  if (!tracker || !Array.isArray(tracker.prices)) return { status: 'no tracker file' };
  const staleDays = tracker.staleAfterDays || 60;
  const name = (p) => `${p.provider} ${p.model}`;
  // Rows with no price yet just link to the official page: "not checked", not "stale".
  const priced = tracker.prices.filter((p) => p.input != null || p.output != null);
  const unchecked = tracker.prices.filter((p) => p.input == null && p.output == null).map(name);
  const stale = priced
    .filter((p) => {
      const checked = p.lastChecked ? new Date(p.lastChecked) : null;
      // An introductory price past its last day also needs updating.
      const expired = p.validUntil && now.toISOString().slice(0, 10) > p.validUntil;
      return expired || !checked || isNaN(checked) || (now - checked) / 86400000 > staleDays;
    })
    .map(name);
  return { status: stale.length ? 'some prices out of date' : 'ok', rows: tracker.prices.length, staleDays, stale, unchecked };
}

module.exports = { findGlossaryCandidates, checkTracker, STOPLIST };
