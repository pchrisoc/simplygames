# SimplyGames

A personal, ad-free arcade of carefully curated browser games at `games.simplyhost.org`.

## Games
The catalog is in `games.json`. Native games run directly on the arcade. Farflung launches directly on its official site in a separate tab and preserves manual score entry on return. Other official games are loaded in a full-viewport website viewer, with an original-site link in the player menu if framing is blocked. Embedded third-party cookies and sessions may be restricted by the browser; opening the publisher's site directly is the fallback. SimplyGames does not remove advertisements from third-party games, collect third-party credentials, or automatically import unsupported external scores. Manual score logging is available.

## Interface
The artwork-first library is generated from the catalog. Use the filter, search overlay (Ctrl/Cmd+K), tile options, profile appearance selector and the Social page. System appearance is the default and is saved locally. External tiles use the official page’s declared favicon or touch icon. For PlayDaily games, game-specific publisher icon/preview artwork takes priority over the shared domain favicon. The Pages Function at `/api/game-icon/:id` discovers and caches public image URLs; optional `iconCandidates` in the catalog support static deployments. Native games retain original SVG artwork. Missing publisher assets fall back to a neutral initial. The `addedAt` ISO date supports recent-addition sorting. The UI remains vanilla JavaScript with no build dependency. The floating game toolbar has keyboard-accessible controls, collapses when inactive where possible, and includes manual score entry, chat, rankings, sharing and original-site fallback.

## Persistent profiles
Create a profile, securely save its random sign-in key, and sign in with that key on another device. The browser gets a Secure, HttpOnly, SameSite=Lax 30-day cookie. The server stores only a hash of the sign-in key. Native scores sync automatically when signed in; external scores can be entered manually. Pending signed-in scores are kept locally and retried when online or on the next sign-in. Unique event IDs prevent retry duplicates. Scores are personal records, not cheat-proof competitive leaderboards. Guest scores and favorites are local to the browser; guest records are not automatically imported into a profile. Losing the sign-in key can mean losing access to the profile.

## Community
Signed-in players can use general and per-game chat, explicitly publish a personal best, delete their own messages and remove shared scores. Leaderboards show higher scores first with all-time, today, last seven and last thirty UTC-date filters. New submissions record manual or automatic client-reported provenance; historical entries with no provenance remain unspecified. No scores are server-verified. Sharing makes the display name and score visible to other signed-in users. Period rankings use recorded score events for opted-in games. Chat polls every five seconds while open and visible; basic per-profile rate limiting is enforced. Reapply the idempotent schema to existing D1 deployments before deploying this feature, including the new score_event_sources table. Public-launch moderation, reporting, account creation abuse protection and server-authoritative scoring are still needed.

## Deploy on Cloudflare Pages
1. In Cloudflare Workers & Pages, create a Pages project named `simplygames`, connect the GitHub repo `pchrisoc/simplygames` and choose branch `main`.
2. Framework preset: None. Build command: `mkdir -p dist && cp index.html games.json dist/`. Output directory: `dist`. Keep the repository root as the root directory so Pages detects `functions/`.
3. Create a D1 database named `simplygames`. Run `schema.sql` against it (D1 console or `npx wrangler d1 execute simplygames --remote --file=schema.sql`). Bind that database to the Pages project as `DB` in production and redeploy.
4. In the Pages project's Custom domains tab, add `games.simplyhost.org` and complete DNS/HTTPS setup. Do not point the domain to GitHub Pages; that would omit the account API.
5. Verify the site over HTTPS, create a profile, save its key, play a native game, reload and confirm the score remains. Sign in from a second browser and verify the same personal best. Test logout and duplicate score-event handling. Confirm that guest mode works if the backend is offline.

## Curation rules
Prefer polished, accessible, mobile-friendly, genuinely ad-free open-source games. Verify source and asset permissions, keep attribution, avoid duplicate games, and test before merging. Stable game IDs must never change. External embeds require explicit publisher permission and must retain publisher authentication, security and monetization. If a title can't be integrated safely, use an official link. Never proxy third-party login or strip ads. Only mark a game native when its actual implementation is included.

## Status
Minimalist UI redesign implemented. JavaScript syntax and static DOM reference checks completed. Live browser, external framing and D1 end-to-end tests require a configured deployment. Friends, private messaging, invitations, unread counts, blocking/reporting, verified scores, lower-is-better scoring and account-synced appearance/favorites are not yet implemented. See the repository for changes.
