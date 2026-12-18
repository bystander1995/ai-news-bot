# Roadmap

Each phase is planned, approved, built, and then ticked off here.

## Phase 1: Data collection and history
- [x] GitHub Action that runs every few hours, collects items and commits them to the repo
- [x] Sources, each switchable in `sources.json`, using allowed methods (RSS or official API), skipped and logged on failure:
  - [ ] Reddit: **not possible for free.** Reddit shut down RSS on 13 Nov 2026 and closed new API applications on 31 Oct 2026. It's in `sources.json`, switched off. Replaced by Lemmy (programmer_humor, technology, LocalLLaMA).
  - [x] Hacker News, including Show HN
  - [x] DEV Community
  - [x] GitHub trending AI projects
  - [x] Lab and company blogs via RSS
  - [x] Optional Bluesky or Mastodon accounts (switched off until you add accounts)
- [x] Categories: News, Models, Tips, Tools, Memes, How people use it
- [x] Heat score (upvotes, comments, number of sources) and a "Trending" flag for fast risers
- [x] Merge duplicates into one item with combined popularity and all links
- [x] Daily archive files (`data/archive/YYYY-MM-DD.json`), kept small
- [x] Source-type label on every item: official announcement, independent test, community reaction or unverified claim

## Phase 2: Reading and look-back
- [x] Sort by newest, most popular or most discussed
- [x] Timeline to browse any past day, and search across the whole archive
- [x] Weekly and monthly "Top 10" digests
- [x] Read/unread marking and a "Catch me up" view since the last visit
- [x] Short TL;DR and a "Why it matters" line on each card (rules for now; AI version ready but waiting for GitHub Models to answer)
- [x] Text size control and a compact mode
- [x] "My level" setting (Beginner, Intermediate, Advanced) that shows more or fewer explanations
- [x] Hype meter badge on each card, based on the source-type label
- [x] Community verdict: a one-line take on how Hacker News and Lemmy reacted (Reddit unavailable; rules for now, AI version ready)

## Phase 3: Personal tools (stored on the phone, with export/import backup)
- [x] Saved items with personal notes and tags (search covers notes; tap a tag to filter)
- [x] "Things to try" shelf: To try, Tried, Worked, Didn't work
- [x] "Did it matter?": a check-in 30 days after saving, used to tune highlights (⭐ For you, small lift in Hottest; can be switched off in Settings)
- [x] Prediction log with dates and reminders to mark them right or wrong, with a running score
- [x] Jargon radar: track tapped terms, "new words this week", hide terms marked as understood, grow the glossary (44 terms now, plus a list of unexplained words found in the news)
- [x] Backup: download everything personal as one file, and restore it

## Phase 4: Extras
- [x] Spoken briefing: a 2-minute summary of today's top items using the phone's text-to-speech, with play and pause
- [x] Price and release tracker: expected launches and cost per million tokens, with "last checked" dates (Anthropic, OpenAI and Google prices filled in from official pages on 15 Dec 2026; Google's are Google Cloud prices; no launches officially announced yet)
- [x] "Explain the joke" button on memes (rules for now; AI version ready for when GitHub Models answers)

## Extra: Reddit and time windows (asked for on 18 Dec 2026)
- [x] Reddit tab: 45 AI subreddits in groups with short descriptions, opening their top posts for Hot now, Today, This week, This month, This year or All time (links only; Reddit has closed its feeds and API to new apps)
- [x] 🔎 On Reddit button on every story, searching Reddit for its title
- [x] Feed time windows: Latest, 24 hours, 7 days and 30 days (hottest from the archive)
