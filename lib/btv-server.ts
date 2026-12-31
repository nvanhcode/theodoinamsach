import { VIEWER_ROLE, canSee, has } from "./domain";
import { canReadTaskComment } from "./comment-access";
import { canReadReport } from "./report-access";
import { all, check, now, record, records } from "./server";

/**
 * Everything the read-only role may call. Any other route or method is
 * refused before it runs, so routes added later are denied by default.
 * POST "me" only extends the session of somebody actively using the page.
 */
const allowed = new Set([
  "GET me",
  "POST me",
  "GET logout",
  "POST logout",
  "GET data",
  "GET btv-task",
  "GET file",
  "GET logo",
]);
export function guardViewer(u: any, method: string, path: string) {
  check(
    !has(u, VIEWER_ROLE) || allowed.has(method + " " + path),
    "Tài khoản Ban Thường vụ chỉ được xem, không được thực hiện thao tác này.",
    403,
  );
}

const pick = (source: any, keys: string[]) =>
  Object.fromEntries(
    keys.filter((k) => source?.[k] !== undefined).map((k) => [k, source[k]]),
  );
const taskKeys = [
  "id",
  "title",
  "documentId",
  "month",
  "group",
  "unit",
  "partners",
  "owner",
  "leader",
  "field",
  "assignedDate",
  "assignedTime",
  "draftSentDate",
  "due",
  "originalDue",
  "priority",
  "target",
  "quantity",
  "measure",
  "output",
  "milestones",
  "note",
  "type",
  "status",
  "progress",
  "rootId",
  "previousId",
  "completed",
  "result",
  "difficulty",
  "proposal",
  "lastReport",
  "evidenceIds",
  "updated",
];
const reportKeys = [
  "id",
  "taskId",
  "unit",
  "month",
  "periodKey",
  "result",
  "progress",
  "quantity",
  "product",
  "difficulty",
  "proposal",
  "state",
  "submitted",
  "reviewer",
  "reviewed",
  "reason",
  "reviewNote",
  "updated",
];
const documentKeys = [
  "id",
  "number",
  "title",
  "issued",
  "issuer",
  "type",
  "content",
  "month",
  "signer",
  "updated",
];

/** The "data" payload: visible records only, reduced to the fields shown. */
export async function viewerData(u: any) {
  const tasks = (await records("task")).filter((t: any) => canSee(u, t));
  const taskById = new Map<string, any>(tasks.map((t: any) => [t.id, t]));
  const reports = (await records("report")).filter(
    (r: any) =>
      taskById.has(r.taskId) && canReadReport(u, taskById.get(r.taskId), r),
  );
  const documents = (await records("document")).filter(
    (d: any) => !d.restricted || d.allowedUsers?.includes(u.id),
  );
  const reportTask = new Map(reports.map((r: any) => [r.id, r.taskId]));
  const documentIds = new Set(documents.map((d: any) => d.id));
  const evidenceTask = new Map<string, string>();
  for (const t of tasks)
    for (const fid of t.evidenceIds || []) evidenceTask.set(fid, t.id);
  const files = (await all("SELECT * FROM files"))
    .map((f: any) => ({
      ...pick(f, ["id", "parent_id", "name", "mime", "size", "created"]),
      taskId:
        reportTask.get(f.parent_id) ||
        evidenceTask.get(f.id) ||
        (taskById.has(f.parent_id) ? f.parent_id : undefined),
      documentId: documentIds.has(f.parent_id) ? f.parent_id : undefined,
    }))
    .filter((f: any) => f.taskId || f.documentId);
  return {
    user: u,
    generatedAt: now(),
    tasks: tasks.map((t: any) => pick(t, taskKeys)),
    reports: reports.map((r: any) => pick(r, reportKeys)),
    documents: documents.map((d: any) => pick(d, documentKeys)),
    units: (await records("unit")).map((x: any) =>
      pick(x, ["id", "name", "group", "active", "order", "parentUnitId"]),
    ),
    settings: pick(await record("settings"), [
      "title",
      "organization",
      "city",
      "color",
      "day",
      "hour",
      "warningDays",
      "pageSize",
      "logo",
      "sessionMinutes",
    ]),
    files,
    notices: [],
    milestones: [],
    periods: [],
    users: [],
  };
}

const parse = (s: any) => {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};
const workflow: Record<string, string> = {
  "Quy trình: assign": "Phê duyệt giao việc",
  "Quy trình: pause": "Tạm dừng nhiệm vụ",
  "Quy trình: resume": "Tiếp tục thực hiện",
  "Quy trình: cancel": "Kết thúc / hủy nhiệm vụ",
};

/**
 * Timeline of one task, built from the task, its audit trail and comments.
 * Raw audit rows are never returned: they hold drafts and internal fields.
 */
export async function viewerTimeline(u: any, taskId: string) {
  const task = await record(taskId);
  check(
    task?.kind === "task" && canSee(u, task),
    "Không tìm thấy nhiệm vụ hoặc không có quyền.",
    404,
  );
  const root = task.rootId || task.id;
  // A task carried over to later months is stored once per month.
  const chain = (await records("task")).filter(
    (t: any) =>
      (t.rootId || t.id) === root && t.month <= task.month && canSee(u, t),
  );
  const chainIds = chain.map((t: any) => t.id);
  const units = new Map(
    (await records("unit")).map((x: any) => [x.id, x.name]),
  );
  const reports = (await records("report")).filter((r: any) =>
    chainIds.includes(r.taskId),
  );
  const events: any[] = [];
  const add = (time: string, type: string, title: string, extra: any = {}) =>
    time && events.push({ time, type, title, ...extra });

  for (const t of chain) {
    if (t.assignedDate)
      add(
        new Date(
          t.assignedDate + "T" + (t.assignedTime || "00:00") + ":00+07:00",
        ).toISOString(),
        "assign",
        "Giao nhiệm vụ",
        { dateOnly: !t.assignedTime },
      );
    if (t.status === "done" && t.completed)
      add(t.completed, "done", "Hoàn thành nhiệm vụ");
  }

  const targets = [...chainIds, ...reports.map((r: any) => r.id)];
  for (let i = 0; i < targets.length; i += 100) {
    const ids = targets.slice(i, i + 100);
    const rows = await all(
      `SELECT actor,action,target,before,after,time FROM audit WHERE target IN (${ids.map(() => "?").join(",")})`,
      ...ids,
    );
    for (const row of rows) {
      const before = parse(row.before);
      const after = parse(row.after);
      if (!after) continue;
      if (after.taskId) {
        const unit = units.get(after.unit) || "";
        if (after.state === "submitted" && before?.state !== "confirmed")
          add(row.time, "report", "Đơn vị báo cáo kết quả", {
            actor: unit,
            progress: after.progress,
            text: after.result,
          });
        else if (after.state === "submitted")
          add(row.time, "return", "Hủy xác nhận báo cáo", { actor: row.actor });
        else if (after.state === "confirmed")
          add(row.time, "confirm", "Phê duyệt kết quả báo cáo", {
            actor: row.actor,
            progress: after.progress,
            text: after.reviewNote,
          });
        else if (after.state === "returned" && before?.state === "submitted")
          add(row.time, "return", "Yêu cầu bổ sung báo cáo", {
            actor: row.actor,
            text: after.reason,
          });
        continue;
      }
      if (["draft", "pending"].includes(after.status)) continue;
      if (row.target !== root && !before)
        add(row.time, "carry", "Chuyển tiếp sang tháng " + after.month, {
          actor: row.actor,
          text: after.reason,
        });
      if (workflow[row.action])
        add(row.time, "workflow", workflow[row.action], {
          actor: row.actor,
          text: /pause|cancel/.test(row.action) ? after.reason : "",
        });
      if (before?.due && after.due && before.due !== after.due)
        add(
          row.time,
          "extend",
          after.due > before.due
            ? "Gia hạn thời gian hoàn thành"
            : "Điều chỉnh thời hạn hoàn thành",
          {
            actor: row.actor,
            fromDue: before.due,
            toDue: after.due,
            text: after.reason,
          },
        );
      if (before?.unit && after.unit && before.unit !== after.unit)
        add(row.time, "workflow", "Điều chỉnh đơn vị chủ trì", {
          actor: row.actor,
          text: `${units.get(before.unit) || "—"} → ${units.get(after.unit) || "—"}`,
        });
    }
  }

  for (const c of await records("comment")) {
    const owner = chain.find((t: any) => t.id === c.taskId);
    if (owner && canReadTaskComment(u, owner, c))
      add(
        c.updated,
        c.type === "direction" ? "direction" : "comment",
        c.type === "direction" ? "Ý kiến chỉ đạo" : "Thông tin phối hợp",
        { actor: c.unitName || c.author, text: c.text },
      );
  }
  events.sort((a, b) => a.time.localeCompare(b.time));
  return { events };
}
