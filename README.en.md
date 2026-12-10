# FileExplorer

![FileExplorer logo](logo.webp)

[繁體中文](README.md) | [简体中文](README.zh-CN.md) | **English**

---

A web file manager with a backend. Browse, edit, delete, create, move, and upload operations write directly to the files on disk; they do not only update UI state.

In Muse's remote environment, files are scattered across the disk and hard to browse directly. FileExplorer provides a web interface that performs real read and write operations on those remote files.

## Features

- Directory listing: full directory contents, including configuration files such as `SOUL.md` and `MEMORY.md`
- Markdown editor: full-page editing, preview/edit toggle, word wrap, 16px font (prevents iOS keyboard auto-zoom)
- File operations: create files and folders, upload, delete (moves to Trash, restorable), move/copy (including nested directories), multi-select
- Operation log: all mutations are written to the log
- Markdown linter: checks heading spacing, trailing whitespace, and unclosed code blocks in real time
- Validation: file format is checked before saving
- Dialogs: delete confirmation and new-file creation use centered modal dialogs
- Interface languages: 17, applied immediately on switch and remembered across sessions; file names and contents are not translated
- Icons: Mac style

## Interface

- Top bar: search, list/icon view toggle, sorting, plus new folder, upload, undo, delete, copy, cut, paste, and move
- Left drawer: Settings at the top (language, operation log, Trash), folder list below
- ⋮ menu: Open, Rename, Copy, Cut, Paste, Duplicate, Move, Copy to, Delete
- Trash: lists deleted files with their original location and deletion time; restore or permanently delete, or empty the bin

## Stack

- Frontend: React 19, TypeScript, Tailwind CSS
- Backend: Bun, TypeScript server actions
- Data: SQLite (Drizzle ORM); the operation log is stored in `app.db`

## Local development

```bash
bun install
bun run typecheck   # type check
bun run build       # build frontend and backend
```

This project targets Muse's artifact environment. `@hatch/space-sdk` is provided by the Muse runtime; running outside Muse requires supplying your own backend.

## Use with another Muse

Give Muse this repo's link and ask it to implement a file manager based on it. Project structure and build instructions are in `AGENTS.md`.
