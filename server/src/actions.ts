// Actions for 檔案瀏覽器（後端版）.
//
// All real disk work goes through privileged functions (server/src/
// privileged.ts) because action code cannot import node:fs. Every
// mutating action and every explicit validation run writes a row to the
// op_log table — that is the log the user asked for. Lint/validation
// rules live in ./lint.ts.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { desc } from "drizzle-orm";
import * as schema from "./schema";
import { FsContracts } from "@space/privileged";
import { lintContent, type LintIssue } from "./lint";

const pathArg = z.string().max(1024);
const nameArg = z.string().min(1).max(255);

const entryShape = z.object({
  name: z.string(),
  type: z.enum(["file", "folder"]),
  size: z.number(),
  childCount: z.number(),
  mtime: z.string(),
});

const issueShape = z.object({
  line: z.number(),
  severity: z.enum(["error", "warning", "info"]),
  rule: z.string(),
  message: z.string(),
});

const okResponse = z.object({ ok: z.literal(true) });

function checkName(name: string): void {
  if (name.trim().length === 0) throw new Error("名稱不可空白");
  if (name.includes("/") || name.includes("\0")) throw new Error("名稱不合法");
  if (name === "." || name === "..") throw new Error("名稱不合法");
  if (name.startsWith(".")) throw new Error("名稱不可用 . 開頭");
}

function displayPath(p: string): string {
  return p === "" ? "主目錄" : `主目錄/${p}`;
}

async function logOp(
  ctx: Ctx,
  op: string,
  path: string,
  detail: string,
  ok: boolean,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db.insert(schema.opLog).values({
    op,
    path: displayPath(path),
    detail,
    ok: ok ? 1 : 0,
  });
}

/** Run a privileged call, logging success or failure, then return/throw. */
async function logged<T>(
  ctx: Ctx,
  op: string,
  path: string,
  detail: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    const result = await run();
    await logOp(ctx, op, path, detail, true);
    return result;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await logOp(ctx, op, path, `${detail}（失敗：${message}）`, false).catch(() => {});
    throw e;
  }
}

function lintSummary(issues: LintIssue[]): { errors: number; warnings: number } {
  return {
    errors: issues.filter((i) => i.severity === "error").length,
    warnings: issues.filter((i) => i.severity === "warning").length,
  };
}

export const Actions = {
  listDir: defineAction({
    description: "Lists one directory of the user's real home folder (folders and files, hidden entries excluded).",
    request: z.object({ path: pathArg }),
    response: z.object({ entries: z.array(entryShape) }),
    privileged: [FsContracts.listDir],
    async handler(ctx, args) {
      return ctx.executePrivileged(FsContracts.listDir, { path: args.path });
    },
  }),

  listFolders: defineAction({
    description: "Lists every browsable folder path under the home folder, for the move/copy destination picker.",
    request: z.object({}),
    response: z.object({ folders: z.array(z.string()) }),
    privileged: [FsContracts.listFolders],
    async handler(ctx) {
      return ctx.executePrivileged(FsContracts.listFolders, {});
    },
  }),

  readFile: defineAction({
    description: "Reads one real file: text content, image data, or binary metadata depending on kind.",
    request: z.object({ path: pathArg.min(1) }),
    response: z.object({
      kind: z.enum(["text", "image", "binary"]),
      content: z.string().nullable(),
      dataBase64: z.string().nullable(),
      mime: z.string(),
      size: z.number(),
      mtime: z.string(),
    }),
    privileged: [FsContracts.readFile],
    async handler(ctx, args) {
      return ctx.executePrivileged(FsContracts.readFile, { path: args.path });
    },
  }),

  saveFile: defineAction({
    description: "Writes text content back to the real file on disk, lints the new content, and logs the save.",
    request: z.object({ path: pathArg.min(1), content: z.string().max(2500000) }),
    response: z.object({
      size: z.number(),
      mtime: z.string(),
      issues: z.array(issueShape),
      errors: z.number(),
      warnings: z.number(),
    }),
    privileged: [FsContracts.writeFile],
    async handler(ctx, args) {
      const name = args.path.split("/").pop() ?? args.path;
      const result = await logged(ctx, "save", args.path, `${name}`, () =>
        ctx.executePrivileged(FsContracts.writeFile, {
          path: args.path,
          content: args.content,
        }),
      );
      const issues = lintContent(name, args.content);
      const { errors, warnings } = lintSummary(issues);
      if (issues.length > 0) {
        await logOp(
          ctx,
          "validate",
          args.path,
          `儲存後檢查：${issues.length} 個問題（${errors} 錯誤、${warnings} 警告）`,
          errors === 0,
        );
      }
      return { ...result, issues, errors, warnings };
    },
  }),

  createEntry: defineAction({
    description: "Creates a real file or folder inside the given directory and logs it.",
    request: z.object({
      dir: pathArg,
      name: nameArg,
      kind: z.enum(["file", "folder"]),
    }),
    response: z.object({ name: z.string() }),
    privileged: [FsContracts.createEntry],
    async handler(ctx, args) {
      checkName(args.name);
      return logged(
        ctx,
        "create",
        args.dir ? `${args.dir}/${args.name}` : args.name,
        args.kind === "folder" ? "新增資料夾" : "新增檔案",
        () =>
          ctx.executePrivileged(FsContracts.createEntry, {
            dir: args.dir,
            name: args.name,
            kind: args.kind,
            content: "",
          }),
      );
    },
  }),

  renameEntry: defineAction({
    description: "Renames a real file or folder on disk and logs it.",
    request: z.object({ path: pathArg.min(1), newName: nameArg }),
    response: z.object({ name: z.string() }),
    privileged: [FsContracts.renameEntry],
    async handler(ctx, args) {
      checkName(args.newName);
      return logged(ctx, "rename", args.path, `改名為「${args.newName}」`, () =>
        ctx.executePrivileged(FsContracts.renameEntry, {
          path: args.path,
          newName: args.newName,
        }),
      );
    },
  }),

  moveEntries: defineAction({
    description: "Moves or copies real files/folders into a destination folder on disk and logs it.",
    request: z.object({
      paths: z.array(pathArg.min(1)).min(1).max(200),
      destDir: pathArg,
      mode: z.enum(["move", "copy"]),
      uniqueNames: z.boolean().default(false),
    }),
    response: z.object({ moved: z.number(), names: z.array(z.string()) }),
    privileged: [FsContracts.moveEntries],
    async handler(ctx, args) {
      const detail =
        args.mode === "move"
          ? `移動 ${args.paths.length} 個項目到 ${displayPath(args.destDir)}`
          : `複製 ${args.paths.length} 個項目到 ${displayPath(args.destDir)}`;
      return logged(ctx, args.mode, args.destDir, detail, () =>
        ctx.executePrivileged(FsContracts.moveEntries, args),
      );
    },
  }),

  deleteEntries: defineAction({
    description: "Moves real files/folders into the browser's trash folder (restorable via restoreEntries) and logs it.",
    request: z.object({ paths: z.array(pathArg.min(1)).min(1).max(200) }),
    response: z.object({
      items: z.array(z.object({ from: z.string(), trash: z.string() })),
    }),
    privileged: [FsContracts.trashEntries],
    async handler(ctx, args) {
      const detail = `刪除 ${args.paths.length} 個項目（移到垃圾桶）`;
      return logged(ctx, "delete", args.paths[0] ?? "", detail, () =>
        ctx.executePrivileged(FsContracts.trashEntries, { paths: args.paths }),
      );
    },
  }),

  restoreEntries: defineAction({
    description: "Restores items from the trash folder back to their original folders and logs it.",
    request: z.object({
      items: z
        .array(
          z.object({ trash: z.string().min(1).max(300), dir: pathArg, name: nameArg }),
        )
        .min(1)
        .max(200),
    }),
    response: z.object({ restored: z.number() }),
    privileged: [FsContracts.restoreEntries],
    async handler(ctx, args) {
      for (const item of args.items) checkName(item.name);
      return logged(ctx, "restore", "", `還原 ${args.items.length} 個項目`, () =>
        ctx.executePrivileged(FsContracts.restoreEntries, args),
      );
    },
  }),

  listTrash: defineAction({
    description: "Lists the items currently in the trash folder (deleted files/folders) with their original locations and deletion times.",
    request: z.object({}),
    response: z.object({
      items: z.array(
        z.object({
          trash: z.string(),
          name: z.string(),
          from: z.string(),
          type: z.enum(["file", "folder"]),
          size: z.number(),
          childCount: z.number(),
          deletedAt: z.string(),
        }),
      ),
    }),
    privileged: [FsContracts.listTrash],
    async handler(ctx) {
      return ctx.executePrivileged(FsContracts.listTrash, {});
    },
  }),

  purgeEntries: defineAction({
    description: "Permanently deletes selected items from the trash folder (not restorable) and logs it.",
    request: z.object({
      trashNames: z.array(z.string().min(1).max(300)).min(1).max(200),
    }),
    response: z.object({ purged: z.number() }),
    privileged: [FsContracts.purgeEntries],
    async handler(ctx, args) {
      const detail = `永久刪除垃圾桶中 ${args.trashNames.length} 個項目`;
      return logged(ctx, "purge", "", detail, () =>
        ctx.executePrivileged(FsContracts.purgeEntries, args),
      );
    },
  }),

  emptyTrash: defineAction({
    description: "Permanently deletes every item in the trash folder (not restorable) and logs it.",
    request: z.object({}),
    response: z.object({ purged: z.number() }),
    privileged: [FsContracts.emptyTrash],
    async handler(ctx) {
      return logged(ctx, "purge", "", "清空垃圾桶", () =>
        ctx.executePrivileged(FsContracts.emptyTrash, {}),
      );
    },
  }),

  uploadFile: defineAction({
    description: "Writes an uploaded file (base64) into a real directory on disk and logs it.",
    request: z.object({
      dir: pathArg,
      name: nameArg,
      dataBase64: z.string().max(12000000),
    }),
    response: z.object({ name: z.string(), size: z.number() }),
    privileged: [FsContracts.uploadFile],
    async handler(ctx, args) {
      checkName(args.name);
      return logged(
        ctx,
        "upload",
        args.dir ? `${args.dir}/${args.name}` : args.name,
        "上傳檔案",
        () => ctx.executePrivileged(FsContracts.uploadFile, args),
      );
    },
  }),

  validateFile: defineAction({
    description: "Reads a real text file, runs the linter/validator over it, logs the validation run, and returns line-addressed issues.",
    request: z.object({ path: pathArg.min(1) }),
    response: z.object({
      ok: z.boolean(),
      isText: z.boolean(),
      issues: z.array(issueShape),
      errors: z.number(),
      warnings: z.number(),
    }),
    privileged: [FsContracts.readFile],
    async handler(ctx, args) {
      const file = await ctx.executePrivileged(FsContracts.readFile, {
        path: args.path,
      });
      if (file.kind !== "text" || file.content == null) {
        await logOp(ctx, "validate", args.path, "不是文字檔，無法驗證", false);
        return { ok: false, isText: false, issues: [], errors: 0, warnings: 0 };
      }
      const name = args.path.split("/").pop() ?? args.path;
      const issues = lintContent(name, file.content);
      const { errors, warnings } = lintSummary(issues);
      await logOp(
        ctx,
        "validate",
        args.path,
        issues.length === 0
          ? "驗證通過，沒有問題"
          : `${issues.length} 個問題（${errors} 錯誤、${warnings} 警告）`,
        errors === 0,
      );
      return { ok: errors === 0, isText: true, issues, errors, warnings };
    },
  }),

  validateContent: defineAction({
    description: "Lints in-progress editor content (not yet saved) and returns line-addressed issues; not logged.",
    request: z.object({ name: nameArg, content: z.string().max(2500000) }),
    response: z.object({
      ok: z.boolean(),
      issues: z.array(issueShape),
      errors: z.number(),
      warnings: z.number(),
    }),
    async handler(_ctx, args) {
      const issues = lintContent(args.name, args.content);
      const { errors, warnings } = lintSummary(issues);
      return { ok: errors === 0, issues, errors, warnings };
    },
  }),

  listLog: defineAction({
    description: "Lists the operation log (file operations and validation runs), newest first.",
    request: z.object({ limit: z.number().int().positive().max(200).default(100) }),
    response: z.object({
      rows: z.array(
        z.object({
          id: z.number(),
          op: z.string(),
          path: z.string(),
          detail: z.string(),
          ok: z.boolean(),
          created_at: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.opLog)
        .orderBy(desc(schema.opLog.id))
        .limit(args.limit);
      return {
        rows: rows.map((row) => ({
          id: row.id,
          op: row.op,
          path: row.path,
          detail: row.detail,
          ok: row.ok === 1,
          created_at: row.createdAt.toISOString(),
        })),
      };
    },
  }),

  clearLog: defineAction({
    description: "Clears all operation log rows.",
    request: z.object({}),
    response: okResponse,
    async handler(ctx): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.opLog);
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
