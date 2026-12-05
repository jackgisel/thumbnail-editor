# Thumbnail Editor

Lightweight YouTube-style thumbnail editor (1280×720) on Cloudflare Workers + React. Canvas editor shell plus **AI assist** (copy / layout / fill) routed through Cloudflare AI Gateway behind Worker APIs.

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

### Editor shell

- 1280×720 canvas
- Layers: background color, image, text, rect, ellipse
- Select / move / resize
- Undo / redo (`⌘/Ctrl+Z`, `⌘/Ctrl+Shift+Z`)
- Export PNG
- Toolbar + layer list + properties chrome

### AI assist (Worker + AI Gateway)

Right-rail **AI assist** panel calls Worker routes only — model credentials never reach the browser.

| Endpoint | Purpose | Apply into editor |
| --- | --- | --- |
| `POST /api/ai/suggest-copy` | Headline / CTA suggestions | Click a suggestion → selected (or first) text layer |
| `POST /api/ai/layout-ideas` | Composition presets + layer patches | Click → repositions text / accent + optional background |
| `POST /api/ai/background` | Fill helper (bg + text + accent colors) | Click → applies fills across layers |

Also: `GET /api/ai/` (status), `GET /api/health`.

Locally, if Workers AI / AI Gateway is unreachable, routes return curated **fallbacks** so the UX still works without Cloudflare auth.

### Stubbed asset routes

- `/api/assets/*` — list, ingest, harvest (R2 + D1 + vision follow-up)

## Cloudflare setup (for deploy + live AI)

Before a real deploy, configure in `apps/web/wrangler.jsonc`:

1. **R2** bucket `thumbnail-editor-assets` (binding `ASSETS`)
2. **D1** database `thumbnail-editor` — replace the placeholder `database_id`
3. **Workers AI** binding `AI` (already declared)
4. **AI Gateway** — `vars.AI_GATEWAY_ID` (defaults to `default`; create a gateway in the Cloudflare dashboard or use `default`)

### Secrets / bindings reference

| Name | Where | Required | Notes |
| --- | --- | --- | --- |
| `AI` | `wrangler.jsonc` → `ai.binding` | Yes (for live AI) | Workers AI binding; all `env.AI.run` calls pass `gateway: { id }` |
| `AI_GATEWAY_ID` | `wrangler.jsonc` → `vars` or `.dev.vars` | Yes | Gateway id / name in the same account as the Worker |
| `ASSETS` | R2 binding | Deploy | Asset originals |
| `DB` | D1 binding | Deploy | Metadata (asset harvest follow-up) |
| `CLOUDFLARE_API_TOKEN` | shell env / CI | Optional local | Needed for **live** AI during `pnpm dev` when using remote AI |

Local overrides: copy `apps/web/.dev.vars.example` → `apps/web/.dev.vars`.

```bash
# apps/web/.dev.vars
AI_GATEWAY_ID=default
```

### Live AI during local `pnpm dev`

`pnpm dev` uses the Cloudflare Vite plugin with `remoteBindings: false` so the editor runs without Cloudflare login. AI routes fall back locally until remote AI is enabled.

To hit AI Gateway for real:

1. Export a token with Workers AI / Account permissions: `export CLOUDFLARE_API_TOKEN=...`
2. In `apps/web/wrangler.jsonc`, set remote AI:

```jsonc
"ai": {
  "binding": "AI",
  "remote": true
}
```

3. Set `AI_GATEWAY_ID` in `.dev.vars` if not using `default`
4. Restart `pnpm dev`

Deployed Workers use the account’s AI binding automatically; keep keys off the client and continue calling only `/api/ai/*`.

## License

Private — all rights reserved.
