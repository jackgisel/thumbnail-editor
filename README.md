# Thumbnail Editor

Lightweight YouTube-style thumbnail editor (1280×720) on Cloudflare Workers + React. This repo ships the **editor shell** first (canvas, layers, undo, PNG export). AI assist and asset harvest come next.

## Requirements

- **Node.js 22+** (tested with Node 22.23)
- **pnpm 10+** (repo pins `packageManager: pnpm@10.33.4`)

Install pnpm if needed:

```bash
corepack enable
corepack prepare pnpm@10.33.4 --activate
```

## Local setup

```bash
git clone https://github.com/jackgisel/thumbnail-editor.git
cd thumbnail-editor
pnpm install
pnpm dev
```

Then open **http://localhost:5173/**

(`pnpm dev` runs the Vite + Cloudflare Worker app in `apps/web`. Port is Vite’s default **5173**.)

### Other commands

```bash
pnpm build        # typecheck + production build
pnpm typecheck    # TypeScript only
pnpm check        # build + wrangler dry-run
pnpm cf-typegen   # regenerate Worker Env types after wrangler changes
pnpm deploy       # deploy apps/web (needs Cloudflare auth + real resource IDs)
```

## What’s included

| Path | Role |
| --- | --- |
| `apps/web` | Editor UI + Worker API |
| `packages/editor-core` | Document model, hit-testing, undo helpers, PNG export |

### Editor shell (works now)

- 1280×720 canvas
- Layers: background color, image, text, rect, ellipse
- Select / move / resize
- Undo / redo (`⌘/Ctrl+Z`, `⌘/Ctrl+Shift+Z`)
- Export PNG
- Toolbar + layer list + properties chrome

### Stubbed Worker routes

- `GET /api/health`
- `/api/ai/*` — suggest-copy, layout-ideas, background (AI Gateway follow-up)
- `/api/assets/*` — list, ingest, harvest (R2 + D1 + vision follow-up)

## Cloudflare setup (for deploy)

Before a real deploy, configure in `apps/web/wrangler.jsonc`:

1. **R2** bucket `thumbnail-editor-assets` (binding `ASSETS`)
2. **D1** database `thumbnail-editor` — replace the placeholder `database_id`
3. **AI Gateway** — `vars.AI_GATEWAY_ID` (defaults to `default`) + Workers AI access
4. Optional `CLOUDFLARE_API_TOKEN` for live AI during local `pnpm dev`

Local overrides: `apps/web/.dev.vars` (see `.dev.vars.example`).

`pnpm dev` uses the Cloudflare Vite plugin with `remoteBindings: false` so the editor runs without Cloudflare login. Workers AI may warn that AI is remote-capable; set a token (and typically `ai.remote: true`) when you want live AI Gateway calls locally.

## License

Private — all rights reserved.
