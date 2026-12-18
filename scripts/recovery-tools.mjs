import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  realpathSync,
  statSync,
  readdirSync,
  openSync,
  closeSync,
  copyFileSync,
  cpSync,
} from "node:fs";
import { resolve, relative, dirname, join, sep, basename } from "node:path";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { createServer } from "node:net";
import pg from "pg";
import assert from "node:assert/strict";
import { root as projectRoot } from "./local-db.mjs";
export const root = projectRoot;
export const databases = [
  ["compras_dev", "development"],
  ["compras_test", "test"],
];
export const digest = (value) =>
  createHash("sha256")
    .update(
      typeof value === "string" || Buffer.isBuffer(value)
        ? value
        : JSON.stringify(value),
    )
    .digest("hex");
export const json = (path) =>
  JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
export function save(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
}
// Solo se heredan ubicaciones y opciones básicas del sistema. Cada herramienta
// añade después su configuración explícita; otras variables se descartan.
const inheritedSystemVariables = new Set([
  "PATH",
  "PATHEXT",
  "SYSTEMROOT",
  "WINDIR",
  "SYSTEMDRIVE",
  "COMSPEC",
  "TEMP",
  "TMP",
  "TMPDIR",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMW6432",
  "COMMONPROGRAMFILES",
  "COMMONPROGRAMFILES(X86)",
  "COMMONPROGRAMW6432",
  "HOME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
]);
export function cleanEnv(environment = process.env) {
  return Object.fromEntries(
    Object.entries(environment).filter(([name]) =>
      inheritedSystemVariables.has(name.toUpperCase()),
    ),
  );
}

export function inside(parent, path) {
  const p = realpathSync(parent),
    target = resolve(path),
    r = relative(p, target);
  if (!r || r.startsWith("..") || resolve(p, r) !== target)
    throw Error("Ruta fuera del recurso propio");
  if (existsSync(target) && relative(p, realpathSync(target)).startsWith(".."))
    throw Error("Enlace fuera del recurso propio");
  let ancestor = dirname(target);
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  if (relative(p, realpathSync(ancestor)).startsWith(".."))
    throw Error("Enlace fuera del recurso propio");
  return target;
}
export function configuration(installation = root) {
  return json(resolve(installation, ".local/config.json"));
}
export async function connect(
  installation = root,
  database = "postgres",
  role = "compras_admin",
) {
  const cfg = configuration(installation);
  assert.equal(cfg.port, 55473, "Puerto propio esperado");
  const c = new pg.Client({
    host: "127.0.0.1",
    port: cfg.port,
    database,
    user: role,
    password: cfg.passwords[role],
    options: "-c search_path=compras,public -c timezone=UTC",
    connectionTimeoutMillis: 5000,
    application_name: "compras-recovery",
  });
  await c.connect();
  return c;
}
export async function cluster(installation = root) {
  const cfg = configuration(installation);
  if (!cfg.identifier)
    throw Error("Falta identificador persistido del clúster");
  const c = await connect(installation);
  try {
    const r = (
      await c.query(
        "SELECT current_user role,current_database() db,current_setting('data_directory') directory,host(inet_server_addr()) host,inet_server_port() port,system_identifier::text identifier,pg_postmaster_start_time()::text started FROM pg_control_system()",
      )
    ).rows[0];
    if (
      r.role !== "compras_admin" ||
      r.db !== "postgres" ||
      r.host !== "127.0.0.1" ||
      r.port !== 55473 ||
      r.identifier !== cfg.identifier ||
      realpathSync(r.directory) !==
        realpathSync(resolve(installation, ".local/pgdata"))
    )
      throw Error("Clúster ajeno o identidad inesperada");
    return r;
  } finally {
    await c.end();
  }
}
export async function databaseIdentity(installation, database, purpose) {
  await cluster(installation);
  const c = await connect(installation, database, "compras_owner");
  try {
    const r = (
      await c.query(
        "SELECT current_database() db,current_user role,pg_get_userbyid(datdba) owner,host(inet_server_addr()) host,inet_server_port() port FROM pg_database WHERE datname=current_database()",
      )
    ).rows[0];
    const m = (await c.query("SELECT marker,purpose FROM compras.identity"))
      .rows;
    if (
      r.db !== database ||
      !databases.some(([d, p]) => d === database && p === purpose) ||
      r.role !== "compras_owner" ||
      r.owner !== "compras_owner" ||
      r.host !== "127.0.0.1" ||
      r.port !== 55473 ||
      m.length !== 1 ||
      m[0].marker !== "compras-recepciones-conciliacion" ||
      m[0].purpose !== purpose
    )
      throw Error("Identidad o propósito incorrectos");
    return { ...r, ...m[0] };
  } finally {
    await c.end();
  }
}
export async function freePort(port) {
  await new Promise((ok, no) => {
    const s = createServer();
    s.once("error", no);
    s.listen(port, "127.0.0.1", () => s.close(ok));
  });
}
export function privateCommand(program, args, log, options = {}) {
  const fd = openSync(log, "a");
  try {
    const result = spawnSync(program, args, {
      ...options,
      env: options.env ?? cleanEnv(),
      windowsHide: true,
      stdio: ["ignore", fd, fd],
    });
    if (result.error || result.status !== 0)
      throw Error(
        "Fallo de herramienta; salida privada conservada: " + basename(log),
      );
    return result.status;
  } finally {
    closeSync(fd);
  }
}
export async function localCommand(installation, command, log) {
  if (!["setup", "start"].includes(command)) await cluster(installation);
  return privateCommand(
    process.execPath,
    ["scripts/local-db.mjs", command],
    log,
    { cwd: installation },
  );
}
export async function snapshot(installation, database, purpose, client) {
  if (!client) await databaseIdentity(installation, database, purpose);
  const c = client ?? (await connect(installation, database, "compras_owner"));
  try {
    const tables = (
        await c.query(
          "SELECT tablename FROM pg_tables WHERE schemaname='compras' ORDER BY tablename",
        )
      ).rows.map((r) => r.tablename),
      data = {},
      summary = {};
    for (const table of tables) {
      assert.match(table, /^[a-z_]+$/);
      if (table === "sessions") {
        summary[table] = {
          excluded: true,
          policy: "schema retained; session rows excluded",
        };
        continue;
      }
      const rows = (
        await c.query(
          "SELECT to_jsonb(t)::text value FROM compras." +
            table +
            ' t ORDER BY to_jsonb(t)::text COLLATE "C"',
        )
      ).rows.map((r) => r.value);
      data[table] = rows;
      summary[table] = { count: rows.length, sha256: digest(rows) };
    }
    const sequences = {};
    for (const r of (
      await c.query(
        "SELECT sequencename FROM pg_sequences WHERE schemaname='compras' ORDER BY sequencename",
      )
    ).rows) {
      assert.match(r.sequencename, /^[a-z_]+$/);
      sequences[r.sequencename] = (
        await c.query(
          "SELECT last_value::text,is_called FROM compras." + r.sequencename,
        )
      ).rows[0];
    }
    const queries = {
      relations:
        "SELECT c.relname,c.relkind,pg_get_userbyid(c.relowner) owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='compras' ORDER BY c.relname",
      columns:
        "SELECT table_name,column_name,ordinal_position,data_type,is_nullable,column_default,is_identity,identity_generation FROM information_schema.columns WHERE table_schema='compras' ORDER BY table_name,ordinal_position",
      functions:
        "SELECT p.proname,pg_get_function_identity_arguments(p.oid) args,pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='compras' ORDER BY p.proname,args",
      views:
        "SELECT viewname,definition FROM pg_views WHERE schemaname='compras' ORDER BY viewname",
      triggers:
        "SELECT c.relname,t.tgname,pg_get_triggerdef(t.oid) definition,t.tgenabled FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='compras' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname",
      constraints:
        "SELECT c.relname,k.conname,pg_get_constraintdef(k.oid) definition,k.convalidated FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='compras' ORDER BY c.relname,k.conname",
      grants:
        "SELECT grantee,table_name,privilege_type,is_grantable FROM information_schema.role_table_grants WHERE table_schema='compras' ORDER BY grantee,table_name,privilege_type",
      columnGrants:
        "SELECT grantee,table_name,column_name,privilege_type,is_grantable FROM information_schema.column_privileges WHERE table_schema='compras' ORDER BY grantee,table_name,column_name,privilege_type",
      roles:
        "SELECT rolname,rolsuper,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls FROM pg_roles WHERE rolname IN ('compras_owner','compras_runtime') ORDER BY rolname",
    };
    const structure = {};
    for (const [key, sql] of Object.entries(queries))
      structure[key] = (await c.query(sql)).rows;
    return {
      database,
      purpose,
      tables: summary,
      sequences,
      structureSha256: digest(structure),
      structure,
      data,
    };
  } finally {
    if (!client) await c.end();
  }
}
export const publicSnapshot = (s) => ({
  database: s.database,
  purpose: s.purpose,
  tables: s.tables,
  sequences: s.sequences,
  structureSha256: s.structureSha256,
});
export function compareSnapshots(a, b) {
  assert.deepEqual(b.tables, a.tables, "Datos de negocio");
  assert.deepEqual(b.sequences, a.sequences, "Estado de secuencias");
  assert.deepEqual(
    b.structure,
    a.structure,
    "Esquema, propietarios y permisos",
  );
}
export function clientTools() {
  const base = resolve(root, ".local/postgres-client/pgsql/bin");
  for (const name of ["pg_dump", "pg_restore"])
    if (!existsSync(resolve(base, name + ".exe")))
      throw Error("Faltan clientes PostgreSQL locales verificados");
  return base;
}
function pgEnvironment(installation, folder) {
  const cfg = configuration(installation),
    path = resolve(folder, "pgpass");
  writeFileSync(
    path,
    ["compras_admin", "compras_owner"]
      .flatMap((role) =>
        databases.map(
          ([database]) =>
            `127.0.0.1:55473:${database}:${role}:${cfg.passwords[role]}`,
        ),
      )
      .join("\n") + "\n",
    { mode: 0o600 },
  );
  return { ...cleanEnv(), PGPASSFILE: path, PGCONNECT_TIMEOUT: "5" };
}
export function validateArchive(entry, folder, tools) {
  if (
    !entry ||
    !["compras_dev", "compras_test"].includes(entry.database) ||
    entry.file !== entry.database + ".dump" ||
    entry.complete !== true
  )
    throw Error("Manifiesto de archivo incompleto");
  const file = inside(folder, resolve(folder, entry.file));
  if (!existsSync(file) || !statSync(file).isFile())
    throw Error("Archivo de respaldo inexistente");
  const bytes = readFileSync(file);
  if (
    bytes.length !== entry.bytes ||
    digest(bytes) !== entry.sha256 ||
    bytes.subarray(0, 5).toString() !== "PGDMP"
  )
    throw Error("Respaldo alterado o incompleto");
  privateCommand(
    resolve(tools ?? clientTools(), "pg_restore.exe"),
    ["--list", file],
    resolve(folder, entry.database + "-validation.log"),
  );
  return file;
}
export async function backup(installation = root) {
  const source = await cluster(installation);
  await freePort(3193);
  await freePort(3194);
  const check = await connect(installation);
  try {
    const others = (
      await check.query(
        "SELECT count(*)::int n FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid() AND datname IN ('compras_dev','compras_test')",
      )
    ).rows[0].n;
    if (others)
      throw Error("Hay conexiones que pueden escribir; respaldo detenido");
  } finally {
    await check.end();
  }
  const folder = resolve(
    root,
    ".local/backups",
    new Date().toISOString().replaceAll(":", "-") +
      "-" +
      randomUUID().slice(0, 8),
  );
  mkdirSync(folder, { recursive: true });
  const manifest = {
    version: 1,
    complete: false,
    createdAt: new Date().toISOString(),
    source: {
      installation,
      identifier: source.identifier,
      host: source.host,
      port: source.port,
    },
    sessionPolicy:
      "exclude-table-data=compras.sessions; accounts and schema retained; old sessions must not authenticate",
    consistency:
      "Own APIs stopped, no other database client connections before capture; exported repeatable-read snapshot per database; no writes/tests during capture",
    toolVersions: {},
    candidateHead: execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: installation,
      encoding: "utf8",
      windowsHide: true,
    }).trim(),
    candidateFiles: candidateFiles()
      .filter((p) => !p.startsWith("docs/evidence/"))
      .map((path) => ({
        path,
        sha256: digest(readFileSync(resolve(installation, path))),
      })),
    sourceMigrations: readdirSync(resolve(installation, "db/migrations"))
      .filter((n) => n.endsWith(".sql"))
      .sort()
      .map((name) => ({
        name,
        sha256: digest(
          readFileSync(resolve(installation, "db/migrations", name)),
        ),
      })),
    databases: [],
  };
  save(resolve(folder, "attempt.json"), manifest);
  const tools = clientTools();
  for (const name of ["pg_dump", "pg_restore"])
    manifest.toolVersions[name] = execFileSync(
      resolve(tools, name + ".exe"),
      ["--version"],
      { encoding: "utf8", windowsHide: true },
    ).trim();
  const env = pgEnvironment(installation, folder);
  save(
    resolve(folder, "application-accounts.json"),
    configuration(installation).users,
  );
  try {
    for (const [database, purpose] of databases) {
      await databaseIdentity(installation, database, purpose);
      const c = await connect(installation, database, "compras_owner");
      try {
        await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const exported = (await c.query("SELECT pg_export_snapshot() snapshot"))
          .rows[0].snapshot;
        const state = await snapshot(installation, database, purpose, c);
        save(resolve(folder, database + "-snapshot.json"), state);
        const file = database + ".dump";
        privateCommand(
          resolve(tools, "pg_dump.exe"),
          [
            "--host=127.0.0.1",
            "--port=55473",
            "--username=compras_owner",
            "--no-password",
            "--format=custom",
            "--exclude-table-data=compras.sessions",
            "--snapshot=" + exported,
            "--file=" + resolve(folder, file),
            database,
          ],
          resolve(folder, database + "-dump.log"),
          { env },
        );
        const entry = {
          database,
          purpose,
          file,
          bytes: statSync(resolve(folder, file)).size,
          sha256: digest(readFileSync(resolve(folder, file))),
          complete: true,
          snapshot: publicSnapshot(state),
        };
        validateArchive(entry, folder, tools);
        manifest.databases.push(entry);
        await c.query("COMMIT");
      } finally {
        await c.end();
      }
    }
    manifest.complete = true;
    manifest.finishedAt = new Date().toISOString();
    save(resolve(folder, "manifest.json"), manifest);
    return { folder, manifest };
  } catch (error) {
    save(resolve(folder, "failure.json"), {
      complete: false,
      recordedAt: new Date().toISOString(),
      reason: error.message,
    });
    throw error;
  }
}
export function candidateFiles() {
  const tracked = execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  }).split("\0");
  const others = execFileSync(
    "git",
    ["ls-files", "--others", "--exclude-standard", "-z"],
    { cwd: root, encoding: "utf8", windowsHide: true },
  ).split("\0");
  return [...new Set([...tracked, ...others].filter(Boolean))].sort();
}
export function copyCandidate(destination) {
  inside(resolve(root, ".local"), destination);
  if (existsSync(destination))
    throw Error("La instalación de destino ya existe");
  mkdirSync(destination, { recursive: true });
  const inventory = [];
  for (const path of candidateFiles()) {
    assert.ok(
      !path
        .split(/[\\/]/)
        .some((s) => [".local", ".git", "node_modules", "dist"].includes(s)),
    );
    const bytes = readFileSync(resolve(root, path));
    mkdirSync(dirname(resolve(destination, path)), { recursive: true });
    writeFileSync(resolve(destination, path), bytes);
    assert.equal(
      digest(readFileSync(resolve(destination, path))),
      digest(bytes),
    );
    inventory.push({ path, bytes: bytes.length, sha256: digest(bytes) });
  }
  // Solo objetos y referencias publicados para pruebas históricas; sin índice, remotos ni hooks.
  mkdirSync(resolve(destination, ".git"));
  for (const name of ["objects", "refs", "HEAD", "packed-refs"])
    if (existsSync(resolve(root, ".git", name)))
      cpSync(resolve(root, ".git", name), resolve(destination, ".git", name), {
        recursive: true,
      });
  writeFileSync(
    resolve(destination, ".git/config"),
    "[core]\nrepositoryformatversion=0\nbare=false\nfilemode=false\nautocrlf=false\n",
  );
  return inventory;
}
export function targetDescriptor(installation) {
  const marker = json(resolve(installation, ".local/recovery-target.json"));
  if (
    marker.marker !== "compras-recovery-target" ||
    marker.installation !== realpathSync(installation) ||
    !["restored", "clean"].includes(marker.kind) ||
    !marker.id
  )
    throw Error("Marcador de destino incorrecto");
  inside(resolve(root, ".local"), installation);
  return marker;
}
export function markTarget(installation, kind) {
  inside(resolve(root, ".local"), installation);
  mkdirSync(resolve(installation, ".local"), { recursive: false });
  const descriptor = {
    marker: "compras-recovery-target",
    id: randomUUID(),
    kind,
    installation: realpathSync(installation),
    createdAt: new Date().toISOString(),
  };
  save(resolve(installation, ".local/recovery-target.json"), descriptor);
  return descriptor;
}
export async function provisionRestore(installation, accounts, log) {
  const marker = targetDescriptor(installation);
  assert.equal(marker.kind, "restored");
  if (
    existsSync(resolve(installation, ".local/config.json")) ||
    existsSync(resolve(installation, ".local/pgdata"))
  )
    throw Error("Destino ya inicializado");
  await freePort(55473);
  const cfg = {
    port: 55473,
    passwords: Object.fromEntries(
      ["compras_admin", "compras_owner", "compras_runtime"].map((r) => [
        r,
        randomBytes(32).toString("hex"),
      ]),
    ),
    users: accounts,
  };
  save(resolve(installation, ".local/config.json"), cfg);
  writeFileSync(
    resolve(installation, ".local/init-password"),
    cfg.passwords.compras_admin,
    { mode: 0o600 },
  );
  const bin = resolve(
    installation,
    "node_modules/@embedded-postgres/windows-x64/native/bin",
  );
  privateCommand(
    resolve(bin, "initdb.exe"),
    [
      "-D",
      resolve(installation, ".local/pgdata"),
      "-U",
      "compras_admin",
      "-A",
      "scram-sha-256",
      "--pwfile=" + resolve(installation, ".local/init-password"),
      "--encoding=UTF8",
      "--locale=C",
    ],
    log,
  );
  // El arranque local verifica PGDATA y fija el identificador de este clúster nuevo.
  privateCommand(process.execPath, ["scripts/local-db.mjs", "start"], log, {
    cwd: installation,
  });
  await cluster(installation);
  const c = await connect(installation);
  try {
    for (const role of ["compras_owner", "compras_runtime"])
      await c.query(
        `CREATE ROLE ${role} LOGIN PASSWORD '${cfg.passwords[role]}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
      );
    for (const [database, purpose] of databases) {
      await c.query("CREATE DATABASE " + database + " OWNER compras_owner");
      await c.query("REVOKE ALL ON DATABASE " + database + " FROM PUBLIC");
      await c.query(
        "GRANT CONNECT ON DATABASE " + database + " TO compras_runtime",
      );
      await c.query(
        `COMMENT ON DATABASE ${database} IS '${"compras-recovery:" + marker.id + ":" + purpose + ":empty"}'`,
      );
    }
  } finally {
    await c.end();
  }
  writeAppEnv(installation);
}
export function writeAppEnv(installation) {
  const cfg = configuration(installation);
  writeFileSync(
    resolve(installation, ".local/app.env"),
    `COMPRAS_DATABASE_URL=postgresql://compras_runtime:${cfg.passwords.compras_runtime}@127.0.0.1:55473/compras_dev\nCOMPRAS_PORT=3193\nCOMPRAS_ORIGIN=http://127.0.0.1:3193\nCOMPRAS_SECURE_COOKIE=false\n`,
    { mode: 0o600 },
  );
}
export async function emptyTarget(
  installation,
  database,
  purpose,
  sourceIdentifier,
) {
  const marker = targetDescriptor(installation),
    state = await cluster(installation);
  if (state.identifier === sourceIdentifier)
    throw Error("Destino coincide con el origen");
  const c = await connect(installation, database);
  try {
    const r = (
      await c.query(
        "SELECT current_database() db,pg_get_userbyid(datdba) owner,shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()",
      )
    ).rows[0];
    const schemas = (
      await c.query(
        "SELECT nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','public') AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp_%'",
      )
    ).rows;
    const publicObjects = (
      await c.query(
        "SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'",
      )
    ).rows[0].n;
    if (
      !databases.some(([d, p]) => d === database && p === purpose) ||
      r.db !== database ||
      r.owner !== "compras_owner" ||
      r.marker !== `compras-recovery:${marker.id}:${purpose}:empty` ||
      schemas.length ||
      publicObjects
    )
      throw Error("Destino incorrecto o no vacío");
    return {
      identifier: state.identifier,
      marker: marker.id,
      database,
      purpose,
      empty: true,
    };
  } finally {
    await c.end();
  }
}
export async function restore(installation, backupFolder) {
  inside(resolve(root, ".local"), backupFolder);
  const folder = realpathSync(backupFolder),
    manifest = json(resolve(folder, "manifest.json"));
  if (
    manifest.version !== 1 ||
    !/^\d+$/.test(manifest.source?.identifier ?? "") ||
    manifest.complete !== true ||
    manifest.databases.length !== 2 ||
    databases.some(
      ([d, p]) =>
        manifest.databases.filter((e) => e.database === d && e.purpose === p)
          .length !== 1,
    )
  )
    throw Error("Respaldo no completado");
  if (
    relative(resolve(installation, ".local/pgdata"), folder).startsWith(
      "..",
    ) === false ||
    relative(installation, folder).startsWith("..") === false
  )
    throw Error("El respaldo debe estar fuera del destino");
  const entries = manifest.databases;
  for (const e of entries) validateArchive(e, folder);
  for (const e of entries)
    await emptyTarget(
      installation,
      e.database,
      e.purpose,
      manifest.source.identifier,
    );
  const env = pgEnvironment(installation, resolve(installation, ".local"));
  for (const e of entries) {
    await emptyTarget(
      installation,
      e.database,
      e.purpose,
      manifest.source.identifier,
    );
    privateCommand(
      resolve(clientTools(), "pg_restore.exe"),
      [
        "--host=127.0.0.1",
        "--port=55473",
        "--username=compras_admin",
        "--no-password",
        "--exit-on-error",
        "--single-transaction",
        "--dbname=" + e.database,
        resolve(folder, e.file),
      ],
      resolve(installation, ".local", e.database + "-restore.log"),
      { env },
    );
    await databaseIdentity(installation, e.database, e.purpose);
    const c = await connect(installation, e.database);
    try {
      assert.equal(
        (await c.query("SELECT count(*)::int n FROM compras.sessions")).rows[0]
          .n,
        0,
        "No restaurar sesiones",
      );
    } finally {
      await c.end();
    }
    const current = await snapshot(installation, e.database, e.purpose);
    compareSnapshots(
      json(resolve(folder, e.database + "-snapshot.json")),
      current,
    );
  }
  return {
    complete: true,
    comparedBeforeNewWrites: true,
    databases: entries.map((e) => ({
      database: e.database,
      purpose: e.purpose,
      exactBusinessMatch: true,
      sessions: 0,
    })),
  };
}
export async function startApi(installation, log) {
  await cluster(installation);
  await databaseIdentity(installation, "compras_dev", "development");
  await freePort(3193);
  const fd = openSync(log, "a"),
    child = spawn(
      process.execPath,
      ["--env-file=.local/app.env", "apps/api/src/server.ts"],
      {
        cwd: installation,
        env: { ...cleanEnv(), NODE_ENV: "development" },
        windowsHide: true,
        stdio: ["ignore", fd, fd],
      },
    );
  closeSync(fd);
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error("API terminó durante arranque");
    try {
      if ((await fetch("http://127.0.0.1:3193/api/session")).status === 401)
        return child;
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  child.kill();
  throw Error("API no disponible");
}
export async function stopApi(child) {
  if (!child || child.exitCode !== null) return;
  const done = new Promise((r) => child.once("exit", r));
  child.kill();
  await done;
  await freePort(3193);
}

export async function installDependencies(installation, log) {
  await freePort(55473);
  const npm = resolve(
    dirname(process.execPath),
    "node_modules/npm/bin/npm-cli.js",
  );
  if (!existsSync(npm))
    throw Error("No se localiza el ejecutor npm del Node comprobado");
  return privateCommand(process.execPath, [npm, "ci"], log, {
    cwd: installation,
  });
}
