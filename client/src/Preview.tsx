// Full-page preview — ported from the original browser: Markdown gets
// 排版閱讀 / 原始文字 toggle, images render inline, folders list their
// children, everything shows an info block. Adds 驗證 (server-side
// lint of the saved file, logged) for text files.

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import {
displayPath,
downloadBase64,
downloadText,
errText,
fmtDateTime,
fmtSize,
iconFor,
isEditableName,
isMarkdownName,
kindOf,
renderMarkdown,
type Entry,
type LintIssue,
} from "./lib";

interface PreviewProps {
  path: string;
  entry: Entry;
  onClose: () => void;
  onOpenFolder: (path: string) => void;
  onEdit: (path: string) => void;
  notify: (text: string) => void;
}

export function Preview({ path, entry, onClose, onOpenFolder, onEdit, notify }: PreviewProps) {
  const name = entry.name;
  const isFolder = entry.type === "folder";
  const isMd = !isFolder && isMarkdownName(name);
  const [mdMode, setMdMode] = useState<"read" | "raw">("read");
  const [issues, setIssues] = useState<LintIssue[] | null>(null);
  const [validateNote, setValidateNote] = useState("");

  const fileQuery = useQuery({
    queryKey: ["file", path],
    queryFn: () => api.readFile({ path }),
    enabled: !isFolder,
  });
  const dirQuery = useQuery({
    queryKey: ["dir", path],
    queryFn: () => api.listDir({ path }),
    enabled: isFolder,
  });

  const validateMutation = useMutation({
    mutationFn: () => api.validateFile({ path }),
    onSuccess: (res) => {
      if (!res.isText) {
        setValidateNote("這個檔案不是文字檔，無法驗證。");
        setIssues(null);
        return;
      }
      setValidateNote("");
      setIssues(res.issues);
    },
    onError: (e) => notify(`驗證失敗：${errText(e)}`),
  });

  const data = fileQuery.data;
  const canEdit =
    !isFolder && (isEditableName(name) || (data?.kind === "text"));
  const canDownload = !isFolder && data != null && data.kind !== "binary";
  const canValidate = !isFolder;

  const doDownload = () => {
    if (!data) return;
    if (data.kind === "text" && data.content != null) {
      downloadText(name, data.content);
    } else if (data.kind === "image" && data.dataBase64) {
      downloadBase64(name, data.dataBase64, data.mime);
    }
  };

  return (
    <div className="overlay fullpage">
      <div className="page">
        <div className="page-head">
          <h3>{name}</h3>
          <p>{displayPath(path)}</p>
        </div>
        <div className="page-body pvbody">
          {isFolder && (
            <>
              <div className="pvinfo">
                <div>
                  <span>種類</span>
                  <span>資料夾</span>
                </div>
                <div>
                  <span>項目</span>
                  <span>{entry.childCount} 個</span>
                </div>
                <div>
                  <span>修改時間</span>
                  <span>{fmtDateTime(entry.mtime)}</span>
                </div>
              </div>
              {dirQuery.data && dirQuery.data.entries.length > 0 && (
                <div className="pvkids">
                  {dirQuery.data.entries.map((ch) => (
                    <div key={ch.name}>
                      <span>{iconFor(ch.name, ch.type)}</span>
                      <span>{ch.name}</span>
                    </div>
                  ))}
                </div>
              )}
              {dirQuery.isPending && <div className="empty">載入中…</div>}
            </>
          )}

          {!isFolder && fileQuery.isPending && <div className="empty">載入中…</div>}
          {!isFolder && fileQuery.isError && (
            <div className="empty">讀取失敗：{errText(fileQuery.error)}</div>
          )}

          {!isFolder && data?.kind === "image" && data.dataBase64 && (
            <>
              <img
                src={`data:${data.mime};base64,${data.dataBase64}`}
                alt={name}
              />
              <InfoBlock entry={entry} path={path} />
            </>
          )}

          {!isFolder && data?.kind === "text" && data.content != null && isMd && (
            <>
              <div className="mdtools">
                <button
                  type="button"
                  className={mdMode === "read" ? "on" : ""}
                  onClick={() => setMdMode("read")}
                >
                  排版閱讀
                </button>
                <button
                  type="button"
                  className={mdMode === "raw" ? "on" : ""}
                  onClick={() => setMdMode("raw")}
                >
                  原始文字
                </button>
                <button
                  type="button"
                  className="edit-action"
                  onClick={() => onEdit(path)}
                >
                  ✎ 編輯
                </button>
              </div>
              {mdMode === "read" ? (
                <div
                  className="mdview"
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(data.content) }}
                />
              ) : (
                <pre>{data.content}</pre>
              )}
              <InfoBlock entry={entry} path={path} />
            </>
          )}

          {!isFolder && data?.kind === "text" && data.content != null && !isMd && (
            <>
              {canEdit && (
                <div className="mdtools">
                  <button
                    type="button"
                    className="edit-action"
                    style={{ marginLeft: 0 }}
                    onClick={() => onEdit(path)}
                  >
                    ✎ 編輯這個檔案
                  </button>
                </div>
              )}
              <pre>{data.content}</pre>
              <InfoBlock entry={entry} path={path} />
            </>
          )}

          {!isFolder && data?.kind === "binary" && (
            <>
              <div style={{ textAlign: "center", fontSize: 56, padding: "14px 0 4px" }}>
                {iconFor(name, "file")}
              </div>
              <p style={{ textAlign: "center", color: "var(--muted)", fontSize: 13.5 }}>
                這個檔案不能在這裡預覽。
              </p>
              <InfoBlock entry={entry} path={path} />
            </>
          )}

          {validateNote && (
            <p style={{ color: "var(--danger)", fontSize: 14, marginTop: 14 }}>{validateNote}</p>
          )}
          {issues != null && (
            <div style={{ marginTop: 16 }}>
              <h4 style={{ margin: "0 0 4px", fontSize: 15 }}>驗證結果</h4>
              {issues.length === 0 ? (
                <div className="validate-ok">✓ 驗證通過，沒有問題</div>
              ) : (
                <div className="issues">
                  {issues.map((issue, i) => (
                    <div key={i} className="issue">
                      <span className={`sev ${issue.severity}`}>
                        {issue.severity === "error" ? "錯誤" : issue.severity === "warning" ? "警告" : "提示"}
                      </span>
                      <span className="imsg">{issue.message}</span>
                      <span className="iline">第 {issue.line} 行</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="page-foot">
          {isFolder && (
            <button type="button" className="btn-ghost" onClick={() => onOpenFolder(path)}>
              開啟
            </button>
          )}
          {canEdit && (
            <button type="button" className="btn-ghost btn-edit" onClick={() => onEdit(path)}>
              ✎ 編輯
            </button>
          )}
          {canValidate && (
            <button
              type="button"
              className="btn-ghost"
              disabled={validateMutation.isPending}
              onClick={() => validateMutation.mutate()}
            >
              驗證
            </button>
          )}
          {canDownload && (
            <button type="button" className="btn-ghost" onClick={doDownload}>
              下載
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}

function InfoBlock({ entry, path }: { entry: Entry; path: string }) {
  return (
    <div className="pvinfo">
      <div>
        <span>種類</span>
        <span>{kindOf(entry)}</span>
      </div>
      <div>
        <span>大小</span>
        <span>{fmtSize(entry.size)}</span>
      </div>
      <div>
        <span>修改時間</span>
        <span>{fmtDateTime(entry.mtime)}</span>
      </div>
      <div>
        <span>位置</span>
        <span>{displayPath(path.split("/").slice(0, -1).join("/"))}</span>
      </div>
    </div>
  );
}
