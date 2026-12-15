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
                     └─► data/run-log.json           which sources worked, and why any failed
```

| File | What it does |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The app |
| `manifest.json`, `icons/`, `sw.js` | Make it installable and work offline |
| `sources.json` | **The switchboard**: turn sources on and off here |
| `scripts/collect.js` | The collector the Action runs |
| `scripts/enrich.js` | Optional AI notes (TL;DR, why it matters, community verdict) |
| `scripts/rules.js` | Keyword rules for categories and labels. Edit freely. |
| `scripts/test/` | Tests with sample data (`node --test scripts/test/collect.test.js`) |
| `.github/workflows/collect.yml` | The schedule |
| `data/glossary.json` | Beginner explanations of AI terms |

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
matters" line and a community verdict for new popular stories. It's free (with
daily limits) and needs no key: the Action uses GitHub's built-in token.
AI-written lines show a small **AI** marker in the app.

When GitHub Models isn't available, the app uses simple rules instead:
- TL;DR: the summary's first sentence
- Why it matters: a sentence based on the story's category and label
- Verdict: worked out from points and comments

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

## Your data stays on your phone

Saved stories, read marks, settings (text size, layout, level, theme, sort) and
your last visit time are stored only in the browser on your phone, never in
this repository.

## Trying it on your computer

Run `python3 -m http.server` in this folder and visit <http://localhost:8000>.
