# SimplyGames

A personal, ad-free arcade of carefully curated browser games at `games.simplyhost.org`.

## Games
The catalog is in `games.json`. Native games run directly on the arcade. Official links open on their publisher's domain so existing publisher cookies and progress work normally. SimplyGames does not remove advertisements from third-party games, collect third-party credentials, or automatically import unsupported external scores. Manual score logging is available.

## Persistent profiles
Create a profile, securely save its random sign-in key, and sign in with that key on another device. The browser gets a Secure, HttpOnly, SameSite=Lax 30-day cookie. The server stores only a hash of the sign-in key. Native scores sync automatically when signed in; external scores can be entered manually. Pending signed-in scores are kept locally and retried when online or on the next sign-in. Unique event IDs prevent retry duplicates. Scores are personal records, not cheat-proof competitive leaderboards. Guest scores and favorites are local to the browser; guest records are not automatically imported into a profile. Losing the sign-in key can mean losing access to the profile.

## Community
Signed-in players can use general and per-game chat, explicitly publish a personal best, delete their own messages and remove shared scores. Leaderboards show higher scores first with all-time, today and seven-UTC-date filters; external and native scores are self/client-reported, not verified competitive scores. Sharing makes the display name and score visible to other signed-in users. Period rankings use recorded score events for opted-in games. Chat polls every five seconds while open and visible; basic per-profile rate limiting is enforced. Reapply the idempotent schema to existing D1 deployments before deploying this feature. Public-launch moderation, reporting, account creation abuse protection and server-authoritative scoring are still needed.

## Deploy on Cloudflare Pages
1. In Cloudflare Workers & Pages, create a Pages project named `simplygames`, connect the GitHub repo `pchrisoc/simplygames` and choose branch `main`.
2. Framework preset: None. Build command: `mkdir -p dist && cp index.html games.json dist/`. Output directory: `dist`. Keep the repository root as the root directory so Pages detects `functions/`.
3. Create a D1 database named `simplygames`. Run `schema.sql` against it (D1 console or `npx wrangler d1 execute simplygames --remote --file=schema.sql`). Bind that database to the Pages project as `DB` in production and redeploy.
4. In the Pages project's Custom domains tab, add `games.simplyhost.org` and complete DNS/HTTPS setup. Do not point the domain to GitHub Pages; that would omit the account API.
5. Verify the site over HTTPS, create a profile, save its key, play a native game, reload and confirm the score remains. Sign in from a second browser and verify the same personal best. Test logout and duplicate score-event handling. Confirm that guest mode works if the backend is offline.

## Curation rules
Prefer polished, accessible, mobile-friendly, genuinely ad-free open-source games. Verify source and asset permissions, keep attribution, avoid duplicate games, and test before merging. Stable game IDs must never change. External embeds require explicit publisher permission and must retain publisher authentication, security and monetization. If a title can't be integrated safely, use an official link. Never proxy third-party login or strip ads. Only mark a game native when its actual implementation is included.

## Status
Initial implementation; deployment and live browser/account tests require Cloudflare project configuration. See the repository for changes.
