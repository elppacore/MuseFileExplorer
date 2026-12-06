// Lightweight linter / validator for text files, run server-side.
// Pure string analysis — no code execution. Produces line-addressed
// issues with severity so the editor can show them inline.

export interface LintIssue {
  line: number;
  severity: "error" | "warning" | "info";
  rule: string;
  message: string;
}

const MAX_PER_RULE = 10;
const MAX_TOTAL = 100;

function extOf(name: string): string {
  const m = name.match(/\.([a-z0-9]+)$/i);
  return m && m[1] ? m[1].toLowerCase() : "";
}

class Collector {
  issues: LintIssue[] = [];
  private counts = new Map<string, number>();
  add(line: number, severity: LintIssue["severity"], rule: string, message: string) {
    const n = (this.counts.get(rule) ?? 0) + 1;
    this.counts.set(rule, n);
    if (n > MAX_PER_RULE || this.issues.length >= MAX_TOTAL) return;
    this.issues.push({ line, severity, rule, message });
  }
  sorted(): LintIssue[] {
    return this.issues.sort((a, b) => a.line - b.line);
  }
}

function commonChecks(c: Collector, lines: string[], content: string) {
  lines.forEach((line, i) => {
    if (/[ \t]+$/.test(line)) {
      c.add(i + 1, "warning", "trailing-whitespace", "行尾有多餘空白");
    }
  });
  if (content.length > 0 && !content.endsWith("\n")) {
    c.add(lines.length, "info", "final-newline", "檔案結尾沒有換行");
  }
}

function jsonCheck(c: Collector, content: string) {
  try {
    JSON.parse(content);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    let line = 1;
    const posMatch = msg.match(/position (\d+)/i);
    if (posMatch && posMatch[1]) {
      const pos = Number(posMatch[1]);
      line = content.slice(0, pos).split("\n").length;
    }
    const lineMatch = msg.match(/line (\d+)/i);
    if (lineMatch && lineMatch[1]) line = Number(lineMatch[1]);
    c.add(line, "error", "json-syntax", `JSON 格式錯誤：${msg}`);
  }
}

function markdownChecks(c: Collector, lines: string[]) {
  let inFence = false;
  let fenceStart = 0;
  let h1Count = 0;
  lines.forEach((line, i) => {
    const ln = i + 1;
    if (/^\s*```/.test(line)) {
      if (!inFence) fenceStart = ln;
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const h = line.match(/^(#{1,6})([^ #\s].*)?$/);
    if (h && h[2] !== undefined && h[2] !== "") {
      c.add(ln, "warning", "md-heading-space", "標題的 # 後面要加一個空格");
    }
    if (/^#\s/.test(line)) {
      h1Count++;
      if (h1Count > 1) c.add(ln, "warning", "md-single-h1", "文件裡有超過一個一級標題");
    }
    if (/\[[^\]]*\]\(\s*\)/.test(line)) {
      c.add(ln, "warning", "md-empty-link", "連結的網址是空的");
    }
    if (/^#{7,}\s/.test(line)) {
      c.add(ln, "warning", "md-heading-level", "標題層級超過六級");
    }
  });
  if (inFence) {
    c.add(fenceStart, "error", "md-code-fence", "程式碼區塊 ``` 沒有關閉");
  }
}

/** Bracket balance scan that skips strings and comments. */
function delimiterCheck(
  c: Collector,
  lines: string[],
  mode: "c" | "hash",
) {
  const stack: { ch: string; line: number }[] = [];
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  let inBlock = false;
  let inStr: string | null = null;
  let reported = false;
  for (let i = 0; i < lines.length && !reported; i++) {
    const line = lines[i] ?? "";
    const ln = i + 1;
    let j = 0;
    while (j < line.length) {
      const ch = line[j] ?? "";
      const next = line[j + 1] ?? "";
      if (inBlock) {
        if (ch === "*" && next === "/") {
          inBlock = false;
          j += 2;
        } else j++;
        continue;
      }
      if (inStr) {
        if (ch === "\\") {
          j += 2;
          continue;
        }
        if (ch === inStr) inStr = null;
        j++;
        continue;
      }
      if (mode === "c" && ch === "/" && next === "/") break;
      if (mode === "hash" && ch === "#") break;
      if (mode === "c" && ch === "/" && next === "*") {
        inBlock = true;
        j += 2;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        inStr = ch;
        j++;
        continue;
      }
      if (ch === "(" || ch === "[" || ch === "{") {
        stack.push({ ch, line: ln });
      } else if (ch === ")" || ch === "]" || ch === "}") {
        const top = stack[stack.length - 1];
        if (!top || top.ch !== pairs[ch]) {
          c.add(ln, "error", "delimiter-balance", `多出或不對應的「${ch}」`);
          reported = true;
          break;
        }
        stack.pop();
      }
      j++;
    }
    // Single/double-quoted strings do not span lines in these languages;
    // backtick templates may, so only reset the quote kinds.
    if (inStr === '"' || inStr === "'") inStr = null;
  }
  if (!reported && stack.length > 0) {
    const top = stack[stack.length - 1];
    if (top) {
      c.add(top.line, "error", "delimiter-balance", `「${top.ch}」沒有關閉`);
    }
  }
  if (inBlock) {
    c.add(lines.length, "error", "comment-block", "區塊註解 /* 沒有關閉");
  }
}

function csvCheck(c: Collector, lines: string[]) {
  const counts = lines
    .map((line) => {
      let n = 1;
      let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') inQ = !inQ;
        else if (ch === "," && !inQ) n++;
      }
      return n;
    })
    .filter((_, i) => (lines[i] ?? "").trim().length > 0);
  if (counts.length < 2) return;
  const expected = counts[0] ?? 0;
  let lineNo = 0;
  lines.forEach((line, i) => {
    if (line.trim().length === 0) return;
    lineNo++;
    const n = counts[lineNo - 1] ?? 0;
    if (n !== expected) {
      c.add(i + 1, "error", "csv-columns", `這一列有 ${n} 欄，和第一列的 ${expected} 欄不一致`);
    }
  });
}

const C_FAMILY = new Set(["js", "mjs", "cjs", "ts", "tsx", "jsx", "css", "scss", "java", "c", "h", "cpp", "rs", "go", "php"]);
const HASH_FAMILY = new Set(["py", "rb", "sh", "bash", "zsh", "yml", "yaml", "toml"]);

export function lintContent(name: string, content: string): LintIssue[] {
  const c = new Collector();
  const ext = extOf(name);
  const lines = content.split("\n");
  commonChecks(c, lines, content);
  if (ext === "json" || ext === "jsonc") {
    if (content.trim().length > 0) jsonCheck(c, content);
  } else if (ext === "md" || ext === "markdown") {
    markdownChecks(c, lines);
  } else if (ext === "csv") {
    csvCheck(c, lines);
  } else if (C_FAMILY.has(ext)) {
    delimiterCheck(c, lines, "c");
  } else if (HASH_FAMILY.has(ext)) {
    delimiterCheck(c, lines, "hash");
  }
  return c.sorted();
}
