import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { config, url } from "./local-db.mjs";
import { poolFor, identity } from "../apps/api/src/db.ts";
const sha = (x) =>
  createHash("sha256")
    .update(typeof x === "string" ? x : JSON.stringify(x))
    .digest("hex");
const label =
  new Date().toISOString().replaceAll(":", "-") +
  "-" +
  randomUUID().slice(0, 8);
const folder = "docs/evidence/catalogue-migration-" + label;
mkdirSync(folder, { recursive: true });
const cfg = config(),
  baseline = {},
  proof = [];
for (const [database, purpose] of [
  ["compras_dev", "development"],
  ["compras_test", "test"],
]) {
  const pool = poolFor(url(cfg, database, "compras_owner"));
  try {
    const verified = await identity(pool, purpose, true);
    const tables = (
      await pool.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='compras' ORDER BY tablename",
      )
    ).rows.map((r) => r.tablename);
    const data = {};
    for (const name of tables) {
      assert.match(name, /^[a-z_]+$/);
      data[name] = (
        await pool.query(
          "SELECT to_jsonb(t) value FROM compras." +
            name +
            ' t ORDER BY to_jsonb(t)::text COLLATE "C"',
        )
      ).rows.map((r) => r.value);
    }
    baseline[database] = data;
    proof.push({
      identity: verified,
      alreadyApplied: data.migrations.some(
        (m) => m.name === "007_catalogue_operations.sql",
      ),
      pendingMigrations: [
        "007_catalogue_operations.sql",
        "008_catalogue_identity_guard.sql",
      ].filter((name) => !data.migrations.some((m) => m.name === name)),
      before: Object.fromEntries(
        tables.map((t) => [t, { count: data[t].length, sha256: sha(data[t]) }]),
      ),
    });
  } finally {
    await pool.end();
  }
}
const privatePath = ".local/catalogue-preservation-" + label + ".json";
writeFileSync(privatePath, JSON.stringify(baseline));
const outputs = [];
for (let i = 0; i < 2; i++) {
  outputs.push(
    execFileSync(process.execPath, ["scripts/local-db.mjs", "migrate"], {
      encoding: "utf8",
      windowsHide: true,
    }),
  );
  for (const state of proof) {
    const pool = poolFor(url(cfg, state.identity.db, "compras_owner"));
    try {
      for (const [name, before] of Object.entries(
        baseline[state.identity.db],
      )) {
        let rows = (
          await pool.query(
            "SELECT to_jsonb(t) value FROM compras." +
              name +
              ' t ORDER BY to_jsonb(t)::text COLLATE "C"',
          )
        ).rows.map((r) => r.value);
        if (!state.alreadyApplied && ["suppliers", "products"].includes(name)) {
          assert.ok(rows.every((r) => r.active === true && r.version === 1));
          rows = rows
            .map(({ active, version, ...original }) => original)
            .sort((a, b) =>
              JSON.stringify(a).localeCompare(JSON.stringify(b), "en"),
            );
          const normalize = (x) =>
            JSON.stringify(
              Object.fromEntries(
                Object.entries(x).sort(([a], [b]) => a.localeCompare(b)),
              ),
            );
          assert.deepEqual(
            rows.map(normalize).sort(),
            before.map(normalize).sort(),
          );
          continue;
        }
        if (name === "migrations") {
          for (const row of before)
            assert.ok(rows.some((x) => sha(x) === sha(row)));
          assert.equal(
            rows.length,
            before.length + state.pendingMigrations.length,
          );
        } else
          assert.equal(sha(rows), sha(before), state.identity.db + "." + name);
      }
      if (!state.alreadyApplied) {
        assert.equal(
          (await pool.query("SELECT count(*)::int n FROM catalogue_changes"))
            .rows[0].n,
          0,
        );
        assert.equal(
          (
            await pool.query(
              "SELECT count(*)::int n FROM orders WHERE status='draft'",
            )
          ).rows[0].n,
          (await pool.query("SELECT count(*)::int n FROM draft_catalogue"))
            .rows[0].n,
        );
      }
      state.existingRowsPreserved = true;
      state.runsVerified = i + 1;
    } finally {
      await pool.end();
    }
  }
}
const sql = readFileSync("db/migrations/007_catalogue_operations.sql");
assert.ok(!sql.includes(13) && sql[0] !== 239);
writeFileSync(
  folder + "/run.json",
  JSON.stringify(
    {
      recordedAt: new Date().toISOString(),
      command: "node scripts/check-catalogue-migration.mjs",
      databases: proof,
      outputs,
      privatePath,
      sqlSha256: sha(sql.toString("utf8")),
      identityGuardSha256: sha(
        readFileSync("db/migrations/008_catalogue_identity_guard.sql", "utf8"),
      ),
      newSqlLfWithoutBom: true,
    },
    null,
    2,
  ) + "\n",
);
console.log("Conservación y dos reejecuciones correctas:", folder);
