# Thumbnail Editor

A personal reference library and canvas editor for YouTube thumbnails, live at **https://thumbnails.jackpacklabs.com**.

1. **Collect.** Dump screenshots of great thumbnails into the library (drag-and-drop, paste, or the CLI). Duplicates are skipped.
2. **Understand.** Each screenshot is analyzed by Workers AI (Llama 4 Scout): description, the text in the image, tags, colors, layout, why it works, and how to recreate it. Everything is full-text searchable.
3. **Remix.** "Remix in editor" opens a 1280×720 project with the screenshot as a semi-transparent reference layer. Build your version on top; references are left out of the exported PNG.
4. **Work with Claude Code.** An MCP server at `/mcp` lets Claude search the library, look at thumbnails, and create or edit editor projects.

## Stack

| Path | Role |
| --- | --- |
| `apps/web/src/react-app` | React 19 app: library, projects, editor page |
| `apps/web/src/worker` | Cloudflare Worker (Hono): API, auth, AI analysis queue, MCP server |
| `apps/web/src/shared/api.ts` | API contract shared by app, Worker and CLI |
| `apps/web/migrations` | D1 schema (thumbnails + FTS5 search, projects) |
| `packages/editor-core` | Document model, rendering, hit-testing, history, validation, format guide |
| `scripts/import.ts` | Bulk importer (`pnpm ingest`) |

Cloudflare resources: Worker `thumbnail-editor`, D1 `thumbnail-editor`, R2 `thumbnail-editor-assets`, Queues `thumbnail-analysis` (+ `-dlq`), Workers AI via AI Gateway `default`.

## Access

The app is single-owner. Everything except `/api/health` needs the owner token:

- **Browser:** paste the token on the login screen. It sets a 90-day HttpOnly cookie.
- **CLI / Claude Code:** `Authorization: Bearer <token>`.

The token lives in `~/.config/thumbnail-editor/token` (never commit it). To rotate it:

```bash
openssl rand -hex 32 > ~/.config/thumbnail-editor/token
cd apps/web && npx wrangler secret put OWNER_TOKEN < ~/.config/thumbnail-editor/token
```

## Import screenshots

```bash
pnpm ingest ~/Desktop/thumbnails            # folders are searched recursively
pnpm ingest a.png b.jpg --concurrency 6
pnpm ingest ./shots --url http://localhost:5173   # local dev (token: dev-token)
```

The CLI makes a 640px WebP preview for each image, uploads it with the original, and prints new / duplicate / failed counts. Analysis runs in the background through the queue; refresh the library to see results. To retry failed items, use **Retry** on a thumbnail, or `POST /api/thumbnails/analyze-pending`.

## Use with Claude Code

`.mcp.json` in this repo registers the server for Claude Code sessions opened here. It reads the token from `THUMBNAILS_TOKEN`:

```bash
export THUMBNAILS_TOKEN="$(cat ~/.config/thumbnail-editor/token)"
```

To use it from any directory instead:

```bash
claude mcp add --transport http --scope user thumbnails https://thumbnails.jackpacklabs.com/mcp \
  --header "Authorization: Bearer $(cat ~/.config/thumbnail-editor/token)"
```

Tools: `search_thumbnails`, `get_thumbnail` (includes the preview image), `list_tags`, `library_stats`, `get_editor_format`, `list_projects`, `get_project`, `create_project`, `update_project`, `update_thumbnail`. Projects Claude creates open at `https://thumbnails.jackpacklabs.com/projects/<id>`.

Example prompts:

- "Find thumbnails with a shocked face and a money number, and tell me what they have in common."
- "Recreate thumbnail `<id>` as a new project with my title 'I QUIT MY JOB'."
- "Look at my last project and make three variations with different headline colors."

## Development

Requirements: Node 22+, pnpm 10 (`corepack enable`), and `wrangler login` (Workers AI has no local simulator, so dev calls the real AI; D1, R2 and Queues stay local).

```bash
pnpm install
cp apps/web/.dev.vars.example apps/web/.dev.vars   # OWNER_TOKEN=dev-token
pnpm db:migrate:local
pnpm dev                                           # http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `pnpm test` | Vitest: editor-core + Worker helpers |
| `pnpm typecheck` | TypeScript across the workspace |
| `pnpm build` | Production build |
| `pnpm run deploy` | Build and deploy to Cloudflare |
| `pnpm db:migrate` | Apply D1 migrations to production |
| `pnpm cf-typegen` | Regenerate `worker-configuration.d.ts` after changing `wrangler.jsonc` |

CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every push and pull request.
