import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { config, url } from "./local-db.mjs";
import { poolFor, identity } from "../apps/api/src/db.ts";
import {
  verifyFingerprint,
  sqlFingerprint,
} from "./migration-fingerprints.mjs";
const sha = (data) => createHash("sha256").update(data).digest("hex");
const label =
  new Date().toISOString().replaceAll(":", "-") +
  "-" +
  randomUUID().slice(0, 8);
const folder = "docs/evidence/migration-compatibility-" + label;
mkdirSync(folder, { recursive: true });
const c = config(),
  databases = [],
  sources = [];
const inventory = JSON.parse(
  readFileSync(
    "docs/evidence/final-check-2026-12-11T11-41-25.649Z-be554338/run-utf8.json",
    "utf8",
  ),
);
for (const name of ["001_purchasing.sql", "002_session_lock.sql"]) {
  const path = "db/migrations/" + name,
    raw = readFileSync(path),
    published = execFileSync("git", ["show", "HEAD:" + path]);
  const original = raw.toString("utf8").replace(/^\uFEFF/, ""),
    gitText = published.toString("utf8").replace(/^\uFEFF/, "");
  const inventoryHash = inventory.inventory.find((i) => i.name === path).sha256;
  const reconstructedOriginal = Buffer.from(
    published.toString("utf8").replace(/\n$/, "\r\n"),
    "utf8",
  );
  const legacyText = reconstructedOriginal
    .toString("utf8")
    .replace(/^\uFEFF/, "");
  assert.equal(sha(reconstructedOriginal), inventoryHash);
  assert.ok(
    [inventoryHash, sha(published)].includes(sha(raw)),
    "La copia de trabajo debe corresponder a una representación histórica acreditada",
  );
  assert.equal(
    original.replaceAll("\r\n", "\n"),
    gitText.replaceAll("\r\n", "\n"),
  );
  for (const source of [legacyText, gitText])
    for (const stored of [sqlFingerprint(legacyText), sqlFingerprint(gitText)])
      verifyFingerprint(name, source, stored);
  assert.throws(() =>
    verifyFingerprint(
      name,
      original + "SELECT 42;\n",
      sqlFingerprint(original),
    ),
  );
  sources.push({
    name,
    workingTreeBytes: sha(raw),
    inventoryBytes: inventoryHash,
    publishedBytes: sha(published),
    originalFingerprint: sqlFingerprint(legacyText),
    publishedFingerprint: sqlFingerprint(gitText),
    onlyEolDifference: true,
    allHistoricalCombinationsAccepted: true,
    realSqlChangeRejected: true,
  });
}
const baseline = {};
for (const [database, purpose] of [
  ["compras_dev", "development"],
  ["compras_test", "test"],
]) {
  const p = poolFor(url(c, database, "compras_owner"));
  try {
    const info = await identity(p, purpose, true);
    const tables = (
      await p.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='compras' ORDER BY tablename",
      )
    ).rows.map((r) => r.tablename);
    for (const table of tables) assert.match(table, /^[a-z_]+$/);
    const data = {};
    for (const table of tables)
      data[table] = (
        await p.query(
          `SELECT to_jsonb(t) value FROM compras.${table} t ORDER BY to_jsonb(t)::text COLLATE "C"`,
        )
      ).rows.map((r) => r.value);
    baseline[database] = data;
    databases.push({
      identity: info,
      before: Object.fromEntries(
        tables.map((t) => [
          t,
          { count: data[t].length, sha256: sha(JSON.stringify(data[t])) },
        ]),
      ),
    });
  } finally {
    await p.end();
  }
}
const baselinePath = ".local/preservation-" + label + ".json";
writeFileSync(baselinePath, JSON.stringify(baseline));
const runs = [];
for (let i = 0; i < 2; i++)
  runs.push(
    execFileSync(process.execPath, ["scripts/local-db.mjs", "migrate"], {
      encoding: "utf8",
      windowsHide: true,
    }),
  );
for (const state of databases) {
  const p = poolFor(url(c, state.identity.db, "compras_owner"));
  try {
    for (const table of Object.keys(baseline[state.identity.db])) {
      const data = (
        await p.query(
          `SELECT to_jsonb(t) value FROM compras.${table} t ORDER BY to_jsonb(t)::text COLLATE "C"`,
        )
      ).rows.map((r) => r.value);
      assert.equal(
        sha(JSON.stringify(data)),
        sha(JSON.stringify(baseline[state.identity.db][table])),
        `Contenido conservado: ${state.identity.db}.${table}`,
      );
    }
    state.unchangedAfterTwoRuns = true;
  } finally {
    await p.end();
  }
}
const proof = {
  recordedAt: new Date().toISOString(),
  command: "node scripts/check-migrations.mjs",
  sources,
  databases,
  runs,
  baselinePath,
};
writeFileSync(folder + "/run.json", JSON.stringify(proof, null, 2));
console.log(JSON.stringify(proof, null, 2));
console.log("Evidencias:", folder);
