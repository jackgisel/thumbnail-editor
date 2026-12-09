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
| `scripts/import.ts` | Bulk importer (`pnpm ingest`, `pnpm ingest --photos`) |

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

## Photo library

`/photos` holds the source photos thumbnails are built from: faces, people, objects.

- **Add.** Drag and drop, paste, or **Add photos**. **Find on the web** searches Openverse (only licenses allowing commercial use and edits) and Wikimedia Commons (best for public figures), and imports with the license and credit kept. From the CLI: `pnpm ingest --photos ./faces --tags "me,studio"` (title comes from the filename). Identical files are skipped (SHA-256).
- **Web import safety.** `POST /api/photos/import` fetches only http(s) URLs on public hosts (no localhost, private or link-local IPs, credentials or custom ports), follows at most 3 redirects and re-checks each, caps the body at 25 MB, and checks the bytes are really an image.
- **Analysis.** The queue captions each photo, sets an expression and tags, and detects `face` and `person` boxes (`Photo.subjects`, fractions 0–1 of the image). Colors are measured from pixels.
- **Background removal** runs in the browser, not the Worker: [MODNet](https://huggingface.co/Xenova/modnet) (Apache-2.0) through transformers.js on WebAssembly, in a Web Worker. The 26 MB model downloads from the Hugging Face CDN on first use and is then cached; the ONNX Runtime wasm comes from jsDelivr and is not bundled. Model inference takes about 1–3 s; the whole cutout, from loading the full-size original to uploading the PNG, took about 14 s for a 1024px photo in testing. The result is a full-size PNG with alpha (`Photo.cutoutUrl`) plus the box of its opaque pixels (`Photo.cutoutBox`). MODNet is a portrait matting model, so it is best on people and keeps things held in front of them, such as a microphone.
- **In the editor**, the **Photo** toolbar button inserts a photo or its cutout as an image layer with `photoId` set; cutouts are cropped to `cutoutBox`.

R2 keys live under `photos/originals/<sha256>.<ext>`, `photos/previews/<id>.<ext>` and `photos/cutouts/<id>.png`.

## Generate thumbnails

`/generate` turns a video brief (title, optional angle, optional reference thumbnail and photos) into three finished, editable drafts. Everything is built from real photos; no image generation. The harness lives in `packages/harness` (`@thumbnail-editor/harness`) and runs in the browser:

1. **Plan.** An open-weight LLM (default Gemma 4 26B through `/api/ai/chat`) picks one of eight **archetypes** per draft and fills its slots: a headline of at most five words, accent words and color, labels, a tone, and photos from the library (or a search query for a missing one).
2. **Photos and cutouts.** Missing photos come from a library search, then optionally from Openverse. Expression matching favors a photo whose expression fits the tone. Layouts that need a cutout get one from the in-browser background remover.
3. **Compose.** Deterministic TypeScript compiles the archetype into an editor document: faces placed and sized from their detected boxes, headlines line-broken and auto-sized with measured font metrics, contrast scrims, outlines and shadows. Every document passes `validateDocument`.
4. **Critique and revise.** A vision model scores a 640×360 render for readability, focus, contrast, emotion and title synergy, and returns up to three structured fixes (`headline`, `accent`, `enlarge_text`, `change_photo`, `change_archetype`, …). The loop applies them as slot edits, recompiles, re-scores, and keeps a revision only if it didn't score worse (`maxRounds`, default 2).

For AI-generated or AI-edited thumbnails (Nano Banana 3 through Antigravity), use the `nano-banana` skill and `~/workspace/studio-kit/tools/nano-banana` on the Mac; the Worker cannot reach it. Save a result to the library with `pnpm ingest <file>`, or import it with `pnpm ingest --photos <file>` to set type over it in the editor.

Archetypes: `face-text`, `versus-split`, `three-panel`, `subject-labels`, `dramatic-duo`, `sticker-cutout`, `inset-quote`, `poster-text`. **Open in editor** saves a draft as a project.

From code: `generateThumbnails(brief, adapters, { variants, maxRounds, onProgress })`, with adapters for the LLM, photo search, cutouts and rendering (`apps/web/src/react-app/lib/harness.ts` has the browser ones). `compileArchetype(id, slots, photos)` builds a single document without any AI.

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

Tools: `search_thumbnails`, `get_thumbnail` (includes the preview image), `list_tags`, `library_stats`, `get_editor_format`, `list_projects`, `get_project`, `create_project`, `update_project`, `update_thumbnail`, plus the photo library: `search_photos`, `get_photo` (includes the preview image), `search_web_photos` and `import_photo`. `list_archetypes` and `compose_thumbnail` build a finished thumbnail from an archetype, slots and library photo ids and return the new project's URL. Photo results include `src` and `cutoutSrc`, which go straight into an image layer's `src`, plus `cutoutBox` (use it as `crop`) and the face and person `subjects`. Projects Claude creates open at `https://thumbnails.jackpacklabs.com/projects/<id>`.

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
| `pnpm test` | Vitest: editor-core, harness + Worker helpers |
| `pnpm typecheck` | TypeScript across the workspace |
| `pnpm build` | Production build |
| `pnpm run deploy` | Build and deploy to Cloudflare |
| `pnpm db:migrate` | Apply D1 migrations to production |
| `pnpm cf-typegen` | Regenerate `worker-configuration.d.ts` after changing `wrangler.jsonc` |

CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every push and pull request.
