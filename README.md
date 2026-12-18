# AI News Reader

A personal AI news reader you can install on your phone. It's plain HTML, CSS and
JavaScript with no build step, hosted free on GitHub Pages. A free GitHub Action
collects fresh stories every 3 hours.

> **Never put passwords or API keys in this repository. It is public.**
> Ground rules for working on it are in [`CLAUDE.md`](CLAUDE.md); the plan is in [`ROADMAP.md`](ROADMAP.md).

## How it fits together

```
sources.json ──► scripts/collect.js (GitHub Action, every 3 hours)
                     │
                     ├─► data/feed.json              latest stories (the app reads this)
                     ├─► data/archive/YYYY-MM-DD.json one small file per day
                     ├─► data/archive/index.json     list of saved days
                     ├─► data/archive/search-YYYY-MM.json  titles for searching all history
                     ├─► data/digests/                weekly and monthly Top 10s
                     ├─► data/top-windows.json       hottest stories of the last 7 and 30 days
                     ├─► data/glossary-candidates.json  words in the news the glossary doesn't explain yet
                     └─► data/run-log.json           which sources worked, why any failed, and old prices

data/tracker.json  ◄── typed in by hand from official pricing pages (the app's Prices page)
```

| File | What it does |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The app |
| `mine.js` | The Mine tab: notes and tags, Things to try, Did it matter?, predictions, backup |
| `reddit.js` | The Reddit tab and the 🔎 On Reddit button (links only, nothing is downloaded from Reddit) |
| `extras.js` | Spoken briefing, Prices, Explain the joke, jargon radar in Learn |
| `manifest.json`, `icons/`, `sw.js` | Make it installable and work offline |
| `sources.json` | **The switchboard**: turn sources on and off here |
| `scripts/collect.js` | The collector the Action runs |
| `scripts/enrich.js` | Optional AI notes (TL;DR, why it matters, community verdict) |
| `scripts/rules.js` | Keyword rules for categories and labels. Edit freely. |
| `scripts/extras.js` | Jargon radar (finds unexplained acronyms) and the price "last checked" warning |
| `scripts/test/` | Tests with sample data (`node --test scripts/test/collect.test.js`) |
| `.github/workflows/collect.yml` | The schedule |
| `data/glossary.json` | Beginner explanations of AI terms. Add words here. |
| `data/tracker.json` | Model prices and expected launches, filled in by hand |
| `data/subreddits.json` | The AI subreddits in the Reddit tab, in groups. Add, remove or reword freely. |

## Turning sources on and off

Open `sources.json` on GitHub, click the pencil ✏️, change `"enabled": true` to
`false` (or the other way round), then click **Commit changes**. The next run uses it.

To add a lab blog, copy one of the `"type": "rss"` lines and change the `id`,
`name` and `url`.

## Running the collector by hand

Go to **Actions → Collect news → Run workflow**. After about a minute, open the
run to see which sources worked. Problems show as yellow warnings.

## AI notes (optional, free)

The collector can ask **GitHub Models** to write a one-line TL;DR, a "Why it
matters" line and a community verdict for new popular stories, and a one-line
"Explain the joke" for memes. It's free (with
daily limits) and needs no key: the Action uses GitHub's built-in token.
AI-written lines show a small **AI** marker in the app.

When GitHub Models isn't available, the app uses simple rules instead:
- TL;DR: the summary's first sentence
- Why it matters: a sentence based on the story's category and label
- Verdict: worked out from points and comments
- Explain the joke: a guess at the type of joke from its words, plus the glossary words in it

To switch the AI off, set `"ai": { "enabled": false }` in `sources.json`.

## What the labels mean

- **Heat (🌡 0 to 100):** points and comments from every source, plus a bonus for each extra place covering the story. It fades as the story gets older.
- **🔥 Trending:** among the fastest-rising stories of the last two days.
- **Hype meter**, from the story's source type:
  - ✅ Confirmed: official announcement on a company's own blog
  - 🔬 Tested: independent test, benchmarks or "I tried it"
  - 💬 Chatter: community reaction in forum discussion
  - ⚠️ Unverified: rumours and leaks
  - 🎈 Hype alert: an unverified story with high heat

## Prices page

`data/tracker.json` is updated **by hand**: check a company's official pricing
page, type the price in (US dollars per million tokens), and set `lastChecked`
to that day. Leave `input` and `output` as `null` for a model you haven't
checked: the app then just links to the official page. After 60 days (change
`staleAfterDays`) the app shows "may be out of date" and the collector's run
page shows a yellow warning. For a price that only lasts until a set date,
add `"validUntil": "YYYY-MM-DD"` and you'll get the same warning once it has
ended. Only add launches to `releases` once the company
has announced them itself.

## Reddit

Reddit can't be a news source here: it ended its RSS feeds, closed new API
sign-ups, and its rules forbid scraping. So the app only **links** to Reddit:

- The **👽 Reddit** tab lists AI subreddits from `data/subreddits.json`. Pick a
  time (Hot now, Today, This week, This month, This year, All time) and tap one
  to open its top posts in the Reddit app or website. Type in the box to filter
  the list, or to search all of Reddit.
- Each story card has a **🔎 On Reddit** link that searches Reddit for that
  story's title, so you can see what people there are saying.

To add a subreddit, copy one of the `{ "name": ..., "about": ... }` lines in
`data/subreddits.json`. Nothing else needs changing.

## Time windows on the feed

Above the feed: **Latest** (the newest stories), **24 hours**, **7 days** and
**30 days**. The 7 and 30 day lists are the hottest stories from the saved
archive, made by the collector in `data/top-windows.json`.

## The jargon radar

The collector looks for short acronyms (like RLHF or MCP) that appear in at least
two current stories but aren't in `data/glossary.json`. They're listed in
**Learn → Words in the news we don't explain yet**. To explain one, add it to
`data/glossary.json` (copy an existing line). Common words that aren't jargon,
such as CEO or USA, are ignored: the list is `STOPLIST` in `scripts/extras.js`.

## Your data stays on your phone

Saved stories, notes and tags, the Things to try shelf, "Did it matter?" answers,
predictions, words you've looked up, read marks, settings and your last visit
time are stored only in the browser on your phone, never in this repository.

Use **Mine → Backup → Download backup** now and then: it saves one file with
all of it. **Restore from file** puts it back, on the same phone or a new one.

## Trying it on your computer

Run `python3 -m http.server` in this folder and visit <http://localhost:8000>.
