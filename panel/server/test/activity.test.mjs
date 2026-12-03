import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { activityRecord, appendActivity, envChanges } from "../dist/activity.js";

const at = new Date("2026-03-05T10:20:30.000Z");

test("a settings save lists each key with its label, old and new value", () => {
  const changes = envChanges({ CS2_MAXPLAYERS: "32", CS2_STARTMAP: "ze_a" }, { CS2_STARTMAP: "ze_b", CS2_MAXPLAYERS: "64" });
  assert.deepEqual(changes.map((change) => change.key), ["CS2_MAXPLAYERS", "CS2_STARTMAP"]);
  assert.equal(changes[0].before, "32");
  assert.equal(changes[0].after, "64");
  assert.ok(changes[0].label.length > 0 && changes[0].label !== "CS2_MAXPLAYERS");
});

test("a secret is recorded as changed, never with its value", () => {
  const changes = envChanges({ CS2_RCONPW: "old-secret" }, { CS2_RCONPW: "new-secret" });
  assert.equal(changes[0].secret, true);
  assert.equal(changes[0].before, null);
  assert.equal(changes[0].after, null);
  const line = JSON.stringify(activityRecord(at, "owner", "env.update", "CS2_RCONPW", "keys=1", changes));
  assert.ok(!line.includes("old-secret") && !line.includes("new-secret"));
});

test("an unknown key keeps its own name as the label, and a value that was unset is null", () => {
  const [unknown] = envChanges({}, { SOME_NEW_KEY: "1" });
  assert.equal(unknown.label, "SOME_NEW_KEY");
  const [known] = envChanges({}, { CS2_MAXPLAYERS: "64" });
  assert.equal(known.before, null);
  assert.equal(known.after, "64");
});

test("sign-ins are not recorded, and a failed one carries neither name nor address", () => {
  assert.equal(activityRecord(at, "owner", "auth.login", undefined, "an-address"), null);
  assert.equal(activityRecord(at, "owner", "auth.logout"), null);
  const failed = activityRecord(at, null, "auth.login_failed", "typed-into-name-field", "an-address");
  assert.deepEqual(failed, { v: 1, at: at.toISOString(), user: null, action: "auth.login_failed", target: null, detail: null });
});

test("records are appended as one line each to a file per month", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "activity-")), "activity");
  appendActivity(activityRecord(at, "owner", "maps.change", "ze_example", "line one\nline two"), dir);
  appendActivity(activityRecord(at, "owner", "rcon.exec", "status"), dir);
  appendActivity(activityRecord(new Date("2026-04-01T00:00:00.000Z"), "owner", "admins.reload"), dir);
  appendActivity(null, dir);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["2026-03.jsonl", "2026-04.jsonl"]);
  const lines = fs.readFileSync(path.join(dir, "2026-03.jsonl"), "utf8").trimEnd().split("\n");
  assert.equal(lines.length, 2);
  assert.deepEqual(JSON.parse(lines[0]), { v: 1, at: at.toISOString(), user: "owner", action: "maps.change", target: "ze_example", detail: "line one\nline two" });
  assert.equal(JSON.parse(lines[1]).target, "status");
});

test("a folder that cannot be written does not throw", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "activity-")), "not-a-folder");
  fs.writeFileSync(file, "");
  assert.doesNotThrow(() => appendActivity(activityRecord(at, "owner", "admins.reload"), path.join(file, "activity")));
});

test("settings that can hold an address, a link or free-form arguments are recorded as changed only", () => {
  const changes = envChanges(
    { CS2_ADDITIONAL_ARGS: "+sv_setsteamaccount abc", CS2FIXES_EXTRA_CFG: "", CS2_LOG_HTTP_URL: "", CS2_BIND_ADDR: "old", SOME_NEW_KEY: "x" },
    { CS2_ADDITIONAL_ARGS: "+rcon_password hunter2", CS2FIXES_EXTRA_CFG: "sv_password hunter2", CS2_LOG_HTTP_URL: "https://user:hunter2@example.org/log", CS2_BIND_ADDR: "new", SOME_NEW_KEY: "hunter2" },
  );
  assert.equal(changes.length, 5);
  for (const change of changes) {
    assert.equal(change.secret, true, change.key);
    assert.equal(change.before, null, change.key);
    assert.equal(change.after, null, change.key);
  }
  assert.ok(!JSON.stringify(changes).includes("hunter2"));
});

test("a console record keeps the command name only, and a server job keeps no command line", () => {
  assert.equal(activityRecord(at, "owner", "rcon.exec", 'rcon_password"hunter2"').target, "rcon_password");
  assert.equal(activityRecord(at, "owner", "rcon.exec", "mp_restartgame").target, "mp_restartgame");
  const job = activityRecord(at, "owner", "server.restart", "job-id", "docker compose --project-directory /somewhere restart");
  assert.equal(job.detail, null);
  assert.equal(activityRecord(at, "owner", "server.restart.failed", "job-id", "exitCode=1").detail, "exitCode=1");
});

test("a long value is cut without splitting a character", () => {
  const record = activityRecord(at, "owner", "players.ban", `${"a".repeat(299)}\u{1F9DF}`);
  assert.equal(Array.from(record.target).length, 300);
  assert.ok(record.target.endsWith("\u{1F9DF}"));
});
