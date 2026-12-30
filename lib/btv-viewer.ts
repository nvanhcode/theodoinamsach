import { completionTiming, deadlineState, localDate } from "./domain";
import {
  completionPercentage,
  isGivenWork,
  taskBucket,
} from "./progress-summary";

/**
 * Figures for the Standing Committee dashboard. Everything is derived from the
 * official rules in domain.ts / progress-summary.ts; this file only splits
 * "Đang thực hiện" into still on time / nearly due and scopes by period.
 */
export type ViewerGroup =
  | "done"
  | "onTime"
  | "soon"
  | "overdue"
  | "noDue"
  | "paused"
  | "cancelled"
  | "notAssigned";

export const groupLabels: Record<ViewerGroup, string> = {
  done: "Đã hoàn thành",
  onTime: "Trong hạn",
  soon: "Sắp đến hạn",
  overdue: "Quá hạn",
  noDue: "Không có thời hạn",
  paused: "Tạm dừng",
  cancelled: "Kết thúc / hủy",
  notAssigned: "Chưa giao",
};

const day = 86400000;
const validDay = (value: any) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value));

/** Calendar days (Vietnam) until the current due date; negative = overdue. */
export function daysLeft(t: any, now = new Date()) {
  if (!validDay(t.due)) return null;
  return Math.round((Date.parse(t.due) - Date.parse(localDate(now))) / day);
}

export function viewerGroup(
  t: any,
  now = new Date(),
  warningDays = 3,
): ViewerGroup {
  const bucket = taskBucket(t, now, warningDays);
  if (bucket !== "activeWork" && bucket !== "overdue") return bucket;
  if (!validDay(t.due)) return "noDue";
  if (bucket === "overdue") return "overdue";
  return deadlineState(t, now, warningDays) === "soon" ? "soon" : "onTime";
}

export type ViewerRow = {
  task: any;
  id: string;
  group: ViewerGroup;
  days: number | null;
  active: boolean;
  /** Reported and waiting for confirmation; overlaps the deadline groups. */
  pending: boolean;
  /** The unit already reported 100%, but nobody has confirmed it. */
  reportedDone: boolean;
  noReport: boolean;
  extended: boolean;
  timing: "early" | "onDay" | "late" | "";
  hasProgress: boolean;
  progress: number;
  carriedTo: string;
  document: any;
  unitName: string;
  partnerNames: string[];
  text: string;
};

export const plain = (value: any) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export function viewerRows(data: any, now = new Date()): ViewerRow[] {
  const warningDays = data.settings?.warningDays ?? 3;
  const names = new Map<string, string>(
    data.units.map((u: any) => [u.id, u.name]),
  );
  const documents = new Map<string, any>(
    data.documents.map((d: any) => [d.id, d]),
  );
  const reports = new Map<string, any[]>();
  for (const r of data.reports) {
    if (r.state === "draft") continue;
    reports.set(r.taskId, [...(reports.get(r.taskId) || []), r]);
  }
  const latestMonth = new Map<string, string>();
  for (const t of data.tasks) {
    const root = t.rootId || t.id;
    if (t.month > (latestMonth.get(root) || "")) latestMonth.set(root, t.month);
  }
  return data.tasks.map((t: any) => {
    const own = reports.get(t.id) || [];
    const group = viewerGroup(t, now, warningDays);
    const active = ["onTime", "soon", "overdue", "noDue"].includes(group);
    const document = documents.get(t.documentId) || null;
    const partnerNames = (t.partners || [])
      .map((id: string) => names.get(id))
      .filter(Boolean);
    const pending = t.status === "review";
    const latest = latestMonth.get(t.rootId || t.id) || t.month;
    return {
      task: t,
      id: t.id,
      group,
      days: daysLeft(t, now),
      active,
      pending,
      reportedDone:
        pending &&
        own.some((r) => r.state === "submitted" && Number(r.progress) >= 100),
      noReport: active && !own.length,
      extended:
        validDay(t.originalDue) && validDay(t.due) && t.due > t.originalDue,
      timing: completionTiming(t)?.state || "",
      hasProgress:
        group === "done" ||
        Number(t.progress) > 0 ||
        own.some((r) => r.state === "confirmed"),
      progress: Number(t.progress) || 0,
      carriedTo: latest > t.month ? latest : "",
      document,
      unitName: names.get(t.unit) || "Chưa có thông tin",
      partnerNames,
      text: plain(
        [
          t.title,
          t.output,
          document?.number,
          document?.title,
          names.get(t.unit),
          ...partnerNames,
          t.leader,
          t.owner,
        ].join(" "),
      ),
    };
  });
}

export const emptyFilters = {
  q: "",
  number: "",
  docType: "",
  documentId: "",
  unit: "",
  partner: "",
  leader: "",
  owner: "",
  status: "",
  flag: "",
  year: "",
  quarter: "",
  month: "",
  from: "",
  to: "",
};
export type ViewerFilters = typeof emptyFilters;

/**
 * Period scope. Default: every task of the current year plus work left
 * unfinished from earlier years. A task carried over to later months exists
 * once per month, so only its latest copy inside the period is counted.
 */
export function scopeRows(
  rows: ViewerRow[],
  f: ViewerFilters,
  now = new Date(),
) {
  const current = localDate(now).slice(0, 4);
  const range = !!(f.from || f.to);
  const inPeriod = rows.filter(({ task: t, group }) => {
    const month = String(t.month || "");
    if (f.from && !(t.assignedDate >= f.from)) return false;
    if (f.to && !(t.assignedDate <= f.to)) return false;
    if (f.year === "all" || (range && !f.year)) return byMonth(month, f);
    const year = f.year || current;
    if (month.startsWith(year)) return byMonth(month, f);
    return (
      !f.year &&
      !f.quarter &&
      !f.month &&
      month.slice(0, 4) < year &&
      isGivenWork(t) &&
      group !== "done"
    );
  });
  const latest = new Map<string, ViewerRow>();
  for (const row of inPeriod) {
    const root = row.task.rootId || row.id;
    const known = latest.get(root);
    if (!known || row.task.month > known.task.month) latest.set(root, row);
  }
  return [...latest.values()];
}
const byMonth = (month: string, f: ViewerFilters) =>
  (!f.month || month.slice(5) === f.month) &&
  (!f.quarter || Math.ceil(Number(month.slice(5)) / 3) === Number(f.quarter));

/** Every filter except status/flag: the basis of cards, charts and tables. */
export function baseRows(
  rows: ViewerRow[],
  f: ViewerFilters,
  now = new Date(),
) {
  const q = plain(f.q);
  const number = plain(f.number);
  return scopeRows(rows, f, now).filter(
    (r) =>
      (!q || r.text.includes(q)) &&
      (!number || plain(r.document?.number).includes(number)) &&
      (!f.docType || r.document?.type === f.docType) &&
      (!f.documentId || r.task.documentId === f.documentId) &&
      (!f.unit || r.task.unit === f.unit) &&
      (!f.partner || (r.task.partners || []).includes(f.partner)) &&
      (!f.leader || r.task.leader === f.leader) &&
      (!f.owner || r.task.owner === f.owner),
  );
}

export const statusOptions: [string, string][] = [
  ["done", "Đã hoàn thành"],
  ["doneOnTime", "Hoàn thành đúng hạn"],
  ["doneLate", "Hoàn thành quá hạn"],
  ["running", "Đang thực hiện (chưa quá hạn)"],
  ["onTime", "Đang thực hiện trong hạn"],
  ["soon", "Sắp đến hạn"],
  ["today", "Đến hạn hôm nay"],
  ["overdue", "Quá hạn"],
  ["overdue1", "Quá hạn từ 01 đến 07 ngày"],
  ["overdue8", "Quá hạn từ 08 đến 15 ngày"],
  ["overdue16", "Quá hạn từ 16 đến 30 ngày"],
  ["overdue31", "Quá hạn trên 30 ngày"],
  ["noDue", "Không có thời hạn"],
  ["paused", "Tạm dừng"],
  ["cancelled", "Kết thúc / hủy"],
];
export const flagOptions: [string, string][] = [
  ["pending", "Chờ phê duyệt"],
  ["noReport", "Chưa có báo cáo tiến độ"],
  ["extended", "Đã gia hạn, chưa hoàn thành"],
];

export function matches(r: ViewerRow, status: string, flag = "") {
  const late = r.group === "overdue" ? -(r.days ?? 0) : 0;
  const statusOk =
    !status ||
    (status === "doneOnTime"
      ? r.group === "done" && ["early", "onDay"].includes(r.timing)
      : status === "doneLate"
        ? r.group === "done" && r.timing === "late"
        : status === "running"
          ? ["onTime", "soon", "noDue"].includes(r.group)
          : status === "today"
            ? r.active && r.days === 0
            : status === "overdue1"
              ? late >= 1 && late <= 7
              : status === "overdue8"
                ? late >= 8 && late <= 15
                : status === "overdue16"
                  ? late >= 16 && late <= 30
                  : status === "overdue31"
                    ? late > 30
                    : r.group === status);
  return (
    statusOk &&
    (!flag ||
      (flag === "pending"
        ? r.pending
        : flag === "noReport"
          ? r.noReport
          : r.extended && r.active))
  );
}

export function summarize(rows: ViewerRow[]) {
  const count = (status: string, flag = "") =>
    rows.filter((r) => matches(r, status, flag)).length;
  const given = rows.filter((r) => isGivenWork(r.task)).length;
  const done = count("done");
  return {
    total: rows.length,
    given,
    done,
    doneOnTime: count("doneOnTime"),
    doneLate: count("doneLate"),
    running: count("running"),
    onTime: count("onTime"),
    soon: count("soon"),
    overdue: count("overdue"),
    noDue: count("noDue"),
    paused: count("paused"),
    cancelled: count("cancelled"),
    pending: count("", "pending"),
    /** Official completion rate: finished / work handed over. */
    rate: completionPercentage(done, given),
  };
}
export type ViewerSummary = ReturnType<typeof summarize>;

/** One row per lead unit, so a task with partners is counted exactly once. */
export function unitRows(rows: ViewerRow[], units: any[]) {
  const grouped = new Map<string, ViewerRow[]>();
  for (const r of rows)
    grouped.set(r.task.unit, [...(grouped.get(r.task.unit) || []), r]);
  const known = new Map(units.map((u: any) => [u.id, u]));
  const list = [...grouped].map(([id, own]) => ({
    id,
    name: (known.get(id)?.name as string) || "Chưa có thông tin",
    order: Number(known.get(id)?.order) || 0,
    ...summarize(own),
    rank: null as number | null,
  }));
  // Equal rates share a rank. This orders the official completion rate only.
  for (const u of list)
    if (u.rate !== null)
      u.rank =
        1 + list.filter((x) => x.rate !== null && x.rate > u.rate!).length;
  return list.sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name, "vi"),
  );
}
export type UnitRow = ReturnType<typeof unitRows>[number];

export function monthRows(rows: ViewerRow[]) {
  const months = [...new Set(rows.map((r) => String(r.task.month)))].sort();
  return months.map((month) => ({
    month,
    label: `${month.slice(5)}/${month.slice(0, 4)}`,
    ...summarize(rows.filter((r) => r.task.month === month)),
  }));
}

const groupOrder: ViewerGroup[] = [
  "overdue",
  "soon",
  "onTime",
  "noDue",
  "paused",
  "done",
  "cancelled",
  "notAssigned",
];
/** Longest overdue first, then due today, nearly due, running and finished. */
export function compareDefault(a: ViewerRow, b: ViewerRow) {
  return (
    groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) ||
    String(a.task.due || "9999").localeCompare(String(b.task.due || "9999")) ||
    String(a.task.title).localeCompare(String(b.task.title), "vi")
  );
}
export function sortRows(rows: ViewerRow[], key: string, dir: 1 | -1) {
  const list = [...rows].sort(compareDefault);
  if (!key) return list;
  const value = (a: ViewerRow, b: ViewerRow) =>
    key === "due"
      ? String(a.task.due || "9999").localeCompare(String(b.task.due || "9999"))
      : key === "progress"
        ? (a.hasProgress ? a.progress : -1) - (b.hasProgress ? b.progress : -1)
        : key === "unit"
          ? a.unitName.localeCompare(b.unitName, "vi")
          : groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group);
  return list.sort((a, b) => dir * value(a, b));
}

export function daysLabel(r: ViewerRow) {
  if (r.group === "done")
    return r.timing === "late"
      ? "Hoàn thành quá hạn"
      : r.timing
        ? "Hoàn thành đúng hạn"
        : "Đã hoàn thành";
  if (!r.active) return "—";
  if (r.days === null) return "Không có thời hạn";
  return r.days < 0
    ? `Quá hạn ${-r.days} ngày`
    : r.days === 0
      ? "Đến hạn hôm nay"
      : `Còn ${r.days} ngày`;
}
