// Operation log page: every mutating file operation and every
// validation run the backend recorded, newest first. Stored server-side
// in the artifact's database (op_log table).

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { errText, fmtDateTime } from "./lib";

const OP_LABEL: Record<string, { label: string; icon: string }> = {
  create: { label: "建立", icon: "＋" },
  save: { label: "儲存", icon: "💾" },
  rename: { label: "重新命名", icon: "✎" },
  move: { label: "移動", icon: "➡️" },
  copy: { label: "複製", icon: "⧉" },
  delete: { label: "刪除", icon: "🗑️" },
  restore: { label: "還原", icon: "↩️" },
  upload: { label: "上傳", icon: "⬆" },
  validate: { label: "驗證", icon: "✓" },
};

export function LogPanel({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState("");

  const logQuery = useQuery({
    queryKey: ["log"],
    queryFn: () => api.listLog({ limit: 200 }),
  });

  const clearMutation = useMutation({
    mutationFn: () => api.clearLog({}),
    onSuccess: () => {
      setConfirmClear(false);
      void queryClient.invalidateQueries({ queryKey: ["log"] });
    },
    onError: (e) => setError(errText(e)),
  });

  const rows = logQuery.data?.rows ?? [];

  return (
    <div className="overlay fullpage">
      <div className="page">
        <div className="page-head">
          <h3>操作記錄</h3>
          <p>後端記錄的檔案操作與驗證結果</p>
        </div>
        <div className="page-body">
          {logQuery.isPending && <div className="empty">載入中…</div>}
          {logQuery.isError && (
            <div className="empty">讀取失敗：{errText(logQuery.error)}</div>
          )}
          {logQuery.data && rows.length === 0 && (
            <div className="empty">尚無記錄</div>
          )}
          <div className="log-list">
            {rows.map((row) => {
              const meta = OP_LABEL[row.op] ?? { label: row.op, icon: "•" };
              return (
                <div key={row.id} className={`log-row${row.ok ? "" : " failed"}`}>
                  <span className="log-ic">{meta.icon}</span>
                  <div className="log-main">
                    <div className="log-top">
                      <span className="log-op">
                        {meta.label}
                        {row.ok ? "" : "（失敗）"}
                      </span>
                      <span className="log-time">{fmtDateTime(row.created_at)}</span>
                    </div>
                    <div className="log-path">{row.path}</div>
                    {row.detail && <div className="log-detail">{row.detail}</div>}
                  </div>
                </div>
              );
            })}
          </div>
          {error && <p style={{ color: "var(--danger)", fontSize: 14 }}>{error}</p>}
        </div>
        <div className="page-foot">
          {rows.length > 0 &&
            (confirmClear ? (
              <>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={clearMutation.isPending}
                  onClick={() => clearMutation.mutate()}
                >
                  確定清除
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setConfirmClear(false)}
                >
                  取消
                </button>
              </>
            ) : (
              <button type="button" className="btn-ghost" onClick={() => setConfirmClear(true)}>
                清除記錄
              </button>
            ))}
          <button type="button" className="btn-ghost" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
