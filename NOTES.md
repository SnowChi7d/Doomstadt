# Project notes (for anyone, human or Claude, picking this project up)

Fan-made tracker for how ready someone is for *Avengers: Doomsday*. Unofficial; not affiliated with Marvel or Disney.

## Where things are
| Path | What it is |
|---|---|
| `public/index.html` | The whole website: HTML, CSS and JavaScript in one file. It also holds the title list, spoiler notes, quiz questions, rank rules and card drawing. |
| `public/media/` | 14 images (4 background slides, 10 rank characters) and 3 sounds: `ambient.mp3` (a seamless loop of the sci-fi atmosphere), `tick.mp3` and `tock.mp3` (the countdown). |
| `lib/core.js` | All backend logic: score rules, routes, validation, moderation, rate limits. Talks to the database only through `db.get/all/run/exec`. |
| `lib/db-pg.js` | Postgres adapter (used on Vercel). |
| `lib/db-sqlite.js` | SQLite adapter (used by `server.js`). |
| `lib/vercel.js` | Adapts Vercel's request/response to `core.js`. |
| `api/**` | One tiny file per endpoint so Vercel creates them. Each just re-exports `lib/vercel.js`. |
| `server.js` | Plain Node server (API + static files + SQLite) for local runs or hosts with a disk. |
| `catalog.json` | Title ids and tiers the server uses to check scores. Generated: `node tools/make-catalog.js`. |
| `test/` | `node --test` runs everything. |

## Rules that must stay in step between the page and the server
The page (`stats()` in `public/index.html`) and the server (`computeScore()` in `lib/core.js`) both work out percentage and rank. A test (`test/parity.test.js`) checks they agree on 300 random cases. If you change rank rules or the title list, change both, run `node tools/make-catalog.js`, then `node --test`.

- **Percentage** = titles ticked out of all titles (273 now), minus 2 points per missed quiz question. 100% means every title is ticked.
- **Six groups of titles** (`GR` in the page, `groups` in `catalog.json`): 1 Essentials (the 17 titles on Rotten Tomatoes' "essential Marvel movies to watch before Avengers: Doomsday" list: 15 MCU titles plus X-Men (2000) and X2), 2 The rest of the MCU (including MCU shorts and specials), 3 Retconned, 4 Pre-MCU & Other Worlds, 5 Animation, 6 Stage, Parks & Comics.
- **"Main" titles** (Tier 1) = the 63 core MCU titles plus the two X-Men films.
- **Ranks and tiers:** Unranked (under 5 main titles), Tier 1 Civilian (5 main titles), Tier 2 Defender (all 17 essentials), Tier 3 Thunderbolt (essentials + 15 titles from group 2), Tier 4 The Fantastic Four (groups 1-2), Tier 5 The X-Men (1-3), Tier 6 Avenger (1-4), Tier 7 You Are Doom (1-5), Tier 8 Watcher (1-6, which is 100%). With 100%: quiz 50%+ is The Living Tribunal (Outerversal Tier), 70%+ is The One Above All (Tier 0, Boundless).
- **Rarity names** (card): Very common, Common, Uncommon were given; Rare, Very rare, Epic, Legendary, Mythic, Outerversal and Boundless are placeholders to confirm.
- **Title ids** are positions in the list. Add new titles at the END of the extras so saved progress is not shifted.

## How accounts work
No email or password. The browser registers an anonymous account on first visit and keeps a secret token in localStorage. The server stores only a hash of it. The quiz result is the one value the server cannot verify.

## Decisions already made
- Light/dark mode replaced the old "Sacred Timeline / Incursion" themes.
- The card has a front PNG, a back PNG and a GIF that spins a full 360 degrees in 3D perspective, all made in the browser. The back carries a QR code to the site's own address and the player's leaderboard position.
- Card characters come from a pool per rank (`POOL` in `public/index.html`). A character is only used if it has artwork (`A.art[name]`), so adding artwork widens the pool.
- Plan Your Watch is one menu with three modes named Time Heist, Doomsday Deadline and Multiverse Roulette, always working on the first unfinished group.
- Sound (off by default): the background is the ambient loop and the countdown plays tick, tock, tick, tock once per second. Both are recordings played through the Web Audio API (`playTick`, `startAmbient` in the page). The old synthesised drone is gone; the rank-up sound effects are still synthesised.
- Above the tiers there is a filter bar: All, Unseen Only (combines with the others), Phase 1 to 6, Movies, TV Shows, Specials & Shorts, Retconned, Pre-MCU, Animation, Comics, Stage & Parks.
- Badges: 33 (nine character tracks, milestones, phase completions, group completions, favourites, events). Add more in the badge section of `public/index.html` (`BADGES`).
- The ranks table section was removed from the page; the rank rules still live in `stats()` and in `README.md`/`NOTES.md`.
- The Doomsday polls were removed. The Fan Theories War Room is the only prediction feature: one prediction per person, rated Pure Madness to TVA Certified Canon.
- The pinned countdown appears only after the main countdown scrolls out of view, and the pinned progress bar only after the main progress panel does.
- Event game: seven scripted events (`EVENTS` in the page), each listing the characters who were really part of it, so a card character is only offered their own events. Free-typed replies judged by AI are planned and need a server route with an AI key.

## Still to do
- Artwork for the extra pool characters (Doctor Strange, Captain America, Wolverine and others).
- Events for the characters without one yet: J. Jonah Jameson, Uatu, The Living Tribunal and The One Above All (these four have no event), plus more events for everyone; AI-judged replies.
- Confirm the placeholder rarity names.
- Verify spoiler notes (13 core titles have none) and runtimes.
- Privacy notice, accessibility pass, and a rights review of artwork before a wide launch.

## Working agreements
- Make changes on a branch and open a pull request; do not push straight to `main`.
- Keep secrets (database URL, admin token) in Vercel's environment settings, never in the repo.
- Run `node --test` before every pull request.
