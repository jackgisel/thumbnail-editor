# Thumbnail Editor

Lightweight YouTube-style thumbnail editor (1280×720) on Cloudflare Workers + React. Canvas editor shell, **AI assist** (copy / layout / fill) via AI Gateway, an **asset library** (URL / upload ingest → R2 + D1) with place-on-canvas, and **AI asset harvest** (vision detect → crop pieces into the library).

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

### Local D1 migrations (optional)

`pnpm dev` bootstraps the `assets` table at runtime if needed. To apply the checked-in migration explicitly against local D1:

```bash
pnpm --filter @thumbnail-editor/web exec wrangler d1 migrations apply thumbnail-editor --local
```

For the remote database (after you create a real D1 id):

```bash
pnpm --filter @thumbnail-editor/web exec wrangler d1 migrations apply thumbnail-editor --remote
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

### Asset library (R2 + D1)

Right-rail **Asset library** panel:

1. Paste an image URL or upload a file → `POST /api/assets/ingest`
2. Originals stored in R2 (`ASSETS`); searchable metadata in D1 (`DB`)
3. Browse / search the catalog → click an asset to place it on the canvas

| Endpoint | Purpose |
| --- | --- |
| `GET /api/assets?q=` | List / search assets (title, tags, source, URL). `includePending=1` includes unreviewed harvest crops; `parent=<id>` filters by source |
| `GET /api/assets/:id` | Asset metadata |
| `GET /api/assets/:id/content` | Stream original bytes (used as image layer `src`) |
| `POST /api/assets/ingest` | JSON `{ url, title?, tags? }` or multipart `file` |
| `POST /api/assets/harvest` | `{ assetId }` — vision detect + crop pieces (pending until accept) |
| `POST /api/assets/harvest/accept` | `{ pieceIds }` — keep selected harvest pieces in the library |
| `POST /api/assets/harvest/discard` | `{ pieceIds }` — delete rejected harvest pieces |

### AI asset harvest

1. Ingest a source image (URL or upload)
2. Click **AI harvest** on that library card
3. Worker runs vision via **AI Gateway** (Moondream detect, then Llama 3.2 Vision fallback) to find useful subjects
4. Crops are stored under R2 `harvest/<id>.*` with D1 rows linked by `parent_asset_id` (`accepted=0` until review)
5. Review panel: select pieces → **Accept** (keeps selected, discards the rest) or **Discard all**

Local fallbacks:

- If Workers AI / AI Gateway is unreachable, harvest uses **geometric crop regions** (center / left / right / upper) so `pnpm dev` still works
- If R2 or D1 misbehave, ingest/harvest/list use an **in-memory** store for the Worker process (data resets on restart)
- Crops use Worker-safe PNG inflate + `jpeg-js` encode (optional Cloudflare **Images** binding can trim when added later)

The UI shows `memory` vs `r2+d1` in the panel.

## Cloudflare setup (for deploy + live AI / assets)

Before a real deploy, configure in `apps/web/wrangler.jsonc`:

1. **R2** bucket `thumbnail-editor-assets` (binding `ASSETS`) — create the bucket (and optional preview bucket) in the dashboard or via `wrangler r2 bucket create`
2. **D1** database `thumbnail-editor` — replace the placeholder `database_id`, then apply migrations (`--remote`)
3. **Workers AI** binding `AI` (already declared)
4. **AI Gateway** — `vars.AI_GATEWAY_ID` (defaults to `default`; create a gateway in the Cloudflare dashboard or use `default`)

### Secrets / bindings reference

| Name | Where | Required | Notes |
| --- | --- | --- | --- |
| `AI` | `wrangler.jsonc` → `ai.binding` | Yes (for live AI) | Workers AI binding; all `env.AI.run` calls pass `gateway: { id }` |
| `AI_GATEWAY_ID` | `wrangler.jsonc` → `vars` or `.dev.vars` | Yes (for live AI) | Gateway id / name in the same account as the Worker |
| `ASSETS` | R2 binding | Yes (for durable assets) | Originals under `originals/<id>.*`; harvest crops under `harvest/<id>.*` |
| `DB` | D1 binding | Yes (for durable catalog) | `assets` table (+ `parent_asset_id`, `accepted` for harvest); local SQLite via workerd |
| `CLOUDFLARE_API_TOKEN` | shell env / CI | Optional local | Needed for **live** AI during `pnpm dev` when using remote AI |

### Models used (Workers AI via AI Gateway)

| Feature | Default model id |
| --- | --- |
| AI assist (copy / layout / fills) | `@cf/meta/llama-3.1-8b-instruct` |
| Asset harvest detect | `@cf/moondream/moondream3.1-9B-A2B` (`task: "detect"`) |
| Asset harvest vision fallback | `@cf/meta/llama-3.2-11b-vision-instruct` |

Moondream / Llama vision may require accepting the model license in the Cloudflare dashboard / first `agree` request (see Workers AI model docs).

Local overrides: copy `apps/web/.dev.vars.example` → `apps/web/.dev.vars`.

```bash
# apps/web/.dev.vars
AI_GATEWAY_ID=default
```

### Live AI during local `pnpm dev`

`pnpm dev` uses the Cloudflare Vite plugin with `remoteBindings: false` so the editor runs without Cloudflare login. AI routes fall back locally until remote AI is enabled. R2/D1 use **local** workerd storage by default (no Cloudflare login required).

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

### Try the asset library + harvest locally

1. `pnpm install && pnpm dev`
2. Open http://localhost:5173/
3. In **Asset library**, paste an image URL (or Upload file), optional title/tags → Ingest
4. Click **AI harvest** on a source card → review cropped pieces → Accept / Discard
5. Click a library thumbnail to place it on the 1280×720 canvas
6. Confirm storage mode in the panel (`r2+d1` or `memory` fallback)

Without remote AI, harvest still returns geometric fallback crops so you can exercise the review UI.

## License

Private — all rights reserved.
