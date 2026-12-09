// Shared helpers for the file browser client: path math, formatting,
// icons, and the small Markdown renderer ported from the original
// (static) file browser so previews look the same.

import type { api, ApiResponse } from "./api";
import { translate, localeOf, type Lang } from "./i18n";

export type Entry = ApiResponse<typeof api, "listDir">["entries"][number];
export type ReadFileResult = ApiResponse<typeof api, "readFile">;
export type LintIssue = ApiResponse<typeof api, "validateContent">["issues"][number];
export type LogRow = ApiResponse<typeof api, "listLog">["rows"][number];

export function extOf(name: string): string {
  const m = name.match(/\.([a-z0-9]+)$/i);
  return m && m[1] ? m[1].toLowerCase() : "";
}

export function kindOf(
  e: Pick<Entry, "name" | "type">,
  lang: Lang = "zh-TW",
): string {
  if (e.type === "folder") return translate(lang, "folderKind");
  const ext = extOf(e.name);
  return ext ? `.${ext}` : translate(lang, "fileKind");
}

export type { FileIconKind } from "./icons";
import type { FileIconKind } from "./icons";

/** Which Mac-style file icon (see client/src/icons.tsx) an entry gets. */
export function iconKindFor(name: string, type: "file" | "folder"): FileIconKind {
  if (type === "folder") return "folder";
  const e = extOf(name);
  if (/^(png|jpe?g|gif|webp|svg|bmp|ico)$/.test(e)) return "image";
  if (e === "md" || e === "markdown") return "text";
  if (/^(json|js|mjs|cjs|ts|tsx|jsx|html|htm|css|xml|yml|yaml|toml|sh|py|rb)$/.test(e)) return "code";
  if (/^(zip|rar|7z|tar|gz)$/.test(e)) return "archive";
  if (/^(mp3|wav|m4a|flac|ogg)$/.test(e)) return "audio";
  if (/^(mp4|mov|webm|mkv)$/.test(e)) return "video";
  if (e === "pdf") return "pdf";
  return "file";
}

export const EDITABLE_EXTS = [
  "md", "markdown", "txt", "json", "js", "mjs", "cjs", "ts", "tsx", "jsx",
  "html", "htm", "css", "csv", "xml", "yml", "yaml", "toml", "ini", "sh",
  "log", "py", "rb",
];

export function isEditableName(name: string): boolean {
  return EDITABLE_EXTS.includes(extOf(name));
}

export function isMarkdownName(name: string): boolean {
  const e = extOf(name);
  return e === "md" || e === "markdown";
}

export function fmtSize(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1073741824) return `${(b / 1048576).toFixed(1)} MB`;
  return `${(b / 1073741824).toFixed(2)} GB`;
}

export function fmtDateTime(iso: string, lang: Lang = "zh-TW"): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat(localeOf(lang), {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export function joinPath(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name;
}

export function parentPath(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? "" : p.slice(0, i);
}

export function baseName(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

export function displayPath(p: string, lang: Lang = "zh-TW"): string {
  const home = translate(lang, "home");
  return p === "" ? home : `${home}/${p}`;
}

/* ── Markdown rendering (ported from the original browser) ── */

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

function inlineMd(s: string): string {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/(^|[^_\w])_([^_\n]+)_/g, "$1<em>$2</em>");
  out = out.replace(
    /\[([^\]]+)\]\((https?:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener">$1</a>',
  );
  return out;
}

export function renderMarkdown(src: string): string {
  const clean = String(src).replace(/<!--[\s\S]*?-->/g, "");
  const lines = clean.split("\n");
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  let para: string[] = [];
  let inFence = false;
  let fenceBuf: string[] = [];
  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${inlineMd(para.join(" "))}</p>`);
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (/^\s*```/.test(line)) {
      if (inFence) {
        out.push(`<pre>${esc(fenceBuf.join("\n"))}</pre>`);
        fenceBuf = [];
        inFence = false;
      } else {
        flushPara();
        flushList();
        inFence = true;
      }
      continue;
    }
    if (inFence) {
      fenceBuf.push(raw);
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (h && h[1] && h[2] !== undefined) {
      flushPara();
      flushList();
      const level = h[1].length;
      out.push(`<h${level}>${inlineMd(h[2])}</h${level}>`);
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flushPara();
      flushList();
      out.push("<hr>");
    } else if (ul && ul[1] !== undefined) {
      flushPara();
      if (list !== "ul") {
        flushList();
        out.push("<ul>");
        list = "ul";
      }
      out.push(`<li>${inlineMd(ul[1])}</li>`);
    } else if (ol && ol[1] !== undefined) {
      flushPara();
      if (list !== "ol") {
        flushList();
        out.push("<ol>");
        list = "ol";
      }
      out.push(`<li>${inlineMd(ol[1])}</li>`);
    } else if (/^\s*>\s?/.test(line)) {
      flushPara();
      flushList();
      out.push(`<blockquote>${inlineMd(line.replace(/^\s*>\s?/, ""))}</blockquote>`);
    } else if (line.trim() === "") {
      flushPara();
      flushList();
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  if (inFence) out.push(`<pre>${esc(fenceBuf.join("\n"))}</pre>`);
  flushPara();
  flushList();
  return out.join("");
}

export function downloadText(name: string, text: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadBase64(name: string, dataBase64: string, mime: string) {
  const bin = atob(dataBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result ?? "");
      const i = s.indexOf(",");
      resolve(i === -1 ? s : s.slice(i + 1));
    };
    r.onerror = () => reject(r.error ?? new Error("讀取檔案失敗"));
    r.readAsDataURL(file);
  });
}

export function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
