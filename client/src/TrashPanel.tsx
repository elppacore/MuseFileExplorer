// Trash page: items deleted in the browser sit in the on-disk trash
// folder (~/.filebrowser-trash). This view lists them with their
// original locations and deletion times, and offers restore (back to
// the original folder, via the existing restoreEntries action),
// permanent delete of a selection, and empty-trash.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
  baseName,
  displayPath,
  errText,
  fmtDateTime,
  fmtSize,
  iconKindFor,
  parentPath,
} from "./lib";
import { useLanguage } from "./i18n";
import { MacIcons, FileIcon } from "./icons";

type ConfirmState = { type: "purge"; names: string[] } | { type: "empty" } | null;

export function TrashPanel({ onClose }: { onClose: () => void }) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const trashQuery = useQuery({
    queryKey: ["trash"],
    queryFn: () => api.listTrash({}),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["trash"] });
    void queryClient.invalidateQueries({ queryKey: ["dir"] });
    void queryClient.invalidateQueries({ queryKey: ["log"] });
  };

  const restoreMutation = useMutation({
    mutationFn: (items: { trash: string; dir: string; name: string }[]) =>
      api.restoreEntries({ items }),
    onSuccess: (_res, items) => {
      setSelected((s) => s.filter((x) => !items.some((it) => it.trash === x)));
      setError("");
      setNotice(t("trashRestored", { count: items.length }));
      invalidateAll();
    },
    onError: (e) => {
      setNotice("");
      setError(t("failRestore", { msg: errText(e) }));
    },
  });

  const purgeMutation = useMutation({
    mutationFn: (trashNames: string[]) => api.purgeEntries({ trashNames }),
    onSuccess: (_res, names) => {
      setSelected((s) => s.filter((x) => !names.includes(x)));
      setConfirm(null);
      setError("");
      setNotice(t("trashPurged", { count: names.length }));
      invalidateAll();
    },
    onError: (e) => {
      setNotice("");
      setError(t("failPurge", { msg: errText(e) }));
    },
  });

  const emptyMutation = useMutation({
    mutationFn: () => api.emptyTrash({}),
    onSuccess: () => {
      setSelected([]);
      setConfirm(null);
      setError("");
      setNotice(t("trashEmptied"));
      invalidateAll();
    },
    onError: (e) => {
      setNotice("");
      setError(t("failEmptyTrash", { msg: errText(e) }));
    },
  });

  const items = trashQuery.data?.items ?? [];
  const busy =
    restoreMutation.isPending || purgeMutation.isPending || emptyMutation.isPending;

  const toggle = (trash: string) => {
    setSelected((s) => (s.includes(trash) ? s.filter((x) => x !== trash) : [...s, trash]));
  };
  const allSelected = items.length > 0 && items.every((it) => selected.includes(it.trash));
  const toggleAll = () => {
    setSelected(allSelected ? [] : items.map((it) => it.trash));
  };

  const restoreSelected = () => {
    const chosen = items.filter((it) => selected.includes(it.trash));
    if (chosen.length === 0) return;
    restoreMutation.mutate(
      chosen.map((it) => ({
        trash: it.trash,
        dir: parentPath(it.from),
        name: baseName(it.from),
      })),
    );
  };

  return (
    <div className="overlay fullpage">
      <div className="page">
        <div className="page-head">
          <h3>{MacIcons.trash} {t("trashTitle")}</h3>
          <p>{t("trashSubtitle")}</p>
        </div>
        <div className="page-body">
          {trashQuery.isPending && <div className="empty">{t("loading")}</div>}
          {trashQuery.isError && (
            <div className="empty">{t("loadFailed", { msg: errText(trashQuery.error) })}</div>
          )}
          {trashQuery.data && items.length === 0 && (
            <div className="empty">{t("trashEmptyState")}</div>
          )}
          {notice && <p className="trash-notice">{notice}</p>}
          {error && <p style={{ color: "var(--danger)", fontSize: 14 }}>{error}</p>}
          {items.length > 0 && (
            <>
              <div className="trash-bar">
                <label className="trash-all">
                  <button
                    type="button"
                    className="chk"
                    aria-label={t("selectAll")}
                    onClick={toggleAll}
                    style={
                      allSelected
                        ? { background: "var(--accent)", borderColor: "var(--accent)", color: "#fff" }
                        : undefined
                    }
                  >
                    {allSelected ? MacIcons.checkmark : ""}
                  </button>
                  {t("itemsCount", { count: items.length })}
                  {selected.length > 0 ? t("selectedSuffix", { count: selected.length }) : ""}
                </label>
                <button
                  type="button"
                  className="trash-empty-btn"
                  disabled={busy}
                  onClick={() => setConfirm({ type: "empty" })}
                >
                  {t("trashEmptyAll")}
                </button>
              </div>
              <div className="log-list">
                {items.map((it) => {
                  const sel = selected.includes(it.trash);
                  return (
                    <div key={it.trash} className={`trash-row${sel ? " selected" : ""}`}>
                      <button
                        type="button"
                        className="chk"
                        aria-label={t("selectItem", { name: it.name })}
                        onClick={() => toggle(it.trash)}
                        style={
                          sel
                            ? { background: "var(--accent)", borderColor: "var(--accent)", color: "#fff" }
                            : undefined
                        }
                      >
                        {sel ? MacIcons.checkmark : ""}
                      </button>
                      <span className="log-ic"><FileIcon kind={iconKindFor(it.name, it.type)} size={20} /></span>
                      <div className="log-main">
                        <div className="log-top">
                          <span className="log-op" style={{ wordBreak: "break-all" }}>
                            {it.name}
                          </span>
                          <span className="log-time">{fmtDateTime(it.deletedAt, lang)}</span>
                        </div>
                        <div className="log-path">
                          {t("trashFrom", { path: displayPath(it.from, lang) })}
                        </div>
                        <div className="log-detail">
                          {it.type === "folder"
                            ? t("folderItems", { count: it.childCount })
                            : fmtSize(it.size)}
                        </div>
                      </div>
                      <div className="trash-row-actions">
                        <button
                          type="button"
                          className="trash-mini"
                          disabled={busy}
                          onClick={() =>
                            restoreMutation.mutate([
                              {
                                trash: it.trash,
                                dir: parentPath(it.from),
                                name: baseName(it.from),
                              },
                            ])
                          }
                        >
                          {t("trashRestore")}
                        </button>
                        <button
                          type="button"
                          className="trash-mini danger"
                          disabled={busy}
                          onClick={() => setConfirm({ type: "purge", names: [it.trash] })}
                        >
                          {t("trashPurge")}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
        <div className="page-foot">
          <button
            type="button"
            className="btn-edit"
            disabled={busy || selected.length === 0}
            onClick={restoreSelected}
          >
            {t("trashRestore")}
            {selected.length > 0 ? ` (${selected.length})` : ""}
          </button>
          <button
            type="button"
            className="btn-danger"
            disabled={busy || selected.length === 0}
            onClick={() => setConfirm({ type: "purge", names: [...selected] })}
          >
            {t("trashPurge")}
            {selected.length > 0 ? ` (${selected.length})` : ""}
          </button>
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      </div>

      {/* ── permanent-delete / empty-trash confirm (small centered dialog) ── */}
      {confirm && (
        <div
          className="overlay dialog"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirm(null);
          }}
        >
          <div className="sheet">
            <h3>{confirm.type === "empty" ? t("trashEmptyAll") : t("trashPurge")}</h3>
            <p>
              {confirm.type === "empty"
                ? t("trashConfirmEmpty")
                : t("trashConfirmPurge", { count: confirm.names.length })}
            </p>
            <div className="sheet-actions">
              <button type="button" className="btn-ghost" onClick={() => setConfirm(null)}>
                {t("cancel")}
              </button>
              <button
                type="button"
                className="btn-danger"
                disabled={busy}
                onClick={() => {
                  if (confirm.type === "empty") emptyMutation.mutate();
                  else purgeMutation.mutate(confirm.names);
                }}
              >
                {confirm.type === "empty"
                  ? t("trashConfirmEmptyBtn")
                  : t("trashConfirmPurgeBtn")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
