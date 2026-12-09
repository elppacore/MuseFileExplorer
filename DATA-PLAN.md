# Data Plan

## Context provenance
- `這個保留 寫一個有後段版本的，ui用目前這個，要有log、linter、驗證` (verbatim build request: keep the existing browser, build a backend version with the same UI, plus log, linter, validation)
- `檔案瀏覽器預設在目錄 不要開agents.md` (prior user statement; the new browser also opens on the directory listing and never auto-opens a file)
- MEMORY.md facts: the browser must show the complete home directory including SOUL/USER/MEMORY/IDENTITY Markdown files and edit them; left menu shows only folders with small add-folder/add-file/upload buttons at top; Markdown editor is full-page, opens in preview mode, toggle button labelled 編輯/預覽; editor toolbar is one row: 關閉, 儲存, preview/edit toggle, then a ☰ menu with 尋找/自動換行/行號/下載; 儲存 stays blue/enabled in both modes when there are unsaved changes; closing with unsaved changes prompts 存檔/不存檔/取消; editor text is 16px; the user asked whether edits could change the real files on disk by adding a backend — this build is exactly that.
- Builder-discovered: the current browser is the static artifact `dang-an-liu-lan-qi` (single index.html, in-memory tree). Its full HTML/CSS/JS was read and is the UI/behaviour spec ported into the React client.
- `新增資料夾和新增檔案合併 / 新增檔案要能自己改副檔名` (user edit request, 2026-12-09, with a screenshot circling the two separate drawer entries): the drawer's 新增資料夾 and 新增檔案 entries (and the background context menu's pair) are merged into one 「新增」 entry opening a single dialog with a 資料夾／檔案 toggle; the file extension is a free-text field (preset .txt/.md/.json chips remain as shortcuts), a name typed with its own extension is used as-is, and the dialog previews the final file name before creating.

## Tested sources
### Runtime privileged-function mechanism (real disk access from actions)
**Used by**: all file actions (list/read/write/mkdir/rename/move/copy/delete/upload/download/validate)
**Test command**: `grep on /opt/muse/assets/spaces/ts-runtime/dist/validate-server-actions.js and extract-privileged-contracts.js; sed of @hatch/space-sdk/dist/server-contract.d.ts`
**Sample output**: validator rejects host modules (fs, path, os…) in the action graph with `Move host-only behavior into server/src/privileged.ts`; actions import descriptors from `@space/privileged` (generated from `server/src/privileged.ts` by the build) and call `ctx.executePrivileged(contract, args)`; `definePrivilegedContracts` / `definePrivilegedHandlers` are exported by `@hatch/space-sdk`; server tsconfig already maps `@space/privileged` to `./.generated/privileged.contract`.
**Processing**: privileged handlers in `server/src/privileged.ts` use node:fs against the home directory root, resolve every client-supplied relative path inside that root (reject `..`, absolute paths, dot-segments and symlinks escaping the root), and return plain JSON. Actions validate inputs with zod, call the privileged function, then write an operation-log row.

### Real home directory (the browsed tree)
**Used by**: listDir / readFile actions
**Test command**: `ls -a ~` and `ls ~/MEMORY.md ~/SOUL.md ~/USER.md ~/IDENTITY.md ~/AGENTS.md ~/TOOLS.md ~/HEARTBEAT.md`
**Sample output**: home contains AGENTS.md, HEARTBEAT.md, IDENTITY.md, MEMORY.md, SOUL.md, TOOLS.md, USER.md plus folders (agents, memory, user, workspace, …) and dot-entries (.ssh, .cache, …).
**Processing**: root of the browser is the home directory, displayed as `~`; dot-entries are hidden from listing and blocked from every operation.

## Long-term data behavior
- **Refresh policy**: none — the file tree is read live from disk on every navigation; no cron, no cached copy.
- **Growth**: the operation log (app.db `op_log`) grows one row per mutating operation and per validation run; the Log view shows the newest 200 and can be cleared from the UI.
- **Ordering**: directory entries sort folders-first, then by name/kind/size as the user picks (same as the current UI); log rows newest first.
- **Time semantics**: log timestamps are server creation instants rendered viewer-local.

## Rejected approaches
- **Tried**: importing node:fs directly in server actions
  **Why rejected**: the runtime validator bans host modules in the action graph; the supported route is privileged functions in `server/src/privileged.ts` via `ctx.executePrivileged`.
- **Tried**: keeping file contents in app.db / blobs like the static version's in-memory tree
  **Why rejected**: the user's whole point is that edits change the real files on disk; only the operation log lives in the DB.

Imagery not needed: a file browser renders OS-style file/folder rows and text previews; no photographic or illustrative subjects are part of the ask.
