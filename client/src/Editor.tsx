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
import { useLanguage } from "./i18n";
import { MacIcons } from "./icons";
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
  notify: (text: string, undo?: () => void, redo?: () => void) => void;
}

export function Editor({ path, onClose, notify }: EditorProps) {
  const { lang, t } = useLanguage();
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
    onError: (e) => notify(t("failSave", { msg: errText(e) })),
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
        notify(
          t("savedFile", { name }),
          () => {
            void api
              .saveFile({ path, content: prev })
              .then(() => {
                setContent(prev);
                setOriginal(prev);
                invalidate();
              })
              .catch((e) => notify(t("failUndo", { msg: errText(e) })));
          },
          () => {
            void api
              .saveFile({ path, content: next })
              .then(() => {
                setContent(next);
                setOriginal(next);
                invalidate();
              })
              .catch((e) => notify(t("failRedo", { msg: errText(e) })));
          },
        );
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
    setFindCount(total ? t("findTotal", { count: total }) : t("notFound"));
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
          <div className="empty">{t("loading")}</div>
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
            <p>{displayPath(path, lang)}</p>
          </div>
          <div className="page-body">
            <div className="empty">
              {fileQuery.isError
                ? t("loadFailed", { msg: errText(fileQuery.error) })
                : t("tooLargeOrNotText")}
            </div>
          </div>
          <div className="page-foot">
            <button type="button" className="btn-ghost" onClick={onClose}>
              {t("close")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="overlay fullpage">
      <div className="page" role="dialog" aria-modal="true" aria-label={t("editor")}>
        <div className="editor-head">
          <div style={{ minWidth: 0 }}>
            <h3>
              <span>{name}</span>
              <span className={`dirty-dot${dirty ? " on" : ""}`} title={t("unsavedDot")} />
            </h3>
            <p>{displayPath(path)}</p>
          </div>
          <button
            type="button"
            className="editor-close"
            aria-label={t("editorClose")}
            onClick={tryClose}
          >
            {MacIcons.xmark}
          </button>
        </div>

        {discardOpen && (
          <div className="discard-bar show" role="alertdialog" aria-label={t("unsavedDialog")}>
            <span>{t("unsavedPrompt")}</span>
            <button
              type="button"
              className="save-close"
              onClick={() => {
                setDiscardOpen(false);
                doSave(true);
              }}
            >
              {t("save")}
            </button>
            <button type="button" className="danger" onClick={onClose}>
              {t("discard")}
            </button>
            <button type="button" onClick={() => setDiscardOpen(false)}>
              {t("cancel")}
            </button>
          </div>
        )}

        <div className="editor-toolbar">
          <button type="button" className="etbtn" onClick={tryClose}>
            {t("close")}
          </button>
          <button
            type="button"
            className="etbtn primary"
            disabled={!dirty || saveMutation.isPending}
            onClick={() => doSave(false)}
          >
            {t("save")}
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
              {preview ? t("edit") : t("preview")}
            </button>
          )}
          <button
            type="button"
            className="etbtn editor-menu-btn"
            aria-label={t("menu")}
            aria-haspopup="true"
            aria-expanded={menuOpen}
            title={t("menu")}
            ref={menuBtnRef}
            onClick={toggleMenu}
          >
            {MacIcons.menu}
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
            aria-label={t("editorOptions")}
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
              {t("find")}
            </button>
            <button
              type="button"
              className={`editor-menu-item${wrap ? " on" : ""}`}
              onClick={() => {
                setWrap((v) => !v);
                setMenuOpen(false);
              }}
            >
              {t("wrap")}<span className="menu-check" aria-hidden="true">{MacIcons.checkmark}</span>
            </button>
            <button
              type="button"
              className={`editor-menu-item${showLines ? " on" : ""}`}
              onClick={() => {
                setShowLines((v) => !v);
                setMenuOpen(false);
              }}
            >
              {t("lineNumbers")}<span className="menu-check" aria-hidden="true">{MacIcons.checkmark}</span>
            </button>
            <button type="button" className="editor-menu-item" onClick={runValidateNow}>
              {t("validate")}
            </button>
            <button
              type="button"
              className="editor-menu-item"
              onClick={() => {
                setMenuOpen(false);
                downloadText(name, content);
                notify(t("downloadedEdited", { name }));
              }}
            >
              {t("download")}
            </button>
          </div>
        )}

        {findOpen && !preview && (
          <div className="findbar show">
            <input
              type="text"
              placeholder={t("findPlaceholder")}
              aria-label={t("findText")}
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
              placeholder={t("replacePlaceholder")}
              aria-label={t("replaceWith")}
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
            />
            <button
              type="button"
              className="etbtn"
              onClick={() => findNeedle(taRef.current?.selectionEnd ?? 0)}
            >
              {t("next")}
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
              {t("replace")}
            </button>
            <button
              type="button"
              className="etbtn"
              onClick={() => {
                if (!findText) return;
                const n = content.split(findText).length - 1;
                if (!n) {
                  setFindCount(t("notFound"));
                  return;
                }
                setContent(content.split(findText).join(replaceText));
                setFindCount(t("replacedCount", { count: n }));
                notify(t("replacedCount", { count: n }));
              }}
            >
              {t("replaceAll")}
            </button>
            <span>{findCount}</span>
            <button
              type="button"
              className="etbtn"
              aria-label={t("closeFind")}
              onClick={() => setFindOpen(false)}
            >
              {MacIcons.xmark}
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
              aria-label={t("contentArea")}
              placeholder={t("contentPlaceholder")}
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
                  __html: renderMarkdown(content) || `<p style="color:var(--muted)">${t("emptyContent")}</p>`,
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
              <div className="validate-ok">{MacIcons.checkmarkBig}{t("validateOkFull")}</div>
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
                      {issue.severity === "error" ? t("sevError") : issue.severity === "warning" ? t("sevWarning") : t("sevInfo")}
                    </span>
                    <span className="imsg">{issue.message}</span>
                    <span className="iline">{t("lineLabel", { line: issue.line })}</span>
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
          <span>{t("linesUnit", { count: lineCount })}</span>
          <span>{t("charsUnit", { count: charCount })}</span>
          <span>{t("wordsUnit", { count: wordCount })}</span>
          <span>{fmtSize(byteSize)}</span>
          <button
            type="button"
            className={`lint-chip${errorCount ? " has-errors" : warningCount ? " has-warnings" : ""}`}
            onClick={() => setIssuesOpen((v) => !v)}
            aria-label={t("validateResult")}
          >
            {!lintChecked
              ? t("checking")
              : issues.length === 0
                ? <>{MacIcons.checkmark}{t("validateOk")}</>
                : <>{MacIcons.warning}{t("validateIssues", { count: issues.length })}</>}
          </button>
          <span className={`save-state${dirty ? " dirty" : ""}`}>
            {dirty ? <>{MacIcons.dot}{t("unsavedState")}</> : <>{MacIcons.checkmark}{t("savedState")}</>}
          </span>
        </div>
      </div>
    </div>
  );
}
