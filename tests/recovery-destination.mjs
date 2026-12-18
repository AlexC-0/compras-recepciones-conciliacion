import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  root,
  json,
  save,
  configuration,
  cluster,
  emptyTarget,
  restore,
  snapshot,
  compareSnapshots,
  digest,
} from "../scripts/recovery-tools.mjs";
const run = json(resolve(root, ".local/recovery-latest.json")),
  target = run.restored,
  reference = json(resolve(run.privateFolder, "backup-reference.json")),
  manifest = json(resolve(reference.folder, "manifest.json"));
const folder = resolve(
  run.privateFolder,
  "negative-destination-" + randomUUID(),
);
mkdirSync(folder, { recursive: true });
let beforeState;
before(async () => {
  await cluster(target);
  beforeState = await snapshot(target, "compras_dev", "development");
});
after(async () => {
  compareSnapshots(
    beforeState,
    await snapshot(target, "compras_dev", "development"),
  );
});
test("Destino restaurado no vacío y origen original rechazados sin tocar datos", async () => {
  await assert.rejects(restore(target, reference.folder), /no vacío/);
  await assert.rejects(
    emptyTarget(root, "compras_dev", "development", manifest.source.identifier),
  );
});
test("Propósito incorrecto y metadatos de ensayo ajenos rechazados", async () => {
  await assert.rejects(
    emptyTarget(target, "compras_dev", "test", manifest.source.identifier),
    /incorrecto/,
  );
  const wrong = resolve(folder, "wrong-identity");
  mkdirSync(resolve(wrong, ".local/pgdata"), { recursive: true });
  save(resolve(wrong, ".local/config.json"), {
    ...configuration(target),
    identifier: "0",
  });
  await assert.rejects(cluster(wrong), /identidad inesperada/);
});
for (const mode of ["missing", "altered", "incomplete", "unreadable"])
  test(
    "Archivo de recuperación " +
      mode +
      " rechazado antes de escribir en PostgreSQL",
    async () => {
      const bad = resolve(folder, mode);
      mkdirSync(bad);
      const copy = structuredClone(manifest);
      for (const entry of copy.databases)
        copyFileSync(
          resolve(reference.folder, entry.file),
          resolve(bad, entry.file),
        );
      const entry = copy.databases[0];
      if (mode === "missing") {
        entry.file = "no-existe.dump";
      }
      if (mode === "altered") {
        const bytes = readFileSync(resolve(bad, entry.file));
        bytes[bytes.length - 1] ^= 1;
        writeFileSync(resolve(bad, entry.file), bytes);
      }
      if (mode === "incomplete") {
        copy.complete = false;
      }
      if (mode === "unreadable") {
        const bytes = Buffer.from("PGDMParchivo-no-valido");
        writeFileSync(resolve(bad, entry.file), bytes);
        entry.bytes = bytes.length;
        entry.sha256 = digest(bytes);
      }
      save(resolve(bad, "manifest.json"), copy);
      await assert.rejects(restore(target, bad));
      compareSnapshots(
        beforeState,
        await snapshot(target, "compras_dev", "development"),
      );
    },
  );
