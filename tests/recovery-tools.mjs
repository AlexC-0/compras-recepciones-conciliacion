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
test("Entorno mínimo conserva variables del sistema con sus nombres y valores originales", () => {
  const system = {
    Path: "ruta-ficticia-de-herramientas",
    SystemRoot: "sistema-ficticio",
    WINDIR: "sistema-ficticio",
    ComSpec: "interprete-ficticio",
    PATHEXT: ".EXE;.CMD",
    TEMP: "temporales-ficticios",
    TMP: "temporales-ficticios",
    TMPDIR: "temporales-ficticios",
    USERPROFILE: "perfil-ficticio",
    APPDATA: "datos-ficticios",
    LOCALAPPDATA: "datos-locales-ficticios",
    HOME: "perfil-ficticio",
    LANG: "es_ES.UTF-8",
    TZ: "Europe/Madrid",
  };
  assert.deepEqual(cleanEnv(system), system);
  assert.deepEqual(
    cleanEnv({ path: "herramientas", systemroot: "sistema", temp: "temporal" }),
    { path: "herramientas", systemroot: "sistema", temp: "temporal" },
  );
});

test("Entorno mínimo descarta configuración privada conocida y variables ajenas no enumeradas", () => {
  const names = [
    "COMPRAS_DATABASE_URL",
    "PGPASSWORD",
    "PGPASSFILE",
    "PGSERVICE",
    "DOCUMENT_ARCHIVE_KEY",
    "DATABASE_URL",
    "NODE_OPTIONS",
    "NODE_PATH",
    "NODE_ENV",
    "WAREHOUSE_ACCESS_TOKEN",
    "SUPPLIER_PRIVATE_SETTING",
    "UNRELATED_SERVICE_CONFIG",
    "npm_config_registry",
    "HTTPS_PROXY",
  ];
  const environment = Object.fromEntries(
    names.map((name) => [name, "valor-ficticio"]),
  );
  assert.deepEqual(cleanEnv(environment), {});
  const before = { ...environment };
  cleanEnv(environment);
  assert.deepEqual(environment, before, "No modificar el entorno recibido");
});

test("Proceso hijo real recibe el entorno mínimo y ejecuta Node, npm y herramientas del sistema", () => {
  const injected = {
    COMPRAS_DATABASE_URL: "conexion-ficticia",
    PGPASSWORD: "clave-ficticia",
    DOCUMENT_ARCHIVE_KEY: "archivo-ficticio",
    WAREHOUSE_ACCESS_TOKEN: "token-ficticio",
    SUPPLIER_PRIVATE_SETTING: "ajuste-ficticio",
    UNRELATED_SERVICE_CONFIG: "servicio-ficticio",
    DATABASE_URL: "conexion-ficticia",
    NODE_OPTIONS: "--opcion-ficticia-no-valida",
    NODE_PATH: "modulos-ficticios",
    NODE_ENV: "entorno-ficticio",
  };
  const previous = Object.fromEntries(
    Object.keys(injected).map((name) => [name, process.env[name]]),
  );
  const log = resolve(folder, "child-environment.json");
  try {
    Object.assign(process.env, injected);
    const code = [
      "const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');",
      "const denied=" + JSON.stringify(Object.keys(injected)) + ";",
      "for(const name of denied)assert.equal(process.env[name],undefined);",
      "assert.ok(process.env.PATH||process.env.Path);assert.ok(fs.existsSync(process.env.TEMP||process.env.TMP||process.env.TMPDIR));",
      "cp.execFileSync(process.execPath,['-e','process.exit(0)'],{windowsHide:true,stdio:'ignore'});",
      "const npm=path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');assert.ok(fs.existsSync(npm));cp.execFileSync(process.execPath,[npm,'--version'],{windowsHide:true,stdio:'ignore'});",
      "if(process.platform==='win32'){assert.ok(process.env.SystemRoot||process.env.SYSTEMROOT);cp.execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','exit 0'],{windowsHide:true,stdio:'ignore'});}",
      "console.log(JSON.stringify({privateVariablesAbsent:true,systemVariablesAvailable:true,nodeExecuted:true,npmExecuted:true,systemToolExecuted:process.platform==='win32'}));",
    ].join("\n");
    privateCommand(process.execPath, ["-e", code], log);
    const result = JSON.parse(readFileSync(log, "utf8"));
    assert.equal(result.privateVariablesAbsent, true);
    assert.equal(result.systemVariablesAvailable, true);
    assert.equal(result.nodeExecuted, true);
    assert.equal(result.npmExecuted, true);
    assert.equal(result.systemToolExecuted, process.platform === "win32");
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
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
