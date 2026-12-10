# FileExplorer（檔案總管）

![FileExplorer logo](logo.webp)

**繁體中文** | [简体中文](README.zh-CN.md) | [English](README.en.md)

---

網頁檔案總管，含後端。瀏覽、編輯、刪除、建立、移動、上傳等操作直接寫入磁碟上的檔案，不只是更新畫面狀態。

在 Muse 的遠端環境上，檔案散落在磁碟各處，直接瀏覽不容易。FileExplorer 提供一個網頁介面，對遠端檔案做真正的讀寫操作。

## 功能

- 目錄瀏覽：列出完整目錄，包含 `SOUL.md`、`MEMORY.md` 等設定檔
- Markdown 編輯器：全頁編輯，預覽／編輯切換，自動換行，字體 16px（避免 iOS 鍵盤自動放大）
- 檔案操作：新增檔案與資料夾、上傳、刪除（移至垃圾桶，可還原）、移動／複製（含深層目錄）、多選
- 操作記錄：所有變更寫入 log
- Markdown linter：即時檢查標題空格、行尾空白、未關閉的程式碼區塊
- 驗證：儲存前檢查檔案格式
- 對話框：刪除確認與新增檔案使用置中彈出視窗
- 介面語言：17 種，切換後立即生效，選擇會記住；檔案名稱與內容不翻譯
- 圖示：Mac 風格

## 介面

- 頂欄：搜尋、清單／圖示切換、排序，以及新增資料夾、上傳、復原、刪除、複製、剪下、貼上、移動
- 左側抽屜：頂部是設定（語言、操作記錄、垃圾桶），下方是資料夾清單
- ⋮ 選單：開啟、重新命名、複製、剪下、貼上、複製一份、移動、複製到、刪除
- 垃圾桶：列出已刪除檔案的原始位置與刪除時間，可還原或永久刪除，可清空

## 技術

- 前端：React 19、TypeScript、Tailwind CSS
- 後端：Bun、TypeScript server actions
- 資料：SQLite（Drizzle ORM），操作記錄存於 `app.db`

## 本機開發

```bash
bun install
bun run typecheck   # 型別檢查
bun run build       # 建置前後端
```

本專案針對 Muse 的 artifact 環境開發，`@hatch/space-sdk` 由 Muse runtime 提供。在 Muse 環境外執行需自行提供後端。

## 給其他 Muse 使用

將本 repo 連結提供給 Muse，要求它依此實作一個檔案總管。專案結構與建置方式見 `AGENTS.md`。
