# FileExplorer（文件管理器）

![FileExplorer logo](logo.webp)

[繁體中文](README.md) | **简体中文** | [English](README.en.md)

---

网页文件管理器，含后端。浏览、编辑、删除、新建、移动、上传等操作直接写入磁盘上的文件，不只是更新界面状态。

在 Muse 的远程环境上，文件散落在磁盘各处，直接浏览不容易。FileExplorer 提供一个网页界面，对远程文件做真正的读写操作。

## 功能

- 目录浏览：列出完整目录，包含 `SOUL.md`、`MEMORY.md` 等设置文件
- Markdown 编辑器：全页编辑，预览／编辑切换，自动换行，字体 16px（避免 iOS 键盘自动放大）
- 文件操作：新建文件与文件夹、上传、删除（移至废纸篓，可还原）、移动／复制（含深层目录）、多选
- 操作记录：所有变更写入 log
- Markdown linter：即时检查标题空格、行尾空白、未关闭的代码块
- 验证：保存前检查文件格式
- 对话框：删除确认与新建文件使用居中弹出窗口
- 界面语言：17 种，切换后立即生效，选择会记住；文件名与内容不翻译
- 图标：Mac 风格

## 界面

- 顶栏：搜索、列表／图标切换、排序，以及新建文件夹、上传、撤销、删除、复制、剪切、粘贴、移动
- 左侧抽屉：顶部是设置（语言、操作记录、废纸篓），下方是文件夹列表
- ⋮ 菜单：打开、重命名、复制、剪切、粘贴、创建副本、移动、复制到、删除
- 废纸篓：列出已删除文件的原始位置与删除时间，可还原或永久删除，可清空

## 技术

- 前端：React 19、TypeScript、Tailwind CSS
- 后端：Bun、TypeScript server actions
- 数据：SQLite（Drizzle ORM），操作记录存于 `app.db`

## 本地开发

```bash
bun install
bun run typecheck   # 类型检查
bun run build       # 构建前后端
```

本项目针对 Muse 的 artifact 环境开发，`@hatch/space-sdk` 由 Muse runtime 提供。在 Muse 环境外运行需自行提供后端。

## 给其他 Muse 使用

将本 repo 链接提供给 Muse，要求它依此实现一个文件管理器。项目结构与构建方式见 `AGENTS.md`。
