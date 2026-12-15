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
                     └─► data/run-log.json           which sources worked, and why any failed
```

| File | What it does |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The app |
| `manifest.json`, `icons/`, `sw.js` | Make it installable and work offline |
| `sources.json` | **The switchboard**: turn sources on and off here |
| `scripts/collect.js` | The collector the Action runs |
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

## What the labels mean

- **Heat (🌡 0 to 100):** points and comments from every source, plus a bonus for each extra place covering the story. It fades as the story gets older.
- **🔥 Trending:** among the fastest-rising stories of the last two days.
- **Source type** (used by the Hype meter in Phase 2):
  - official announcement: a company's own blog
  - independent test: benchmarks or "I tried it"
  - community reaction: forum discussion
  - unverified claim: rumours and leaks

## Trying it on your computer

Run `python3 -m http.server` in this folder and visit <http://localhost:8000>.
