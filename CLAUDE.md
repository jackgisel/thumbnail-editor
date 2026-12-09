# Thumbnail Editor: notes for Claude

- `apps/web/src/shared/api.ts` is the API contract. Change it additively and update the Worker, the app (`src/react-app/lib/api.ts`) and `scripts/import.ts` together.
- The editor document format is defined in `packages/editor-core/src/types.ts` and explained in `packages/editor-core/src/guide.ts` (`DOCUMENT_FORMAT_GUIDE`, also served by the MCP tool `get_editor_format`). Any input written by AI goes through `validateDocument`. New fields must be optional with defaults so stored documents keep working.
- Fonts available to text layers are `FONT_FAMILIES` in `types.ts`. They must match the Google Fonts link in `apps/web/index.html`.
- Schema changes go in a new `apps/web/migrations/000N_*.sql` (never edit applied migrations), then `pnpm db:migrate`.
- After editing `wrangler.jsonc`, run `pnpm cf-typegen`.
- Before deploying: `pnpm typecheck && pnpm test && pnpm build`. Deploy with `pnpm run deploy` (plain `pnpm deploy` is a built-in pnpm command).
- Never commit the owner token. It lives in `~/.config/thumbnail-editor/token` and in the Worker secret `OWNER_TOKEN`.
- The library is reachable through the `thumbnails` MCP server (`.mcp.json`) when `THUMBNAILS_TOKEN` is set.
- Web image fetches (photo import, web-photo search) go through `apps/web/src/worker/lib/fetch-image.ts` (`checkImportUrl`, `fetchImage`): public http(s) hosts only, re-checked on every redirect. Don't call `fetch` on user-supplied URLs directly.
- Photo cutouts are made in the browser (`src/react-app/lib/background-removal/`, MODNet via transformers.js on wasm; WebGPU gave corrupt masks). Use permissively licensed models only: not BRIA RMBG, which is non-commercial.

## Ship

- **Method:** manual. CI (`.github/workflows/ci.yml`: typecheck, test, build) never deploys. After merge: `pnpm db:migrate` if there is a new `apps/web/migrations/000N_*.sql` (remote D1 `thumbnail-editor`), then `pnpm run deploy` from the repo root (`pnpm build && wrangler deploy`).
- **Production URL:** https://thumbnails.jackpacklabs.com (Worker `thumbnail-editor`, custom domain).
- **Required secrets (names only):** `OWNER_TOKEN` (also in `~/.config/thumbnail-editor/token`; never print). Bindings `DB`, `BUCKET`, `AI`, queue `thumbnail-analysis` are in `wrangler.jsonc`. Check: `cd apps/web && pnpm exec wrangler secret list`.
- **Smoke check:** `curl -s https://thumbnails.jackpacklabs.com/api/health` returns `{"ok":true}`; `/mcp` without a token answers 401; with `Authorization: Bearer $(cat ~/.config/thumbnail-editor/token)` list thumbnails through the API and open the changed editor feature.
  Confirm the deploy with `cd apps/web && pnpm exec wrangler deployments list`. Gap: `/api/health` has no version or commit field.
