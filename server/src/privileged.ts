// Privileged host functions: the real filesystem backend for the file
// browser. Actions cannot import node:fs, so every disk operation lives
// here and is exposed to actions through typed contracts.
//
// Safety model (驗證): the browsable root is the user's home directory.
// Every client-supplied path is a relative, "/" separated string that is
// validated segment by segment — no ".", no "..", no dot-prefixed
// (hidden) segments, no NUL — and the resolved location is checked with
// realpath so a symlink inside the tree cannot escape the root.

import {
definePrivilegedContracts,
definePrivilegedHandlers,
z,
} from "@hatch/space-sdk";
import { promises as fsp, realpathSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// NOTE: everything inside the definePrivilegedContracts literal must be
// self-contained — the build copies this literal into the generated
// @space/privileged module, so no helper consts may be referenced here.
export const FsContracts = definePrivilegedContracts({
  listDir: {
    request: z.object({ path: z.string().max(1024) }),
    response: z.object({
      entries: z.array(
        z.object({
          name: z.string(),
          type: z.enum(["file", "folder"]),
          size: z.number(),
          childCount: z.number(),
          mtime: z.string(),
        }),
      ),
    }),
    timeoutMs: 30000,
  },
  listFolders: {
    request: z.object({}),
    response: z.object({ folders: z.array(z.string()) }),
    timeoutMs: 30000,
  },
  readFile: {
    request: z.object({ path: z.string().min(1).max(1024) }),
    response: z.object({
      kind: z.enum(["text", "image", "binary"]),
      content: z.string().nullable(),
      dataBase64: z.string().nullable(),
      mime: z.string(),
      size: z.number(),
      mtime: z.string(),
    }),
    timeoutMs: 30000,
  },
  writeFile: {
    request: z.object({
      path: z.string().min(1).max(1024),
      content: z.string().max(2500000),
    }),
    response: z.object({ size: z.number(), mtime: z.string() }),
    timeoutMs: 30000,
  },
  createEntry: {
    request: z.object({
      dir: z.string().max(1024),
      name: z.string().min(1).max(255),
      kind: z.enum(["file", "folder"]),
      content: z.string().max(2500000).default(""),
    }),
    response: z.object({ name: z.string() }),
    timeoutMs: 30000,
  },
  renameEntry: {
    request: z.object({
      path: z.string().min(1).max(1024),
      newName: z.string().min(1).max(255),
    }),
    response: z.object({ name: z.string() }),
    timeoutMs: 30000,
  },
  moveEntries: {
    request: z.object({
      paths: z.array(z.string().min(1).max(1024)).min(1).max(200),
      destDir: z.string().max(1024),
      mode: z.enum(["move", "copy"]),
      uniqueNames: z.boolean().default(false),
    }),
    response: z.object({ moved: z.number(), names: z.array(z.string()) }),
    timeoutMs: 120000,
  },
  trashEntries: {
    request: z.object({
      paths: z.array(z.string().min(1).max(1024)).min(1).max(200),
    }),
    response: z.object({
      items: z.array(z.object({ from: z.string(), trash: z.string() })),
    }),
    timeoutMs: 120000,
  },
  restoreEntries: {
    request: z.object({
      items: z
        .array(
          z.object({
            trash: z.string().min(1).max(300),
            dir: z.string().max(1024),
            name: z.string().min(1).max(255),
          }),
        )
        .min(1)
        .max(200),
    }),
    response: z.object({ restored: z.number() }),
    timeoutMs: 120000,
  },
  uploadFile: {
    request: z.object({
      dir: z.string().max(1024),
      name: z.string().min(1).max(255),
      dataBase64: z.string().max(12000000),
    }),
    response: z.object({ name: z.string(), size: z.number() }),
    timeoutMs: 60000,
  },
  listTrash: {
    request: z.object({}),
    response: z.object({
      items: z.array(
        z.object({
          trash: z.string(),
          name: z.string(),
          from: z.string(),
          type: z.enum(["file", "folder"]),
          size: z.number(),
          childCount: z.number(),
          deletedAt: z.string(),
        }),
      ),
    }),
    timeoutMs: 30000,
  },
  purgeEntries: {
    request: z.object({
      trashNames: z.array(z.string().min(1).max(300)).min(1).max(200),
    }),
    response: z.object({ purged: z.number() }),
    timeoutMs: 120000,
  },
  emptyTrash: {
    request: z.object({}),
    response: z.object({ purged: z.number() }),
    timeoutMs: 120000,
  },
});

type EntryShape = {
  name: string;
  type: "file" | "folder";
  size: number;
  childCount: number;
  mtime: string;
};

/* ── path safety ── */

const ROOT = os.homedir();
const REAL_ROOT = realpathSync(ROOT);
const TRASH_DIR = ".filebrowser-trash";
const TEXT_MAX = 2_000_000;
const IMAGE_MAX = 6_000_000;

function fail(message: string): never {
  throw new Error(message);
}

function segments(rel: string): string[] {
  if (rel.includes("\0")) fail("路徑不合法");
  const parts = rel.split("/").filter((p) => p.length > 0);
  for (const p of parts) {
    if (p === "." || p === "..") fail("路徑不合法");
    if (p.startsWith(".")) fail("不允許存取隱藏檔案");
  }
  return parts;
}

function validName(name: string): string {
  if (!name || name.trim().length === 0) fail("名稱不可空白");
  if (name.includes("/") || name.includes("\0")) fail("名稱不合法");
  if (name === "." || name === "..") fail("名稱不合法");
  if (name.startsWith(".")) fail("名稱不可用 . 開頭");
  return name;
}

/** Resolve a client relative path to an absolute path provably inside ROOT. */
async function resolveSafe(rel: string): Promise<string> {
  const parts = segments(rel);
  const abs = parts.length ? path.join(ROOT, ...parts) : ROOT;
  let probe = abs;
  for (;;) {
    try {
      const real = await fsp.realpath(probe);
      if (real !== REAL_ROOT && !real.startsWith(REAL_ROOT + path.sep)) {
        fail("路徑超出範圍");
      }
      break;
    } catch (e) {
      if ((e as { code?: string }).code !== "ENOENT") throw e;
      const parent = path.dirname(probe);
      if (parent === probe) fail("路徑不合法");
      probe = parent;
    }
  }
  return abs;
}

async function statOrFail(abs: string, what: string) {
  const st = await fsp.stat(abs).catch(() => null);
  if (!st) fail(`找不到${what}`);
  return st;
}

const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
};

const TEXT_EXTS = new Set([
  "md", "markdown", "txt", "text", "json", "jsonc", "js", "mjs", "cjs", "ts",
  "tsx", "jsx", "html", "htm", "css", "scss", "csv", "tsv", "xml", "svg",
  "yml", "yaml", "toml", "ini", "cfg", "sh", "bash", "zsh", "log", "py", "rb",
  "go", "rs", "java", "c", "h", "cpp", "sql", "gitignore", "env",
]);

function extOf(name: string): string {
  const m = name.match(/\.([a-z0-9]+)$/i);
  return m && m[1] ? m[1].toLowerCase() : "";
}

function looksText(buf: Buffer): boolean {
  const n = Math.min(buf.length, 8192);
  for (let i = 0; i < n; i++) {
    if (buf[i] === 0) return false;
  }
  return true;
}

async function copyRecursive(src: string, dst: string): Promise<void> {
  const st = await fsp.lstat(src);
  if (st.isSymbolicLink()) fail("不支援複製連結");
  if (st.isDirectory()) {
    await fsp.mkdir(dst);
    for (const name of await fsp.readdir(src)) {
      await copyRecursive(path.join(src, name), path.join(dst, name));
    }
  } else {
    await fsp.copyFile(src, dst);
  }
}

async function moveOne(src: string, dst: string): Promise<void> {
  try {
    await fsp.rename(src, dst);
  } catch (e) {
    if ((e as { code?: string }).code !== "EXDEV") throw e;
    await copyRecursive(src, dst);
    await fsp.rm(src, { recursive: true, force: true });
  }
}

function uniqueName(existing: Set<string>, name: string, isFolder: boolean): string {
  if (!existing.has(name)) return name;
  let base = name;
  let ext = "";
  if (!isFolder) {
    const m = name.match(/^(.*)(\.[a-z0-9]+)$/i);
    if (m && m[1] && m[2]) {
      base = m[1];
      ext = m[2];
    }
  }
  let cand = `${base} 複本${ext}`;
  let i = 2;
  while (existing.has(cand)) {
    cand = `${base} 複本 ${i}${ext}`;
    i++;
  }
  return cand;
}

/* ── trash metadata ──
   The trash folder itself only stores entries under generated names
   (`<stamp>-<i>-<base>`), which lose the original directory. A small
   JSON sidecar inside the trash folder records, per trash name, the
   original relative path and deletion time so the Trash view can show
   where each item came from and restore it to the right place.
   Entries trashed before this existed have no sidecar row; listTrash
   falls back to the generated name's base + stamp. */

type TrashMeta = Record<string, { from: string; deletedAt: string }>;

function trashMetaPath(): string {
  return path.join(ROOT, TRASH_DIR, ".trash-meta.json");
}

async function readTrashMeta(): Promise<TrashMeta> {
  try {
    const raw = await fsp.readFile(trashMetaPath(), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as TrashMeta;
    }
  } catch {
    // missing or unreadable sidecar — treat as empty
  }
  return {};
}

async function writeTrashMeta(meta: TrashMeta): Promise<void> {
  await fsp.mkdir(path.join(ROOT, TRASH_DIR), { recursive: true });
  await fsp.writeFile(trashMetaPath(), JSON.stringify(meta), "utf8");
}

function validTrashName(trash: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._\- ]*$/.test(trash) || trash.includes("..")) {
    fail("垃圾桶資料不合法");
  }
  return trash;
}

/** Base name recovered from a generated trash name `<stamp>-<i>-<base>`. */
function baseFromTrashName(trash: string): string {
  const m = trash.match(/^\d+-\d+-(.+)$/);
  return m && m[1] ? m[1] : trash;
}

/** Deletion instant recovered from the stamp prefix, else null. */
function deletedAtFromTrashName(trash: string): string | null {
  const m = trash.match(/^(\d+)-/);
  if (!m || !m[1]) return null;
  const ms = Number(m[1]);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms).toISOString();
}

/* ── handlers ── */

export const FsHandlers = definePrivilegedHandlers(FsContracts, {
  async listDir({ path: rel }) {
    const abs = await resolveSafe(rel);
    const st = await statOrFail(abs, "這個資料夾");
    if (!st.isDirectory()) fail("這不是資料夾");
    const names = await fsp.readdir(abs);
    const entries: EntryShape[] = [];
    for (const name of names) {
      if (name.startsWith(".")) continue;
      const childAbs = path.join(abs, name);
      const cst = await fsp.lstat(childAbs).catch(() => null);
      if (!cst) continue;
      if (cst.isSymbolicLink()) {
        entries.push({
          name,
          type: "file",
          size: cst.size,
          childCount: 0,
          mtime: cst.mtime.toISOString(),
        });
        continue;
      }
      const isDir = cst.isDirectory();
      let childCount = 0;
      if (isDir) {
        const kids = await fsp.readdir(childAbs).catch(() => [] as string[]);
        childCount = kids.filter((k) => !k.startsWith(".")).length;
      }
      entries.push({
        name,
        type: isDir ? "folder" : "file",
        size: isDir ? 0 : cst.size,
        childCount,
        mtime: cst.mtime.toISOString(),
      });
    }
    return { entries };
  },

  async listFolders() {
    const out: string[] = [""];
    const SKIP = new Set(["node_modules", ".git"]);
    async function walk(rel: string, depth: number): Promise<void> {
      if (depth > 8 || out.length >= 2000) return;
      const abs = rel ? path.join(ROOT, rel) : ROOT;
      const names = await fsp.readdir(abs).catch(() => [] as string[]);
      for (const name of names) {
        if (name.startsWith(".") || SKIP.has(name)) continue;
        const childAbs = path.join(abs, name);
        const cst = await fsp.lstat(childAbs).catch(() => null);
        if (!cst || !cst.isDirectory()) continue;
        const childRel = rel ? `${rel}/${name}` : name;
        out.push(childRel);
        await walk(childRel, depth + 1);
      }
    }
    await walk("", 0);
    return { folders: out };
  },

  async readFile({ path: rel }) {
    const abs = await resolveSafe(rel);
    const st = await statOrFail(abs, "這個檔案");
    if (st.isDirectory()) fail("這是資料夾");
    const name = path.basename(abs);
    const ext = extOf(name);
    const mime = IMAGE_MIME[ext];
    if (mime && ext !== "svg") {
      if (st.size > IMAGE_MAX) {
        return {
          kind: "binary" as const,
          content: null,
          dataBase64: null,
          mime,
          size: st.size,
          mtime: st.mtime.toISOString(),
        };
      }
      const buf = await fsp.readFile(abs);
      return {
        kind: "image" as const,
        content: null,
        dataBase64: buf.toString("base64"),
        mime,
        size: st.size,
        mtime: st.mtime.toISOString(),
      };
    }
    if (st.size > TEXT_MAX) {
      return {
        kind: "binary" as const,
        content: null,
        dataBase64: null,
        mime: "application/octet-stream",
        size: st.size,
        mtime: st.mtime.toISOString(),
      };
    }
    const buf = await fsp.readFile(abs);
    if (TEXT_EXTS.has(ext) || looksText(buf)) {
      return {
        kind: "text" as const,
        content: buf.toString("utf8"),
        dataBase64: null,
        mime: "text/plain",
        size: st.size,
        mtime: st.mtime.toISOString(),
      };
    }
    return {
      kind: "binary" as const,
      content: null,
      dataBase64: null,
      mime: "application/octet-stream",
      size: st.size,
      mtime: st.mtime.toISOString(),
    };
  },

  async writeFile({ path: rel, content }) {
    const abs = await resolveSafe(rel);
    const parent = await statOrFail(path.dirname(abs), "上層資料夾");
    if (!parent.isDirectory()) fail("上層不是資料夾");
    const existing = await fsp.stat(abs).catch(() => null);
    if (existing && existing.isDirectory()) fail("這是資料夾，不能寫入");
    await fsp.writeFile(abs, content, "utf8");
    const st = await fsp.stat(abs);
    return { size: st.size, mtime: st.mtime.toISOString() };
  },

  async createEntry({ dir, name, kind, content }) {
    validName(name);
    const dirAbs = await resolveSafe(dir);
    const dst = await statOrFail(dirAbs, "這個資料夾");
    if (!dst.isDirectory()) fail("這不是資料夾");
    const target = path.join(dirAbs, name);
    const existing = await fsp.lstat(target).catch(() => null);
    if (existing) fail("已經有同名的了");
    if (kind === "folder") {
      await fsp.mkdir(target);
    } else {
      await fsp.writeFile(target, content, { encoding: "utf8", flag: "wx" });
    }
    return { name };
  },

  async renameEntry({ path: rel, newName }) {
    validName(newName);
    const abs = await resolveSafe(rel);
    await statOrFail(abs, "這個項目");
    const target = path.join(path.dirname(abs), newName);
    const existing = await fsp.lstat(target).catch(() => null);
    if (existing) fail("已經有同名的了");
    await fsp.rename(abs, target);
    return { name: newName };
  },

  async moveEntries({ paths, destDir, mode, uniqueNames }) {
    const destAbs = await resolveSafe(destDir);
    const dst = await statOrFail(destAbs, "目的地資料夾");
    if (!dst.isDirectory()) fail("目的地不是資料夾");
    const destReal = await fsp.realpath(destAbs);
    const existing = new Set(await fsp.readdir(destAbs));
    const names: string[] = [];
    for (const rel of paths) {
      const srcAbs = await resolveSafe(rel);
      const st = await statOrFail(srcAbs, "這個項目");
      let base = path.basename(srcAbs);
      if (existing.has(base)) {
        if (mode === "copy" && uniqueNames) {
          base = uniqueName(existing, base, st.isDirectory());
        } else {
          fail(`目的地已經有「${base}」`);
        }
      }
      if (st.isDirectory()) {
        const srcReal = await fsp.realpath(srcAbs);
        if (destReal === srcReal || destReal.startsWith(srcReal + path.sep)) {
          fail("不能移到自己的子資料夾");
        }
      }
      const target = path.join(destAbs, base);
      if (mode === "move") {
        await moveOne(srcAbs, target);
      } else {
        await copyRecursive(srcAbs, target);
      }
      existing.add(base);
      names.push(base);
    }
    return { moved: names.length, names };
  },

  async trashEntries({ paths }) {
    const trashAbs = path.join(ROOT, TRASH_DIR);
    await fsp.mkdir(trashAbs, { recursive: true });
    const stamp = Date.now();
    const items: { from: string; trash: string }[] = [];
    let i = 0;
    for (const rel of paths) {
      const srcAbs = await resolveSafe(rel);
      await statOrFail(srcAbs, "這個項目");
      const base = path.basename(srcAbs);
      let trashName = `${stamp}-${i}-${base}`;
      while (await fsp.lstat(path.join(trashAbs, trashName)).catch(() => null)) {
        i++;
        trashName = `${stamp}-${i}-${base}`;
      }
      await moveOne(srcAbs, path.join(trashAbs, trashName));
      items.push({ from: rel, trash: trashName });
      i++;
    }
    if (items.length > 0) {
      const meta = await readTrashMeta();
      const deletedAt = new Date(stamp).toISOString();
      for (const item of items) {
        meta[item.trash] = { from: item.from, deletedAt };
      }
      await writeTrashMeta(meta).catch(() => {});
    }
    return { items };
  },

  async restoreEntries({ items }) {
    let restored = 0;
    for (const item of items) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._\- ]*$/.test(item.trash) || item.trash.includes("..")) {
        fail("還原資料不合法");
      }
      validName(item.name);
      const trashAbs = path.join(ROOT, TRASH_DIR, item.trash);
      await statOrFail(trashAbs, "垃圾桶中的項目");
      const dirAbs = await resolveSafe(item.dir);
      const dst = await statOrFail(dirAbs, "目的地資料夾");
      if (!dst.isDirectory()) fail("目的地不是資料夾");
      const target = path.join(dirAbs, item.name);
      const existing = await fsp.lstat(target).catch(() => null);
      if (existing) fail(`已經有同名的「${item.name}」`);
      await moveOne(trashAbs, target);
      restored++;
    }
    if (restored > 0) {
      const meta = await readTrashMeta();
      for (const item of items) delete meta[item.trash];
      await writeTrashMeta(meta).catch(() => {});
    }
    return { restored };
  },

  async listTrash() {
    const trashAbs = path.join(ROOT, TRASH_DIR);
    const names = await fsp.readdir(trashAbs).catch(() => [] as string[]);
    const meta = await readTrashMeta();
    type TrashItem = {
      trash: string;
      name: string;
      from: string;
      type: "file" | "folder";
      size: number;
      childCount: number;
      deletedAt: string;
    };
    const items: TrashItem[] = [];
    for (const trash of names) {
      if (trash.startsWith(".")) continue;
      const abs = path.join(trashAbs, trash);
      const st = await fsp.lstat(abs).catch(() => null);
      if (!st) continue;
      const isDir = !st.isSymbolicLink() && st.isDirectory();
      let childCount = 0;
      if (isDir) {
        const kids = await fsp.readdir(abs).catch(() => [] as string[]);
        childCount = kids.length;
      }
      const known = meta[trash];
      const name = known ? path.posix.basename(known.from) : baseFromTrashName(trash);
      items.push({
        trash,
        name,
        from: known ? known.from : name,
        type: isDir ? "folder" : "file",
        size: isDir ? 0 : st.size,
        childCount,
        deletedAt:
          known?.deletedAt ??
          deletedAtFromTrashName(trash) ??
          st.mtime.toISOString(),
      });
    }
    items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
    return { items };
  },

  async purgeEntries({ trashNames }) {
    const trashAbs = path.join(ROOT, TRASH_DIR);
    let purged = 0;
    for (const trash of trashNames) {
      validTrashName(trash);
      const abs = path.join(trashAbs, trash);
      await statOrFail(abs, "垃圾桶中的項目");
      await fsp.rm(abs, { recursive: true, force: true });
      purged++;
    }
    if (purged > 0) {
      const meta = await readTrashMeta();
      for (const trash of trashNames) delete meta[trash];
      await writeTrashMeta(meta).catch(() => {});
    }
    return { purged };
  },

  async emptyTrash() {
    const trashAbs = path.join(ROOT, TRASH_DIR);
    const names = await fsp.readdir(trashAbs).catch(() => [] as string[]);
    let purged = 0;
    for (const name of names) {
      if (name.startsWith(".")) continue;
      await fsp.rm(path.join(trashAbs, name), { recursive: true, force: true });
      purged++;
    }
    if (purged > 0) {
      await writeTrashMeta({}).catch(() => {});
    }
    return { purged };
  },

  async uploadFile({ dir, name, dataBase64 }) {
    validName(name);
    const dirAbs = await resolveSafe(dir);
    const dst = await statOrFail(dirAbs, "這個資料夾");
    if (!dst.isDirectory()) fail("這不是資料夾");
    const existing = new Set(await fsp.readdir(dirAbs));
    const finalName = uniqueName(existing, name, false);
    const buf = Buffer.from(dataBase64, "base64");
    await fsp.writeFile(path.join(dirAbs, finalName), buf, { flag: "wx" });
    return { name: finalName, size: buf.length };
  },
});
