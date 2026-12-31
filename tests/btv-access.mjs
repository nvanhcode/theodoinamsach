// Read-only role, end to end on an isolated empty database.
// BTV_INITIAL_PASSWORD (optional) also checks the initial password, which is
// deliberately not written in the repository.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
const dir = mkdtempSync(path.join(tmpdir(), "ns-btv-"));
const port = 3197;
const origin = "http://localhost:" + port;
let server;
async function start() {
  server = spawn(process.execPath, ["selfhost-dist/server/server.mjs"], {
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dir,
      TEST_MODE: "1",
      APP_ORIGIN: origin,
    },
    stdio: ["ignore", "pipe", "ignore"],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on("data", (d) => String(d).includes("ready") && resolve());
    server.once("exit", (c) => reject(new Error("Exit " + c)));
  });
}
async function stop() {
  const closed = new Promise((r) => server.once("exit", r));
  server.kill();
  await closed;
}
async function call(route, body, cookie = "", status = 200) {
  const r = await fetch(origin + "/api/" + route, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      cookie,
      ...(body === undefined
        ? {}
        : { "Content-Type": "application/json", "X-NS-Request": "1" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.equal(r.status, status, route + ": " + (await r.clone().text()));
  return {
    data: await r.json().catch(() => null),
    cookie: r.headers.get("set-cookie")?.split(";")[0] || cookie,
  };
}
const localDay = (offset) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(
    new Date(Date.now() + offset * 86400000),
  );
const password = "Viewer-test-2026";
await start();
try {
  const admin = (await call("login", { username: "admin", password: "admin" }))
    .cookie;
  const adminData = async () => (await call("data", undefined, admin)).data;
  let account = (await adminData()).users.find(
    (u) => u.username === "btvnamsach",
  );
  assert.deepEqual(account.roles, ["BTV_VIEWER"]);
  assert.equal(account.active, 1);
  assert.equal(account.mustChange, 0);
  if (process.env.BTV_INITIAL_PASSWORD) {
    const first = await call("login", {
      username: "BTVNAMSACH",
      password: process.env.BTV_INITIAL_PASSWORD,
    });
    assert.deepEqual(first.data.user.roles, ["BTV_VIEWER"]);
    console.log("PASS initial password");
  }

  // Administrator: change password, lock, unlock, no mixed roles.
  const save = async (extra, status = 200) => {
    account = (await adminData()).users.find((u) => u.id === account.id);
    return call("users", { ...account, ...extra }, admin, status);
  };
  await save({ roles: ["BTV_VIEWER", "admin"] }, 400);
  await save({ password });
  const login = () => call("login", { username: "BTVNAMSACH", password });
  let a = (await login()).cookie;
  const b = (await login()).cookie;
  await call("data", undefined, a);
  await call("data", undefined, b);
  await save({ active: false });
  await call("data", undefined, a, 401);
  await call("login", { username: "btvnamsach", password }, "", 401);
  await save({ active: true });
  a = (await login()).cookie;
  console.log(
    "PASS shared logins, password reset, lock and session revocation",
  );

  // Business data written by the other roles.
  const month = localDay(0).slice(0, 7);
  const document = async (number, restricted) =>
    (
      await call(
        "document",
        { number, title: "Kết luận " + number, month, restricted },
        admin,
      )
    ).data;
  const open = await document("48-TB/ĐU", false);
  const secret = await document("99-KL/ĐU", true);
  const task = async (extra) =>
    (
      await call(
        "task",
        {
          title: "Nhiệm vụ",
          unit: "unit-1",
          partners: ["unit-2", "unit-6"],
          month,
          assignedDate: localDay(-20),
          due: localDay(10),
          importAction: "assign",
          ...extra,
        },
        admin,
      )
    ).data;
  const main = await task({
    title: "Rà soát đảng viên",
    documentId: open.id,
    assignedTime: "08:30",
    draftSentDate: localDay(-2),
  });
  await call("task", { ...main, draftSentDate: "20/10/2026" }, admin, 400);
  const late = await task({ title: "Việc quá hạn", due: localDay(-4) });
  const draft = await task({ title: "Dự thảo", importAction: "draft" });
  const hidden = await task({
    title: "Việc hạn chế",
    documentId: secret.id,
    restricted: true,
  });
  await call(
    "users",
    {
      username: "donvi",
      name: "Đơn vị",
      password: "Donvi-test-2026",
      roles: ["editor"],
      units: ["unit-1"],
      groups: [],
    },
    admin,
  );
  const unit = (
    await call("login", { username: "donvi", password: "Donvi-test-2026" })
  ).cookie;
  await call("password-skip", {}, unit);
  const view = async () => (await call("data", undefined, a)).data;
  const report = (extra) =>
    call(
      "report",
      { taskId: main.id, result: "Kết quả", progress: 100, ...extra },
      unit,
    );
  const saved = (await report({ submit: false, result: "Bản nháp" })).data;
  let seen = await view();
  assert.deepEqual(
    seen.tasks.map((t) => t.id).sort(),
    [main.id, late.id].sort(),
  );
  const shown = seen.tasks.find((t) => t.id === main.id);
  assert.equal(shown.assignedTime, "08:30");
  assert.equal(shown.draftSentDate, localDay(-2));
  assert.deepEqual(
    seen.documents.map((d) => d.id),
    [open.id],
  );
  assert.equal(seen.reports.length, 0);
  assert.deepEqual(seen.users, []);
  assert(!JSON.stringify(seen).includes("Bản nháp"));
  assert(!/password|allowedUsers|_operation/i.test(JSON.stringify(seen)));
  for (const t of [draft, hidden])
    await call("btv-task?id=" + t.id, undefined, a, 404);

  // Synchronisation after a report and its approval.
  const sent = (
    await report({ id: saved.id, version: saved.version, submit: true })
  ).data;
  seen = await view();
  assert.equal(seen.tasks.find((t) => t.id === main.id).status, "review");
  assert.equal(seen.reports.length, 1);
  await call(
    "report-action",
    { id: sent.id, version: sent.version, action: "confirm" },
    admin,
  );
  await call(
    "comment",
    { taskId: main.id, text: "Đề nghị khẩn trương", type: "direction" },
    admin,
  );
  const lateNow = (await adminData()).tasks.find((t) => t.id === late.id);
  await call(
    "task",
    { ...lateNow, due: localDay(5), reason: "Gia hạn" },
    admin,
  );
  seen = await view();
  assert.equal(seen.tasks.find((t) => t.id === main.id).status, "done");
  const extended = seen.tasks.find((t) => t.id === late.id);
  assert.equal(extended.due, localDay(5));
  assert.equal(extended.originalDue, localDay(-4));
  const events = (await call("btv-task?id=" + main.id, undefined, a)).data
    .events;
  assert.deepEqual(events.map((e) => e.type).sort(), [
    "assign",
    "confirm",
    "direction",
    "done",
    "report",
  ]);
  assert(!JSON.stringify(events).includes("Bản nháp"));
  const extension = (await call("btv-task?id=" + late.id, undefined, a)).data
    .events;
  assert(extension.some((e) => e.type === "extend" && e.text === "Gia hạn"));
  console.log("PASS scope, no drafts or restricted data, live sync, timeline");

  // Every route in the source is denied unless it is explicitly readable.
  const source = readFileSync("app/api/[...path]/route.ts", "utf8");
  const routes = new Set(
    [...source.matchAll(/path === "([^"]+)"/g)].map((m) => m[1]),
  );
  const open_ = new Set([
    "task-template-ready",
    "bootstrap",
    "login",
    "task-template-file",
    "me",
    "logout",
  ]);
  const readable = new Set(["data", "btv-task", "file", "logo"]);
  const snapshot = () => {
    const d = new DatabaseSync(path.join(dir, "nam-sach.sqlite"), {
      readOnly: true,
    });
    const rows = ["records", "users", "files"].map((t) =>
      d.prepare("SELECT * FROM " + t + " ORDER BY id").all(),
    );
    d.close();
    return JSON.stringify(rows);
  };
  const before = snapshot();
  let denied = 0;
  for (const route of [...routes, "future-route"]) {
    if (open_.has(route)) continue;
    await call(
      route,
      { id: main.id, taskId: main.id, action: "complete", month },
      a,
      403,
    );
    denied++;
    if (!readable.has(route)) {
      await call(route, undefined, a, 403);
      denied++;
    }
  }
  assert.equal(snapshot(), before, "no record, user or file changed");
  await call("me", {}, a);
  console.log(`PASS ${denied} direct requests denied, data unchanged`);

  await call("logout", {}, a);
  await call("data", undefined, a, 401);
  await call("data", undefined, unit);
  a = (await login()).cookie;
  const d = new DatabaseSync(path.join(dir, "nam-sach.sqlite"));
  d.prepare("UPDATE sessions SET expires=? WHERE user_id=?").run(
    "2020-01-01T00:00:00.000Z",
    account.id,
  );
  d.close();
  await call("data", undefined, a, 401);
  await stop();
  await start();
  a = (await login()).cookie;
  assert.equal((await view()).tasks.length, 2);
  assert.equal(
    (await adminData()).users.filter((u) => u.username === "btvnamsach").length,
    1,
  );
  for (let i = 0; i < 5; i++)
    await call("login", { username: "btvnamsach", password: "sai" }, "", 401);
  await call("login", { username: "btvnamsach", password }, "", 429);
  console.log("PASS logout, expiry, restart keeps the account, login limit");
} finally {
  server.kill();
  rmSync(dir, { recursive: true, force: true });
}
