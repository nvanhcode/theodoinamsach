import assert from "node:assert/strict";
import { build } from "vite";
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
await build({
  configFile: false,
  build: {
    ssr: "lib/domain.ts",
    outDir: ".sites-runtime/domain-test",
    rollupOptions: { output: { entryFileNames: "domain.mjs" } },
  },
});
const {
  reportWindow,
  reportScheduleLabel,
  weekWindow,
  reportState,
  deadlineState,
  uniqueYear,
  defaults,
  canSee,
  canReport,
  orderedGroups,
  activeReportWindow,
  completionTiming,
  completionLabel,
} = await import(
  pathToFileURL(process.cwd() + "/.sites-runtime/domain-test/domain.mjs")
);
let n = 0;
function test(name, fn) {
  fn();
  n++;
  console.log("PASS " + name);
}
test("Thứ tự nhóm đơn vị ổn định theo Khối Đảng, HĐND, UBND, MTTQ, lực lượng vũ trang", () =>
  assert.deepEqual(
    orderedGroups([
      "Lực lượng vũ trang",
      "UBND",
      "MTTQ và đoàn thể",
      "HĐND",
      "Khối Đảng",
    ]),
    ["Khối Đảng", "HĐND", "UBND", "MTTQ và đoàn thể", "Lực lượng vũ trang"],
  ));
const t = {
  id: "t",
  status: "working",
  due: "2026-10-31",
  unit: "economy",
  partners: ["party"],
  month: "2026-10",
};
const at = (s) => new Date(s);
test("Hạn 16h thứ Sáu Việt Nam", () =>
  assert.equal(
    weekWindow(at("2026-10-09T08:59:00Z"), defaults).deadline,
    "2026-10-09T09:00:00.000Z",
  ));
test("Trước hạn chưa chậm báo cáo", () =>
  assert.equal(
    reportState(t, [], at("2026-10-09T08:59:59Z"), defaults),
    "notDue",
  ));
test("Đúng 16h chưa gửi được đánh dấu chậm", () =>
  assert.equal(
    reportState(t, [], at("2026-10-09T09:00:00Z"), defaults),
    "missing",
  ));
test("Gửi trước 16h đúng hạn", () =>
  assert.equal(
    reportState(
      t,
      [
        {
          taskId: "t",
          week: "2026-10-05",
          submitted: "2026-10-09T08:59:00.000Z",
          state: "submitted",
        },
      ],
      at("2026-10-09T09:01:00Z"),
      defaults,
    ),
    "onTime",
  ));
test("Gửi đúng 16h không đạt yêu cầu trước 16h", () =>
  assert.equal(
    reportState(
      t,
      [
        {
          taskId: "t",
          week: "2026-10-05",
          submitted: "2026-10-09T09:00:00.000Z",
          state: "submitted",
        },
      ],
      at("2026-10-09T09:01:00Z"),
      defaults,
    ),
    "late",
  ));
test("Chậm báo cáo không đồng nghĩa quá hạn nhiệm vụ", () =>
  assert.equal(deadlineState(t, at("2026-10-09T09:01:00Z")), "onTime"));
test("Quá hạn nhiệm vụ độc lập báo cáo", () =>
  assert.equal(
    deadlineState({ ...t, due: "2026-10-08" }, at("2026-10-09T09:01:00Z")),
    "overdue",
  ));
test("Ngày hạn kết thúc lúc 23:59:59 Việt Nam", () => {
  assert.notEqual(
    deadlineState({ ...t, due: "2026-10-09" }, at("2026-10-09T16:59:58Z")),
    "overdue",
  );
  assert.equal(
    deadlineState({ ...t, due: "2026-10-09" }, at("2026-10-09T17:00:00Z")),
    "overdue",
  );
});
test("Cảnh báo sắp hạn", () =>
  assert.equal(deadlineState(t, at("2026-10-30T09:00:00Z")), "soon"));
test("100% chưa xác nhận không tính hoàn thành", () =>
  assert.equal(
    deadlineState({ ...t, progress: 100 }, at("2026-11-01T09:00:00Z")),
    "overdue",
  ));
test("Lũy kế không đếm trùng nhiệm vụ gốc", () =>
  assert.equal(
    uniqueYear([{ id: "t" }, { id: "carry", rootId: "t" }, { id: "other" }]),
    2,
  ));
test("Quản trị không tự vượt quyền hồ sơ hạn chế", () =>
  assert.equal(
    canSee(
      { id: "admin", roles: ["admin"] },
      { ...t, restricted: true, allowedUsers: ["other"] },
    ),
    false,
  ));
test("Phó Bí thư Thường trực được xem khối Đảng", () =>
  assert.equal(
    canSee(
      { id: "pbt", roles: ["standing"], units: [], groups: [] },
      { ...t, group: "Khối Đảng" },
    ),
    true,
  ));
test("Chủ tịch không mặc nhiên xem khối HĐND", () =>
  assert.equal(
    canSee(
      { id: "ct", roles: ["chair"], units: [], groups: [] },
      { ...t, group: "HĐND" },
    ),
    false,
  ));
test("Đơn vị phối hợp được xem nhiệm vụ nhưng không gửi báo cáo", () => {
  const partner = { id: "partner-user", roles: ["editor"], units: ["party"] };
  assert.equal(canSee(partner, t), true);
  assert.equal(canReport(partner, t), false);
});
test("Đơn vị cấp dưới được giao chủ trì có thể gửi báo cáo", () => {
  const childLead = {
    ...t,
    unit: "child-unit",
    partners: ["party"],
  };
  const childAccount = {
    id: "child-user",
    roles: ["editor"],
    units: ["child-unit"],
  };
  assert.equal(canSee(childAccount, childLead), true);
  assert.equal(canReport(childAccount, childLead), true);
});
const daily = { ...t, reportFrequency: "daily", reportHour: "15:30" };
test("Hằng ngày 15h30 theo múi giờ Việt Nam", () =>
  assert.equal(
    reportWindow(daily, at("2026-10-08T08:30:00Z")).deadline,
    "2026-10-08T08:30:00.000Z",
  ));
test("Trước 15h30 chưa chậm", () =>
  assert.equal(reportState(daily, [], at("2026-10-08T08:29:59Z")), "notDue"));
test("Đúng 15h30 chưa gửi là chậm", () =>
  assert.equal(reportState(daily, [], at("2026-10-08T08:30:00Z")), "missing"));
const dr = {
  taskId: "t",
  unit: "economy",
  frequency: "daily",
  periodKey: "2026-10-08",
  submitted: "2026-10-08T08:29:00.000Z",
  state: "submitted",
};
test("Báo cáo ngày đúng hạn", () =>
  assert.equal(reportState(daily, [dr], at("2026-10-08T09:00:00Z")), "onTime"));
test("Báo cáo ngày sau không dùng báo cáo hôm trước", () =>
  assert.equal(
    reportState(daily, [dr], at("2026-10-09T09:00:00Z")),
    "missing",
  ));
test("Đơn vị phối hợp không thay báo cáo chủ trì", () =>
  assert.equal(
    reportState(daily, [{ ...dr, unit: "party" }], at("2026-10-08T09:00:00Z")),
    "missing",
  ));
test("Lịch tuần riêng thứ Hai 15h30", () =>
  assert.equal(
    reportWindow(
      { ...t, reportFrequency: "weekly", reportDay: 1, reportHour: "15:30" },
      at("2026-10-08T09:00:00Z"),
    ).deadline,
    "2026-10-05T08:30:00.000Z",
  ));
test("Nhãn lịch báo cáo ngày", () =>
  assert.equal(reportScheduleLabel(daily), "Hằng ngày, trước 15:30"));
test("Giao sau 15h30 chưa phải báo cáo ngày đó", () =>
  assert.equal(
    reportState(
      { ...daily, assignedDate: "2026-10-08", assignedTime: "16:00" },
      [],
      at("2026-10-08T10:00:00Z"),
    ),
    "notDue",
  ));
test("Nhiệm vụ giao sau hạn vẫn phải báo cáo ngày tiếp theo", () =>
  assert.equal(
    reportState(
      { ...daily, assignedDate: "2026-10-08", assignedTime: "16:00" },
      [],
      at("2026-10-09T10:00:00Z"),
    ),
    "missing",
  ));
test("Giao sau hạn báo cáo tuần: báo cáo đầu tiên thuộc tuần sau, không tính chậm", () => {
  const now = new Date("2026-11-07T16:55:00Z"); // thứ Bảy 23:55 giờ VN
  const late = {
    id: "late-assigned",
    unit: "u",
    status: "assigned",
    assignedDate: "2026-11-07",
    assignedTime: "23:54",
  };
  const w = activeReportWindow(late, now, defaults);
  assert.equal(w.key, "2026-11-09");
  assert.ok(w.deadline > now.toISOString());
  assert.equal(reportState(late, [], now, defaults), "notDue");
  const early = { ...late, assignedDate: "2026-11-02", assignedTime: "" };
  assert.equal(activeReportWindow(early, now, defaults).key, "2026-11-02");
});
test("Hoàn thành trước hạn, đúng ngày hạn và chậm hạn theo giờ Việt Nam", () => {
  const t = { status: "done", due: "2026-10-09" };
  // 2026-10-08 23:30 giờ Việt Nam → trước hạn 1 ngày
  const early = { ...t, completed: "2026-10-08T16:30:00Z" };
  assert.equal(deadlineState(early), "doneEarly");
  assert.equal(completionTiming(early).days, 1);
  assert.equal(completionLabel(early), "Trước hạn 1 ngày");
  // 2026-10-09 23:59 giờ Việt Nam → đúng ngày hạn
  const onDay = { ...t, completed: "2026-10-09T16:59:00Z" };
  assert.equal(deadlineState(onDay), "done");
  assert.equal(completionLabel(onDay), "Đúng ngày hạn");
  // 2026-10-12 08:00 giờ Việt Nam → chậm 3 ngày
  const late = { ...t, completed: "2026-10-12T01:00:00Z" };
  assert.equal(deadlineState(late), "doneLate");
  assert.equal(completionLabel(late), "Chậm 3 ngày");
  assert.equal(completionTiming({ ...t, status: "working" }), null);
});
writeFileSync(
  "tests/DOMAIN-RESULTS.txt",
  n + " domain/time/permission tests passed\n",
);
