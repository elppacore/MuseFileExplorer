// 檔案瀏覽器（後端版）— the original browser's UI (FileBrowser-style
// drawer, app bar, list/grid, full-page preview/editor)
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
import { TrashPanel } from "./TrashPanel";
import { LanguageProvider, useLanguage, LANG_OPTIONS, localeOf } from "./i18n";
import { MacIcons, FileIcon } from "./icons";
import {
baseName,
displayPath,
errText,
fileToBase64,
fmtSize,
iconKindFor,
isEditableName,
joinPath,
kindOf,
parentPath,
type Entry,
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

const FILE_EXTS = [".txt", ".md", ".json"] as const;
const FIELDS = actionFields<typeof Actions>();

export function App() {
  return (
    <LanguageProvider>
      <AppInner />
    </LanguageProvider>
  );
}

function AppInner() {
  const { lang, setLang, t } = useLanguage();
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

  const [movePicker, setMovePicker] = useState<{ paths: string[]; mode: "move" | "copy" } | null>(null);
  const [pickerDir, setPickerDir] = useState("");
  const [deleteTargets, setDeleteTargets] = useState<string[] | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{ path: string; entry: Entry } | null>(null);
  const [editorPath, setEditorPath] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [veil, setVeil] = useState(false);

  const [toast, setToast] = useState<{ id: number; text: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragPaths = useRef<string[] | null>(null);
  const dragCount = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Undo/redo history: each entry carries both directions so 復原 and
  // 重做 stay symmetric. A fresh undoable operation clears the redo stack.
  const undoStack = useRef<Array<{ undo: () => void; redo?: () => void }>>([]);
  const redoStack = useRef<Array<{ undo: () => void; redo?: () => void }>>([]);
  const [, setHistTick] = useState(0);
  const canUndo = undoStack.current.length > 0;

  const notify = useCallback((text: string, undo?: () => void, redo?: () => void) => {
    if (undo) {
      undoStack.current.push({ undo, redo });
      redoStack.current = [];
      setHistTick((t) => t + 1);
    }
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, undo });
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  }, []);

  const doUndo = useCallback(() => {
    const entry = undoStack.current.pop();
    setToast(null);
    if (entry) {
      if (entry.redo) redoStack.current.push(entry);
      setHistTick((t) => t + 1);
      entry.undo();
      notify(t("undone"));
    }
  }, [notify, t]);

  const doRedo = useCallback(() => {
    const entry = redoStack.current.pop();
    setToast(null);
    if (entry?.redo) {
      undoStack.current.push(entry);
      setHistTick((t) => t + 1);
      entry.redo();
      notify(t("redone"));
    }
  }, [notify, t]);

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
        const k = kindOf(a, lang).localeCompare(kindOf(b, lang));
        if (k) return k;
      }
      if (sortBy === "size") {
        const k = a.size - b.size;
        if (k) return k;
      }
      return a.name.localeCompare(b.name, localeOf(lang));
    });
    return sorted;
  }, [entries, query, sortBy, lang]);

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
    const out: { label: string; path: string }[] = [{ label: t("home"), path: "" }];
    segs.forEach((seg, i) => {
      out.push({ label: seg, path: segs.slice(0, i + 1).join("/") });
    });
    return out;
  }, [dirPath, t]);

  /* ── mutations ── */
  const fail = useCallback(
    (key: "failCreate" | "failRename" | "failMove" | "failDelete" | "failRestore" | "failUpload") => (e: unknown) => notify(t(key, { msg: errText(e) })),
    [notify, t],
  );

  const createMutation = useMutation({
    mutationFn: (args: { dir: string; name: string; kind: "file" | "folder" }) =>
      api.createEntry(args),
    onError: fail("failCreate"),
  });
  const renameMutation = useMutation({
    mutationFn: (args: { path: string; newName: string }) => api.renameEntry(args),
    onError: fail("failRename"),
  });
  const moveMutation = useMutation({
    mutationFn: (args: {
      paths: string[];
      destDir: string;
      mode: "move" | "copy";
      uniqueNames?: boolean;
    }) => api.moveEntries({ ...args, uniqueNames: args.uniqueNames ?? false }),
    onError: fail("failMove"),
  });
  const deleteMutation = useMutation({
    mutationFn: (paths: string[]) => api.deleteEntries({ paths }),
    onError: fail("failDelete"),
  });
  const restoreMutation = useMutation({
    mutationFn: (items: { trash: string; dir: string; name: string }[]) =>
      api.restoreEntries({ items }),
    onError: fail("failRestore"),
  });
  const uploadMutation = useMutation({
    mutationFn: (args: { dir: string; name: string; dataBase64: string }) =>
      api.uploadFile(args),
    onError: fail("failUpload"),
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
      setFormError(t("errEnterName"));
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
            notify(
              t("renamed"),
              () => {
                renameMutation.mutate(
                  { path: joinPath(parentPath(target), raw), newName: oldName },
                  { onSuccess: invalidateDirs },
                );
              },
              () => {
                renameMutation.mutate(
                  { path: target, newName: raw },
                  { onSuccess: invalidateDirs },
                );
              },
            );
          },
        },
      );
      return;
    }
    let name = raw;
    if (form.mode === "create" && form.kind === "file") {
      const composed = composedFileName(raw, formExt);
      if (composed === null) {
        setFormError(t("errExtInvalid"));
        return;
      }
      name = composed;
    }
    if (entries.some((en) => en.name === name)) {
      setFormError(t("errDuplicate"));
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
          notify(
            t("createdNamed", { name }),
            () => {
              deleteMutation.mutate([createdPath], { onSuccess: invalidateDirs });
            },
            () => {
              createMutation.mutate(
                { dir: dirPath, name, kind },
                { onSuccess: invalidateDirs },
              );
            },
          );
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
          targets.length === 1 ? baseName(targets[0] ?? "") : t("itemsCount", { count: targets.length });
        // Trash locations change on every redo (a fresh delete produces
        // fresh trash entries), so keep them in a mutable holder the
        // undo closure reads at run time.
        const cur = { items: res.items };
        notify(
          t("deletedLabel", { label }),
          () => {
            restoreMutation.mutate(
              cur.items.map((it) => ({
                trash: it.trash,
                dir: parentPath(it.from),
                name: baseName(it.from),
              })),
              { onSuccess: invalidateDirs },
            );
          },
          () => {
            deleteMutation.mutate(targets, {
              onSuccess: (r2) => {
                cur.items = r2.items;
                invalidateDirs();
              },
            });
          },
        );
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
              // Final names at the destination can change per run, so
              // keep them mutable: undo reads them, redo refreshes them.
              const cur = { names: [...res.names] };
              const moveBack = () => {
                const byParent = new Map<string, string[]>();
                origins.forEach((o, i) => {
                  const finalName = cur.names[i] ?? o.name;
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
              };
              const moveFwd = () => {
                moveMutation.mutate(
                  { paths, destDir, mode: "move", uniqueNames },
                  {
                    onSuccess: (r2) => {
                      cur.names = [...r2.names];
                      invalidateDirs();
                    },
                  },
                );
              };
              notify(t("movedTo", { path: displayPath(destDir, lang) }), moveBack, moveFwd);
            } else {
              const cur = {
                copies: res.names.map((n) => joinPath(destDir, n)),
              };
              notify(
                t("copiedItems", { count: paths.length }),
                () => {
                  deleteMutation.mutate([...cur.copies], { onSuccess: invalidateDirs });
                },
                () => {
                  moveMutation.mutate(
                    { paths, destDir, mode: "copy", uniqueNames },
                    {
                      onSuccess: (r2) => {
                        cur.copies = r2.names.map((n) => joinPath(destDir, n));
                        invalidateDirs();
                      },
                    },
                  );
                },
              );
            }
          },
        },
      );
    },
    [deleteMutation, invalidateDirs, moveMutation, notify, t, lang],
  );

  const setClipboardFromSelection = (mode: "copy" | "cut") => {
    if (selected.length === 0) return;
    setClipboard({ mode, paths: [...selected] });
    notify(mode === "copy" ? t("copiedClipboard", { count: selected.length }) : t("cutClipboard", { count: selected.length }));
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
      const payloads: { name: string; dataBase64: string }[] = [];
      for (const f of list) {
        try {
          const dataBase64 = await fileToBase64(f);
          const res = await uploadMutation.mutateAsync({
            dir: destDir,
            name: f.name,
            dataBase64,
          });
          uploadedPaths.push(joinPath(destDir, res.name));
          payloads.push({ name: res.name, dataBase64 });
        } catch {
          // per-file error already surfaced by the mutation onError
        }
      }
      invalidateDirs();
      if (uploadedPaths.length > 0) {
        notify(
          t("uploadedFiles", { count: uploadedPaths.length }),
          () => {
            deleteMutation.mutate(uploadedPaths, { onSuccess: invalidateDirs });
          },
          () => {
            void (async () => {
              for (const pl of payloads) {
                try {
                  await uploadMutation.mutateAsync({
                    dir: destDir,
                    name: pl.name,
                    dataBase64: pl.dataBase64,
                  });
                } catch {
                  // per-file error already surfaced by the mutation onError
                }
              }
              invalidateDirs();
            })();
          },
        );
      }
    },
    [deleteMutation, invalidateDirs, notify, uploadMutation],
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
        setMoreOpen(false);
        setDrawerOpen(false);
        if (previewTarget) setPreviewTarget(null);
        if (!typing) {
          setSelected([]);
        }
        return;
      }
      if (typing || editorPath || logOpen || trashOpen) return;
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
      } else if (
        mod &&
        (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))
      ) {
        e.preventDefault();
        doRedo();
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
  }, [visible, selected, clipboard, dirPath, focusIdx, previewTarget, editorPath, logOpen, trashOpen]);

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
      notify(t("alreadyHere"));
      return;
    }
    doMoveOrCopy(paths, destDir, e.ctrlKey || e.altKey ? "copy" : "move", e.ctrlKey || e.altKey);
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
      <aside className={`sidebar${drawerOpen ? " open" : ""}`} aria-label={t("nav")}>
        <div className="drawer-head">
          <span className="drawer-title">{t("appTitle")}</span>
          <button
            type="button"
            className="abtn drawer-close"
            aria-label={t("closePanel")}
            onClick={() => setDrawerOpen(false)}
          >
            {MacIcons.xmark}
          </button>
        </div>
        <nav className="sidenav" aria-label={t("folderNav")}>
          <div className="slabel">{t("tools")}</div>
          <div className="lang-row">
            <span className="sic" aria-hidden="true">{MacIcons.globe}</span>
            <label className="lang-label" htmlFor="langSelect">
              {t("language")}
            </label>
            <select
              id="langSelect"
              className="lang-select"
              aria-label={t("languageLabel")}
              value={lang}
              onChange={(e) => setLang(e.target.value as typeof lang)}
            >
              {LANG_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="snav-item"
            onClick={() => {
              closeDrawerMobile();
              setLogOpen(true);
            }}
          >
            <span className="sic">{MacIcons.log}</span>
            <span className="sname">{t("opLog")}</span>
          </button>
          <button
            type="button"
            className="snav-item"
            onClick={() => {
              closeDrawerMobile();
              setTrashOpen(true);
            }}
          >
            <span className="sic">{MacIcons.trash}</span>
            <span className="sname">{t("trash")}</span>
          </button>
          <div className="slabel">{t("browse")}</div>
          <button
            type="button"
            className={`snav-item${dirPath === "" ? " on" : ""}`}
            onClick={() => {
              closeDrawerMobile();
              if (dirPath !== "") navigate("");
            }}
          >
            <span className="sic">{MacIcons.house}</span>
            <span className="sname">{t("home")}</span>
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
              <span className="sic"><FileIcon kind="folder" size={21} /></span>
              <span className="sname">{f.name}</span>
            </button>
          ))}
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
            title={t("openMenu")}
            aria-label={t("openMenu")}
            onClick={() => {
              if (window.innerWidth > 760) setDrawerCollapsed((v) => !v);
              else setDrawerOpen((v) => !v);
            }}
          >
            {MacIcons.menu}
          </button>
          <span className="search appbar-search">
            <span className="search-ic" aria-hidden="true">{MacIcons.search}</span>
            <input
              type="search"
              placeholder={t("searchPlaceholder")}
              aria-label={t("search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </span>
          <div className="appbar-center toolbar" role="toolbar" aria-label={t("toolbar")}>
            <button
              type="button"
              className="tbtn"
              title={t("newFolder")}
              aria-label={t("newFolder")}
              onClick={() => openCreate("folder")}
            >
              {MacIcons.newFolder}
            </button>
            <button
              type="button"
              className="tbtn"
              title={t("upload")}
              aria-label={t("upload")}
              onClick={() => fileInputRef.current?.click()}
            >
              {MacIcons.upload}
            </button>
            <button
              type="button"
              className="tbtn"
              title={t("undo")}
              aria-label={t("undo")}
              disabled={!canUndo}
              onClick={doUndo}
            >
              {MacIcons.undo}
            </button>
            <button
              type="button"
              className="tbtn"
              title={t("delete")}
              aria-label={t("delete")}
              disabled={selected.length === 0}
              onClick={() => setDeleteTargets([...selected])}
            >
              {MacIcons.trash}
            </button>
            <button
              type="button"
              className="tbtn"
              title={t("copy")}
              aria-label={t("copy")}
              disabled={selected.length === 0}
              onClick={() => setClipboardFromSelection("copy")}
            >
              {MacIcons.copy}
            </button>
            <button
              type="button"
              className="tbtn"
              title={t("cut")}
              aria-label={t("cut")}
              disabled={selected.length === 0}
              onClick={() => setClipboardFromSelection("cut")}
            >
              {MacIcons.scissors}
            </button>
            <button
              type="button"
              className="tbtn"
              title={t("paste")}
              aria-label={t("paste")}
              disabled={!clipboard}
              onClick={() => pasteInto(dirPath)}
            >
              {MacIcons.paste}
            </button>
            <button
              type="button"
              className="tbtn"
              title={t("move")}
              aria-label={t("move")}
              disabled={selected.length === 0}
              onClick={() => openMovePicker([...selected], "move")}
            >
              {MacIcons.move}
            </button>
          </div>
          <div className="appbar-right">
            <span className="seg" role="group" aria-label={t("viewSort")}>
              <select
                className="seg-view"
                aria-label={t("view")}
                title={t("view")}
                value={view}
                onChange={(e) => setView(e.target.value as typeof view)}
              >
                <option value="list">{t("viewList")}</option>
                <option value="grid">{t("viewGrid")}</option>
              </select>
              <select
                className="seg-sort"
                aria-label={t("sort")}
                title={t("sort")}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              >
                <option value="name">{t("sortName")}</option>
                <option value="kind">{t("sortKind")}</option>
                <option value="size">{t("sortSize")}</option>
              </select>
            </span>
            <div className="more-wrap">
              <button
                type="button"
                className="abtn"
                title={t("more")}
                aria-label={t("moreMenu")}
                aria-haspopup="true"
                onClick={(e) => {
                  e.stopPropagation();
                  setMoreOpen((v) => !v);
                }}
              >
                {MacIcons.ellipsis}
              </button>
              {moreOpen && (
                <div
                  className="more-menu show"
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="more-item"
                    disabled={!singleEntry}
                    onClick={() => {
                      setMoreOpen(false);
                      if (singleEntry) openEntry(singleEntry);
                    }}
                  >
                    {t("open")}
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
                    {t("rename")}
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
                    {t("copy")}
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
                    {t("cut")}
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
                    {t("paste")}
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
                    {t("duplicate")}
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
                    {t("moveTo")}
                  </button>
                  <button
                    type="button"
                    className="more-item"
                    disabled={selected.length === 0}
                    onClick={() => {
                      setMoreOpen(false);
                      openMovePicker([...selected], "copy");
                    }}
                  >
                    {t("copyTo")}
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
                    {t("delete")}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* ── path bar ── */}
        <nav className="pathbar" aria-label={t("path")}>
          {crumbs.map((c, i) => (
            <span key={c.path} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
              {i > 0 && <span className="sep">{MacIcons.chevronRight}</span>}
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
                {i === 0 ? MacIcons.houseSmall : <FileIcon kind="folder" size={15} />}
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
              {t("name")}
            </label>
            <span className="c-kind">{t("kind")}</span>
          </div>
        )}

        {/* ── listing ── */}
        {dirQuery.isPending ? (
          <div className="list">
            <div className="empty" style={{ display: "block" }}>
              {t("loading")}
            </div>
          </div>
        ) : dirQuery.isError ? (
          <div className="list-error">
            <div>{t("loadFailed", { msg: errText(dirQuery.error) })}</div>
            <button type="button" className="btn" onClick={() => void dirQuery.refetch()}>
              {t("retry")}
            </button>
          </div>
        ) : (
          <>
            <div className={`list${view === "grid" ? " grid" : ""}`}>
              {visible.map((entry, idx) => {
                const p = joinPath(dirPath, entry.name);
                const sel = isSel(p);
                const isFolder = entry.type === "folder";
                const meta = isFolder
                  ? t("folderItems", { count: entry.childCount })
                  : entry.size
                    ? fmtSize(entry.size)
                    : kindOf(entry, lang);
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
                      if (t.closest(".chk") || t.closest(".main")) return;
                      if (e.ctrlKey || e.metaKey) {
                        toggleSel(p, idx);
                      } else {
                        setSelected([p]);
                        setLastSelIdx(idx);
                        setFocusIdx(idx);
                      }
                    }}
                    onDoubleClick={() => openEntry(entry)}
                  >
                    <button
                      type="button"
                      className="chk"
                      aria-label={t("selectItem", { name: entry.name })}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSel(p, idx);
                      }}
                    >
                      {sel ? MacIcons.checkmark : ""}
                    </button>
                    <span className="icon"><FileIcon kind={iconKindFor(entry.name, entry.type)} size={26} /></span>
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
                    <span className="kind">{kindOf(entry, lang)}</span>
                    {isFolder && <span className="chev">{MacIcons.chevronRight}</span>}
                  </div>
                );
              })}
            </div>
            {visible.length === 0 && (
              <div className="empty" style={{ display: "block" }}>
                {entries.length ? t("noMatch") : t("emptyFolder")}
              </div>
            )}
          </>
        )}

        <div className="statusbar">
          {t("itemsCount", { count: entries.length })}
          {selected.length ? t("selectedSuffix", { count: selected.length }) : ""}
          {clipboard ? t("clipboardSuffix", { count: clipboard.paths.length }) : ""}
          {backStack.length > 0 && (
            <>
              {" · "}
              <button type="button" onClick={goBack} style={{ background: "none", border: "none", color: "var(--accent-deep)", fontWeight: 600, padding: "4px 6px", display: "inline-flex", alignItems: "center", gap: 2 }}>
                {MacIcons.chevronLeft}
                {t("prevPage")}
              </button>
            </>
          )}
          {fwdStack.length > 0 && (
            <button type="button" onClick={goFwd} style={{ background: "none", border: "none", color: "var(--accent-deep)", fontWeight: 600, padding: "4px 6px", display: "inline-flex", alignItems: "center", gap: 2 }}>
              {t("nextPage")}
              {MacIcons.chevronRight}
            </button>
          )}
          {dirPath !== "" && (
            <button
              type="button"
              onClick={() => navigate(parentPath(dirPath))}
              style={{ background: "none", border: "none", color: "var(--accent-deep)", fontWeight: 600, padding: "4px 6px", display: "inline-flex", alignItems: "center", gap: 2 }}
            >
              {MacIcons.arrowUp}
              {t("upLevel")}
            </button>
          )}
        </div>
      </div>

      <div className={`dropveil${veil ? " show" : ""}`}>{t("dropToUpload")}</div>
      <input
        type="file"
        multiple
        hidden
        ref={fileInputRef}
        aria-label={t("uploadFile")}
        onChange={(e) => {
          if (e.target.files) void handleFiles(e.target.files, dirPath);
          e.target.value = "";
        }}
      />

      {/* ── move / copy destination picker ── */}
      {movePicker && (
        <div className="overlay" onClick={(e) => {
          if (e.target === e.currentTarget) setMovePicker(null);
        }}>
          <div className="sheet">
            <h3>
              {movePicker.paths.length === 1
                ? baseName(movePicker.paths[0] ?? "")
                : t("itemsCount", { count: movePicker.paths.length })}
            </h3>
            <p>{movePicker.mode === "copy" ? t("pickerCopyTitle") : t("pickerMoveTitle")}</p>
            <p>{t("pickerHint")}</p>
            <div className="picker-path">
              <span className="picker-cur">{displayPath(pickerDir, lang)}</span>
              {pickerDir !== "" && (
                <button
                  type="button"
                  className="picker-up"
                  onClick={() => setPickerDir(parentPath(pickerDir))}
                >
                  {MacIcons.arrowUp}
                  {t("pickerUp")}
                </button>
              )}
            </div>
            <div className="opts">
              {pickerQuery.isPending && <p style={{ padding: "8px 6px" }}>{t("loading")}</p>}
              {pickerQuery.isError && (
                <p style={{ padding: "8px 6px" }}>{t("loadFailed", { msg: errText(pickerQuery.error) })}</p>
              )}
              {(pickerQuery.data?.entries ?? [])
                .filter((en) => en.type === "folder")
                .filter((en) => !movePicker.paths.includes(joinPath(pickerDir, en.name)))
                .sort((a, b) => a.name.localeCompare(b.name, localeOf(lang)))
                .map((en) => {
                  const childPath = joinPath(pickerDir, en.name);
                  return (
                    <div key={en.name} className="picker-row">
                      <button
                        type="button"
                        className="picker-enter"
                        aria-label={t("pickerEnter", { name: en.name })}
                        onClick={() => setPickerDir(childPath)}
                      >
                        <span className="picker-ic"><FileIcon kind="folder" size={21} /></span>
                        <span className="picker-name">{en.name}</span>
                        <span className="picker-chev">{MacIcons.chevronRight}</span>
                      </button>
                    </div>
                  );
                })}
              {pickerQuery.data &&
                pickerQuery.data.entries.filter((en) => en.type === "folder").length === 0 && (
                  <p style={{ padding: "8px 6px" }}>{t("pickerNoSub")}</p>
                )}
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn-ghost" onClick={() => setMovePicker(null)}>
                {t("cancel")}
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
                {movePicker.mode === "copy" ? t("copyHere") : t("moveHere")}
              </button>
            </div>
            {movePicker.mode === "move" && pickerDir === dirPath && (
              <p style={{ paddingTop: 8 }}>{t("pickerAlreadyHere")}</p>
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
            <h3>{form.mode === "create" ? t("createTitle") : t("renameTitle")}</h3>
            <p>
              {form.mode === "rename"
                ? displayPath(form.target, lang)
                : t("createIn", { path: displayPath(dirPath, lang) })}
            </p>
            {form.mode === "create" && (
              <div className="kind-toggle" role="group" aria-label={t("createType")}>
                <button
                  type="button"
                  className={form.kind === "folder" ? "on" : ""}
                  aria-pressed={form.kind === "folder"}
                  onClick={() => {
                    setForm({ mode: "create", kind: "folder" });
                    setFormError("");
                  }}
                >
                  <FileIcon kind="folder" size={19} /> {t("folder")}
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
                  <FileIcon kind="file" size={19} /> {t("file")}
                </button>
              </div>
            )}
            <input
              {...FIELDS.createEntry.name}
              type="text"
              className="dialog-input"
              autoComplete="off"
              aria-label={t("name")}
              autoFocus
              placeholder={
                form.mode === "create" && form.kind === "folder"
                  ? t("newFolderPlaceholder")
                  : form.mode === "create"
                    ? t("newFilePlaceholder")
                    : t("namePlaceholder")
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
                  <label htmlFor="createExtInput">{t("ext")}</label>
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
                  {t("extHint")}
                </p>
                {formName.trim() !== "" && (
                  <p className="final-name">
                    {t("willCreate", { name: composedFileName(formName, formExt) ?? t("extInvalidInline") })}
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
                {t("cancel")}
              </button>
              <button type="submit" className="btn-edit">
                {form.mode === "rename" ? t("save") : t("create")}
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
                : t("deleteItems", { count: deleteTargets.length })}
            </h3>
            {deleteTargets.length > 1 && (
              <div className="names">{deleteTargets.map((p) => baseName(p)).join("、")}</div>
            )}
            <p>{t("deleteConfirm")}</p>
            <div className="sheet-actions">
              <button type="button" className="btn-ghost" onClick={() => setDeleteTargets(null)}>
                {t("cancel")}
              </button>
              <button type="button" className="btn-danger" onClick={confirmDelete}>
                {t("delete")}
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
      {trashOpen && <TrashPanel onClose={() => setTrashOpen(false)} />}

      {/* ── toast ── */}
      {toast && (
        <div className="toast show" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={doUndo}>
              {t("undo")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
