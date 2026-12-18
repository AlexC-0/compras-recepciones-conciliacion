import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import {
  root,
  inside,
  cleanEnv,
  validateArchive,
  privateCommand,
  compareSnapshots,
  digest,
} from "../scripts/recovery-tools.mjs";
const folder = resolve(root, ".local/recovery-tool-tests", randomUUID());
mkdirSync(folder, { recursive: true });
const entry = {
  database: "compras_dev",
  purpose: "development",
  file: "compras_dev.dump",
  bytes: 12,
  sha256: digest("PGDMPpayload"),
  complete: true,
};
test("Recursos nuevos permanecen dentro del directorio propio; origen y rutas externas rechazados", () => {
  assert.throws(() => inside(resolve(root, ".local"), root));
  assert.throws(() => inside(folder, resolve(folder, "../otro")));
  assert.equal(
    inside(folder, resolve(folder, "propio")),
    resolve(folder, "propio"),
  );
});
test("Variables privadas de base y aplicación no se heredan a instalaciones o procesos hijos", () => {
  const old = process.env.COMPRAS_DATABASE_URL;
  process.env.COMPRAS_DATABASE_URL = "valor-no-publico";
  try {
    assert.equal(cleanEnv().COMPRAS_DATABASE_URL, undefined);
  } finally {
    if (old === undefined) delete process.env.COMPRAS_DATABASE_URL;
    else process.env.COMPRAS_DATABASE_URL = old;
  }
});
test("Respaldo inexistente o sin finalización rechazado antes de herramientas", () => {
  assert.throws(() => validateArchive(entry, folder), /inexistente/);
  assert.throws(
    () => validateArchive({ ...entry, complete: false }, folder),
    /incompleto/,
  );
  assert.throws(
    () => validateArchive({ ...entry, file: "../compras_dev.dump" }, folder),
    /incompleto/,
  );
});
test("Bytes alterados, truncados o formato equivocado no se marcan correctos", () => {
  for (const text of ["PGDMP", "PGDMPotrotexto", "wrongpayload"]) {
    writeFileSync(resolve(folder, entry.file), text);
    assert.throws(() => validateArchive(entry, folder), /alterado|incompleto/);
  }
});
test("Fallo de herramienta conserva log privado y no produce un éxito", () => {
  const log = resolve(folder, "failed-tool.log");
  assert.throws(
    () => privateCommand(process.execPath, ["-e", "process.exit(7)"], log),
    /Fallo de herramienta/,
  );
  assert.ok(existsSync(log));
  assert.equal(existsSync(resolve(folder, "manifest.json")), false);
});
test("Comparación exige todas las tablas, exactitud decimal, secuencias y permisos", () => {
  const state = {
    tables: {
      orders: { count: 1, sha256: digest("125.00") },
      sessions: { excluded: true },
    },
    sequences: {
      orders_number_seq: { last_value: "9007199254740993", is_called: true },
    },
    structure: { roles: [{ rolname: "compras_runtime", rolsuper: false }] },
  };
  assert.doesNotThrow(() => compareSnapshots(state, structuredClone(state)));
  for (const mutate of [
    (s) => delete s.tables.orders,
    (s) => (s.tables.orders.sha256 = digest("124.99")),
    (s) => (s.sequences.orders_number_seq.last_value = "9007199254740992"),
    (s) => (s.structure.roles[0].rolsuper = true),
  ]) {
    const changed = structuredClone(state);
    mutate(changed);
    assert.throws(() => compareSnapshots(state, changed));
  }
});
