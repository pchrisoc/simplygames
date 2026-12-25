# SimplyGames game integration manual

**Required reading before adding, changing, or reviewing any game.** This is the operating manual for human contributors and the SimplyGames Game Curator automation. Read the latest version on main each run. If a game's mechanics or rights cannot be confirmed, do not guess; leave the suggestion pending with a concrete blocker.

## 1. Discovery and evidence

- Review member suggestion issues first, deduplicate against IDs, names, aliases and official URLs, and prioritize broken integrations over new additions.
- Verify the official publisher, official URL, actual browser gameplay, mobile usability, accessibility, cost, advertising, licensing and artwork permissions. Record source URLs and verification date in the PR. A name, tag, marketing description, or the platform's name is not evidence of a game rule.
- Prefer polished free, ad-free games and licensed native/open-source games. Do not remove publisher advertising, circumvent framing restrictions, or proxy credentials. If an existing game has advertising or paid features, flag it honestly; never claim it is ad-free without checking. Do not auto-merge untrusted code.
- Play or inspect each distinct mode: daily, unlimited/practice, public matchmaking, private rooms, archive, packs and variants. A daily challenge may coexist with unlimited multiplayer. Do not infer that a game is one-play-per-day just because it offers a daily challenge.

## 2. Scoring contract (mandatory before publishing)

| Question | Required decision |
|---|---|
| Which mode is tracked? | Identify exact mode, not just the title. |
| Submission policy | Daily limited, repeatable per completed session, or no score. Never impose a daily cap on unrestricted games. |
| Daily reset | Verify publisher's actual reset time, timezone, local-vs-global behavior and DST. Record source and whether fixed time is a SimplyGames convention. |
| Score metric | Identify unit (points, metres, seconds, guesses, wins, etc.), valid range, integer/decimal format, and whether higher or lower wins. |
| Comparability | Separate modes, round counts, packs, difficulty settings and scoring systems when results are not comparable. Never combine raw scores across games. |
| Integration method | Manual self-reported score or supported official/native event/API. Never claim automatic import without a tested, permitted integration. |
| Tie handling | Equal performance may share rank; deterministic display ordering must not change the tie. |
| Repeat and retry | Daily: atomic server enforcement across devices. Repeatable: allow new completed sessions; identical event retries must not add plays. |
| Today's leaderboard | Use actual daily challenge boundary for daily scores; UTC reporting day for repeatable results unless documented otherwise. A leaderboard filter is not a submission limit. |

Current implementation uses `scorePolicy` and `scoreMode` in `games.json`, `resetZone` for midnight-based daily titles, and server policy in `functions/api/daily.js`. Update the server and catalog together and test both. The current server defaults unknown IDs to daily; **never publish a new game without explicitly reviewing and configuring its policy**. Do not treat the fallback as a verified policy. Non-midnight, rolling, weekly, multiple separately ranked modes, decimal, lower-is-better or nonnumeric scores need explicit support before enabling comparable ranked score entry. The existing numeric ranking uses higher-is-better, and manual results are unverified. Do not invent a points conversion.

### Current scoring register (updated 2026-12-10)

| Game | SimplyGames tracked mode | Policy / current implementation | Evidence and outstanding questions |
|---|---|---|---|
| Farflung | Daily geography | Daily; Pacific midnight convention | Official https://farflung.game/; previously selected Pacific boundary to make a common leaderboard for local-midnight play. Recheck publisher reset behavior before changing. |
| Jinxed | Party game / Quick Play | Repeatable; no daily cap; UTC reporting day | https://jinxed.party/faq and https://jinxed.party/how-to-play — publisher explicitly permits unlimited games. Daily Brew is a separate mode; do not mix its scores with party results. Verify consistent round count and scoring before claiming comparable competitive ranks. |
| Krillion | Daily dive | Daily; Eastern midnight configured | https://krillion.io/ and https://krillion.io/faq — also offers Unlimited, archives, packs, and Puffer Party. Those are not the daily dive. Confirm exact reset and scoring unit; do not restrict publisher replayable modes. |
| Krillocity | Daily solo race | Daily; midnight UTC | https://playdaily.org/resources/stories/krillocity-daily-race and https://playdaily.org/resources/stories/krillocity-leaderboard-points-crown — daily is one attempt, multiplayer races repeat and use a separate ranking system. |
| Noillirk | Daily climb | Daily; UTC midnight configured | https://playdaily.org/resources/stories/noillirk-daily-climb and https://playdaily.org/resources/stories/noillirk-multiplayer-guide — multiplayer is a separate repeatable mode. Verify exact daily reset and score semantics before changing. |
| Skribbl.io | Repeatable drawing rooms | Play-only; no new ranked submissions; historical records retained | https://skribbl.io/ — reviewed 2026-12-20: configurable hints, word modes and player counts make raw room totals incomparable. External pending framing verification. |
| SimplySeals | Lucky flipper / collection | Play-only (`scorePolicy: none`); no submission, reset or ranking | Official owner source https://github.com/pchrisoc/simplyseals; `CNAME` establishes https://nadiaray.com/; README and `index.html` describe repeatable seal collection, mobile CSS and Wikimedia media credits. Live site, iframe behavior, current ads and artwork render unverified; external launch. |
| Minellion | Play-only external launch; Daily Dig, Unlimited, Past Digs, Potato Party | None. Daily Dig is seven prompts, 0–210 integer blocks, higher wins; resets 00:00 UTC with a two-hour carryover for digs already started. Unlimited, archives and party sessions are repeatable; do not mix them with Daily Dig. | Publisher https://minellion.io/faq and https://minellion.io/how-scoring-works; ads disclosed at https://minellion.io/privacy. Live desktop Unlimited mode and answer validation inspected on 2026-12-18; Cloudflare preview tile renders publisher-declared 180×180 touch icon; desktop external play-only launch and absence from rankings verified. Mobile, artwork reuse permission and complete runs still pending. No frame permission verified; do not embed or copy assets. Keep suggestion #3 open until production verification. |

The current app stores one score stream per catalog ID. Mixed-mode games above are explicitly scoped to the tracked mode, not a claim that other modes are limited. Separate mode-aware ranking, configuration-specific comparison, and an optional Daily Brew stream are not implemented. If adding such a stream, design distinct mode IDs and storage/ranking support; do not mix records, rename old IDs, or delete historical scores. Existing manual submissions cannot reliably be classified retroactively.

## 3. Catalog and artwork

- Use stable lowercase ID, accurate title, short description, actual tags, official HTTPS URL, launch mode, addedAt date, and explicit scoring metadata. Example: `"scorePolicy": "daily", "scoreMode": "daily-challenge", "resetZone": "UTC"` only when evidence supports it; repeatable games use `"scorePolicy": "repeatable"` and omit daily reset zone unless needed for reporting.
- Keep default ordering alphabetical. Preserve recency and favorites filters. Never reintroduce retired Crowdline or Quickfire. Keep other game IDs stable.
- The dynamic artwork service reads deployed `games.json`, not a hardcoded icon list. Prefer official game-specific art, publisher icons, touch icons, manifest icons and social images; use permitted official `iconCandidates` when needed. Verify the actual rendered tile, not merely an HTTP 200. Avoid a generic site logo for multiple distinct games. Scheduled icon refresh must preserve existing curated candidates in priority order; do not overwrite verified fallbacks. Do not ship a letter placeholder as a satisfactory result. Respect attribution and asset licenses.
- Keep the same minimalist artwork-first design. No commercial banners, unnecessary popups or new navigation clutter.

## 4. Launch behavior

- Test official iframe framing policy (CSP frame-ancestors / X-Frame-Options), browser cookie/storage restrictions, mobile and fullscreen behavior. Embed only when permitted and functional; native games require actual included implementation and license compliance.
- If framing fails or permission is absent, use `launchMode: "external"`. Open the official site in a new tab, keep the original SimplyGames tab ready for the appropriate score-entry flow, and return to the home library after successful manual submission. Failed saves remain retryable; do not close or navigate away on failure.
- An already-submitted daily challenge must not accept another score; it may still be playable at the publisher. Repeatable games must remain able to submit after each completed session.
- Never proxy publisher logins, collect third-party passwords, evade frame protection or claim cross-origin score access without supported permission/API.

## 5. UI, account and deployment invariants

- Preserve full-height three-column desktop layout: leaderboard left, library center, friends 30% / single global chat 70% right; chat composer stays at bottom. Responsive screens stack inline.
- Default leaderboard to Today, all-games overview, per-game stats on hover/focus. Rank across games using comparable standings, not sums of unrelated point systems.
- Keep signed-in-only Suggest a game in top bar before All games; username-based mutual friends; no recovery-code/password sign-in. Keep verified passkey-only sign-in and revocable sessions.
- Preserve accounts, scores, friends, chat, suggestions and D1 bindings. Never run `maintenance/reset-users.sql` during a curation run or deployment. Schema changes require explicit additive migrations, compatibility checks, and deployment instructions.
- Use GitHub connector for repository work; branch/PR, review checks, merge only when verified and no conflict. Cloudflare Pages auto-deploys main. Verify the live deployment or state that it is unverified; a GitHub commit alone does not establish deployment.

## 6. Required PR checklist

- [ ] Official URL, game mode(s), permissions, advertising and source evidence recorded.
- [ ] Score contract completed, including metric, direction, reset and repeatability; unsupported modes excluded from rankings.
- [ ] Catalog and server policies agree; guest and signed-in UI consistent.
- [ ] Verified official artwork renders; discovery works for future entries without hardcoded icon registry.
- [ ] Correct launch mode, every accepted score returns home, retry behavior works.
- [ ] Automated tests cover daily duplicate rejection, repeatable submissions, event idempotence, timezone boundaries (including DST), correct Today filtering, and unchanged auth/social functions.
- [ ] Responsive layout, alphabetical order, existing catalog and data preserved.
- [ ] CI passes and production deployment verified where accessible. Document any unavailable checks.
- [ ] Suggestion issue closed only after verified integration or documented definitive rejection.

If evidence is insufficient, do not add the game or silently assume rules. Record what is missing and revisit later.


## 7. Requested catalog expansion (2026-12-09)

The owner explicitly requested these official links while full verification is pending. Treat provisional entries as a review queue, not verified embed integrations. Do not copy publisher assets or bypass browser frame policy. The current environment could inspect public publisher pages but could not verify live iframe headers, rendering, advertisements, or mobile behavior. External links are the safe fallback. Third-party sites may display advertising; SimplyGames itself does not add ads.

| Title | Evidence / official link | Ranked score status |
|---|---|---|
| Cosmillion | https://cosmillion.com/how-to-play and https://cosmillion.com/reverse-family-feud | Daily Launch, Eastern midnight, 0–700 points, higher wins |
| Outlier Duel | https://outlierduel.com/daily/ and https://outlierduel.com/scoring/ | Daily set UTC, 0–500 points, higher wins; one ranked entry is SimplyGames' convention |
| Travle | https://travle.earth/extra_info | Play-only pending lower-is-better, failure and hints rules |
| Globle | https://globle-game.com/ | Play-only pending lower-is-better and reset verification |
| GeoGrid | https://www.geogridgame.com/faq | Play-only pending decimal/lower-is-better support; publisher explicitly has ads |
| FoodGuessr | https://www.foodguessr.com/ | Play-only pending selection of comparable daily mode and score contract |
| Metazooa | https://metazooa.com/instructions | Play-only pending guess count, hint cost, failure/reset rules |
| Dialed | https://dialed.gg/ and https://apps.apple.com/us/app/dialed-gg-memory-games/id6791223596 | Play-only pending decimal scores, distinct modes and reset; direct web inspection unavailable |
| BombParty | https://jklm.fun/faq/ | Play-only; repeatable multiplayer and no verified comparable score metric |
| Skribbl.io | https://skribbl.io/ | Play-only; repeatable room-specific points need comparable settings |
| Rare Five | https://dailyguessgames.com/about | Play-only pending precise scoring and reset verification |
| Higher/Lower · Podium | https://higher.stoop.games/ | Play-only; Podium is a mode of Higher/Lower, not a separate publisher title |
| Palette | https://palette.stoop.games/ and https://stoop.games/ | Play-only pending exact daily score contract |
| SimplySeals | https://github.com/pchrisoc/simplyseals and https://nadiaray.com/ | Play-only; repeatable collection, no comparable ranked score; external pending live/browser/artwork checks |

Review each provisional entry for permitted iframe integration, official artwork rendering, ad behavior, mobile usability and safe score contracts before promoting it. Entries with scorePolicy none must not offer score submission, rank previews, or score sharing. Add server validation when enabling ranking. Existing catalog entries remain unchanged. Prioritize these checks before adding more titles; discover related daily trivia, geography, estimation, visual memory, and multiplayer games continuously, not generic filler. Do not re-add removed titles.

Every successful manual or supported automatic submission returns immediately to the home library, whether launched from an embedded or external game. Failed saves leave the score form open for retry. Auto-ranking must not post to chat.

**Owner exclusion:** Outlier Duel (outlier-duel / outlier) is retired. Do not re-add it during automated curation. Preserve historical scores; exclude it from the active catalog and catalog-scoped rankings.
