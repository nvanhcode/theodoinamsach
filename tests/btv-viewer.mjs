import assert from "node:assert/strict";
import { build } from "vite";
await build({
  configFile: false,
  logLevel: "error",
  build: {
    ssr: "lib/btv-viewer.ts",
    outDir: ".sites-runtime/btv-viewer",
    rollupOptions: { output: { entryFileNames: "viewer.mjs" } },
  },
});
const v = await import("../.sites-runtime/btv-viewer/viewer.mjs");
const now = new Date("2026-12-30T03:00:00Z");
const task = (id, extra) => ({
  id,
  title: "Nhiệm vụ " + id,
  month: "2026-12",
  unit: "a",
  partners: [],
  status: "assigned",
  progress: 0,
  assignedDate: "2026-12-01",
  due: "2027-01-30",
  originalDue: "2027-01-30",
  ...extra,
});
const data = {
  settings: { warningDays: 3 },
  units: [
    { id: "a", name: "Ủy ban nhân dân", order: 1 },
    { id: "b", name: "Đoàn Thanh niên", order: 2 },
  ],
  documents: [{ id: "d", number: "48-TB/ĐU", type: "Thông báo" }],
  reports: [
    { id: "r1", taskId: "review", state: "submitted", progress: 100 },
    { id: "r2", taskId: "review", state: "returned", progress: 50 },
    { id: "r3", taskId: "on", state: "draft", progress: 90 },
  ],
  tasks: [
    task("on", { partners: ["b"] }),
    task("today", { due: "2026-12-30" }),
    task("two", { due: "2027-01-01" }),
    // Official rule: "soon" needs at most 3 × 24h to the end of the due day.
    task("three", { due: "2027-01-02" }),
    task("late5", { due: "2026-12-25", documentId: "d", unit: "b" }),
    task("late40", { due: "2026-11-20", originalDue: "2026-11-01" }),
    task("review", { status: "review", due: "2026-12-20", partners: ["b"] }),
    task("doneOk", {
      status: "done",
      progress: 100,
      completed: "2026-12-10T00:00:00Z",
    }),
    task("doneLate", {
      status: "done",
      progress: 100,
      due: "2026-12-05",
      completed: "2026-12-10T00:00:00Z",
    }),
    task("nodue", { due: "" }),
    task("paused", { status: "paused" }),
    task("cancelled", { status: "cancelled" }),
    task("old", { month: "2025-11", due: "2025-11-30" }),
    task("oldDone", { month: "2025-11", status: "done" }),
    task("moved", { month: "2026-10", due: "2026-10-30" }),
    task("carry", { month: "2026-12", rootId: "moved", due: "2027-01-20" }),
  ],
};
const rows = v.viewerRows(data, now);
const f = v.emptyFilters;
const base = v.baseRows(rows, f, now);
const ids = (list) => list.map((r) => r.id).sort();
assert(!ids(base).includes("oldDone"));
assert(ids(base).includes("old"));
assert(!ids(base).includes("moved"), "carried task counted once");
const s = v.summarize(base);
assert.equal(
  s.total,
  s.done + s.onTime + s.soon + s.overdue + s.noDue + s.paused + s.cancelled,
);
assert.equal(s.soon, 2);
assert.equal(s.overdue, 4);
assert.equal(s.pending, 1);
assert.equal(s.doneOnTime, 1);
assert.equal(s.doneLate, 1);
assert.equal(s.noDue, 1);
const status = (key, flag) => ids(base.filter((r) => v.matches(r, key, flag)));
assert.deepEqual(status("overdue1"), ["late5"]);
assert.deepEqual(status("overdue8"), ["review"]);
assert.deepEqual(status("overdue31"), ["late40", "old"]);
assert.deepEqual(status("today"), ["today"]);
assert.deepEqual(status("", "extended"), ["late40"]);
assert(status("", "noReport").includes("on"), "a draft is not a report");
assert(!status("", "noReport").includes("review"));
assert.equal(rows.find((r) => r.id === "review").reportedDone, true);
assert.equal(rows.find((r) => r.id === "moved").carriedTo, "2026-12");
console.log("PASS groups reconcile, overlaps, carry-over and backlog");

for (const q of ["ủy ban", "UY BAN", "uy ban nhan dan"])
  assert(v.baseRows(rows, { ...f, q }, now).some((r) => r.id === "today"));
assert.deepEqual(ids(v.baseRows(rows, { ...f, number: "48-tb/du" }, now)), [
  "late5",
]);
assert.deepEqual(ids(v.baseRows(rows, { ...f, partner: "b" }, now)), [
  "on",
  "review",
]);
assert.deepEqual(
  ids(v.baseRows(rows, { ...f, year: "2026", month: "10" }, now)),
  ["moved"],
);
assert.deepEqual(ids(v.baseRows(rows, { ...f, year: "2025" }, now)), [
  "old",
  "oldDone",
]);
console.log("PASS accent-insensitive search and combined period filters");

const units = v.unitRows(base, data.units);
for (const key of ["total", "done", "overdue", "soon", "pending", "running"])
  assert.equal(
    units.reduce((n, u) => n + u[key], 0),
    s[key],
    key,
  );
assert.equal(
  v.monthRows(base).reduce((n, m) => n + m.total, 0),
  s.total,
);
const sorted = v.sortRows(base, "", 1).map((r) => r.id);
assert.equal(sorted[0], "old");
assert(sorted.indexOf("today") < sorted.indexOf("two"));
assert(sorted.indexOf("three") < sorted.indexOf("doneOk"));
console.log("PASS unit and month totals match, default priority order");
