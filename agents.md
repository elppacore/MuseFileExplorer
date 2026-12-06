# agents.md — FileExplorer

A web file manager with a real backend. Edits, deletes, moves and uploads act on the actual files on disk. Delete goes to trash (recoverable).

## Layout

- `client/` — React 19 + TypeScript frontend (`src/App.tsx`, `Editor.tsx`, `Preview.tsx`, `LogPanel.tsx`, `lib.ts`, `api.ts`, `theme.css`)
- `server/src/` — Bun + TypeScript server actions (`actions.ts`, `privileged.ts`, `lint.ts`, `schema.ts`)
- `server/.generated/` — generated contracts, do not hand-edit
- `drizzle/` — SQLite migrations for the operation log
- `space.json` — artifact runtime config and slug
- `app.db` — runtime data (operation log), managed by the app; never edit directly with sqlite or scripts
- `AGENTS.md` — Muse artifact build notes for this project

## Commands

```bash
bun install
bun run typecheck   # typecheck client and server
bun run build       # build server then client
```

## Conventions

- In Muse, build, audit and ship only through the web-artifact tools; `bun run build` verifies locally but does not publish the artifact.
- Do not hand-edit anything under `client/dist/`, `server/dist/`, or `.space-build/`.
- Path traversal (`../`) must be rejected; every file operation goes through the server actions.
- UI language is Traditional Chinese (zh-TW). Keep labels short.
- Markdown editor: full-page, opens in preview mode, one-row toolbar （關閉／儲存／編輯／☰ menu), 16px text so the iOS keyboard does not auto-zoom.
- Delete confirmation and the new-file form are small centered dialogs, not inline panels.
- Breadcrumb root is shown as 「主目錄」 (home directory), not `~`.
