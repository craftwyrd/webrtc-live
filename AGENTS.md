# Repository Guidelines

## Project Structure & Module Organization

- `src/` is the Vue 3 client (Tailwind CSS v4 + Reka UI, `@` aliases `src/`):
  - `views/` — one thin page per route; pages compose feature components.
  - `features/<page>/` — page-specific components and composables (`watch/`, `publish/`, `home/`, `admin/`). Share page state through a `provide`/`inject` context (`features/watch/context.js`, `features/publish/usePublishSession.js`) instead of deep prop chains.
  - `components/ui/` — generic `Ui*` building blocks (button, card, dialog, confirm, field, tabs, menu…); `components/layout/` — app shell (header, account menu); `components/media/` — shared streaming widgets.
  - `composables/` — cross-page state and media logic (`useAuth`, `useWhepPlayer`, `useWhipPublisher`, `useWatchRoom`, `useToast`…).
  - `api/` — every HTTP call goes through `api/http.js` (`request()` handles CSRF, timeouts, 401 and Chinese error messages); add new endpoints as functions here rather than calling `fetch` in components.
  - `lib/` — pure helpers without Vue state (formatting, URL building, validation).
  - `styles/main.css` — the only global stylesheet: theme tokens in `@theme`, shared classes (`.card`, `.btn`, `.field-input`, `.t-*` tones…) in `@layer components`. Prefer Tailwind utilities in templates; use scoped styles only for things utilities cannot express (keyframes, complex selectors).
- `server/` is the Express and WebSocket backend:
  - `app.js` assembles the app (`createApp`, `createServer`) and starts it; keep route logic out of it.
  - `routes/` — one `register*Routes(app, deps)` module per area (`rooms`, `voice`, `chat`, `media`, `natmap`). Wrap async handlers with `handle()` from `lib/http.js`.
  - `db/` — SQLite (better-sqlite3) connection, numbered SQL migrations in `db/migrations/` (never edit an applied migration; add `002_*.sql`), and the one-time import of legacy JSON state.
  - `auth-store.js` — keeps the auth state in memory and writes row-level diffs to SQLite in one transaction per `change()`; `stores.js` — room profiles and voice mutes (SQLite) and NATMap mappings (JSON files).
  - `presence.js` — `/ws/presence` online list and chat; `lib/` — validation and small helpers.
  - `auth.js`, `room-access.js`, `overlay-tokens.js`, `config.js` — accounts/publish grants/admin API, room permissions, desktop overlay owner tokens, runtime config.
- `test/` contains backend and config tests (`app.test.js`, `config.test.js`, `connection-stats.test.js`).
- `Dockerfile` and root `docker-compose.yaml` build and run from source. `deploy/` is the standalone deployment bundle: its own `docker-compose.yaml` (prebuilt image), `srs/` and `livekit/` config templates, `nginx/` templates (`single-server`, `public-proxy`, `home-server-20080`), and `natmap/` router-side notify scripts.
- `desktop/overlay/` is the streamer desktop overlay (Tauri 2 + Vue 3, Windows): a standalone npm package with its own `package.json`, lint and Prettier config. The root lint, format and Docker build ignore `desktop/`. It reads chat through `/ws/presence` as an observer and authenticates with the owner token from `overlay-tokens.js`; the import link format is shared with `src/lib/overlayLink.js`.
- `docs/` stores AI-generated documents, plans, and previews, organized by purpose in subfolders (e.g. `docs/previews/<topic>/`). Put new AI output there rather than outside the project.
- `dist/`, `node_modules/`, and runtime `.data/` content are generated and should not be edited or committed.

## Build, Test, and Development Commands

Use Node.js 20.19 or newer and install exact dependencies with `npm ci`.

- `npm run dev` starts the API on port 21080 and Vite on port 5173 with live reload.
- `npm run dev:remote` starts only Vite and proxies every backend route to the live site (`https://srs.drivod.top`), so you work with real accounts and rooms. Any other origin can be set with `VITE_BACKEND_ORIGIN`. This touches production data, so take care with admin actions.
- `npm run build` creates the production client in `dist/`.
- `npm test` builds first, then runs all tests with `node --test`.
- `npm run lint` runs ESLint (`lint:fix` to auto-fix); `npm run format` / `format:check` run Prettier. CI runs lint, format check and tests.
- `npm run check` performs a syntax check of `server/app.js`.
- `npm start` serves the built application through the production backend.

## Coding Style & Naming Conventions

Prettier (`.prettierrc.json`) and ESLint (`eslint.config.mjs`) are the source of truth: two-space indentation, single quotes, trailing commas, 120-column lines. Frontend modules omit semicolons; the CommonJS server and tests use semicolons and `'use strict'`.

- Vue: `<script setup>` only, block order script → template → style. Use `defineModel` for `v-model`, `useId()` for form ids, and Reka UI primitives (through `components/ui/`) for dialogs, menus, tabs and switches so focus and keyboard handling stay accessible.
- Naming: components in PascalCase (`PublishView.vue`, `UiButton.vue`), composables with a `use` prefix, variables/functions in camelCase, constants in UPPER_SNAKE_CASE.
- User-facing text and code comments are in Chinese; keep comments short and explain why, not what.
- Use the theme tokens (`text-muted`, `bg-pink-50`, `t-mint`…) instead of raw colors, and respect `prefers-reduced-motion` for new animations.

## Testing Guidelines

Use `node:test` and `node:assert/strict`. Add behavior-focused tests to `test/app.test.js`, such as `test('persists and returns NATMap state', ...)`. Use temporary directories and ephemeral ports, and close servers and WebSockets during cleanup. Run `npm test` before every pull request; no coverage threshold is enforced.

## Commit & Pull Request Guidelines

Recent history favors concise Conventional Commit subjects: `feat: add room management` or `fix: prevent duplicate viewer names`. Keep commits scoped. Pull requests should explain user and deployment impact, list validation commands, link issues, and include screenshots for UI changes. Call out changes to environment variables, proxy routes, ports, SRS/NATMap behavior, or data formats.

## Security & Configuration

Copy `.env.example` values into deployment-specific configuration; never commit credentials, webhook tokens, uploaded media, or production state. Validate proxy and Nginx changes carefully because signaling is proxied while UDP media connects directly through the NATMap endpoint.
