# Roadmap

Each phase is planned, approved, built, and then ticked off here.

## Phase 1: Data collection and history
- [ ] GitHub Action that runs every few hours, collects items and commits them to the repo
- [ ] Sources, each switchable in `sources.json`, using allowed methods (RSS or official API), skipped and logged on failure:
  - [ ] Reddit (r/LocalLLaMA, r/ChatGPTCoding, r/ClaudeAI, r/MachineLearning, r/singularity, r/ProgrammerHumor)
  - [ ] Hacker News, including Show HN
  - [ ] DEV Community
  - [ ] GitHub trending AI projects
  - [ ] Lab and company blogs via RSS
  - [ ] Optional Bluesky or Mastodon accounts
- [ ] Categories: News, Models, Tips, Tools, Memes, How people use it
- [ ] Heat score (upvotes, comments, number of sources) and a "Trending" flag for fast risers
- [ ] Merge duplicates into one item with combined popularity and all links
- [ ] Daily archive files (`data/archive/YYYY-MM-DD.json`), kept small
- [ ] Source-type label on every item: official announcement, independent test, community reaction or unverified claim

## Phase 2: Reading and look-back
- [ ] Sort by newest, most popular or most discussed
- [ ] Timeline to browse any past day, and search across the whole archive
- [ ] Weekly and monthly "Top 10" digests
- [ ] Read/unread marking and a "Catch me up" view since the last visit
- [ ] Short TL;DR and a "Why it matters" line on each card
- [ ] Text size control and a compact mode
- [ ] "My level" setting (Beginner, Intermediate, Advanced) that shows more or fewer explanations
- [ ] Hype meter badge on each card, based on the source-type label
- [ ] Community verdict: a one-line take on how Reddit and Hacker News reacted

## Phase 3: Personal tools (stored on the phone, with export/import backup)
- [ ] Saved items with personal notes and tags
- [ ] "Things to try" shelf: To try, Tried, Worked, Didn't work
- [ ] "Did it matter?": a check-in 30 days after saving, used to tune highlights
- [ ] Prediction log with dates and reminders to mark them right or wrong
- [ ] Jargon radar: track tapped terms, "new words this week", hide terms marked as understood, grow the glossary

## Phase 4: Extras
- [ ] Spoken briefing: a 2-minute summary of today's top items using the phone's text-to-speech, with play and pause
- [ ] Price and release tracker: expected launches and cost per million tokens, with "last checked" dates
- [ ] "Explain the joke" button on memes
