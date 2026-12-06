// Full-page text editor — ported from the original browser's editor:
// opens in preview mode for Markdown, one-row toolbar
// (關閉 · 儲存 · 編輯/預覽 · ☰ menu with 尋找/自動換行/行號/驗證/下載),
// unsaved-changes prompt on close, 16px textarea. Saving writes the
// real file on disk through the saveFile action and runs the linter;
// issues show in a panel and in the status bar.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import {
baseName,
displayPath,
downloadText,
errText,
fmtSize,
isMarkdownName,
renderMarkdown,
type LintIssue,
} from "./lib";

const FIELDS = actionFields<typeof Actions>();

interface EditorProps {
  path: string;
  onClose: () => void;
  notify: (text: string, undo?: () => void) => void;
}

export function Editor({ path, onClose, notify }: EditorProps) {
  const name = baseName(path);
  const isMd = isMarkdownName(name);
  const queryClient = useQueryClient();

  const fileQuery = useQuery({
    queryKey: ["file", path],
    queryFn: () => api.readFile({ path }),
  });

  const [loaded, setLoaded] = useState(false);
  const [content, setContent] = useState("");
  const [original, setOriginal] = useState("");
  const [preview, setPreview] = useState(false);
  const [wrap, setWrap] = useState(true);
  const [showLines, setShowLines] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [findCount, setFindCount] = useState("");
  const [discardOpen, setDiscardOpen] = useState(false);
  const [issues, setIssues] = useState<LintIssue[]>([]);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [lintChecked, setLintChecked] = useState(false);
  const [cursor, setCursor] = useState({ ln: 1, col: 1 });

  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  const dirty = loaded && content !== original;

  useEffect(() => {
    const data = fileQuery.data;
    if (!data || loaded) return;
    if (data.kind === "text") {
      const text = data.content ?? "";
      setContent(text);
      setOriginal(text);
      setLoaded(true);
      if (isMd) setPreview(true);
    } else {
      setLoaded(true);
    }
  }, [fileQuery.data, loaded, isMd]);

  const lintMutation = useMutation({
    mutationFn: (text: string) => api.validateContent({ name, content: text }),
    onSuccess: (res) => {
      setIssues(res.issues);
      setLintChecked(true);
    },
  });
  const lintRef = useRef(lintMutation.mutate);
  lintRef.current = lintMutation.mutate;

  // Debounced live lint while typing.
  useEffect(() => {
    if (!loaded || fileQuery.data?.kind !== "text") return;
    const t = setTimeout(() => lintRef.current(content), 700);
    return () => clearTimeout(t);
  }, [content, loaded, fileQuery.data?.kind]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["dir"] });
    void queryClient.invalidateQueries({ queryKey: ["file", path] });
  };

  const saveMutation = useMutation({
    mutationFn: (text: string) => api.saveFile({ path, content: text }),
    onError: (e) => notify(`儲存失敗：${errText(e)}`),
  });

  const doSave = (closeAfter: boolean) => {
    if (!dirty) {
      if (closeAfter) onClose();
      return;
    }
    const prev = original;
    const next = content;
    saveMutation.mutate(next, {
      onSuccess: (res) => {
        setOriginal(next);
        setIssues(res.issues);
        setLintChecked(true);
        invalidate();
        notify(`已儲存 ${name}`, () => {
          void api
            .saveFile({ path, content: prev })
            .then(() => {
              setContent(prev);
              setOriginal(prev);
              invalidate();
            })
            .catch((e) => notify(`復原失敗：${errText(e)}`));
        });
        if (closeAfter) onClose();
      },
    });
  };

  const tryClose = () => {
    if (dirty) {
      setDiscardOpen(true);
    } else {
      onClose();
    }
  };

  const lineCount = useMemo(
    () => (content === "" ? 1 : content.split("\n").length),
    [content],
  );
  const charCount = content.length;
  const wordCount = useMemo(() => {
    const t = content.trim();
    return t === "" ? 0 : t.split(/\s+/).length;
  }, [content]);
  const byteSize = useMemo(() => new Blob([content]).size, [content]);

  const updateCursor = () => {
    const ta = taRef.current;
    if (!ta) return;
    const pos = ta.selectionStart || 0;
    const before = ta.value.slice(0, pos);
    const ln = before.split("\n").length;
    const col = pos - before.lastIndexOf("\n");
    setCursor({ ln, col });
  };

  const jumpToLine = (line: number) => {
    setPreview(false);
    setIssuesOpen(false);
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (!ta) return;
      const lines = ta.value.split("\n");
      let idx = 0;
      for (let i = 0; i < Math.min(line - 1, lines.length - 1); i++) {
        idx += (lines[i] ?? "").length + 1;
      }
      ta.focus();
      ta.selectionStart = idx;
      ta.selectionEnd = idx;
      ta.scrollTop = Math.max(0, (line - 1) * 26.4 - 60);
      updateCursor();
    });
  };

  const findNeedle = (fromPos: number) => {
    const ta = taRef.current;
    if (!ta || !findText) {
      setFindCount("");
      return;
    }
    const v = ta.value;
    const total = v.split(findText).length - 1;
    let idx = v.indexOf(findText, fromPos);
    if (idx < 0) idx = v.indexOf(findText, 0);
    setFindCount(total ? `共 ${total} 處` : "找不到");
    if (idx > -1) {
      ta.focus();
      ta.selectionStart = idx;
      ta.selectionEnd = idx + findText.length;
      updateCursor();
    }
  };

  const onTextareaKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const ta = taRef.current;
    if (!ta) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      doSave(false);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      setFindOpen(true);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const s = ta.selectionStart;
      const en = ta.selectionEnd;
      const v = ta.value;
      if (e.shiftKey) {
        const ls = v.lastIndexOf("\n", s - 1) + 1;
        const head = v.slice(ls);
        if (head.startsWith("\t") || head.startsWith("  ")) {
          const rm = head.startsWith("\t") ? 1 : 2;
          const nv = v.slice(0, ls) + v.slice(ls + rm);
          setContent(nv);
          requestAnimationFrame(() => {
            ta.selectionStart = Math.max(ls, s - rm);
            ta.selectionEnd = Math.max(ls, en - rm);
          });
        }
      } else if (s !== en && v.slice(s, en).includes("\n")) {
        const block = v.slice(s, en).replace(/^/gm, "  ");
        setContent(v.slice(0, s) + block + v.slice(en));
        requestAnimationFrame(() => {
          ta.selectionStart = s;
          ta.selectionEnd = s + block.length;
        });
      } else {
        setContent(v.slice(0, s) + "  " + v.slice(en));
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = s + 2;
        });
      }
    }
  };

  const toggleMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const r = menuBtnRef.current?.getBoundingClientRect();
    if (r) {
      setMenuPos({
        top: r.bottom + 6,
        left: Math.max(6, Math.min(r.left, window.innerWidth - 196)),
      });
    }
    setMenuOpen(true);
  };

  const runValidateNow = () => {
    setMenuOpen(false);
    lintRef.current(content);
    setIssuesOpen(true);
  };

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;

  if (fileQuery.isPending) {
    return (
      <div className="overlay fullpage">
        <div className="page">
          <div className="empty">載入中…</div>
        </div>
      </div>
    );
  }

  if (fileQuery.isError || (loaded && fileQuery.data?.kind !== "text")) {
    return (
      <div className="overlay fullpage">
        <div className="page">
          <div className="page-head">
            <h3>{name}</h3>
            <p>{displayPath(path)}</p>
          </div>
          <div className="page-body">
            <div className="empty">
              {fileQuery.isError
                ? `讀取失敗：${errText(fileQuery.error)}`
                : "這個檔案太大或不是文字檔，不能編輯。"}
            </div>
          </div>
          <div className="page-foot">
            <button type="button" className="btn-ghost" onClick={onClose}>
              關閉
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="overlay fullpage">
      <div className="page" role="dialog" aria-modal="true" aria-label="文字編輯器">
        <div className="editor-head">
          <div style={{ minWidth: 0 }}>
            <h3>
              <span>{name}</span>
              <span className={`dirty-dot${dirty ? " on" : ""}`} title="尚未儲存" />
            </h3>
            <p>{displayPath(path)}</p>
          </div>
          <button
            type="button"
            className="editor-close"
            aria-label="關閉編輯器"
            onClick={tryClose}
          >
            ✕
          </button>
        </div>

        {discardOpen && (
          <div className="discard-bar show" role="alertdialog" aria-label="尚未儲存的修改">
            <span>有尚未儲存的修改，要儲存嗎？</span>
            <button
              type="button"
              className="save-close"
              onClick={() => {
                setDiscardOpen(false);
                doSave(true);
              }}
            >
              儲存
            </button>
            <button type="button" className="danger" onClick={onClose}>
              不儲存
            </button>
            <button type="button" onClick={() => setDiscardOpen(false)}>
              取消
            </button>
          </div>
        )}

        <div className="editor-toolbar">
          <button type="button" className="etbtn" onClick={tryClose}>
            關閉
          </button>
          <button
            type="button"
            className="etbtn primary"
            disabled={!dirty || saveMutation.isPending}
            onClick={() => doSave(false)}
          >
            儲存
          </button>
          {isMd && (
            <button
              type="button"
              className={`etbtn${preview ? " on" : ""}`}
              onClick={() => {
                if (preview) {
                  setPreview(false);
                  requestAnimationFrame(() => taRef.current?.focus());
                } else {
                  setFindOpen(false);
                  setPreview(true);
                }
              }}
            >
              {preview ? "編輯" : "預覽"}
            </button>
          )}
          <button
            type="button"
            className="etbtn editor-menu-btn"
            aria-label="選單"
            aria-haspopup="true"
            aria-expanded={menuOpen}
            title="選單"
            ref={menuBtnRef}
            onClick={toggleMenu}
          >
            ☰
          </button>
        </div>

        {menuOpen && (
          <div
            style={{ position: "fixed", inset: 0, zIndex: 139 }}
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
        )}
        {menuOpen && (
          <div
            className="editor-menu show"
            style={{ top: menuPos.top, left: menuPos.left }}
            role="menu"
            aria-label="編輯選項"
          >
            <button
              type="button"
              className="editor-menu-item"
              disabled={preview}
              onClick={() => {
                setMenuOpen(false);
                setFindOpen((v) => !v);
              }}
            >
              尋找
            </button>
            <button
              type="button"
              className={`editor-menu-item${wrap ? " on" : ""}`}
              onClick={() => {
                setWrap((v) => !v);
                setMenuOpen(false);
              }}
            >
              自動換行<span className="menu-check" aria-hidden="true">✓</span>
            </button>
            <button
              type="button"
              className={`editor-menu-item${showLines ? " on" : ""}`}
              onClick={() => {
                setShowLines((v) => !v);
                setMenuOpen(false);
              }}
            >
              行號<span className="menu-check" aria-hidden="true">✓</span>
            </button>
            <button type="button" className="editor-menu-item" onClick={runValidateNow}>
              驗證
            </button>
            <button
              type="button"
              className="editor-menu-item"
              onClick={() => {
                setMenuOpen(false);
                downloadText(name, content);
                notify(`已下載 ${name}（目前編輯內容）`);
              }}
            >
              下載
            </button>
          </div>
        )}

        {findOpen && !preview && (
          <div className="findbar show">
            <input
              type="text"
              placeholder="尋找文字…"
              aria-label="尋找文字"
              value={findText}
              autoFocus
              onChange={(e) => {
                setFindText(e.target.value);
                setFindCount("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  findNeedle(0);
                }
              }}
            />
            <input
              type="text"
              placeholder="取代為…"
              aria-label="取代為"
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
            />
            <button
              type="button"
              className="etbtn"
              onClick={() => findNeedle(taRef.current?.selectionEnd ?? 0)}
            >
              下一個
            </button>
            <button
              type="button"
              className="etbtn"
              onClick={() => {
                const ta = taRef.current;
                if (!ta || !findText) return;
                let s = ta.selectionStart;
                let en = ta.selectionEnd;
                if (ta.value.slice(s, en) !== findText) {
                  findNeedle(s);
                  s = ta.selectionStart;
                  en = ta.selectionEnd;
                  if (ta.value.slice(s, en) !== findText) return;
                }
                const nv = ta.value.slice(0, s) + replaceText + ta.value.slice(en);
                setContent(nv);
                requestAnimationFrame(() => {
                  ta.selectionStart = ta.selectionEnd = s + replaceText.length;
                  findNeedle(s + replaceText.length);
                });
              }}
            >
              取代
            </button>
            <button
              type="button"
              className="etbtn"
              onClick={() => {
                if (!findText) return;
                const n = content.split(findText).length - 1;
                if (!n) {
                  setFindCount("找不到");
                  return;
                }
                setContent(content.split(findText).join(replaceText));
                setFindCount(`已取代 ${n} 處`);
                notify(`已取代 ${n} 處`);
              }}
            >
              全部取代
            </button>
            <span>{findCount}</span>
            <button
              type="button"
              className="etbtn"
              aria-label="關閉尋找"
              onClick={() => setFindOpen(false)}
            >
              ✕
            </button>
          </div>
        )}

        <div className={`editor-main${preview ? " preview-only" : ""}`}>
          <div className="editor-code">
            <div className={`gutter${showLines ? "" : " hide"}`} ref={gutterRef} aria-hidden="true">
              {showLines &&
                Array.from({ length: lineCount }, (_, i) => (
                  <div key={i} className={i === cursor.ln - 1 ? "cur" : ""}>
                    {i + 1}
                  </div>
                ))}
            </div>
            <textarea
              {...FIELDS.saveFile.content}
              id="editorTextarea"
              className={wrap ? "wrap" : ""}
              wrap="soft"
              spellCheck={false}
              aria-label="檔案內容編輯區"
              placeholder="在這裡輸入內容…"
              ref={taRef}
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                updateCursor();
              }}
              onScroll={() => {
                if (gutterRef.current && taRef.current) {
                  gutterRef.current.scrollTop = taRef.current.scrollTop;
                }
              }}
              onClick={updateCursor}
              onKeyUp={updateCursor}
              onKeyDown={onTextareaKeyDown}
            />
          </div>
          <div className="editor-preview">
            {isMd ? (
              <div
                className="mdview"
                dangerouslySetInnerHTML={{
                  __html: renderMarkdown(content) || "<p style=\"color:var(--muted)\">（空白）</p>",
                }}
              />
            ) : (
              <pre>{content}</pre>
            )}
          </div>
        </div>

        {issuesOpen && (
          <div className="issues-panel">
            {issues.length === 0 ? (
              <div className="validate-ok">✓ 驗證通過，沒有問題</div>
            ) : (
              <div className="issues">
                {issues.map((issue, i) => (
                  <button
                    key={i}
                    type="button"
                    className="issue"
                    onClick={() => jumpToLine(issue.line)}
                  >
                    <span className={`sev ${issue.severity}`}>
                      {issue.severity === "error" ? "錯誤" : issue.severity === "warning" ? "警告" : "提示"}
                    </span>
                    <span className="imsg">{issue.message}</span>
                    <span className="iline">第 {issue.line} 行</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="editor-status">
          <span>
            Ln {cursor.ln}, Col {cursor.col}
          </span>
          <span>{lineCount} 行</span>
          <span>{charCount} 字元</span>
          <span>{wordCount} 詞</span>
          <span>{fmtSize(byteSize)}</span>
          <button
            type="button"
            className={`lint-chip${errorCount ? " has-errors" : warningCount ? " has-warnings" : ""}`}
            onClick={() => setIssuesOpen((v) => !v)}
            aria-label="驗證結果"
          >
            {!lintChecked
              ? "檢查中…"
              : issues.length === 0
                ? "✓ 驗證通過"
                : `⚠ ${issues.length} 個問題`}
          </button>
          <span className={`save-state${dirty ? " dirty" : ""}`}>
            {dirty ? "● 尚未儲存" : "✓ 已儲存"}
          </span>
        </div>
      </div>
    </div>
  );
}
