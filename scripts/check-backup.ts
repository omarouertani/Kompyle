import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { mockCV } from "../src/lib/mock-cv";
import { newApplication } from "../src/lib/applications";
import { decryptBackup, encryptBackup, isEncrypted } from "../src/lib/backup/password";
import { unpack, pack } from "../src/lib/backup/archive";
import { portableKey, type Preview } from "../src/lib/backup/shared";

async function main() {
  // Never use a developer's database, even when DATABASE_URL is set.
  delete process.env.DATABASE_URL;
  if (!process.argv.includes("--postgres")) {
    process.env.KOMPYLE_DATA_DIR = mkdtempSync(join(tmpdir(), "kompyle-backup-"));
    return check(false);
  }
  const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", windowsHide: true }).trim();
  const password = randomUUID();
  const id = docker("run", "--pull=never", "--rm", "-d", "-p", "127.0.0.1::5432",
    "-e", "POSTGRES_PASSWORD=" + password, "postgres:16-alpine");
  assert.match(id, /^[a-f0-9]{64}$/);
  try {
    const port = docker("port", id, "5432/tcp").match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    assert.ok(port);
    process.env.DATABASE_URL = "postgres://postgres:" + password + "@127.0.0.1:" + port + "/postgres";
    for (let i = 0; i < 40; i++) {
      try { docker("exec", id, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"); break; }
      catch { await delay(500); }
    }
    await check(true);
  } finally {
    docker("stop", id);
  }
}

async function check(postgres: boolean) {
  const { default: db } = await import("../src/lib/db");
  if (postgres) {
    const { Client } = await import("pg");
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try { await client.query(readFileSync("scripts/init.sql", "utf8")); }
    finally { await client.end(); }
  }
  console.log(postgres ? "PostgreSQL 16" : "PGlite");
  try { await exercise(db); }
  finally { await db.close?.(); }
}

async function exercise(db: import("../src/lib/db").Db) {
  const { POST } = await import("../src/app/api/workspace-backup/route");
  const call = (action: string, data?: Uint8Array | null, token = "", preferences = { theme: "dark" }) => {
    const body = new FormData();
    body.set("preferences", JSON.stringify(preferences));
    if (data) body.set("archive", new Blob([new Uint8Array(data)]));
    if (data === null) body.set("recovery", "true");
    if (token) body.set("token", token);
    return POST(new Request("http://localhost/api/workspace-backup", {
      method: "POST", headers: { "x-kompyle-backup": action }, body,
    }));
  };
  const file = async () => {
    const res = await call("export");
    if (!res.ok) throw new Error(await res.text());
    return Buffer.from(await res.arrayBuffer());
  };
  const preview = async (bytes: Buffer | null): Promise<Preview> => {
    const res = await call("preview", bytes);
    assert.equal(res.status, 200);
    return res.json();
  };
  assert.equal(portableKey("kompyle.apiKeys"), false);
  assert.equal(portableKey("kompyle.aiFallback"), false);
  assert.equal((await call("export", undefined, "", { theme: "light", ...{ "kompyle.apiKeys": "forbidden" } })).status, 400);
  const empty = await file();
  const parent = randomUUID(), child = randomUUID(), application = randomUUID();
  const cv = JSON.stringify(mockCV());
  const letter = JSON.stringify({ recipientName: "", recipientCompany: "", recipientAddress: "", date: "", subject: "Jane Doe", salutation: "", signOff: "", paragraphs: [""] });
  await db.query("INSERT INTO cv_profiles (id,slug,name,cv_data) VALUES ($1,'jane','Jane Doe',$2)", [parent, cv]);
  await db.query("INSERT INTO cv_profiles (id,slug,name,parent_id,cv_data,is_adaptation,original_cv,cover_letter) VALUES ($1,'job','Design',$2,$3,true,$3,$4)", [child, parent, cv, letter]);
  await db.query("INSERT INTO cv_profile_preferences VALUES ('jane',true,true)");
  await db.query("INSERT INTO cv_revisions (profile_id,name,cv_data) VALUES ($1,'Before',$2)", [child, cv]);
  const form = { ...newApplication("Fictional offer", child), title: "Design", company: "Studio Atlas" };
  await db.query("INSERT INTO job_applications (id,data,history,audit) VALUES ($1,$2,jsonb_build_array(jsonb_build_object('at',now(),'stage','preparing')),$3)", [
    application, JSON.stringify(form), JSON.stringify({ score: 75, requirements: [], cvRevision: randomUUID(), checkedAt: new Date().toISOString() }),
  ]);
  const files = [{ name: "Jane.txt", size: 4, content: Buffer.from("Jane").toString("base64") }];
  await db.query("INSERT INTO job_application_submissions VALUES (gen_random_uuid(),$1,CURRENT_DATE,$2)", [application, JSON.stringify(files)]);
  const full = await file();
  const snapshot = await unpack(full);
  assert.deepEqual((await preview(full)).incoming, { profiles: 1, documents: 2, letters: 1, revisions: 1, applications: 1, submissions: 1, files: 1 });
  const dangling = structuredClone(snapshot.tables);
  dangling.cv_revisions[0].profile_id = randomUUID();
  await assert.rejects(pack(dangling, {}), /source/);
  assert.equal((await call("preview", Buffer.from("KOMPYLE/2\n"))).status, 400);
  const damaged = Buffer.from(full);
  damaged[damaged.length - 1] ^= 1;
  assert.equal((await call("preview", damaged)).status, 400);
  assert.equal((await call("restore", empty)).status, 400);
  const stale = await preview(empty);
  await db.query("UPDATE cv_profiles SET name='Changed' WHERE id=$1", [parent]);
  assert.equal((await call("restore", empty, stale.token)).status, 409);
  await db.query("UPDATE cv_profiles SET name='Jane Doe' WHERE id=$1", [parent]);
  const restore = async (bytes: Buffer | null) => call("restore", bytes, (await preview(bytes)).token);
  assert.equal((await restore(empty)).status, 200);
  assert.equal((await preview(full)).current.documents, 0);
  assert.equal((await restore(null)).status, 200);
  assert.deepEqual((await unpack(await file())).tables, snapshot.tables);
  await db.query("ALTER TABLE job_application_submissions ADD CONSTRAINT test_rollback CHECK (false) NOT VALID");
  assert.equal((await restore(full)).status, 503);
  assert.deepEqual((await unpack(await file())).tables, snapshot.tables);
  assert.equal((await preview(null)).incoming.documents, 0);
  await db.query("ALTER TABLE job_application_submissions DROP CONSTRAINT test_rollback");
  assert.equal((await restore(full)).status, 200);
  snapshot.tables.job_application_submissions[0].files[0].size++;
  await assert.rejects(pack(snapshot.tables, {}));
  const password = randomUUID();
  const locked = new Uint8Array(await (await encryptBackup(new Uint8Array(full).buffer, password)).arrayBuffer());
  assert.ok(isEncrypted(locked));
  await assert.rejects(decryptBackup(locked, "incorrect"));
  assert.deepEqual(Buffer.from(await decryptBackup(locked, password)), full);
  console.log("Backup round trip, previous workspace, conflicts, rollback, attachments and password checks passed.");
}
void main();
