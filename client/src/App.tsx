// 檔案瀏覽器（後端版）— the original browser's UI (FileBrowser-style
// drawer, app bar, list/grid, context menu, full-page preview/editor)
// wired to real server actions: every operation hits the real files
// on disk, is validated server-side, and is recorded in the log.

import {
useCallback,
useEffect,
useMemo,
useRef,
useState,
type DragEvent as ReactDragEvent,
type FormEvent as ReactFormEvent,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { Editor } from "./Editor";
import { Preview } from "./Preview";
import { LogPanel } from "./LogPanel";
import {
baseName,
displayPath,
errText,
fileToBase64,
fmtSize,
iconFor,
isEditableName,
joinPath,
kindOf,
parentPath,
type Entry,
type LintIssue,
} from "./lib";

type FormState =
  | { mode: "create"; kind: "folder" | "file" }
  | { mode: "rename"; target: string }
  | null;

/** Normalize a user-typed extension: "" stays "", "csv"/".csv" → ".csv",
 *  anything with other characters is invalid (null). */
function normalizeExt(raw: string): string | null {
  const t = raw.trim().replace(/^\.+/, "");
  if (t === "") return "";
  return /^[a-z0-9]+$/i.test(t) ? `.${t}` : null;
}

/** Final file name for the create dialog: a name that already carries an
 *  extension is used as typed; otherwise the (editable) extension field
 *  is appended. Null when the extension field is invalid. */
function composedFileName(raw: string, extRaw: string): string | null {
  const name = raw.trim();
  if (!name) return null;
  if (/\.[a-z0-9]+$/i.test(name)) return name;
  const ext = normalizeExt(extRaw);
  if (ext === null) return null;
  return name + ext;
}

interface CtxState {
  x: number;
  y: number;
  target: string | null; // full path, or null for background menu
}

interface ValidateState {
  path: string;
  isText: boolean;
  ok: boolean;
  issues: LintIssue[];
}

const FILE_EXTS = [".txt", ".md", ".json"] as const;
const FIELDS = actionFields<typeof Actions>();

export function App() {
  const queryClient = useQueryClient();

  const [dirPath, setDirPath] = useState("");
  const [backStack, setBackStack] = useState<string[]>([]);
  const [fwdStack, setFwdStack] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [clipboard, setClipboard] = useState<{ mode: "copy" | "cut"; paths: string[] } | null>(null);
  const [view, setView] = useState<"list" | "grid">("list");
  const [sortBy, setSortBy] = useState<"name" | "kind" | "size">("name");
  const [query, setQuery] = useState("");
  const [focusIdx, setFocusIdx] = useState(-1);
  const [lastSelIdx, setLastSelIdx] = useState(-1);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerCollapsed, setDrawerCollapsed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const [form, setForm] = useState<FormState>(null);
  const [formName, setFormName] = useState("");
  const [formExt, setFormExt] = useState<string>(".txt");
  const [formError, setFormError] = useState("");

  const [ctxMenu, setCtxMenu] = useState<CtxState | null>(null);
  const [movePicker, setMovePicker] = useState<{ paths: string[]; mode: "move" | "copy" } | null>(null);
  const [pickerDir, setPickerDir] = useState("");
  const [deleteTargets, setDeleteTargets] = useState<string[] | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{ path: string; entry: Entry } | null>(null);
  const [editorPath, setEditorPath] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [validateState, setValidateState] = useState<ValidateState | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [veil, setVeil] = useState(false);

  const [toast, setToast] = useState<{ id: number; text: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragPaths = useRef<string[] | null>(null);
  const dragCount = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const undoStack = useRef<Array<() => void>>([]);

  const notify = useCallback((text: string, undo?: () => void) => {
    if (undo) undoStack.current.push(undo);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, undo });
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  }, []);

  const doUndo = useCallback(() => {
    const fn = undoStack.current.pop();
    setToast(null);
    if (fn) {
      fn();
      notify("已復原");
    }
  }, [notify]);

  /* ── data ── */
  const dirQuery = useQuery({
    queryKey: ["dir", dirPath],
    queryFn: () => api.listDir({ path: dirPath }),
  });
  const rootQuery = useQuery({
    queryKey: ["dir", ""],
    queryFn: () => api.listDir({ path: "" }),
  });
  // Destination picker browses one level at a time via listDir, so any
  // depth of folder can be reached (the old flat folder list made deep
  // destinations hard to find and long paths were truncated).
  const pickerQuery = useQuery({
    queryKey: ["dir", pickerDir],
    queryFn: () => api.listDir({ path: pickerDir }),
    enabled: movePicker != null,
  });

  const openMovePicker = useCallback((paths: string[], mode: "move" | "copy") => {
    setPickerDir("");
    setMovePicker({ paths, mode });
  }, []);

  const entries = useMemo(() => dirQuery.data?.entries ?? [], [dirQuery.data]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = entries.filter((e) => !q || e.name.toLowerCase().includes(q));
    const sorted = [...filtered].sort((a, b) => {
      if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
      if (sortBy === "kind") {
        const k = kindOf(a).localeCompare(kindOf(b));
        if (k) return k;
      }
      if (sortBy === "size") {
        const k = a.size - b.size;
        if (k) return k;
      }
      return a.name.localeCompare(b.name, "zh-Hant");
    });
    return sorted;
  }, [entries, query, sortBy]);

  const rootFolders = useMemo(
    () => (rootQuery.data?.entries ?? []).filter((e) => e.type === "folder"),
    [rootQuery.data],
  );

  const invalidateDirs = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["dir"] });
    void queryClient.invalidateQueries({ queryKey: ["folders"] });
    void queryClient.invalidateQueries({ queryKey: ["log"] });
  }, [queryClient]);

  /* ── navigation ── */
  const navigate = useCallback(
    (next: string) => {
      setBackStack((s) => [...s, dirPath]);
      setFwdStack([]);
      setDirPath(next);
      setSelected([]);
      setFocusIdx(-1);
      setQuery("");
    },
    [dirPath],
  );
  const goBack = useCallback(() => {
    if (backStack.length === 0) return;
    const prev = backStack[backStack.length - 1] ?? "";
    setFwdStack((f) => [...f, dirPath]);
    setBackStack(backStack.slice(0, -1));
    setDirPath(prev);
    setSelected([]);
    setFocusIdx(-1);
  }, [backStack, dirPath]);
  const goFwd = useCallback(() => {
    if (fwdStack.length === 0) return;
    const next = fwdStack[fwdStack.length - 1] ?? "";
    setBackStack((b) => [...b, dirPath]);
    setFwdStack(fwdStack.slice(0, -1));
    setDirPath(next);
    setSelected([]);
    setFocusIdx(-1);
  }, [fwdStack, dirPath]);

  const crumbs = useMemo(() => {
    const segs = dirPath === "" ? [] : dirPath.split("/");
    const out: { label: string; path: string }[] = [{ label: "主目錄", path: "" }];
    segs.forEach((seg, i) => {
      out.push({ label: seg, path: segs.slice(0, i + 1).join("/") });
    });
    return out;
  }, [dirPath]);

  /* ── mutations ── */
  const fail = useCallback(
    (what: string) => (e: unknown) => notify(`${what}失敗：${errText(e)}`),
    [notify],
  );

  const createMutation = useMutation({
    mutationFn: (args: { dir: string; name: string; kind: "file" | "folder" }) =>
      api.createEntry(args),
    onError: fail("建立"),
  });
  const renameMutation = useMutation({
    mutationFn: (args: { path: string; newName: string }) => api.renameEntry(args),
    onError: fail("重新命名"),
  });
  const moveMutation = useMutation({
    mutationFn: (args: {
      paths: string[];
      destDir: string;
      mode: "move" | "copy";
      uniqueNames?: boolean;
    }) => api.moveEntries({ ...args, uniqueNames: args.uniqueNames ?? false }),
    onError: fail("移動"),
  });
  const deleteMutation = useMutation({
    mutationFn: (paths: string[]) => api.deleteEntries({ paths }),
    onError: fail("刪除"),
  });
  const restoreMutation = useMutation({
    mutationFn: (items: { trash: string; dir: string; name: string }[]) =>
      api.restoreEntries({ items }),
    onError: fail("還原"),
  });
  const uploadMutation = useMutation({
    mutationFn: (args: { dir: string; name: string; dataBase64: string }) =>
      api.uploadFile(args),
    onError: fail("上傳"),
  });
  const validateMutation = useMutation({
    mutationFn: (path: string) => api.validateFile({ path }),
    onError: fail("驗證"),
  });

  /* ── operations ── */
  const openEntry = useCallback(
    (entry: Entry) => {
      const p = joinPath(dirPath, entry.name);
      if (entry.type === "folder") {
        navigate(p);
      } else if (isEditableName(entry.name)) {
        setEditorPath(p);
      } else {
        setPreviewTarget({ path: p, entry });
      }
    },
    [dirPath, navigate],
  );

  const submitForm = (e: ReactFormEvent) => {
    e.preventDefault();
    if (!form) return;
    const raw = formName.trim();
    if (!raw) {
      setFormError("請輸入名稱");
      return;
    }
    if (form.mode === "rename") {
      const target = form.target;
      const oldName = baseName(target);
      renameMutation.mutate(
        { path: target, newName: raw },
        {
          onSuccess: () => {
            setForm(null);
            setFormName("");
            invalidateDirs();
            notify("已重新命名", () => {
              renameMutation.mutate(
                { path: joinPath(parentPath(target), raw), newName: oldName },
                { onSuccess: invalidateDirs },
              );
            });
          },
        },
      );
      return;
    }
    let name = raw;
    if (form.mode === "create" && form.kind === "file") {
      const composed = composedFileName(raw, formExt);
      if (composed === null) {
        setFormError("副檔名不合法，只能用英文字母和數字（例如 .csv）");
        return;
      }
      name = composed;
    }
    if (entries.some((en) => en.name === name)) {
      setFormError("已經有同名的了");
      return;
    }
    const kind = form.mode === "create" && form.kind === "folder" ? "folder" : "file";
    createMutation.mutate(
      { dir: dirPath, name, kind },
      {
        onSuccess: () => {
          setForm(null);
          setFormName("");
          invalidateDirs();
          const createdPath = joinPath(dirPath, name);
          notify(`已新增 ${name}`, () => {
            deleteMutation.mutate([createdPath], { onSuccess: invalidateDirs });
          });
        },
      },
    );
  };

  const confirmDelete = () => {
    if (!deleteTargets || deleteTargets.length === 0) return;
    const targets = deleteTargets;
    setDeleteTargets(null);
    deleteMutation.mutate(targets, {
      onSuccess: (res) => {
        setSelected([]);
        invalidateDirs();
        const label =
          targets.length === 1 ? baseName(targets[0] ?? "") : `${targets.length} 個項目`;
        notify(`已刪除 ${label}`, () => {
          restoreMutation.mutate(
            res.items.map((it) => ({
              trash: it.trash,
              dir: parentPath(it.from),
              name: baseName(it.from),
            })),
            { onSuccess: invalidateDirs },
          );
        });
      },
    });
  };

  const doMoveOrCopy = useCallback(
    (
      paths: string[],
      destDir: string,
      mode: "move" | "copy",
      uniqueNames: boolean,
    ) => {
      const origins = paths.map((p) => ({ path: p, parent: parentPath(p), name: baseName(p) }));
      moveMutation.mutate(
        { paths, destDir, mode, uniqueNames },
        {
          onSuccess: (res) => {
            invalidateDirs();
            setSelected([]);
            if (mode === "move") {
              notify(`已移到 ${displayPath(destDir)}`, () => {
                const byParent = new Map<string, string[]>();
                origins.forEach((o, i) => {
                  const finalName = res.names[i] ?? o.name;
                  const list = byParent.get(o.parent) ?? [];
                  list.push(joinPath(destDir, finalName));
                  byParent.set(o.parent, list);
                });
                byParent.forEach((list, parent) => {
                  moveMutation.mutate(
                    { paths: list, destDir: parent, mode: "move" },
                    { onSuccess: invalidateDirs },
                  );
                });
              });
            } else {
              const copies = res.names.map((n) => joinPath(destDir, n));
              notify(`已複製 ${paths.length} 個項目`, () => {
                deleteMutation.mutate(copies, { onSuccess: invalidateDirs });
              });
            }
          },
        },
      );
    },
    [deleteMutation, invalidateDirs, moveMutation, notify],
  );

  const setClipboardFromSelection = (mode: "copy" | "cut") => {
    if (selected.length === 0) return;
    setClipboard({ mode, paths: [...selected] });
    notify(mode === "copy" ? `已複製 ${selected.length} 個項目` : `已剪下 ${selected.length} 個項目`);
  };

  const pasteInto = useCallback(
    (destDir: string) => {
      if (!clipboard) return;
      if (clipboard.mode === "copy") {
        doMoveOrCopy(clipboard.paths, destDir, "copy", true);
      } else {
        doMoveOrCopy(clipboard.paths, destDir, "move", false);
        setClipboard(null);
      }
    },
    [clipboard, doMoveOrCopy],
  );

  const handleFiles = useCallback(
    async (files: FileList | File[], destDir: string) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      const uploadedPaths: string[] = [];
      for (const f of list) {
        try {
          const dataBase64 = await fileToBase64(f);
          const res = await uploadMutation.mutateAsync({
            dir: destDir,
            name: f.name,
            dataBase64,
          });
          uploadedPaths.push(joinPath(destDir, res.name));
        } catch {
          // per-file error already surfaced by the mutation onError
        }
      }
      invalidateDirs();
      if (uploadedPaths.length > 0) {
        notify(`已上傳 ${uploadedPaths.length} 個檔案`, () => {
          deleteMutation.mutate(uploadedPaths, { onSuccess: invalidateDirs });
        });
      }
    },
    [deleteMutation, invalidateDirs, notify, uploadMutation],
  );

  const runValidate = useCallback(
    (path: string) => {
      validateMutation.mutate(path, {
        onSuccess: (res) => {
          setValidateState({ path, isText: res.isText, ok: res.ok, issues: res.issues });
          void queryClient.invalidateQueries({ queryKey: ["log"] });
        },
      });
    },
    [queryClient, validateMutation],
  );

  /* ── selection helpers ── */
  const isSel = (p: string) => selected.includes(p);
  const toggleSel = (p: string, idx: number) => {
    setSelected((s) => (s.includes(p) ? s.filter((x) => x !== p) : [...s, p]));
    setLastSelIdx(idx);
  };
  const rangeSel = (idx: number) => {
    const a = Math.min(lastSelIdx, idx);
    const b = Math.max(lastSelIdx, idx);
    setSelected(visible.slice(a, b + 1).map((en) => joinPath(dirPath, en.name)));
  };
  const allSelected = visible.length > 0 && visible.every((en) => isSel(joinPath(dirPath, en.name)));
  const toggleAll = () => {
    if (allSelected) {
      setSelected((s) => s.filter((p) => !visible.some((en) => joinPath(dirPath, en.name) === p)));
    } else {
      setSelected((s) => {
        const next = [...s];
        visible.forEach((en) => {
          const p = joinPath(dirPath, en.name);
          if (!next.includes(p)) next.push(p);
        });
        return next;
      });
    }
  };

  const singleSel = selected.length === 1 ? (selected[0] ?? null) : null;
  const singleEntry = useMemo(() => {
    if (!singleSel) return null;
    return entries.find((en) => joinPath(dirPath, en.name) === singleSel) ?? null;
  }, [singleSel, entries, dirPath]);

  const openCreate = (kind: "folder" | "file") => {
    setForm({ mode: "create", kind });
    setFormName("");
    setFormExt(".txt");
    setFormError("");
  };

  const openRename = (target: string) => {
    setForm({ mode: "rename", target });
    setFormName(baseName(target));
    setFormError("");
  };

  const closeDrawerMobile = () => {
    if (window.innerWidth <= 760) setDrawerOpen(false);
  };

  /* ── more menu: close on outside click ── */
  useEffect(() => {
    if (!moreOpen) return;
    const close = () => setMoreOpen(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [moreOpen]);

  /* ── keyboard shortcuts ── */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? "";
      const typing = tag === "input" || tag === "textarea" || tag === "select";
      if (e.key === "Escape") {
        setCtxMenu(null);
        setMoreOpen(false);
        setDrawerOpen(false);
        if (previewTarget) setPreviewTarget(null);
        if (!typing) {
          setSelected([]);
        }
        return;
      }
      if (typing || editorPath || logOpen) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelected(visible.map((en) => joinPath(dirPath, en.name)));
      } else if (mod && e.key.toLowerCase() === "c") {
        if (selected.length) {
          e.preventDefault();
          setClipboardFromSelection("copy");
        }
      } else if (mod && e.key.toLowerCase() === "x") {
        if (selected.length) {
          e.preventDefault();
          setClipboardFromSelection("cut");
        }
      } else if (mod && e.key.toLowerCase() === "v") {
        if (clipboard) {
          e.preventDefault();
          pasteInto(dirPath);
        }
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        doUndo();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selected.length) {
          e.preventDefault();
          setDeleteTargets([...selected]);
        }
      } else if (e.key === "F2") {
        if (singleSel) {
          e.preventDefault();
          openRename(singleSel);
        }
      } else if (e.key === "Enter") {
        const en = visible[focusIdx];
        if (en) openEntry(en);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.min(visible.length - 1, focusIdx + 1);
        setFocusIdx(next);
        const en = visible[next];
        if (en) {
          setSelected([joinPath(dirPath, en.name)]);
          setLastSelIdx(next);
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const next = Math.max(0, focusIdx - 1);
        setFocusIdx(next);
        const en = visible[next];
        if (en) {
          setSelected([joinPath(dirPath, en.name)]);
          setLastSelIdx(next);
        }
      } else if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
      } else if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        if (dirPath) navigate(parentPath(dirPath));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, selected, clipboard, dirPath, focusIdx, previewTarget, editorPath, logOpen]);

  /* ── drag & drop ── */
  const onRowDragStart = (entry: Entry) => {
    const p = joinPath(dirPath, entry.name);
    dragPaths.current = isSel(p) ? [...selected] : [p];
    if (!isSel(p)) setSelected([p]);
  };
  const allowDrop = (e: ReactDragEvent, dest: string) => {
    if (!dragPaths.current && !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? "copy" : "move";
    setDropTarget(dest);
  };
  const onDropTo = (e: ReactDragEvent, destDir: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTarget(null);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFiles(e.dataTransfer.files, destDir);
      return;
    }
    const paths = dragPaths.current;
    dragPaths.current = null;
    if (!paths || paths.length === 0) return;
    if (paths.every((p) => parentPath(p) === destDir) && !(e.ctrlKey || e.altKey)) {
      notify("已在這個資料夾");
      return;
    }
    doMoveOrCopy(paths, destDir, e.ctrlKey || e.altKey ? "copy" : "move", e.ctrlKey || e.altKey);
  };

  /* ── context menu ── */
  interface CtxItem {
    label?: string;
    k?: string;
    danger?: boolean;
    disabled?: boolean;
    sep?: boolean;
    fn?: () => void;
  }
  const ctxItems = (): CtxItem[] => {
    if (!ctxMenu) return [];
    const items: CtxItem[] = [];
    const target = ctxMenu.target;
    if (target) {
      const entry = entries.find((en) => joinPath(dirPath, en.name) === target);
      const isFolder = entry?.type === "folder";
      if (isFolder) {
        items.push({ label: "開啟", fn: () => navigate(target) });
      } else {
        items.push({
          label: "預覽",
          fn: () => {
            if (entry) setPreviewTarget({ path: target, entry });
          },
        });
      }
      if (entry && entry.type === "file" && isEditableName(entry.name)) {
        items.push({ label: "✎ 編輯", k: "Enter / E", fn: () => setEditorPath(target) });
      }
      if (entry && entry.type === "file") {
        items.push({ label: "驗證", fn: () => runValidate(target) });
      }
      items.push({
        label: "重新命名",
        k: "F2",
        disabled: selected.length !== 1,
        fn: () => {
          if (singleSel) openRename(singleSel);
        },
      });
      items.push({ sep: true });
      items.push({ label: "複製", k: "Ctrl+C", disabled: selected.length === 0, fn: () => setClipboardFromSelection("copy") });
      items.push({ label: "剪下", k: "Ctrl+X", disabled: selected.length === 0, fn: () => setClipboardFromSelection("cut") });
      items.push({
        label: "貼上",
        k: "Ctrl+V",
        disabled: !clipboard,
        fn: () => pasteInto(isFolder ? target : dirPath),
      });
      items.push({
        label: "複製一份",
        disabled: selected.length === 0,
        fn: () => doMoveOrCopy([...selected], dirPath, "copy", true),
      });
      items.push({ sep: true });
      items.push({
        label: "移動…",
        disabled: selected.length === 0,
        fn: () => openMovePicker([...selected], "move"),
      });
      items.push({
        label: "複製到…",
        disabled: selected.length === 0,
        fn: () => openMovePicker([...selected], "copy"),
      });
      items.push({
        label: "刪除",
        k: "Del",
        danger: true,
        disabled: selected.length === 0,
        fn: () => setDeleteTargets([...selected]),
      });
    } else {
      items.push({
        label: "新增…",
        fn: () => openCreate("folder"),
      });
      items.push({ label: "上傳", fn: () => fileInputRef.current?.click() });
      items.push({ sep: true });
      items.push({
        label: "貼上",
        k: "Ctrl+V",
        disabled: !clipboard,
        fn: () => pasteInto(dirPath),
      });
    }
    return items;
  };

  const openCtx = (x: number, y: number, target: string | null) => {
    setCtxMenu({ x, y, target });
  };

  const isCutPath = (p: string) =>
    clipboard?.mode === "cut" && clipboard.paths.includes(p);

  /* ── render ── */
  return (
    <div
      className={`window${drawerCollapsed ? " drawer-collapsed" : ""}`}
      onDragEnter={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          dragCount.current++;
          setVeil(true);
        }
      }}
      onDragLeave={() => {
        dragCount.current--;
        if (dragCount.current <= 0) {
          dragCount.current = 0;
          setVeil(false);
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        dragCount.current = 0;
        setVeil(false);
        if (dragPaths.current) return;
        e.preventDefault();
        if (e.dataTransfer.files.length > 0) void handleFiles(e.dataTransfer.files, dirPath);
      }}
    >
      {/* ── drawer ── */}
      <aside className={`sidebar${drawerOpen ? " open" : ""}`} aria-label="導覽">
        <div className="drawer-head">
          <span className="drawer-title">檔案瀏覽器</span>
          <button
            type="button"
            className="abtn drawer-close"
            aria-label="關閉面板"
            onClick={() => setDrawerOpen(false)}
          >
            ✕
          </button>
        </div>
        <div className="drawer-top-actions" aria-label="建立與上傳">
          <button
            type="button"
            className="drawer-item"
            onClick={() => {
              closeDrawerMobile();
              openCreate("folder");
            }}
          >
            <span className="dic">＋</span> 新增
          </button>
          <button
            type="button"
            className="drawer-item"
            onClick={() => {
              closeDrawerMobile();
              fileInputRef.current?.click();
            }}
          >
            <span className="dic">⬆</span> 上傳檔案
          </button>
        </div>
        <nav className="sidenav" aria-label="資料夾">
          <div className="slabel">瀏覽</div>
          <button
            type="button"
            className={`snav-item${dirPath === "" ? " on" : ""}`}
            onClick={() => {
              closeDrawerMobile();
              if (dirPath !== "") navigate("");
            }}
          >
            <span className="sic">⌂</span>
            <span className="sname">主目錄</span>
          </button>
          {rootFolders.map((f) => (
            <button
              key={f.name}
              type="button"
              className={`snav-item${dirPath === f.name || dirPath.startsWith(`${f.name}/`) ? " on" : ""}`}
              onClick={() => {
                closeDrawerMobile();
                navigate(f.name);
              }}
            >
              <span className="sic">📁</span>
              <span className="sname">{f.name}</span>
            </button>
          ))}
          <div className="slabel">工具</div>
          <button
            type="button"
            className="snav-item"
            onClick={() => {
              closeDrawerMobile();
              setLogOpen(true);
            }}
          >
            <span className="sic">🗒️</span>
            <span className="sname">操作記錄</span>
          </button>
        </nav>
      </aside>
      <div
        className={`side-backdrop${drawerOpen ? " show" : ""}`}
        aria-hidden="true"
        onClick={() => setDrawerOpen(false)}
      />

      <div className="maincol">
        {/* ── app bar ── */}
        <header className="appbar">
          <button
            type="button"
            className="abtn"
            title="開啟選單"
            aria-label="開啟選單"
            onClick={() => {
              if (window.innerWidth > 760) setDrawerCollapsed((v) => !v);
              else setDrawerOpen((v) => !v);
            }}
          >
            ☰
          </button>
          <div className="appbar-center">
            <span className="search">
              <input
                type="search"
                placeholder="搜尋檔案…"
                aria-label="搜尋"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </span>
          </div>
          <div className="appbar-right">
            <span className="seg" role="group" aria-label="檢視">
              <button
                type="button"
                className={view === "list" ? "on" : ""}
                title="列表檢視"
                aria-label="列表檢視"
                onClick={() => setView("list")}
              >
                ☰
              </button>
              <button
                type="button"
                className={view === "grid" ? "on" : ""}
                title="圖示檢視"
                aria-label="圖示檢視"
                onClick={() => setView("grid")}
              >
                ▦
              </button>
            </span>
            <div className="more-wrap">
              <button
                type="button"
                className="abtn"
                title="更多"
                aria-label="更多選單"
                aria-haspopup="true"
                onClick={(e) => {
                  e.stopPropagation();
                  setMoreOpen((v) => !v);
                }}
              >
                ⋮
              </button>
              {moreOpen && (
                <div className="more-menu show" role="menu">
                  <div className="more-label">
                    {selected.length ? `已選 ${selected.length} 個項目` : "未選取項目"}
                  </div>
                  <button
                    type="button"
                    className="more-item"
                    disabled={!(singleEntry && singleEntry.type === "file" && isEditableName(singleEntry.name))}
                    onClick={() => {
                      setMoreOpen(false);
                      if (singleSel) setEditorPath(singleSel);
                    }}
                  >
                    ✎&nbsp; 編輯
                  </button>
                  <button
                    type="button"
                    className="more-item"
                    disabled={!(singleEntry && singleEntry.type === "file")}
                    onClick={() => {
                      setMoreOpen(false);
                      if (singleSel) runValidate(singleSel);
                    }}
                  >
                    ✓&nbsp; 驗證
                  </button>
                  <button
                    type="button"
                    className="more-item"
                    disabled={selected.length !== 1}
                    onClick={() => {
                      setMoreOpen(false);
                      if (singleSel) openRename(singleSel);
                    }}
                  >
                    重新命名
                  </button>
                  <hr />
                  <button
                    type="button"
                    className="more-item"
                    disabled={selected.length === 0}
                    onClick={() => {
                      setMoreOpen(false);
                      setClipboardFromSelection("copy");
                    }}
                  >
                    複製
                  </button>
                  <button
                    type="button"
                    className="more-item"
                    disabled={selected.length === 0}
                    onClick={() => {
                      setMoreOpen(false);
                      setClipboardFromSelection("cut");
                    }}
                  >
                    剪下
                  </button>
                  <button
                    type="button"
                    className="more-item"
                    disabled={!clipboard}
                    onClick={() => {
                      setMoreOpen(false);
                      pasteInto(dirPath);
                    }}
                  >
                    貼上
                  </button>
                  <button
                    type="button"
                    className="more-item"
                    disabled={selected.length === 0}
                    onClick={() => {
                      setMoreOpen(false);
                      doMoveOrCopy([...selected], dirPath, "copy", true);
                    }}
                  >
                    複製一份
                  </button>
                  <hr />
                  <button
                    type="button"
                    className="more-item"
                    disabled={selected.length === 0}
                    onClick={() => {
                      setMoreOpen(false);
                      openMovePicker([...selected], "move");
                    }}
                  >
                    移動…
                  </button>
                  <button
                    type="button"
                    className="more-item danger"
                    disabled={selected.length === 0}
                    onClick={() => {
                      setMoreOpen(false);
                      setDeleteTargets([...selected]);
                    }}
                  >
                    刪除
                  </button>
                  <hr />
                  <button
                    type="button"
                    className="more-item"
                    onClick={() => {
                      setMoreOpen(false);
                      setLogOpen(true);
                    }}
                  >
                    🗒️&nbsp; 操作記錄
                  </button>
                  <label className="more-sort">
                    排序
                    <select
                      className="sortsel"
                      aria-label="排序"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    >
                      <option value="name">名稱</option>
                      <option value="kind">種類</option>
                      <option value="size">大小</option>
                    </select>
                  </label>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* ── path bar ── */}
        <nav className="pathbar" aria-label="路徑">
          {crumbs.map((c, i) => (
            <span key={c.path} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
              {i > 0 && <span className="sep">›</span>}
              <button
                type="button"
                className={i === crumbs.length - 1 ? "cur" : ""}
                onClick={() => {
                  if (i < crumbs.length - 1) navigate(c.path);
                }}
                onDragOver={(e) => allowDrop(e, c.path)}
                onDragLeave={() => setDropTarget((d) => (d === c.path ? null : d))}
                onDrop={(e) => onDropTo(e, c.path)}
                style={dropTarget === c.path ? { background: "var(--sel)", outline: "2px solid var(--accent)" } : undefined}
              >
                {i === 0 ? "🏠 " : "📁 "}
                {c.label}
              </button>
            </span>
          ))}
        </nav>

        {/* ── list header ── */}
        {view === "list" && (
          <div className="lhead">
            <label>
              <button
                type="button"
                className="chk"
                aria-label="全選"
                onClick={toggleAll}
                style={
                  allSelected
                    ? { background: "var(--accent)", borderColor: "var(--accent)", color: "#fff" }
                    : undefined
                }
              >
                {allSelected ? "✓" : ""}
              </button>
              名稱
            </label>
            <span className="c-kind">種類</span>
          </div>
        )}

        {/* ── listing ── */}
        {dirQuery.isPending ? (
          <div className="list">
            <div className="empty" style={{ display: "block" }}>
              載入中…
            </div>
          </div>
        ) : dirQuery.isError ? (
          <div className="list-error">
            <div>讀取失敗：{errText(dirQuery.error)}</div>
            <button type="button" className="btn" onClick={() => void dirQuery.refetch()}>
              重試
            </button>
          </div>
        ) : (
          <>
            <div
              className={`list${view === "grid" ? " grid" : ""}`}
              onContextMenu={(e) => {
                if ((e.target as HTMLElement).closest(".row")) return;
                e.preventDefault();
                openCtx(e.clientX, e.clientY, null);
              }}
            >
              {visible.map((entry, idx) => {
                const p = joinPath(dirPath, entry.name);
                const sel = isSel(p);
                const isFolder = entry.type === "folder";
                const meta = isFolder
                  ? `${entry.childCount} 個項目`
                  : entry.size
                    ? fmtSize(entry.size)
                    : kindOf(entry);
                let lpTimer: ReturnType<typeof setTimeout> | null = null;
                return (
                  <div
                    key={entry.name}
                    className={`row${sel ? " selected" : ""}${idx === focusIdx ? " focused" : ""}${isCutPath(p) ? " cut" : ""}${dropTarget === p ? " droptarget" : ""}`}
                    draggable
                    onDragStart={() => onRowDragStart(entry)}
                    onDragEnd={() => {
                      dragPaths.current = null;
                      setDropTarget(null);
                    }}
                    onDragOver={isFolder ? (e) => allowDrop(e, p) : undefined}
                    onDragLeave={isFolder ? () => setDropTarget((d) => (d === p ? null : d)) : undefined}
                    onDrop={isFolder ? (e) => onDropTo(e, p) : undefined}
                    onClick={(e) => {
                      const t = e.target as HTMLElement;
                      if (t.closest(".chk") || t.closest(".dots") || t.closest(".main")) return;
                      if (e.ctrlKey || e.metaKey) {
                        toggleSel(p, idx);
                      } else {
                        setSelected([p]);
                        setLastSelIdx(idx);
                        setFocusIdx(idx);
                      }
                    }}
                    onDoubleClick={() => openEntry(entry)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!sel) setSelected([p]);
                      openCtx(e.clientX, e.clientY, p);
                    }}
                    onTouchStart={() => {
                      lpTimer = setTimeout(() => {
                        if (!isSel(p)) setSelected([p]);
                        openCtx(window.innerWidth / 2 - 90, window.innerHeight / 2 - 120, p);
                      }, 550);
                    }}
                    onTouchEnd={() => {
                      if (lpTimer) clearTimeout(lpTimer);
                    }}
                    onTouchMove={() => {
                      if (lpTimer) clearTimeout(lpTimer);
                    }}
                  >
                    <button
                      type="button"
                      className="chk"
                      aria-label={`選取 ${entry.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSel(p, idx);
                      }}
                    >
                      {sel ? "✓" : ""}
                    </button>
                    <span className="icon">{iconFor(entry.name, entry.type)}</span>
                    <button
                      type="button"
                      className="main"
                      onClick={(e) => {
                        if (e.ctrlKey || e.metaKey) {
                          toggleSel(p, idx);
                          return;
                        }
                        if (e.shiftKey && lastSelIdx > -1) {
                          rangeSel(idx);
                          return;
                        }
                        setSelected([p]);
                        setLastSelIdx(idx);
                        setFocusIdx(idx);
                        openEntry(entry);
                      }}
                    >
                      <span className="txt">
                        <span className="name">{entry.name}</span>
                        {view === "list" && <span className="meta">{meta}</span>}
                      </span>
                    </button>
                    <span className="kind">{kindOf(entry)}</span>
                    {isFolder && <span className="chev">›</span>}
                    <button
                      type="button"
                      className="dots"
                      aria-label={`${entry.name} 的選單`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!sel) setSelected([p]);
                        const r = e.currentTarget.getBoundingClientRect();
                        openCtx(r.left - 140, r.bottom + 4, p);
                      }}
                    >
                      ⋯
                    </button>
                  </div>
                );
              })}
            </div>
            {visible.length === 0 && (
              <div className="empty" style={{ display: "block" }}>
                {entries.length ? "沒有符合的項目" : "（空的）"}
              </div>
            )}
          </>
        )}

        <div className="statusbar">
          {entries.length} 個項目
          {selected.length ? ` · 已選 ${selected.length} 個` : ""}
          {clipboard ? ` · 剪貼簿 ${clipboard.paths.length} 個` : ""}
          {backStack.length > 0 && (
            <>
              {" · "}
              <button type="button" onClick={goBack} style={{ background: "none", border: "none", color: "var(--accent-deep)", fontWeight: 600, padding: "4px 6px" }}>
                ← 上一頁
              </button>
            </>
          )}
          {fwdStack.length > 0 && (
            <button type="button" onClick={goFwd} style={{ background: "none", border: "none", color: "var(--accent-deep)", fontWeight: 600, padding: "4px 6px" }}>
              下一頁 →
            </button>
          )}
          {dirPath !== "" && (
            <button
              type="button"
              onClick={() => navigate(parentPath(dirPath))}
              style={{ background: "none", border: "none", color: "var(--accent-deep)", fontWeight: 600, padding: "4px 6px" }}
            >
              ↑ 上層
            </button>
          )}
        </div>
      </div>

      <div className={`dropveil${veil ? " show" : ""}`}>放開上傳</div>
      <input
        type="file"
        multiple
        hidden
        ref={fileInputRef}
        aria-label="上傳檔案"
        onChange={(e) => {
          if (e.target.files) void handleFiles(e.target.files, dirPath);
          e.target.value = "";
        }}
      />

      {/* ── context menu ── */}
      {ctxMenu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 59 }}
            onClick={() => setCtxMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setCtxMenu(null);
            }}
          />
          <div
            className="ctx"
            role="menu"
            style={{
              left: Math.max(6, Math.min(ctxMenu.x, window.innerWidth - 204)),
              top: Math.max(6, Math.min(ctxMenu.y, window.innerHeight - ctxItems().length * 42 - 20)),
            }}
          >
            {ctxItems().map((item, i) =>
              item.sep ? (
                <hr key={i} />
              ) : (
                <button
                  key={i}
                  type="button"
                  className={item.danger ? "danger" : ""}
                  disabled={item.disabled}
                  onClick={() => {
                    setCtxMenu(null);
                    item.fn?.();
                  }}
                >
                  <span>{item.label}</span>
                  {item.k && <span className="k">{item.k}</span>}
                </button>
              ),
            )}
          </div>
        </>
      )}

      {/* ── move / copy destination picker ── */}
      {movePicker && (
        <div className="overlay" onClick={(e) => {
          if (e.target === e.currentTarget) setMovePicker(null);
        }}>
          <div className="sheet">
            <h3>
              {movePicker.paths.length === 1
                ? baseName(movePicker.paths[0] ?? "")
                : `${movePicker.paths.length} 個項目`}
            </h3>
            <p>{movePicker.mode === "copy" ? "複製到…" : "移到…"}</p>
            <p>點資料夾可以進到下一層，深層目錄也選得到。</p>
            <div className="picker-path">
              <span className="picker-cur">{displayPath(pickerDir)}</span>
              {pickerDir !== "" && (
                <button
                  type="button"
                  className="picker-up"
                  onClick={() => setPickerDir(parentPath(pickerDir))}
                >
                  ↑ 上層
                </button>
              )}
            </div>
            <div className="opts">
              {pickerQuery.isPending && <p style={{ padding: "8px 6px" }}>載入中…</p>}
              {pickerQuery.isError && (
                <p style={{ padding: "8px 6px" }}>讀取失敗：{errText(pickerQuery.error)}</p>
              )}
              {(pickerQuery.data?.entries ?? [])
                .filter((en) => en.type === "folder")
                .filter((en) => !movePicker.paths.includes(joinPath(pickerDir, en.name)))
                .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"))
                .map((en) => {
                  const childPath = joinPath(pickerDir, en.name);
                  return (
                    <div key={en.name} className="picker-row">
                      <button
                        type="button"
                        className="picker-enter"
                        aria-label={`進入 ${en.name}`}
                        onClick={() => setPickerDir(childPath)}
                      >
                        <span>📁</span>
                        <span className="picker-name">{en.name}</span>
                        <span className="picker-chev">›</span>
                      </button>
                    </div>
                  );
                })}
              {pickerQuery.data &&
                pickerQuery.data.entries.filter((en) => en.type === "folder").length === 0 && (
                  <p style={{ padding: "8px 6px" }}>這一層沒有子資料夾，可以直接按下面的按鈕選這一層。</p>
                )}
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn-ghost" onClick={() => setMovePicker(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn-edit"
                disabled={
                  (movePicker.mode === "move" && pickerDir === dirPath) ||
                  movePicker.paths.some((p) => pickerDir === p || pickerDir.startsWith(`${p}/`))
                }
                onClick={() => {
                  const picker = movePicker;
                  setMovePicker(null);
                  doMoveOrCopy(picker.paths, pickerDir, picker.mode, picker.mode === "copy");
                }}
              >
                {movePicker.mode === "copy" ? "複製到這裡" : "移到這裡"}
              </button>
            </div>
            {movePicker.mode === "move" && pickerDir === dirPath && (
              <p style={{ paddingTop: 8 }}>已經在這個資料夾了，選別層吧。</p>
            )}
          </div>
        </div>
      )}

      {/* ── add / rename dialog (popup, not inline above the list) ── */}
      {form && (
        <div
          className="overlay dialog"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setForm(null);
              setFormName("");
              setFormError("");
            }
          }}
        >
          <form className="sheet" onSubmit={submitForm}>
            <h3>{form.mode === "create" ? "新增" : "重新命名"}</h3>
            <p>
              {form.mode === "rename"
                ? displayPath(form.target)
                : `建立在 ${displayPath(dirPath)}`}
            </p>
            {form.mode === "create" && (
              <div className="kind-toggle" role="group" aria-label="新增類型">
                <button
                  type="button"
                  className={form.kind === "folder" ? "on" : ""}
                  aria-pressed={form.kind === "folder"}
                  onClick={() => {
                    setForm({ mode: "create", kind: "folder" });
                    setFormError("");
                  }}
                >
                  📁 資料夾
                </button>
                <button
                  type="button"
                  className={form.kind === "file" ? "on" : ""}
                  aria-pressed={form.kind === "file"}
                  onClick={() => {
                    setForm({ mode: "create", kind: "file" });
                    setFormError("");
                  }}
                >
                  📄 檔案
                </button>
              </div>
            )}
            <input
              {...FIELDS.createEntry.name}
              type="text"
              className="dialog-input"
              autoComplete="off"
              aria-label="名稱"
              autoFocus
              placeholder={
                form.mode === "create" && form.kind === "folder"
                  ? "新資料夾名稱"
                  : form.mode === "create"
                    ? "新檔案名稱"
                    : "名稱"
              }
              value={formName}
              onChange={(e) => {
                setFormName(e.target.value);
                setFormError("");
              }}
            />
            {form.mode === "create" && form.kind === "file" && (
              <>
                <div className="ext-row">
                  <label htmlFor="createExtInput">副檔名</label>
                  <input
                    id="createExtInput"
                    type="text"
                    className="ext-input"
                    autoComplete="off"
                    placeholder=".txt"
                    value={formExt}
                    onChange={(e) => {
                      setFormExt(e.target.value);
                      setFormError("");
                    }}
                  />
                  <span className="extchips show">
                    {FILE_EXTS.map((ext) => (
                      <button
                        key={ext}
                        type="button"
                        className={`chip${formExt === ext ? " on" : ""}`}
                        onClick={() => {
                          setFormExt(ext);
                          setFormError("");
                        }}
                      >
                        {ext}
                      </button>
                    ))}
                  </span>
                </div>
                <p className="ext-hint">
                  副檔名可以自己改，例如 .csv、.html；也可以直接在名稱裡打完整副檔名。
                </p>
                {formName.trim() !== "" && (
                  <p className="final-name">
                    將建立：
                    {composedFileName(formName, formExt) ?? "（副檔名不合法）"}
                  </p>
                )}
              </>
            )}
            {formError && <span className="form-error">{formError}</span>}
            <div className="sheet-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setForm(null);
                  setFormName("");
                  setFormError("");
                }}
              >
                取消
              </button>
              <button type="submit" className="btn-edit">
                {form.mode === "rename" ? "儲存" : "建立"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── delete confirm ── */}
      {deleteTargets && (
        <div className="overlay dialog" onClick={(e) => {
          if (e.target === e.currentTarget) setDeleteTargets(null);
        }}>
          <div className="sheet">
            <h3>
              {deleteTargets.length === 1
                ? baseName(deleteTargets[0] ?? "")
                : `刪除 ${deleteTargets.length} 個項目`}
            </h3>
            {deleteTargets.length > 1 && (
              <div className="names">{deleteTargets.map((p) => baseName(p)).join("、")}</div>
            )}
            <p>確定刪除？（會先移到回收筒，可以復原）</p>
            <div className="sheet-actions">
              <button type="button" className="btn-ghost" onClick={() => setDeleteTargets(null)}>
                取消
              </button>
              <button type="button" className="btn-danger" onClick={confirmDelete}>
                刪除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── validation results (from menus) ── */}
      {validateState && (
        <div className="overlay" onClick={(e) => {
          if (e.target === e.currentTarget) setValidateState(null);
        }}>
          <div className="sheet">
            <h3>{baseName(validateState.path)}</h3>
            <p>{displayPath(validateState.path)}</p>
            {!validateState.isText ? (
              <p style={{ color: "var(--danger)" }}>這個檔案不是文字檔，無法驗證。</p>
            ) : validateState.issues.length === 0 ? (
              <div className="validate-ok">✓ 驗證通過，沒有問題</div>
            ) : (
              <div className="opts">
                <div className="issues">
                  {validateState.issues.map((issue, i) => (
                    <div key={i} className="issue">
                      <span className={`sev ${issue.severity}`}>
                        {issue.severity === "error" ? "錯誤" : issue.severity === "warning" ? "警告" : "提示"}
                      </span>
                      <span className="imsg">{issue.message}</span>
                      <span className="iline">第 {issue.line} 行</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="sheet-actions">
              <button type="button" className="btn-ghost" onClick={() => setValidateState(null)}>
                關閉
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── preview / editor / log (full-page) ── */}
      {previewTarget && (
        <Preview
          path={previewTarget.path}
          entry={previewTarget.entry}
          onClose={() => setPreviewTarget(null)}
          onOpenFolder={(p) => {
            setPreviewTarget(null);
            navigate(p);
          }}
          onEdit={(p) => setEditorPath(p)}
          notify={notify}
        />
      )}
      {editorPath && (
        <Editor
          path={editorPath}
          onClose={() => setEditorPath(null)}
          notify={notify}
        />
      )}
      {logOpen && <LogPanel onClose={() => setLogOpen(false)} />}

      {/* ── toast ── */}
      {toast && (
        <div className="toast show" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={doUndo}>
              復原
            </button>
          )}
        </div>
      )}
    </div>
  );
}
