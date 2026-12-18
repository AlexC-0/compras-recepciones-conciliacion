import { resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  cpSync,
  readdirSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import {
  root,
  databases,
  json,
  save,
  digest,
  configuration,
  cluster,
  connect,
  databaseIdentity,
  snapshot,
  publicSnapshot,
  compareSnapshots,
  backup,
  restore,
  copyCandidate,
  markTarget,
  provisionRestore,
  installDependencies,
  localCommand,
  privateCommand,
  startApi,
  stopApi,
  emptyTarget,
  validateArchive,
  freePort,
  targetDescriptor,
} from "./recovery-tools.mjs";
import {
  prepareCases,
  verifyCases,
  newOperation,
  actors,
  request,
} from "./recovery-cases.mjs";
const resumeLabel = ["--resume-empty", "--resume-checked"].includes(
  process.argv[2],
)
  ? process.argv[3]
  : null;
if (resumeLabel && !/^[0-9TZ.:-]+-[a-f0-9]{8}$/.test(resumeLabel))
  throw Error("Identificador de ensayo inválido");
const label =
    new Date().toISOString().replaceAll(":", "-") +
    "-" +
    randomUUID().slice(0, 8),
  privateFolder = resumeLabel
    ? dirname(
        json(
          resolve(root, "docs/evidence/recovery-" + resumeLabel + "/run.json"),
        ).installations.restored,
      )
    : resolve(root, ".local/recovery", label),
  publicFolder = resolve(root, "docs/evidence/recovery-" + label);
mkdirSync(privateFolder, { recursive: true });
mkdirSync(publicFolder, { recursive: true });
let report = {
  command: "node scripts/verify-recovery.mjs",
  startedAt: new Date().toISOString(),
  complete: false,
  platform: process.platform,
  node: process.version,
  initial: {
    api: false,
    postgres: existsSync(resolve(root, ".local/pgdata/postmaster.pid")),
  },
  checks: [],
  installations: {
    source: root,
    restored: resolve(privateFolder, "restored"),
    clean: resolve(privateFolder, "clean"),
  },
  pending: [
    "Interfaz de instalaciones restaurada y limpia",
    "Teclado físico con pestaña visible",
  ],
  sessionPolicy: "Sessions excluded; restored accounts and states retained",
};
let activeInstallation = null,
  api = null;
const checkpoint = () => save(resolve(publicFolder, "run.json"), report);
function note(check, data = {}) {
  report.checks.push({ check, recordedAt: new Date().toISOString(), ...data });
  checkpoint();
  console.log(check);
}
async function start(installation) {
  if (installation !== root) targetDescriptor(installation);
  if (activeInstallation)
    throw Error("Ya hay un clúster activo en el recorrido");
  if (existsSync(resolve(installation, ".local/config.json"))) {
    await localCommand(
      installation,
      "start",
      resolve(privateFolder, "commands.log"),
    );
  }
  activeInstallation = installation;
  return cluster(installation);
}
async function stop() {
  await stopApi(api);
  api = null;
  if (activeInstallation) {
    await localCommand(
      activeInstallation,
      "stop",
      resolve(privateFolder, "commands.log"),
    );
    activeInstallation = null;
  }
}
async function state(installation) {
  const snapshots = {};
  for (const [d, p] of databases)
    snapshots[d] = await snapshot(installation, d, p);
  return snapshots;
}
async function same(before, installation) {
  for (const [d, p] of databases)
    compareSnapshots(before[d], await snapshot(installation, d, p));
}
async function noMutation(installation, work) {
  const before = await state(installation);
  await work();
  await same(before, installation);
}
function build(installation) {
  privateCommand(
    process.execPath,
    [
      resolve(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
      "run",
      "build",
    ],
    resolve(installation, ".local/build.log"),
    { cwd: installation },
  );
}
if (resumeLabel) {
  const previousPath = resolve(
    root,
    "docs/evidence/recovery-" + resumeLabel + "/run.json",
  );
  const previous = json(previousPath);
  assert.equal(previous.complete, false);
  if (process.argv[2] === "--resume-empty")
    assert.equal(previous.failure?.message, "Destino incorrecto o no vacío");
  else
    assert.match(
      previous.failure?.message ?? "",
      /startsWith is not a function/,
    );
  report = {
    ...previous,
    command:
      "node scripts/verify-recovery.mjs " + process.argv[2] + " " + resumeLabel,
    startedAt: new Date().toISOString(),
    resumedFrom: relative(root, previousPath),
    previousFailure: previous.failure,
    checks: previous.checks.map((c) => ({
      ...c,
      previousEvidence: relative(root, previousPath),
    })),
  };
  delete report.failure;
}
let originalCluster,
  original,
  cases,
  prepared,
  backupResult,
  restored,
  clean,
  cleanFiles;
try {
  await freePort(3193);
  await freePort(3194);
  if (process.argv[2] !== "--resume-checked") {
    if (!resumeLabel) {
      originalCluster = await start(root);
      original = await state(root);
      save(resolve(privateFolder, "original-before-fixtures.json"), original);
      note("Origen identificado", {
        cluster: originalCluster,
        databases: Object.values(original).map(publicSnapshot),
      });
      build(root);
      api = await startApi(root, resolve(privateFolder, "source-api.log"));
      cases = await prepareCases(root);
      save(resolve(privateFolder, "cases.json"), cases);
      prepared = await state(root);
      save(resolve(privateFolder, "source-prepared.json"), prepared);
      note("Casos representativos añadidos", {
        cases: Object.keys(cases.ids),
        photoSha256: digest(cases.photo),
      });
      const apiOne = api.pid;
      await stopApi(api);
      api = null;
      api = await startApi(root, resolve(privateFolder, "source-api.log"));
      assert.notEqual(api.pid, apiOne);
      await noMutation(root, async () =>
        note("Persistencia después de reiniciar API", {
          oldPid: apiOne,
          newPid: api.pid,
          result: await verifyCases(root, cases),
        }),
      );
      const beforePostgres = await cluster(root);
      await stop();
      const afterPostgres = await start(root);
      assert.equal(beforePostgres.identifier, afterPostgres.identifier);
      assert.notEqual(beforePostgres.started, afterPostgres.started);
      api = await startApi(root, resolve(privateFolder, "source-api.log"));
      await noMutation(root, async () =>
        note("Persistencia después de parar y arrancar PostgreSQL", {
          before: beforePostgres,
          after: afterPostgres,
          result: await verifyCases(root, cases),
        }),
      );
      await stopApi(api);
      api = null;
      backupResult = await backup(root);
      save(resolve(privateFolder, "backup-reference.json"), {
        folder: backupResult.folder,
      });
      save(
        resolve(publicFolder, "backup-manifest.json"),
        backupResult.manifest,
      );
      note("Respaldo lógico de ambas bases completo", {
        backupFolder: backupResult.folder,
        files: backupResult.manifest.databases.map((e) => ({
          database: e.database,
          bytes: e.bytes,
          sha256: e.sha256,
        })),
        versions: backupResult.manifest.toolVersions,
      });
      await same(prepared, root);
      await stop();
      restored = report.installations.restored;
      const restoredFiles = copyCandidate(restored);
      markTarget(restored, "restored");
      save(
        resolve(publicFolder, "restored-source-manifest.json"),
        restoredFiles,
      );
      await installDependencies(
        restored,
        resolve(restored, ".local/install.log"),
      );
      note("Dependencias de restauración instaladas desde bloqueo", {
        command: "npm ci",
        installation: restored,
      });
      await provisionRestore(
        restored,
        json(resolve(backupResult.folder, "application-accounts.json")),
        resolve(restored, ".local/provision.log"),
      );
      activeInstallation = restored;
    } else {
      originalCluster = report.checks.find(
        (c) => c.check === "Origen identificado",
      ).cluster;
      original = json(resolve(privateFolder, "original-before-fixtures.json"));
      prepared = json(resolve(privateFolder, "source-prepared.json"));
      cases = json(resolve(privateFolder, "cases.json"));
      const reference = json(resolve(privateFolder, "backup-reference.json"));
      backupResult = {
        folder: reference.folder,
        manifest: json(resolve(reference.folder, "manifest.json")),
      };
      restored = report.installations.restored;
      await start(restored);
      // Sin restauración previa: comprobar vacío antes de continuar con fuentes corregidas.
      for (const [d, p] of databases)
        await emptyTarget(restored, d, p, originalCluster.identifier);
      const { candidateFiles, targetDescriptor } =
        await import("./recovery-tools.mjs");
      targetDescriptor(restored);
      const synced = [];
      for (const path of candidateFiles()) {
        const bytes = readFileSync(resolve(root, path));
        mkdirSync(dirname(resolve(restored, path)), { recursive: true });
        writeFileSync(resolve(restored, path), bytes);
        synced.push({ path, sha256: digest(bytes), bytes: bytes.length });
      }
      save(resolve(publicFolder, "restored-source-manifest.json"), synced);
      note(
        "Continuación sobre destino propio aún vacío; sin repetir reinicios ni respaldo",
        { previousEvidence: report.resumedFrom },
      );
    }
    const destination = await cluster(restored);
    assert.notEqual(destination.identifier, originalCluster.identifier);
    report.restoredIdentifier = destination.identifier;
    for (const [d, p] of databases)
      await emptyTarget(restored, d, p, originalCluster.identifier);
    await assert.rejects(
      emptyTarget(
        root,
        "compras_dev",
        "development",
        originalCluster.identifier,
      ),
    );
    await assert.rejects(
      emptyTarget(restored, "compras_dev", "test", originalCluster.identifier),
    );
    note("Origen y propósito equivocado rechazados antes de restaurar");
    const recovered = await restore(restored, backupResult.folder);
    note("Restauración real y comparación inicial exacta", {
      destination,
      result: recovered,
    });
    await assert.rejects(restore(restored, backupResult.folder));
    note("Destino poblado rechazado sin nueva restauración");
    for (const [d] of databases) {
      const c = await connect(restored, d);
      try {
        const role = (
          await c.query(
            "SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname='compras_runtime'",
          )
        ).rows[0];
        assert.ok(Object.values(role).every((v) => v === false));
        assert.equal(
          (await c.query("SELECT count(*)::int n FROM sessions")).rows[0].n,
          0,
        );
      } finally {
        await c.end();
      }
    }
    build(restored);
    api = await startApi(restored, resolve(restored, ".local/api.log"));
    await noMutation(restored, async () =>
      note("Permisos, terminales y replay después de restauración", {
        result: await verifyCases(restored, cases, { restored: true }),
      }),
    );
    const continued = await newOperation(restored, cases);
    save(resolve(privateFolder, "restored-new-operation.json"), continued);
    note("Operación nueva y continuidad de secuencia", { result: continued });
    await stopApi(api);
    api = null;
    const recoveredState = await state(restored);
    for (let n = 0; n < 2; n++) {
      await localCommand(
        restored,
        "migrate",
        resolve(restored, ".local/repeated-tools.log"),
      );
      await localCommand(
        restored,
        "seed",
        resolve(restored, ".local/repeated-tools.log"),
      );
      await same(recoveredState, restored);
    }
    note("Migraciones y seed repetidos conservan datos recuperados");
    const restoredStarted = (await cluster(restored)).started;
    await stop();
    const rebooted = await start(restored);
    assert.notEqual(restoredStarted, rebooted.started);
    await same(recoveredState, restored);
    api = await startApi(restored, resolve(restored, ".local/api.log"));
    await noMutation(restored, async () =>
      note("Destino restaurado reiniciado y comprobado", {
        result: await verifyCases(restored, cases, { restored: true }),
      }),
    );
    await stop();
    clean = report.installations.clean;
    cleanFiles = copyCandidate(clean);
    markTarget(clean, "clean");
    save(resolve(publicFolder, "clean-source-manifest.json"), cleanFiles);
    for (const path of [
      "node_modules",
      "dist",
      ".local/pgdata",
      ".local/config.json",
      ".env",
    ])
      assert.equal(existsSync(resolve(clean, path)), false);
    await installDependencies(clean, resolve(clean, ".local/install.log"));
    note("Instalación independiente de fuentes candidatas", {
      files: cleanFiles.length,
      command: "npm ci",
      copiedWorkingTree: true,
      priorPrivateConfiguration: false,
    });
    privateCommand(
      process.execPath,
      ["scripts/local-db.mjs", "setup"],
      resolve(clean, ".local/setup.log"),
      { cwd: clean },
    );
    activeInstallation = clean;
    const cleanCluster = await cluster(clean);
    assert.notEqual(cleanCluster.identifier, originalCluster.identifier);
    assert.notEqual(cleanCluster.identifier, destination.identifier);
    report.cleanIdentifier = cleanCluster.identifier;
    const cc = await connect(clean, "compras_dev", "compras_owner");
    try {
      const names = (
        await cc.query("SELECT name FROM migrations ORDER BY name")
      ).rows.map((r) => r.name);
      assert.equal(names.length, 8);
      assert.deepEqual(names.slice(-2), [
        "007_catalogue_operations.sql",
        "008_catalogue_identity_guard.sql",
      ]);
    } finally {
      await cc.end();
    }
    build(clean);
    api = await startApi(clean, resolve(clean, ".local/api.log"));
    const cleanCases = await prepareCases(clean);
    save(resolve(privateFolder, "clean-cases.json"), cleanCases);
    await noMutation(clean, async () =>
      note(
        "Instalación limpia: acceso, catálogo tras 007/008 y recorrido funcional",
        { result: await verifyCases(clean, cleanCases) },
      ),
    );
    const cleanNew = await newOperation(clean, cleanCases);
    save(resolve(privateFolder, "clean-new-operation.json"), cleanNew);
    note("Instalación limpia opera con datos propios", { result: cleanNew });
    await stopApi(api);
    api = null;
    const npm = resolve(
      dirname(process.execPath),
      "node_modules/npm/bin/npm-cli.js",
    );
    privateCommand(
      process.execPath,
      [npm, "run", "evidence"],
      resolve(clean, ".local/regression.log"),
      { cwd: clean },
    );
  } else {
    originalCluster = report.checks.find(
      (c) => c.check === "Origen identificado",
    ).cluster;
    original = json(resolve(privateFolder, "original-before-fixtures.json"));
    prepared = json(resolve(privateFolder, "source-prepared.json"));
    cases = json(resolve(privateFolder, "cases.json"));
    restored = report.installations.restored;
    clean = report.installations.clean;
    cleanFiles = json(
      resolve(
        root,
        "docs/evidence/recovery-" + resumeLabel + "/clean-source-manifest.json",
      ),
    );
    await start(clean);
    note("Continuación de recopilación; no se repite regresión correcta", {
      previousEvidence: report.resumedFrom,
    });
  }
  const evidence = readdirSync(resolve(clean, "docs/evidence")).filter(
    (n) =>
      n.startsWith("integration-") &&
      !cleanFiles.some((f) => f.path.startsWith("docs/evidence/" + n + "/")),
  );
  assert.equal(evidence.length, 1);
  const regression = json(
    resolve(clean, "docs/evidence", evidence[0], "run.json"),
  );
  assert.equal(regression.exitCode, 0);
  const output = readFileSync(
    resolve(clean, "docs/evidence", evidence[0], "results.txt"),
    "utf8",
  );
  assert.match(output, /tests 142/);
  assert.match(output, /pass 142/);
  cpSync(
    resolve(clean, "docs/evidence", evidence[0]),
    resolve(publicFolder, "independent-regression"),
    { recursive: true, errorOnExist: true },
  );
  note("Regresión completa sobre instalación independiente", {
    tests: 142,
    pass: 142,
    fail: 0,
    testCommand: regression.testCommand,
  });
  privateCommand(
    process.execPath,
    ["--test", "tests/recovery-tools.mjs"],
    resolve(clean, ".local/recovery-tests.log"),
    { cwd: clean },
  );
  writeFileSync(
    resolve(publicFolder, "recovery-tests.txt"),
    readFileSync(resolve(clean, ".local/recovery-tests.log")),
  );
  note("Pruebas negativas de mecanismos de recuperación", {
    tests: 6,
    pass: 6,
  });
  await stop();
  await start(root);
  await same(prepared, root);
  const finalOriginal = await state(root);
  for (const [d] of databases)
    for (const [table, rows] of Object.entries(original[d].data)) {
      const now = new Set(finalOriginal[d].data[table]);
      assert.ok(
        rows.every((row) => now.has(row)),
        "Filas previas del origen conservadas: " + table,
      );
    }
  note("Origen conservado: filas anteriores y estado preparado sin cambios", {
    sameBusinessData: true,
    sequencesUnchanged: true,
  });
  report.complete = true;
  report.finishedAt = new Date().toISOString();
  save(resolve(privateFolder, "report-reference.json"), { publicFolder });
  save(resolve(root, ".local/recovery-latest.json"), {
    privateFolder,
    publicFolder,
    restored,
    clean,
  });
} catch (error) {
  report.failure = {
    recordedAt: new Date().toISOString(),
    name: error.name,
    message: error.message,
  };
  checkpoint();
  throw error;
} finally {
  await stop();
  if (report.initial.postgres) {
    await localCommand(root, "start", resolve(privateFolder, "commands.log"));
    report.finalSourcePostgresRunning = true;
  } else report.finalSourcePostgresRunning = false;
  report.finalApiRunning = false;
  checkpoint();
  console.log("Evidencias de recuperación:", relative(root, publicFolder));
}
