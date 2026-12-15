import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  historicalFingerprints,
  verifyFingerprint,
  validateNewMigration,
  sqlFingerprint,
} from "../scripts/migration-fingerprints.mjs";
test("Huellas históricas: originales y publicadas compatibles sin tolerar SQL diferente", () => {
  for (const name of Object.keys(historicalFingerprints)) {
    const original = readFileSync("db/migrations/" + name, "utf8"),
      published = execFileSync("git", ["show", "HEAD:db/migrations/" + name], {
        encoding: "utf8",
      });
    for (const value of [original, published])
      for (const saved of historicalFingerprints[name])
        assert.doesNotThrow(() => verifyFingerprint(name, value, saved));
    assert.throws(() =>
      verifyFingerprint(
        name,
        original + "SELECT 42;\n",
        historicalFingerprints[name][0],
      ),
    );
    assert.throws(() => verifyFingerprint(name, original, "0".repeat(64)));
  }
});
test("Migraciones nuevas: LF estable con filtros Git y rechazo de modificación real", () => {
  for (const name of [
    "003_price_decisions.sql",
    "004_existing_support.sql",
    "005_document_rectifications.sql",
    "006_order_lifecycle.sql",
  ]) {
    const file = "db/migrations/" + name,
      source = readFileSync(file, "utf8");
    validateNewMigration(name, source);
    assert.throws(() =>
      verifyFingerprint(name, "\uFEFF" + source, sqlFingerprint(source)),
    );
    assert.equal(source.includes("\r"), false);
    assert.equal(source.startsWith("\uFEFF"), false);
    const raw = execFileSync("git", ["hash-object", "--no-filters", file], {
      encoding: "utf8",
    });
    const normalized = execFileSync(
      "git",
      ["hash-object", "--path=" + file, "--stdin"],
      { input: source, encoding: "utf8" },
    );
    assert.equal(raw, normalized);
    assert.throws(() =>
      verifyFingerprint(name, source + "SELECT 42;\n", sqlFingerprint(source)),
    );
    assert.throws(() =>
      validateNewMigration(name, source.replaceAll("\n", "\r\n")),
    );
  }
});
