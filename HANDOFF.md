# Crate handoff

Written 2026-11-16 at the end of the first build session and updated 2026-12-25 after the second (group safety, database rules, password reset, and a visual pass). Everything described here is on the `crate-build` branch, open as pull request #2 against `main`. `main` holds only a one-line README. Pull request #1 (phase 1 only) was closed as superseded.

Read `CLAUDE.md` too. It holds the working rules (no secrets in code, no pushes to `main`, and so on) and a decision log with the reason for each choice.

**Update, 2026-12-28.** This section wins where the rest of the file disagrees.

- Crate now runs on a real Supabase project: `setup.sql` applied cleanly, and sign-up works with email confirmation off.
- Discogs was tested for real. Every endpoint returns 401 without a token, so the earlier "no token needed" design was wrong. The app now calls the Edge Function `supabase/functions/discogs`, which holds the token as the secret `DISCOGS_TOKEN`. `EXPO_PUBLIC_DISCOGS_TOKEN` is gone. Live Discogs responses with a token have still not been checked against the parsers.
- MusicBrainz often answers 503 when busy. The client now retries up to three times with growing waits.
- The app is published to the `gh-pages` branch with `npm run deploy:pages`.
- The interface was simplified: neutral surfaces, navigation in the header on wide screens, search and sort in the collection, no letter divider cards.
- Tests: 192, plus the 46-step browser walk-through.

---

## 1. Running it from scratch

### What you need

- Node 20 or newer, npm, and git. The owner develops in WSL Ubuntu and tests in a browser on the web target.
- For real use: a free Supabase account and one new Supabase project, used only for Crate. To try the app with no account at all, use the local backend in Option A instead.
- No other keys. MusicBrainz, the Cover Art Archive and Wikipedia need no account or key.

### Get the code

```bash
git clone https://github.com/MaddoxSmith26/Crate-2.0.git crate-2.0
cd crate-2.0
git checkout crate-build        # until pull request #2 is merged into main
npm install
cp .env.example .env
```

`.env` holds exactly two values and is in `.gitignore`. Never commit it, and never put the `service_role` key anywhere in this app.

```
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_ANON_KEY=
```

Expo inlines these at start-up, so restart the dev server after editing `.env`. If they are empty, the app opens on a setup screen that says so.

### Option A: try it locally, no account

`tools/local-backend/server.mjs` runs the real migrations in an in-process Postgres (PGlite) and answers the part of the Supabase API the app uses. It is for development only: passwords are stored in plain text and tokens are not signed.

1. Put these in `.env`:
   ```
   EXPO_PUBLIC_SUPABASE_URL=http://localhost:54321
   EXPO_PUBLIC_SUPABASE_ANON_KEY=local
   ```
2. Terminal 1: `npm run local-backend`. Data is lost when it stops unless you start it with `CRATE_LOCAL_DATA=.local-data npm run local-backend`.
3. Terminal 2: `npm run web`. The app is at http://localhost:8081.

### Option B: real Supabase

1. Create a new project at supabase.com.
2. In the project's API settings, copy the **Project URL** into `EXPO_PUBLIC_SUPABASE_URL` and the **anon** (publishable) key into `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
3. In the SQL Editor, paste all of `supabase/setup.sql` and run it once. It is every migration (`0001` to `0009`) joined in order. (`supabase db push` with the Supabase CLI does the same from the numbered files.)
4. Under Authentication, in the Email provider settings, turn off "Confirm email" so family accounts work immediately. If you leave it on, new users must click the emailed link before signing in, and the link's redirect goes to the project's Site URL, which you would also need to set.
5. Under Authentication, in URL Configuration, set Site URL to where the app runs (`http://localhost:8081` in development) and add it to Redirect URLs, so password reset links come back to the app.
6. Start it: `npm run web`.

**This path has never been run.** All testing so far used PGlite and the local backend. See section 6.

### Checks

| Command | What it does |
|---|---|
| `npm test` | 188 tests: 121 for logic modules in `src/domain/`, 67 database tests in `tests/db/` |
| `npm run typecheck` | TypeScript, strict |
| `npm run build:web` | Static web build into `dist/` |
| `python3 tools/e2e/run.py` | Browser walk-through as two people (setup below) |

The end-to-end script needs Python with Playwright, Chrome (path in `CHROME`, default `/usr/bin/google-chrome`), a web build pointed at the local backend, a fresh local backend, and a static server:

```bash
EXPO_PUBLIC_SUPABASE_URL=http://localhost:54321 EXPO_PUBLIC_SUPABASE_ANON_KEY=local npm run build:web
npm run local-backend > /tmp/backend.log 2>&1 &   # fresh for each run; the script reads reset links from this log
npx serve dist -l 4173 -s &
python3 tools/e2e/run.py           # screenshots go to /tmp/shots, or set SHOTS
```

It replaces MusicBrainz, the Cover Art Archive and Wikipedia with canned responses shaped like the real ones.

---

## 2. Stack and data sources

| Piece | Choice | Why |
|---|---|---|
| App | Expo SDK 58 (React Native) with TypeScript strict and Expo Router | One codebase for the browser now and phones later. Screens are files in `src/app/` |
| Backend | Supabase: email and password auth, Postgres | Access rules live in the database as Row Level Security, so they hold even if the app has a bug |
| Album search, year, tracklists, genres, song credits | MusicBrainz web service, `https://musicbrainz.org/ws/2/` | Free, no key, and its "release group" is exactly Crate's "album": one work, however many pressings |
| **Album covers** | **Cover Art Archive**, `https://coverartarchive.org/release-group/<release group id>/front-500` | Free, no key, keyed by the same MusicBrainz ID. The URL is stored on the album row and loaded straight by the browser. Albums without art in the archive, and every manually entered album, show a plain coloured placeholder sleeve with the title |
| Pressing details for a copy | Discogs API, `https://api.discogs.com` | Label, catalogue number, year, country and format for the physical record. Master versions and single releases are read without an account; search by name needs an optional token. Crate crosses from MusicBrainz to Discogs through the link MusicBrainz holds for the album, or a pasted Discogs link |
| Song background | Wikipedia search API, fetched from the browser | Free, no key. Shown only when the article title matches the song |
| Lyrics | Not shown or stored. A button opens a Genius search | The brief says to link out to a licensed lyrics site |
| Tests | Vitest; PGlite (Postgres compiled to WebAssembly) for database tests | The real migrations and policies run inside the test process with no external database |

Not used: Spotify. Discogs images are not used either; covers stay with the Cover Art Archive.

MusicBrainz asks for at most about one request per second. `src/lib/musicbrainz.ts` queues every call with a 1.1 second gap and retries a 503 once.

### Code layout

```
src/app/          Screens. (tabs)/ holds Collection, Ranking, Play, Wishlist, Family.
                  Also add, add-manual, album/[id], member/[id], track/[id], compare, notifications, sign-in.
src/components/   Cover, AlbumGrid, AlbumRow, RatingPicker, SaveAlbumPanel, StatsBlock, ui.tsx
src/domain/       Pure logic with tests beside it (ratings, normalize, duplicates, musicbrainz,
                  manualEntry, nowPlaying, stats, suggest, background)
src/lib/          supabase.ts (client), api.ts (every database call), musicbrainz.ts (throttled fetch),
                  auth.tsx, useLoad.ts, ranking.ts
supabase/migrations/   0001 to 0009, plus supabase/setup.sql (all of them in one file, generated)
tests/db/         Database rule tests; tests/support/ has the PGlite setup and a Supabase stub
tools/            local-backend/ and e2e/
```

All Supabase access goes through `src/lib/api.ts`. Reads use views; multi-step changes call database functions.

---

## 3. Data model

Every table has Row Level Security on (a test checks this). Migration `0006_grants.sql` revokes everything and then grants only what the app uses; nothing is granted to signed-out users. "Family" below means people who share a group with you, as decided by `shares_group_with()`.

### Tables

**`profiles`** (0001). One per account, created by a trigger on `auth.users` at sign-up.
`id` (= auth user id), `display_name` (1 to 40 chars), `created_at`.
Read: yourself and family. Write: your own `display_name` only. Email lives only in Supabase auth.

**`groups`** (0001). A family group.
`id`, `name`, `join_code` (6 characters from an alphabet without 0, O, 1, I; unique), `created_by`, `created_at`.
Read: members only. Created, joined and left only through `create_group`, `join_group`, `leave_group`. A group is deleted when its last member leaves.

**`group_members`** (0001). `group_id`, `user_id`, `joined_at`.
A unique index allows **one group per person**. Read: members of that group. No direct writes.

**`albums`** (0002). The shared catalog. One row per musical work, for **all users of the Supabase project**, not per family.
`id`, `mbid` (MusicBrainz release group id, unique, null for manual entries), `title`, `artist`, `year`, `cover_url` (must start with `https://coverartarchive.org/`), `album_key` (normalized `artist::title`, computed in `src/domain/normalize.ts`), `genres` (text array from MusicBrainz), `is_manual`, `created_by`, `created_at`.
Read: any signed-in user. Written only by `upsert_album`, which returns the existing album when the `mbid` (or, for manual entries, the `album_key`) is already there.

**`tracks`** (0002). `id`, `album_id`, `disc`, `position`, `title`, `length_ms`, `recording_mbid`. Unique on (album, disc, position).
Read: any signed-in user. Written only by `upsert_album`, once, when the album is first added.

**`copies`** (0002). A physical record someone owns.
`id`, `owner_id`, `album_id`, `pressing_note` (up to 120 chars), `added_at`, `removed_at` (soft delete).
Read: owner and family. Insert: your own. Update: only `pressing_note` and `removed_at`, on your own. No delete. A trigger refuses to remove a copy that is lent out and declines any open requests for it. Another trigger deletes the owner's wishlist item for that album on insert.

**`track_marks`** (0002). One person's mark on one track.
Primary key (`user_id`, `track_id`); `rating` numeric(3,1) between 1.0 and 10.0, `is_interlude`, `updated_at`. A check forbids a rating on an interlude.
Read: yourself and family. Insert, update, delete: your own, and only while `can_rate_album()` is true (you own an unremoved copy or are borrowing one).

**`notifications`** (0003). In-app only.
`id`, `user_id`, `kind` (`loan_requested`, `loan_approved`, `loan_declined`, `loan_returned`, `loan_reminder`, `claim_cleared`), `title`, `body`, `data` (album and loan ids), `created_at`, `read_at`.
Read and delete: your own. Update: only `read_at`. Created only by database functions and triggers.

**`loans`** (0003). A borrow request and its life.
`id`, `copy_id`, `owner_id`, `borrower_id`, `status` (`requested`, `approved`, `declined`, `returned`, `canceled`), `requested_at`, `decided_at`, `returned_at`, `last_reminded_at`.
Unique indexes: one approved loan per copy, one open request per copy per borrower.
Read: the two people involved; the owner's family can also see approved loans (so the shared collection can say who has a record). Changed only through `request_loan`, `decide_loan`, `return_loan`, `cancel_loan_request`, `refresh_loan_reminders`.

**`wishlist_items`** (0004). `id`, `user_id`, `album_id`, `note`, `added_at`; unique per person per album.
Read: owner and family. Insert and delete: your own. Update: only `note`.

**`wishlist_claims`** (0004). "I'm getting this."
`id`, `item_id` (unique: one claim per item), `claimer_id`, `created_at`, `expires_at` (created plus one month).
Read: only people who share a group with the wisher **and are not the wisher**, and only while unexpired. Insert: only via `claim_wishlist_item`, which refuses the wisher with the same error as a missing item. Delete: only the claimer. No update.

**`listens`** (0005). One play of one album by one person.
`id`, `user_id`, `album_id`, `listened_at`, `source` (`now_playing` or `manual`), `ended_at`, `created_at`. A check refuses `listened_at` more than a day in the future.
Read: yourself and family. Insert and delete: your own. Update: only `ended_at` and `listened_at`, your own.

**Added in 0007 and 0008.**
- `join_attempts` (0007): wrong join codes per account, for the limit of 5 in 15 minutes. No policies and no grants; only `join_group` touches it.
- `wishlist_claims.bought_at` (0008): set by `mark_claim_bought`, which also stops the claim expiring.
- `track_marks.rating` is now `numeric(4,2)` with a check that it sits on a 0.1 step.
- `albums.created_by` is no longer readable by the app (column grants).
- Inserting into `copies` is no longer granted; copies are added through `add_copy`.

- (0009) `copies` gains `discogs_release_id`, `label`, `catalog_number`, `pressing_year`, `pressing_country`, `format_details`, written only through `add_copy` (now with an optional pressing) and `set_copy_pressing`. `albums` gains `discogs_master_id`, set once through `set_album_discogs_master` and never changed. `collection_items` carries the pressing columns.

### Views

All are `security_invoker`, so they apply the caller's policies.

| View | Purpose |
|---|---|
| `album_scores` | Per person per album they have marked: countable, rated and interlude track counts, average rating, status (`not_started`, `in_progress`, `complete`). Mirrors `albumProgress()` in `src/domain/ratings.ts`; a test checks they agree |
| `album_marks` | Marks joined to their album, for loading one album's ratings |
| `collection_items` | Unremoved copies with album details, owner name, and who has it if lent |
| `owned_albums` | Per person per album: active and removed copy counts, for duplicate checks |
| `loan_details` | Loans with names and album details |
| `shelf_items` | What a person has right now: owned and not lent out, plus approved borrows. "What to play next" reads only this |
| `wishlist_view` | Wishlist rows with album details and the claim columns, which are always null on your own list |
| `listen_log` | Listens with album details |

### Database functions

`create_group`, `join_group` (returns null for a wrong code), `leave_group`, `remove_member`, `rotate_join_code`, `my_group_admin`, `add_copy`, `mark_claim_bought`, `upsert_album`, `request_loan`, `decide_loan`, `return_loan`, `cancel_loan_request`, `refresh_loan_reminders`, `claim_wishlist_item`, `start_listening`. Helpers used by policies: `is_group_member`, `shares_group_with`, `can_rate_album`, `can_rate_track`, `can_see_claims_on`. Internal only (not callable by the app): `handle_new_user`, `generate_join_code`, `notify`, `my_name`, `loan_album_title`, and the trigger functions.

---

## 4. Feature status against the original description

"Tested" means covered by unit or database tests and walked through in the end-to-end browser run against the local backend. Nothing has run against a real Supabase project.

### What Crate is / who it is for

| Item | Status |
|---|---|
| One account per person, own collection, wishlist, ratings | Done and tested |
| Visual, covers front and centre, record-store feel | Done. Dark warm theme, cover grids. Real covers were only checked outside the app (see section 6) |
| No pricing, value or resale | Done (none exists) |
| Friends later | Not started. Only family groups, one per person |

### Core ideas

| Item | Status |
|---|---|
| Album = the work; copy = a physical record; two pressings = two copies of one album | Done and tested |
| Every rating, ranking, listen and wishlist belongs to one person; nobody changes another's numbers | Done and tested in the database |

### Adding records

| Item | Status |
|---|---|
| Search by artist and album; Crate fills cover, year, full tracklist | Done and tested (live MusicBrainz checked separately in a browser) |
| Results show original vs live, deluxe, remastered, compilation | Done, with a caveat: live and compilation come from MusicBrainz types; deluxe and remastered usually live inside the original's release group, so they show up in an edition picker on the confirm screen rather than as separate search results. A release group whose title says "Deluxe" or "Remastered" is labelled as such |
| Shows exactly what it is about to add | Done and tested |
| Already own it: says so, offers only "another pressing" | Done and tested, in the app and in the database (a second copy needs a pressing note) |
| "The Dark Side of the Moon" equals "Dark Side of the Moon" | Done and tested |
| Manual entry when not found | Done and tested. Manual albums get no cover and no genres |

### My collection

| Item | Status |
|---|---|
| Grid of my records with covers | Done and tested |
| Album page with cover, artist, year, tracklist, my ratings | Done and tested |
| Remove a record, keep ratings and listens | Done and tested |

### Ratings

| Item | Status |
|---|---|
| 1.0 to 10.0 in 0.1 steps per track | Done and tested. The database refuses values off the 0.1 step |
| Personal interludes: greyed out, unrated, not counted | Done and tested |
| Album rating = average of non-interlude tracks | Done and tested; app and database agree |
| In progress until every non-interlude track is rated, then Complete | Done and tested |

### My ranking

| Item | Status |
|---|---|
| Complete albums by rating, highest first | Done and tested. Equal scores share a rank |
| In-progress albums excluded | Done and tested (shown separately below the ranking) |
| Albums rated while borrowing stay after return | Done and tested |

### Family groups

| Item | Status |
|---|---|
| Create a group, get a join code, others join with it | Done and tested |
| Shared collection with whose each record is | Done and tested |
| No combined ranking; view and compare rankings side by side | Done and tested (compare screen and member pages) |

### Borrowing

| Item | Status |
|---|---|
| Request; owner approves or declines | Done and tested |
| Greyed out in owner's collection, shows who has it | Done and tested |
| Borrower can rate while they have it | Done and tested |
| Reminders in-app only | Partly done. Reminders exist but are only created when either person opens the app (no scheduler). After 14 days, then at most weekly |

### Wishlist and gifts

| Item | Status |
|---|---|
| Personal wishlist | Done and tested |
| Comes off automatically when I add a copy | Done and tested |
| Family can mark "I'm getting this" | Done and tested |
| Claim never visible to the wisher | Done and tested in the database and in the browser. See section 5 for what this does not cover |
| Claim can be canceled | Done and tested |
| Expires after one month "if nothing happens" | Done and tested. A claim expires one month after it is made unless the claimer marks it bought. The claimer is not told when it expires |

### Now playing and listening history

| Item | Status |
|---|---|
| Tap to start; shows the probable current song from track lengths | Done and tested. Ignores time spent flipping the record. Full card on the Play tab, a slim strip on the others |
| One listen per album, not per side | Done and tested. Play twice within 20 minutes counts once |
| Log a listen after the fact with a date | Done and tested. Typed as YYYY-MM-DD, no date picker |
| Listens belong to the listener; borrowed plays count for the borrower | Done and tested |
| All-time counts, most-listened record and artist, yearly recap that does not reset totals | Done and tested. Computed in the browser from all of a person's listens |
| Family can see each other's stats | Done and tested (member page) |

### What to play next

| Item | Status |
|---|---|
| Short list only from records I have now, including borrowed, excluding lent out | Done and tested (database view plus logic tests) |
| Pick a mood and suggestions change | Done and tested. Moods are approximate: they use crowd-sourced MusicBrainz genres plus your own ratings and listens. Manual albums only appear in moods that do not need genres |

### Song details (later phase)

| Item | Status |
|---|---|
| Credits: writers, players, producers | Partly done. Fetched live from MusicBrainz on the song page; only for albums added by search; depends on MusicBrainz having the data; not cached |
| Background on what the song is about | Partly done. Wikipedia summary when an article clearly matches the song, otherwise "No background found". Not cached |
| Lyrics never shown or stored; button links out | Done. Opens a Genius search |

### What a great result looks like

| Item | Status |
|---|---|
| Sign in, add a real album by search, real cover and tracklist, rate, see it join the ranking | Done against the local backend with canned album data. Real album data checked separately. **Not yet done end to end on real Supabase with live covers** |
| Rules enforced, especially who can see what | Mostly; exceptions in section 5 |
| Looks good, album art carries the design | Done to a first pass; judged from screenshots with placeholder covers |
| Plan first, core first, family after | Done |

---

## 5. Rules from the description that are NOT fully enforced

Each item was checked against the real migrations. Items fixed in the second session are listed at the end of this section so nobody goes looking for them.

### Who can see what

1. **The album catalog is visible across families.** `albums` and `tracks` are readable by every signed-in user of the Supabase project: which albums exist in Crate, not whose they are. Which account added an album is no longer readable.

2. **Anyone can sign up, and the join code is the gate to a family.** Sign-ups are open (Supabase default). Anyone given the code can join and see the whole family's collections, ratings, wishlists, listening, and every gift claim except those on their own wishlist. The person who runs the group can now make a new code and remove a member, and an account gets 5 wrong codes per 15 minutes. That limit is per account, and accounts are free to create, so it slows guessing rather than stopping it (about a billion possible codes).

3. **Gift claims: what is not covered.** The wisher cannot read a claim on their own items by any route (table, view, count, error message, notification), including bought claims. Still true: if the wisher made a second account and joined the family with it, that account could see claims on the wisher's list.

### Data rules still enforced only in the app, or not at all

4. **The catalog trusts the client.** `upsert_album` takes `album_key`, title, artist, year, genres and the tracklist from the caller. The first person in the whole project to add an album decides them for everyone, and there is no way to correct them.

5. **One canonical album per work is not guaranteed.** A manual entry and a later searched entry of the same album become two catalog rows. Each person's own duplicate check still catches it, but two family members can hold different album ids for the same record, which splits the shared collection and Compare.

6. **Listens.** Anyone can log a listen of any album in the catalog, including records they neither own nor are borrowing. The future-date check allows up to one day ahead (the app refuses any future date). Play twice within 20 minutes counts once; after that a second Play on a still-open session counts again.

7. **Rating after removal (stricter than the brief).** You cannot change or add ratings on an album once your copy is removed and you are not borrowing it. Existing ratings and ranking positions are kept.

8. **Reminders depend on someone opening the app.** No job runs on its own.

9. **A second copy needs a note, not proof.** The database requires a pressing note for another copy of an album you already have. It cannot know whether it really is a different pressing.

### Fixed in the second session (with rule tests in `tests/db/safety.test.ts`)

- Leaving a group: refused while a record is out in either direction; open requests are closed; claims by and on the leaver are dropped and claimers told; no more empty names.
- A borrower who left could still rate: no longer possible, because they cannot leave mid-loan.
- Duplicate copies, off-step ratings (7.25 is refused, not rounded), and double Play are now database rules.
- Join codes can be rotated, members removed, wrong codes limited.
- Gift claims can be marked bought, which stops the one-month expiry.

---

## 6. Known bugs and shortcuts

### Bugs

- **Notification badge and the now-playing strip only refresh on navigation.** There is no realtime subscription.
- **An open now-playing session is closed silently** when the Play tab next loads after the album should have ended (30 minutes after, or 3 hours if track lengths are missing).
- **The end-to-end script must run against a freshly started local backend.**
- **Two date-dependent tests were wrong, not the code.** A claim made on a day when "one month later" is 31 days away failed a test that assumed 30. Fixed in the test; mentioned so the pattern is not repeated.

### Shortcuts and untested areas

- **Never run against real Supabase.** Likely trouble spots: the `on_auth_user_created` trigger on `auth.users`, email confirmation and password reset emails and their redirect settings, what PostgREST returns for a function that returns a null row (`join_group` on a wrong code; the app treats null and an all-null object the same), and any other behaviour the local backend imitates differently.
- **Password reset was tested only against the local backend,** which prints the link instead of emailing it. It is web only: the link returns to the page's own address.
- **Discogs has never been called for real.** The parsers are written from the documented response shapes and tested against fixtures. Not confirmed: that the browser may call `api.discogs.com` directly (cross-origin rules), and the exact fields of live responses. Check both in the first real run. If the browser is refused, the calls need to go through a Supabase Edge Function.
- **A Discogs token in `.env` is public in any hosted build** (it is an `EXPO_PUBLIC_` value) and acts as the owner's Discogs account. Fine on a developer machine; for hosting, leave it empty or move search behind a server function.
- **The first person to open the picker for an album fixes its Discogs master** for everyone, like the tracklist. A wrong MusicBrainz link cannot be corrected in the app; pasting a release link still works.
- **Real covers never seen inside the app.** The design was reviewed with generated stand-in images.
- **Web only.** iOS and Android were never built. Custom fonts load through `expo-font`; on a font failure the app falls back to the system typeface.
- **No account basics beyond reset:** no email change, no account deletion, no "change password" while signed in.
- **No catalog editing:** no way to fix a tracklist, year, or cover, or add a cover to a manual album.
- **No pagination.** Collections, listens and wishlists are loaded whole; stats are computed in the browser.
- **Song credits and background are fetched every time** and not cached.
- **Stats use the viewer's time zone** to decide which year a listen belongs to. **Artist stats group by the credit string.**
- **Linting is not set up.** `npx expo-doctor` has not been run. Package versions were pinned by hand from `node_modules/expo/bundledNativeModules.json`.
- **`tools/local-backend` is a partial imitation of Supabase:** only the filters, ordering, upserts, RPC calls and auth routes the app uses.
- **Not hosted.** The app runs with `npm run web` on the developer's machine. There is no deployment.

---

## 7. Next five things to build, in order

Each is sized for one session.

1. **Run it on a real Supabase project and fix what breaks.** Create the project, run `supabase/setup.sql`, turn off email confirmation, set the Site URL, then go through the end-to-end script's steps by hand with two accounts, live MusicBrainz and real covers, including a password reset. Nothing else should be trusted until this passes. Needs the owner's Supabase account.

2. **Host it so the family can open it.** Build the web app (`npm run build:web`) and publish `dist/` to a static host (GitHub Pages, Netlify or Vercel), with the two `EXPO_PUBLIC_` values set as build variables by the owner. Add the hosted address to Supabase's Site URL and Redirect URLs. A single-page app needs every path to fall back to `index.html`.

3. **One canonical album per work.** When an album is added by search and a manual entry with the same `album_key` exists, attach the MusicBrainz id, cover and tracklist to the existing row instead of creating a second one (keeping track ids stable where titles match). Add rule tests.

4. **Catalog corrections.** Let a person fix an album's year, cover and track titles or lengths for manual albums they added, through a function with rule tests. Decide with the owner who may correct searched albums.

5. **Reminders without opening the app.** Move `refresh_loan_reminders` to a scheduled job (Supabase `pg_cron`), reminding all open loans, and add a realtime subscription or a short poll so the notification badge and now-playing strip update without navigating.

After those: account deletion and change password, a friends group alongside the family group, pagination for large collections, and native builds.
