# CLAUDE.md

Instructions and decisions for AI assistants working on Crate. Read this before changing anything.

## Boundaries

- **Secrets.** Never read, print, or copy `.env`, `~/.ssh`, keys, or tokens. The owner pastes secrets into `.env` himself. Never put a key in code. `.env` stays in `.gitignore`.
- **No sudo.** If a step needs it, give the owner the exact command to run.
- **Never push to `main`.** Work on a feature branch and open a pull request for review.
- **Other projects are off limits.** `smith-6200-project` is a separate graded course project on a dokku server. Never read, modify, or push to it, and never run dokku commands. This app also gets its own Supabase project.
- **Stop when stuck.** If a step fails twice, stop and explain instead of trying a third approach.
- **Plan before building.** Say what a phase will contain before writing it.

## Product rules that must hold

These come from the product brief. Enforce them in the database (Row Level Security), not only in the UI.

- Album vs copy: an album is the release group; a copy is a physical record. Two pressings are two copies of one album.
- Everything personal is per person: ratings, interlude marks, rankings, listens, wishlists.
- Removing a copy is a soft delete (`removed_at`). Ratings and listens are kept.
- Ranking shows Complete albums only and does not depend on ownership. Albums rated while borrowed stay on the ranking after the record goes back.
- A gift claim must never be readable by the person whose wishlist it is on. Keep claims in their own table with no read policy for the wishlist owner. Claims can be canceled and expire after one month.
- Listens belong to the listener only. One listen per album, not per side. All-time counts never reset.
- "What to play next" draws only from records the person currently has: owned and not lent out, plus records they are borrowing.
- Lyrics are never shown or stored. Link out to a licensed lyrics site.
- No pricing, collection value, or resale features.
- Reminders are in-app notifications only. No email or calendar in the first version.

## Technical conventions

- Expo SDK 58, Expo Router, TypeScript strict. Screens live in `src/app/`; keep non-route code out of it.
- Install Expo packages at the versions pinned in `node_modules/expo/bundledNativeModules.json` (this is what `npx expo install` does).
- Business rules go in `src/domain/` as pure functions with unit tests beside them (`*.test.ts`). No network or UI imports there.
- Database changes are versioned SQL migrations in `supabase/migrations/`, with RLS enabled on every table.
- Ratings are stored and computed on 0.1 steps. Do math in whole tenths to avoid float drift.
- MusicBrainz allows about one request per second per client. Throttle calls. No API key is needed for MusicBrainz or the Cover Art Archive.
- All Supabase access goes through `src/lib/api.ts`. Reads use views that run with the caller's Row Level Security; multi-step changes use database functions.
- Keep client queries simple (plain filters, no nested selects) so `tools/local-backend` can keep emulating them.
- A new table needs three things: RLS enabled with policies, grants in the same migration (see `0006_grants.sql` for the pattern), and rule tests in `tests/db/`.
- Never edit a migration that may already be applied. Add a new numbered file, then run `npm run db:bundle` to rebuild `supabase/setup.sql`.
- Text styles pick a typeface from `font` in `src/theme/tokens.ts` and never set `fontWeight`. The end-to-end script fails if any text falls back to the system face.
- Before calling a task done, run `npm test` and `npm run typecheck`.
- Write docs and UI copy without em dashes.

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-11-16 | Expo + TypeScript, Supabase, MusicBrainz, Cover Art Archive | One codebase for web and phones; access rules enforced in Postgres; free keyless album data whose release group matches "album" |
| 2026-11-16 | Discogs and Spotify are not integrated | Not needed for the first version; both need keys |
| 2026-11-16 | Album identity is the MusicBrainz release group ID, with a normalized artist and title key as the fallback and safety net | Catches "The Dark Side of the Moon" vs "Dark Side of the Moon" and covers manual entries |
| 2026-11-16 | Default tracklist is the earliest official edition without deluxe or remaster wording, preferring vinyl on a date tie; the confirm screen lets the user switch | MusicBrainz files most deluxe and remastered editions inside the original's release group |
| 2026-11-16 | Live, compilation, and demo labels come from MusicBrainz types, never from title words | Titles mislead ("Live Through This" is a studio album) |
| 2026-11-16 | Album scores display to two decimals; equal scores share a rank | Keeps close albums distinct without inventing an order |
| 2026-11-16 | An album whose tracks are all marked as interludes is never Complete | There is nothing to average |
| 2026-11-16 | Vitest for unit tests instead of jest-expo | The logic modules are plain TypeScript, so a lighter runner is enough |
| 2026-11-16 | Same name but different MusicBrainz album asks "is this the same album?" instead of blocking | Some artists have several albums with one name (Weezer) |
| 2026-11-16 | The shared catalog is written only through `upsert_album` | Nobody can edit an album other people's ratings depend on |
| 2026-11-16 | You can rate an album only while you have it (own a copy or are borrowing it); existing ratings always stay | Matches "the borrower can rate the record while they have it" |
| 2026-11-16 | Gift claims are a separate table whose read policy excludes the wisher, and claiming your own item fails exactly like a missing item | The wisher cannot see or probe for a claim |
| 2026-11-16 | Loan reminders are created when the app opens (14 days out, then at most weekly) | In-app only, and no background scheduler in version one |
| 2026-11-16 | One family group per person for now | Simplest reading of the brief; lifting it is one index |
| 2026-11-16 | Grants are revoked and re-granted narrowly in `0006` | Works the same whether or not a Supabase project grants broad table access by default |
| 2026-11-16 | Database rules are tested with PGlite, and the app end to end through `tools/local-backend` | Real Postgres and real policies with no external account |
| 2026-11-16 | Moods use MusicBrainz genres plus the person's own ratings and listens | No extra service or key |
| 2026-11-16 | Song background comes from Wikipedia and is shown only when the article title matches the song | A search can return the wrong page |
| 2026-12-25 | Nobody can leave or be removed from a group while a record is out on loan either way | A physical record would be stranded outside the family, and the borrower could keep rating it |
| 2026-12-25 | A wrong join code returns null instead of raising an error | An error rolls back the record of the attempt, so the 5-per-15-minutes limit could never trigger |
| 2026-12-25 | The group admin is the creator, or the longest-standing member once the creator has left | Someone must always be able to rotate the code and remove a member |
| 2026-12-25 | Copies are added only through `add_copy`; another copy of an album you have needs a pressing note | Moves the duplicate rule from the app into the database |
| 2026-12-25 | A gift claim marked bought never expires; it ends when the wisher adds the record or the claimer cancels | "Expires after one month if nothing happens": buying it is something happening |
| 2026-12-25 | Visual direction: bottle-green bin, paper divider cards, price-sticker yellow, scores on round stickers, Archivo and Archivo Narrow | Taken from the record shop itself so covers carry the colour and the app does not look like a generic dark dashboard |
| 2026-12-25 | Password reset is detected from the URL at start-up, not from the auth event | The Supabase client consumes the link before any screen is listening |
| 2026-12-26 | Discogs is added for pressing details only; MusicBrainz stays the source for albums, tracks and lengths | Discogs is strongest on the physical record and patchy on track lengths, which now playing and ratings depend on |
| 2026-12-26 | Crate reaches Discogs through the link MusicBrainz holds, or a pasted Discogs link; the token is optional and only adds search by name | Those calls need no account, so the app never requires a secret that would be public in a web build |
| 2026-12-26 | Pressing details live on the copy; picking a pressing satisfies the "say which pressing" rule for a second copy | A pressing is a fact about one physical record, not about the album |
| 2026-12-26 | Discogs images are not used | Covers already come from the Cover Art Archive with no key |
| 2026-12-28 | Discogs calls go through the `discogs` Edge Function; replaces the 2026-12-26 "token is optional" decision | Tested live: Discogs returns 401 to every request without a token, and a token in the app would be public |
| 2026-12-28 | Quieter interface: neutral graphite, off-white for selection, yellow only for the main action and finished scores, no divider cards; replaces the 2026-12-25 visual direction | The owner asked for a cleaner UI; dividers filled nearly half of a small collection's grid |
| 2026-12-28 | Hosted on GitHub Pages from a `gh-pages` branch that holds only the build | Free, and publishing does not require merging or pushing to `main` |
