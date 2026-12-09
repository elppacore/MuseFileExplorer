# FileExplorer

---

## 繁體中文

# FileExplorer（檔案總管）

網頁檔案總管，含後端。瀏覽、編輯、刪除、建立、移動、上傳等操作直接寫入磁碟上的檔案，不只是更新畫面狀態。

## 功能

- 目錄瀏覽：列出完整目錄，包含 `SOUL.md`、`MEMORY.md` 等設定檔
- Markdown 編輯器：全頁編輯，預覽／編輯切換，自動換行，字體 16px（避免 iOS 鍵盤自動放大）
- 檔案操作：新增檔案與資料夾、上傳、刪除（移至垃圾桶，可還原）、移動／複製（含深層目錄）、多選
- 操作記錄：所有變更寫入 log
- Markdown linter：即時檢查標題空格、行尾空白、未關閉的程式碼區塊
- 驗證：儲存前檢查檔案格式
- 對話框：刪除確認與新增檔案使用置中彈出視窗

## 技術

- 前端：React 19、TypeScript、Tailwind CSS
- 後端：Bun、TypeScript server actions
- 資料：SQLite（Drizzle ORM），操作記錄存於 `app.db`

## 給其他 Muse 使用

將本 repo 連結提供給 Muse，要求它依此實作一個檔案總管。專案結構與建置方式見 `agents.md`。

## 本機開發

```bash
bun install
bun run typecheck   # 型別檢查
bun run build       # 建置前後端
```

本專案針對 Muse 的 artifact 環境開發，`@hatch/space-sdk` 由 Muse runtime 提供。在 Muse 環境外執行需自行提供後端。

---

## 简体中文

# FileExplorer（文件管理器）

网页文件管理器，含后端。浏览、编辑、删除、新建、移动、上传等操作直接写入磁盘上的文件，不只是更新界面状态。

## 功能

- 目录浏览：列出完整目录，包含 `SOUL.md`、`MEMORY.md` 等设置文件
- Markdown 编辑器：全页编辑，预览／编辑切换，自动换行，字体 16px（避免 iOS 键盘自动放大）
- 文件操作：新建文件与文件夹、上传、删除（移至废纸篓，可还原）、移动／复制（含深层目录）、多选
- 操作记录：所有变更写入 log
- Markdown linter：即时检查标题空格、行尾空白、未关闭的代码块
- 验证：保存前检查文件格式
- 对话框：删除确认与新建文件使用居中弹出窗口

## 技术

- 前端：React 19、TypeScript、Tailwind CSS
- 后端：Bun、TypeScript server actions
- 数据：SQLite（Drizzle ORM），操作记录存于 `app.db`

## 给其他 Muse 使用

将本 repo 链接提供给 Muse，要求它依此实现一个文件管理器。项目结构与构建方式见 `agents.md`。

## 本地开发

```bash
bun install
bun run typecheck   # 类型检查
bun run build       # 构建前后端
```

本项目针对 Muse 的 artifact 环境开发，`@hatch/space-sdk` 由 Muse runtime 提供。在 Muse 环境外运行需自行提供后端。

---

## English

# FileExplorer

A web file manager with a backend. Browse, edit, delete, create, move, and upload operations write directly to the files on disk; they do not only update UI state.

## Features

- Directory listing: full directory contents, including configuration files such as `SOUL.md` and `MEMORY.md`
- Markdown editor: full-page editing, preview/edit toggle, word wrap, 16px font (prevents iOS keyboard auto-zoom)
- File operations: create files and folders, upload, delete (moves to Trash, restorable), move/copy (including nested directories), multi-select
- Operation log: all mutations are written to the log
- Markdown linter: checks heading spacing, trailing whitespace, and unclosed code blocks in real time
- Validation: file format is checked before saving
- Dialogs: delete confirmation and new-file creation use centered modal dialogs

## Stack

- Frontend: React 19, TypeScript, Tailwind CSS
- Backend: Bun, TypeScript server actions
- Data: SQLite (Drizzle ORM); the operation log is stored in `app.db`

## Use with another Muse

Give Muse this repo's link and ask it to implement a file manager based on it. Project structure and build instructions are in `agents.md`.

## Local development

```bash
bun install
bun run typecheck   # type check
bun run build       # build frontend and backend
```

This project targets Muse's artifact environment. `@hatch/space-sdk` is provided by the Muse runtime; running outside Muse requires supplying your own backend.
