# AI News Reader

A personal AI news reader you can install on your phone. It's plain HTML, CSS and
JavaScript, with no build step, and it's hosted free on GitHub Pages.

> **Never put passwords or API keys in this repository. It is public.**

## What's in here

| File | What it does |
| --- | --- |
| `index.html` | The page: top bar, Feed / Saved / Learn tabs |
| `styles.css` | Look and feel, light and dark themes |
| `app.js` | All the logic: filters, search, saving, glossary pop-ups |
| `data/feed.json` | The news items. Replace this to update the feed |
| `data/glossary.json` | Beginner explanations of AI terms |
| `manifest.json`, `icons/`, `sw.js` | Make it installable and work offline |

## Updating the news

Edit `data/feed.json`. Each item looks like this:

```json
{
  "id": "2026-12-15-some-short-name",
  "category": "News",
  "title": "Headline",
  "summary": "Two or three sentences.",
  "source": "Where it came from",
  "date": "2026-12-15",
  "url": "https://..."
}
```

- `category` must be one of `News`, `Models`, `Tips`, `Tools`, `Memes`.
- `id` must be unique; saved items are remembered by it.
- Also change `"updated"` at the top of the file.

Glossary words that appear in a title or summary are underlined automatically.
To add a term, add an entry to `data/glossary.json`.

If you change app files (HTML, CSS, JS), change `VERSION` at the top of `sw.js`
(e.g. `v1` to `v2`) so installed copies pick up the change.

## Trying it on your computer

Opening `index.html` directly won't load the data. Instead, from this folder run
`python3 -m http.server` and visit <http://localhost:8000>.
