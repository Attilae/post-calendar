# Quiet Signal

A small private content calendar for photographs, visual Reels, and music recommendations. Includes month/list views, editable plans, optional ideas, caption drafts, status tracking, JSON export, and an MCP server. Saving a plan does not publish to Instagram or send reminders.

## Run locally

Use **Node.js 24 or newer**. In this directory:

```sh
npm ci
npm run dev
```

Open the printed URL, normally **http://127.0.0.1:4188**. The development server builds the app at startup. Restart it after source changes. Local data lives in `.sites-runtime/calendar.sqlite`; restarting preserves it. Browser and local MCP changes use this same database, with the calendar refreshing every 30 seconds and when its tab regains focus.

Dependencies were reused from the existing `visual/` installation because registry DNS is unavailable inside the current assistant sandbox. No changes were made to `visual/`. The lockfile pins those exact versions. A fresh machine can install with `npm ci`.

On this Mac, Node 24 is also available at:

```sh
'/Users/attilaerdei/Library/Application Support/Herd/config/nvm/versions/node/v24.14.0/bin/node' scripts/dev.mjs
```

## Edit with MCP

The local stdio server is `scripts/mcp-stdio.mjs`. Build first (`npm run build`); the web server need not be running for MCP edits. Configure your MCP client with Node 24+ and the absolute script path. See `mcp-config.example.toml` for Codex configuration.

Tools:

- `list_calendar_entries`: get current records, IDs, and versions.
- `create_calendar_entry`: add a plan.
- `update_calendar_entry`: edit fields using the current version.
- `delete_calendar_entry`: remove a plan using the current version.

For example: “Move the music recommendation Story to Saturday at 18:00,” or “Make next week’s photo optional.” Read before writing. Versions prevent silent overwrites between browser and assistant edits. Use `Skipped` to retain history.

The local configuration is provided but has **not been registered in your MCP client automatically**. The assistant can also call this stdio server directly from this workspace. Hosted MCP uses `/mcp` and the private plugin created by Sites after successful publication. Local SQLite and hosted D1 are separate stores; they are not automatically synchronized.

## Structure

- `app/`: React interface and responsive styles.
- `lib/`: shared presentation helpers, validation, and initial schedule.
- `server/`: shared HTTP handler (`worker.ts`, Sites entry), Vercel entry (`vercel.ts`, `auth.ts`, `postgres.ts`), MCP tools, and persistence operations.
- `scripts/`: build, local SQLite adapter, development server, and stdio transport.
- `drizzle/`: versioned schema-only D1 migration.
- `tests/`: integration tests against SQLite and the built Worker.
- `.openai/hosting.json`: retained private Sites identity, D1 binding, MCP capability.

## Development checks

```sh
npm run format
npm run typecheck
npm run build:vercel   # also runs npm run build
npm test               # needs both builds
```

Use two-space indentation and Prettier. Tests cover validation, calendar layout dates, authentication, origin checks, ownership, shared browser/MCP CRUD, stale edits, one-time seeding, and stdio protocol output. Rebuild before testing changed server code.

## Initial schedule

- 27 November 2026, 19:00 Budapest: existing 75-second Reel, ready.
- 1 December, 19:00: optional photo idea.
- 3 December, 19:00: music recommendation Story, planned.
- Later photo/visual/recommendation suggestions are optional ideas.

Times are planning suggestions, not audience-tested best times. No earlier posts are assumed to have been published.

## Deploy to Vercel

The Vercel build (`npm run build:vercel`) writes a [Build Output API](https://vercel.com/docs/build-output-api) bundle to `.vercel/output`. One Edge Function serves the UI, `/api/entries`, `/login` and the hosted `/mcp` endpoint. Data lives in **Neon Postgres**. Tables are created automatically on first use. Vercel has one owner: you sign in with a password, and MCP clients use a bearer token. The Sites `oai-authenticated-user-id` header is ignored there.

1. Import the repository in Vercel, or run `vercel link` in this directory. `vercel.json` sets the install and build commands; keep Framework Preset = *Other*. Use Node 24 (from `engines`).
2. Storage → add **Neon** from the Marketplace and connect it to the project. This sets `DATABASE_URL`.
3. Settings → Environment Variables (see `.env.example`):
   - `CALENDAR_PASSWORD`: your sign-in password. Use a long one: there is no lockout, only a short delay after a wrong attempt.
   - `SESSION_SECRET`: at least 32 random characters (`openssl rand -base64 48`). Changing it signs everyone out.
   - `MCP_TOKEN`: bearer token for `/mcp` (`openssl rand -base64 32`).
4. Deploy: `vercel deploy --prod`, or push to the connected branch.

Visit `/logout` to sign out.

Hosted MCP lives at `https://<your-domain>/mcp` (JSON-RPC over HTTP, same four tools). It accepts two kinds of credentials:

- **OAuth (ChatGPT and other connector UIs):** add the server URL with Authentication = OAuth and leave the client fields empty. The client discovers `/.well-known/oauth-protected-resource`, registers itself at `/register`, and sends you to `/authorize`, where you approve with the calendar password. Codes and tokens are stateless, signed with `SESSION_SECRET`: access tokens last 1 hour and refresh tokens 90 days. Rotating `SESSION_SECRET` revokes every connected client.
- **Static bearer token:** `Authorization: Bearer <MCP_TOKEN>`, for clients that let you set headers. Local SQLite, Sites D1 and Vercel Postgres are separate stores and are not synchronized.

## Hosting and verification status

The production bundle is `dist/server/index.js`; it embeds its client assets. D1 migrations are included under `dist/.openai/drizzle`. The Worker trusts only Sites-injected identity; all records are scoped to that user. Local development binds only loopback, verifies the Host and Origin, and supplies a development identity. Do not expose the local server as a public server.

**27 November 2026:** production build, TypeScript checks, and integration tests passed. Desktop and 390px mobile browser UI previews were inspected with an in-memory API fixture. Real persistent browser-server interaction was not browser-tested: this sandbox rejects loopback listeners (`EPERM`). The persistence and MCP handlers were exercised directly against SQLite.

A private Site was registered, but source synchronization failed because `git.chatgpt-team.site` could not resolve. No hosted version was published, no hosted MCP plugin connection was verified, and no social posts were published. Reuse the existing project ID when completing deployment; do not create another Site.

`node scripts/preview.mjs` creates `.sites-runtime/preview.html` for UI-only inspection after a build. It explicitly uses disposable sample data and is not the persistent application.
