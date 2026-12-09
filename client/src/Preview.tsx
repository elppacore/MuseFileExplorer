// Full-page preview — ported from the original browser: Markdown gets
// 排版閱讀 / 原始文字 toggle, images render inline, folders list their
// children, everything shows an info block. Adds 驗證 (server-side
// lint of the saved file, logged) for text files.

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { useLanguage } from "./i18n";
import { MacIcons, FileIcon } from "./icons";
import {
displayPath,
downloadBase64,
downloadText,
errText,
fmtDateTime,
fmtSize,
iconKindFor,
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
  const { lang, t } = useLanguage();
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
        setValidateNote(t("notTextValidate"));
        setIssues(null);
        return;
      }
      setValidateNote("");
      setIssues(res.issues);
    },
    onError: (e) => notify(t("failValidate", { msg: errText(e) })),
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
          <p>{displayPath(path, lang)}</p>
        </div>
        <div className="page-body pvbody">
          {isFolder && (
            <>
              <div className="pvinfo">
                <div>
                  <span>{t("kindLabel")}</span>
                  <span>{t("folderKind")}</span>
                </div>
                <div>
                  <span>{t("itemsLabel")}</span>
                  <span>{t("previewItems", { count: entry.childCount })}</span>
                </div>
                <div>
                  <span>{t("modifiedLabel")}</span>
                  <span>{fmtDateTime(entry.mtime, lang)}</span>
                </div>
              </div>
              {dirQuery.data && dirQuery.data.entries.length > 0 && (
                <div className="pvkids">
                  {dirQuery.data.entries.map((ch) => (
                    <div key={ch.name}>
                      <span className="pvkid-ic"><FileIcon kind={iconKindFor(ch.name, ch.type)} size={19} /></span>
                      <span>{ch.name}</span>
                    </div>
                  ))}
                </div>
              )}
              {dirQuery.isPending && <div className="empty">{t("loading")}</div>}
            </>
          )}

          {!isFolder && fileQuery.isPending && <div className="empty">{t("loading")}</div>}
          {!isFolder && fileQuery.isError && (
            <div className="empty">{t("loadFailed", { msg: errText(fileQuery.error) })}</div>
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
                  {t("formattedRead")}
                </button>
                <button
                  type="button"
                  className={mdMode === "raw" ? "on" : ""}
                  onClick={() => setMdMode("raw")}
                >
                  {t("rawText")}
                </button>
                <button
                  type="button"
                  className="edit-action"
                  onClick={() => onEdit(path)}
                >
                  {MacIcons.pencil} {t("edit")}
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
                    {MacIcons.pencil} {t("editFile")}
                  </button>
                </div>
              )}
              <pre>{data.content}</pre>
              <InfoBlock entry={entry} path={path} />
            </>
          )}

          {!isFolder && data?.kind === "binary" && (
            <>
              <div style={{ textAlign: "center", padding: "14px 0 4px", display: "flex", justifyContent: "center" }}>
                <FileIcon kind={iconKindFor(name, "file")} size={64} />
              </div>
              <p style={{ textAlign: "center", color: "var(--muted)", fontSize: 13.5 }}>
                {t("cannotPreview")}
              </p>
              <InfoBlock entry={entry} path={path} />
            </>
          )}

          {validateNote && (
            <p style={{ color: "var(--danger)", fontSize: 14, marginTop: 14 }}>{validateNote}</p>
          )}
          {issues != null && (
            <div style={{ marginTop: 16 }}>
              <h4 style={{ margin: "0 0 4px", fontSize: 15 }}>{t("validateResult")}</h4>
              {issues.length === 0 ? (
                <div className="validate-ok">{MacIcons.checkmarkBig}{t("validateOkFull")}</div>
              ) : (
                <div className="issues">
                  {issues.map((issue, i) => (
                    <div key={i} className="issue">
                      <span className={`sev ${issue.severity}`}>
                        {issue.severity === "error" ? t("sevError") : issue.severity === "warning" ? t("sevWarning") : t("sevInfo")}
                      </span>
                      <span className="imsg">{issue.message}</span>
                      <span className="iline">{t("lineLabel", { line: issue.line })}</span>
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
              {t("open")}
            </button>
          )}
          {canEdit && (
            <button type="button" className="btn-ghost btn-edit" onClick={() => onEdit(path)}>
              {MacIcons.pencil} {t("edit")}
            </button>
          )}
          {canValidate && (
            <button
              type="button"
              className="btn-ghost"
              disabled={validateMutation.isPending}
              onClick={() => validateMutation.mutate()}
            >
              {t("validate")}
            </button>
          )}
          {canDownload && (
            <button type="button" className="btn-ghost" onClick={doDownload}>
              {t("download")}
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      </div>
    </div>
  );
}

function InfoBlock({ entry, path }: { entry: Entry; path: string }) {
  const { lang, t } = useLanguage();
  return (
    <div className="pvinfo">
      <div>
        <span>{t("kindLabel")}</span>
        <span>{kindOf(entry, lang)}</span>
      </div>
      <div>
        <span>{t("sizeLabel")}</span>
        <span>{fmtSize(entry.size)}</span>
      </div>
      <div>
        <span>{t("modifiedLabel")}</span>
        <span>{fmtDateTime(entry.mtime, lang)}</span>
      </div>
      <div>
        <span>{t("locationLabel")}</span>
        <span>{displayPath(path.split("/").slice(0, -1).join("/"), lang)}</span>
      </div>
    </div>
  );
}
