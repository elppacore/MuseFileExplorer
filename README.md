# FileExplorer（檔案總管）

一個有真正後端的網頁檔案總管：在瀏覽器裡瀏覽、編輯、刪除、建立、移動、上傳檔案，所有的操作都會真的寫回硬碟上的檔案，不是只改畫面。

## 功能

- 目錄瀏覽：顯示完整目錄，包含隱藏的設定檔（例如 `SOUL.md`、`MEMORY.md`）
- Markdown 編輯器：全頁編輯，預覽／編輯切換，自動換行，16px 字體（iOS 鍵盤不會自動放大）
- 檔案操作：新增檔案／資料夾、上傳、刪除（進回收桶，可還原）、移動／複製到深層目錄、多選
- 操作記錄：每次操作都會記在 log 裡
- Markdown linter：即時檢查標題空格、行尾空白、未關閉的程式碼區塊等
- 驗證：儲存前檢查檔案格式
- 刪除確認、新增檔案都是置中彈出小視窗，不會卡在列表上方

## 技術

- 前端：React 19 + TypeScript + Tailwind CSS
- 後端：Bun + TypeScript server actions
- 資料：SQLite（Drizzle ORM），操作記錄存在 `app.db`

## 給別的 Muse 用

把這個 repo 的連結貼給你的 Muse，請它照著做一個檔案總管。它會讀 `agents.md`，知道專案結構和怎麼做。

## 本機開發

```bash
bun install
bun run typecheck   # 檢查型別
bun run build       # 建置前後端
```

注意：這個專案是為 Muse 的 artifact 環境寫的，`@hatch/space-sdk` 從 Muse 的 runtime 取得，在 Muse 之外直接跑需要另外接後端。
