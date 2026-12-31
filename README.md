# Home Library

A phone-first web app for cataloguing and shelving a home library. Live at https://home-library.app (sign-up by invitation).

Published as a work sample by Alexander Schottky (https://schottky.com). All rights reserved.
This is a clean copy of the code: no book data, no history.

- **Accounts**: sign up with email, password and an invite code (`SIGNUP_INVITE_CODE`; when it is unset, signup is closed). Each account owns one or more **libraries** (house, office, cabin), each with its own walls, shelves and books, and one **wishlist**.
- **Share**: Settings → Share your library makes one read-only link per account (`/s/<token>`, 144 random bits). Anyone with it sees a searchable list of the books in your libraries (bibliographic details only: no walls, shelves, notes, tags, flags or wishlist). Switch it off and the link answers 404; switch it back on and the same link works again.
- **Wishlist**: scan a book in a store, see its content flags and details, and keep it on the wishlist. Once bought, one tap moves it into a library.

- **Scan** books with the camera: ISBN barcodes one after another, or a photo of a whole shelf of spines that Claude reads and matches against Open Library / Google Books.
- **Catalogue** every book with title, authors, ISBN, publisher, year, pages, genre, tags, format, condition, status (owned / lent / wishlist / lost) and measured or estimated spine width and height.
- **Walls** model the physical library: each wall has rows of shelves with a width and clearance. Photograph a wall and the shelves get detected for you to confirm.
- **Plan** gives each of the eleven categories (src/lib/categories.ts) its own block of shelves: children's books low on the biggest wall, romance on top shelves, the rest stack by stack, by author inside each block. It shows the space each category needs, where it goes and what every shelf is for; ordering by author, title or height alone is still there. Preview, then apply to give every book a location. New books take the category of their author when that is unambiguous; "Sort them into categories" asks Claude for the rest.

## Run it

```bash
# put DATABASE_URL (Postgres) and ANTHROPIC_API_KEY (photo, wall and content checks) in .env.local
npm install
npm run db:migrate
npm run dev
```

Open http://localhost:3000. Set `SIGNUP_INVITE_CODE` to be able to create the first account.

To use the camera from your phone on the same Wi‑Fi, the page must be served over HTTPS:

```bash
npm run dev:https
```

Then open `https://<your-mac's-ip>:3000` on the phone, accept the self-signed certificate, and add the page to the home screen.

## AI cost

Every Claude call returns and records its token usage and cost (see Settings → AI usage).
Defaults are Sonnet 5.5 at low effort; change per feature with `AI_IDENTIFY`, `AI_ASSESS`, `AI_WALL` (`model/effort[/nothink]`).
Re-run the experiment with `node scripts/eval-scan.mjs --base <url> --fixtures <dir> --cookie "lib_session=..."` (the API requires a signed-in session).

The server picks the model. A request's `ai` override (model/effort) is honoured only for admins, listed by email in `ADMIN_EMAILS` (comma separated), and only for models in the pricing table; the eval script needs an admin session.

Every call is checked against limits before it runs, from the `ai_usage` table, with an estimated cost held while it runs:

| Env var | Default | Limit |
| --- | --- | --- |
| `AI_USER_DAILY_USD` | 2 | per user, rolling 24 hours |
| `AI_USER_MONTHLY_USD` | 10 | per user, rolling 30 days |
| `AI_USER_DAILY_CALLS` | 300 | per user, rolling 24 hours |
| `AI_MAX_IN_FLIGHT` | 4 | per user, requests running at once |
| `AI_GLOBAL_DAILY_USD` | 10 | all users together, rolling 24 hours |

Admins skip the per-user limits; the global limit applies to everyone. Over a limit the API answers 429 with a message the app shows. Also set a monthly spend limit on the Anthropic workspace in the Console as a backstop.

## Wall photos

Wall photos show the inside of a home, so the browser never sees their storage URL: pages load them from `/api/walls/[id]/photo`, which checks the wall belongs to the signed-in user. With `PRIVATE_BLOB_READ_WRITE_TOKEN` set (a private Vercel Blob store), uploads are private. Without it they go to the public store under a random pathname with a 60-second CDN cache. Book covers stay in the public store.
`scripts/migrate-wall-photos.mjs` moves photos uploaded before this change off their old guessable paths (dry run unless `--apply`).

## Stack

Next.js 16 (App Router, Cache Components), React 19, Tailwind 4, Postgres via Drizzle, `@zxing/browser` for barcodes, Anthropic SDK (`claude-opus-5-5` vision with structured output) for photo identification and wall analysis.

## Layout

```
src/lib/db          schema + connection (drizzle, migrations in /drizzle)
src/lib/books       metadata lookup (Open Library, Google Books), size estimates
src/lib/ai          Claude vision: identify books, analyze a wall
src/lib/allocation  shelf-space planner
src/lib/categories  the eleven shelf categories
src/lib/auth.ts     sessions, passwords (scrypt), current library
src/lib/actions.ts  server actions (accounts, libraries, books, wishlist, walls, shelves, allocation)
src/proxy.ts        redirects signed-out visitors to /login; lets share links through (404 for unknown or switched-off ones)
src/app             pages: /login, /signup, / (library), /wishlist, /libraries, /scan, /books/[id], /walls, /walls/[id], /allocate, /settings, /s/[token] (public share), /shared/[ownerId] (a library you were added to)
src/app/api         identify, isbn/[isbn], search, walls/analyze
```
