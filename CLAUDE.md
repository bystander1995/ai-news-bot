# Ground rules for this project

The owner is a complete beginner and this repository is **public**. Every
session working on it must follow these rules.

## Cost
- Free only: GitHub Pages for hosting and GitHub Actions for scheduled jobs.
- No paid APIs or services.

## Secrets
- Never put passwords, tokens or API keys in the code, config files, commit
  messages or logs.
- If a source truly needs a key, read it from a GitHub Actions secret
  (`${{ secrets.NAME }}`) and tell the owner exactly how to add it:
  repo **Settings → Secrets and variables → Actions → New repository secret**.
- The app must keep working (skipping that source) when a secret is missing.

## The app
- Plain HTML, CSS and JavaScript. No build tools, no frameworks.
- Must keep working on an Android phone, stay installable as a PWA, and be
  usable offline with the last loaded data.
- Use relative paths everywhere. The site is served from `/ai-news-bot/`, not from `/`.
- When app files change, bump `VERSION` in `sw.js` so installed copies update.

## Sources
- Every source must be easy to turn on or off in one config file:
  `sources.json` (`"enabled": true/false`).
- Use each source's allowed access method (RSS or official API) and respect its
  terms and rate limits. Send an honest User-Agent that has no personal details.
- If a source fails, skip it and log why. Never let one source break the run.

## AI-written text
- Where a feature needs AI-written text and there's no free way to make it,
  use a simple non-AI fallback (rules or keywords), leave an optional field for
  the AI version, and tell the owner their free options.

## Working with the owner
- Explain everything in plain English and avoid jargon, or explain it.
- For every change, say how to check it on the phone.
- Work in the phases in `ROADMAP.md`. Plan each phase and wait for approval
  before building it. Tick items off when they're done.
- After each phase: push, check GitHub Pages still works, and summarise what
  changed and how to try it.
