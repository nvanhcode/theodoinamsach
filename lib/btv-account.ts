import { VIEWER_ROLE } from "./domain";
import { db, id, now, one, record, stmt } from "./server";

/**
 * Server-only. The shared read-only account of the Standing Committee.
 * Only the PBKDF2 hash of the initial password is kept here; it must never be
 * imported from client code. Administrators change it in "Đơn vị – Tài khoản".
 */
const seed = {
  id: "btv-viewer",
  username: "btvnamsach",
  name: "BAN THƯỜNG VỤ ĐẢNG ỦY XÃ NAM SÁCH",
  passwordHash:
    "bpNZg3m7fYkumswCp8LeGA==:C4AQ4c3z0ZK1LkJoe3B2SxfQX54MITezX1Ity90TcRk=",
};
const marker = "btv-viewer-account-2026-12-v1";

/** Runs once; later administrator edits (password, lock, name) are preserved. */
export async function provisionBtvAccount() {
  if ((await record(marker)) || !(await one("SELECT id FROM users LIMIT 1")))
    return;
  const existing = await one(
    "SELECT id FROM users WHERE username=?",
    seed.username,
  );
  const uid = existing?.id || seed.id;
  const roles = JSON.stringify([VIEWER_ROLE]);
  const time = now();
  await db().batch([
    existing
      ? // Keep the password in use; only bring the role in line.
        stmt(
          "UPDATE users SET roles=?,units='[]',groups='[]',must_change=0,temp_until=NULL,version=version+1 WHERE id=? AND NOT EXISTS(SELECT 1 FROM records WHERE id=?)",
          roles,
          uid,
          marker,
        )
      : stmt(
          "INSERT OR IGNORE INTO users(id,username,name,password,roles,units,groups,active,must_change,temp_until,version) VALUES(?,?,?,?,?,'[]','[]',1,0,NULL,1)",
          uid,
          seed.username,
          seed.name,
          seed.passwordHash,
          roles,
        ),
    stmt(
      "INSERT INTO audit(id,actor,action,target,after,time) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM records WHERE id=?)",
      id(),
      "Hệ thống",
      existing
        ? "Cập nhật vai trò tài khoản Ban Thường vụ"
        : "Cấp tài khoản Ban Thường vụ",
      uid,
      JSON.stringify({ username: seed.username, roles: [VIEWER_ROLE] }),
      time,
      marker,
    ),
    stmt(
      "INSERT OR IGNORE INTO records(id,kind,data,version,updated) VALUES(?,?,?,1,?)",
      marker,
      "migration",
      JSON.stringify({ accounts: [seed.username] }),
      time,
    ),
  ]);
}
