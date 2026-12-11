import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  realpathSync,
  openSync,
  closeSync,
  readdirSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { createServer } from "node:net";
import pg from "pg";
import {
  verifyFingerprint,
  validateNewMigration,
} from "./migration-fingerprints.mjs";
import { passwordHash } from "../apps/api/src/domain.ts";
import { identity, poolFor } from "../apps/api/src/db.ts";
export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const local = resolve(root, ".local");
const configFile = resolve(local, "config.json");
export const config = () =>
  JSON.parse(readFileSync(configFile, "utf8").replace(/^\uFEFF/, ""));
export const url = (c, database, user) =>
  `postgresql://${user}:${c.passwords[user]}@127.0.0.1:${c.port}/${database}`;
const bin = resolve(
  root,
  "node_modules/@embedded-postgres/windows-x64/native/bin",
);
function run(name, args) {
  const fd = openSync(resolve(local, "tools.log"), "a");
  try {
    return execFileSync(resolve(bin, `${name}.exe`), args, {
      cwd: root,
      windowsHide: true,
      stdio: ["ignore", fd, fd],
    });
  } finally {
    closeSync(fd);
  }
}
const secret = () => randomBytes(32).toString("hex");
async function portFree(port) {
  await new Promise((ok, no) => {
    const s = createServer();
    s.once("error", no);
    s.listen(port, "127.0.0.1", () => s.close(ok));
  });
}
async function admin(c, database = "postgres") {
  const p = new pg.Client({
    connectionString: url(c, database, "compras_admin"),
  });
  await p.connect();
  return p;
}
async function verify(c, p) {
  const {
    rows: [r],
  } = await p.query(
    "SELECT current_user role,current_database() db,current_setting('data_directory') directory,host(inet_server_addr()) host,inet_server_port() port,system_identifier::text identifier FROM pg_control_system()",
  );
  if (
    r.role !== "compras_admin" ||
    r.host !== "127.0.0.1" ||
    r.port !== c.port ||
    realpathSync(r.directory) !== realpathSync(resolve(local, "pgdata")) ||
    (c.identifier && r.identifier !== c.identifier)
  )
    throw Error("Clúster ajeno o identidad inesperada");
  return r;
}
async function start(c) {
  if (existsSync(resolve(local, "pgdata/postmaster.pid"))) {
    const p = await admin(c);
    try {
      const r = await verify(c, p);
      if (!c.identifier) {
        c.identifier = r.identifier;
        writeFileSync(configFile, JSON.stringify(c, null, 2));
      }
    } finally {
      await p.end();
    }
    return;
  }
  await portFree(c.port);
  run("pg_ctl", [
    "-D",
    resolve(local, "pgdata"),
    "-l",
    resolve(local, "postgres.log"),
    "-o",
    `-h 127.0.0.1 -p ${c.port}`,
    "-w",
    "start",
  ]);
  const p = await admin(c);
  try {
    const r = await verify(c, p);
    if (!c.identifier) {
      c.identifier = r.identifier;
      writeFileSync(configFile, JSON.stringify(c, null, 2));
    }
  } finally {
    await p.end();
  }
}
async function prepare(c) {
  const p = await admin(c);
  try {
    await verify(c, p);
    for (const role of ["compras_owner", "compras_runtime"]) {
      const { rows } = await p.query(
        "SELECT rolname,rolsuper,rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname=$1",
        [role],
      );
      if (!rows.length)
        await p.query(
          `CREATE ROLE ${role} LOGIN PASSWORD '${c.passwords[role]}' NOSUPERUSER NOCREATEDB NOCREATEROLE`,
        );
      else if (rows[0].rolsuper || rows[0].rolcreaterole || rows[0].rolcreatedb)
        throw Error("Rol inesperado");
    }
    for (const name of ["compras_dev", "compras_test"]) {
      const { rows } = await p.query(
        "SELECT pg_get_userbyid(datdba) owner FROM pg_database WHERE datname=$1",
        [name],
      );
      if (!rows.length) {
        await p.query(`CREATE DATABASE ${name} OWNER compras_owner`);
        await p.query(`REVOKE ALL ON DATABASE ${name} FROM PUBLIC`);
        await p.query(`GRANT CONNECT ON DATABASE ${name} TO compras_runtime`);
      } else if (rows[0].owner !== "compras_owner")
        throw Error("Propietario inesperado");
    }
  } finally {
    await p.end();
  }
}
async function migrate(c) {
  // Validar todos los destinos e históricos antes de aplicar cambios en cualquiera de ellos.
  for (const [database, purpose] of [
    ["compras_dev", "development"],
    ["compras_test", "test"],
  ]) {
    const check = poolFor(url(c, database, "compras_owner"));
    try {
      const {
        rows: [state],
      } = await check.query(
        "SELECT to_regclass('compras.migrations') installed",
      );
      if (state.installed) {
        await identity(check, purpose, true);
        const { rows } = await check.query(
          "SELECT name,sha256 FROM migrations ORDER BY name",
        );
        for (const row of rows)
          verifyFingerprint(
            row.name,
            readFileSync(resolve(root, "db/migrations", row.name), "utf8"),
            row.sha256,
          );
      }
    } finally {
      await check.end();
    }
  }
  for (const [database, purpose] of [
    ["compras_dev", "development"],
    ["compras_test", "test"],
  ]) {
    const p = poolFor(url(c, database, "compras_owner"));
    try {
      const {
        rows: [r],
      } = await p.query(
        "SELECT current_user role,current_database() db,pg_get_userbyid(datdba) owner FROM pg_database WHERE datname=current_database()",
      );
      if (
        r.role !== "compras_owner" ||
        r.db !== database ||
        r.owner !== "compras_owner"
      )
        throw Error("Destino de migración incorrecto");
      const sql = readFileSync(
        resolve(root, "db/migrations/001_purchasing.sql"),
        "utf8",
      ).replace(/^\uFEFF/, "");
      const digest = createHash("sha256").update(sql).digest("hex");
      const {
        rows: [state],
      } = await p.query(
        "SELECT to_regclass('compras.migrations') AS installed",
      );
      if (state.installed) {
        await identity(p, purpose, true);
        const {
          rows: [old],
        } = await p.query("SELECT sha256 FROM migrations WHERE name=$1", [
          "001_purchasing.sql",
        ]);
        verifyFingerprint("001_purchasing.sql", sql, old?.sha256);
      } else {
        const { rows } = await p.query(
          "SELECT nspname FROM pg_namespace WHERE nspname='compras'",
        );
        if (rows.length) throw Error("Esquema existente sin marcador");
        validateNewMigration("001_purchasing.sql", sql);
        const client = await p.connect();
        try {
          await client.query("BEGIN");
          await client.query(sql);
          await client.query("INSERT INTO identity VALUES($1,$2)", [
            "compras-recepciones-conciliacion",
            purpose,
          ]);
          await client.query("INSERT INTO migrations VALUES($1,$2)", [
            "001_purchasing.sql",
            digest,
          ]);
          await client.query("COMMIT");
        } catch (e) {
          await client.query("ROLLBACK");
          throw e;
        } finally {
          client.release();
        }
      }
      await identity(p, purpose, true);
      for (const name of readdirSync(resolve(root, "db/migrations"))
        .filter((n) => n.endsWith(".sql") && n !== "001_purchasing.sql")
        .sort()) {
        const rawContents = readFileSync(
          resolve(root, "db/migrations", name),
          "utf8",
        );
        const contents = rawContents.replace(/^\uFEFF/, "");
        const sum = createHash("sha256").update(contents).digest("hex");
        const {
          rows: [saved],
        } = await p.query("SELECT sha256 FROM migrations WHERE name=$1", [
          name,
        ]);
        if (saved) {
          verifyFingerprint(name, contents, saved.sha256);
          continue;
        }
        validateNewMigration(name, rawContents);
        const client = await p.connect();
        try {
          await client.query("BEGIN");
          await client.query(contents);
          await client.query("INSERT INTO migrations VALUES($1,$2)", [
            name,
            sum,
          ]);
          await client.query("COMMIT");
        } catch (e) {
          await client.query("ROLLBACK");
          throw e;
        } finally {
          client.release();
        }
      }
      console.log(`Migración e identidad comprobadas: ${database}`);
    } finally {
      await p.end();
    }
  }
}
async function seed(c) {
  for (const [database, purpose] of [
    ["compras_dev", "development"],
    ["compras_test", "test"],
  ]) {
    const p = poolFor(url(c, database, "compras_owner"));
    try {
      await identity(p, purpose, true);
      for (const user of c.users) {
        await p.query(
          "INSERT INTO users(id,username,display_name,role,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(username) DO NOTHING",
          [
            randomUUID(),
            user.username,
            user.name,
            user.role,
            passwordHash(user.password),
          ],
        );
      }
      console.log(`Cuentas ficticias añadidas sin sustituir: ${database}`);
    } finally {
      await p.end();
    }
  }
}
export async function main(command) {
  if (command === "setup") {
    mkdirSync(local, { recursive: true });
    if (!existsSync(configFile)) {
      if (existsSync(resolve(local, "pgdata")))
        throw Error("Datos sin identidad local; se conserva el directorio");
      const c = {
        port: 55473,
        passwords: Object.fromEntries(
          ["compras_admin", "compras_owner", "compras_runtime"].map((r) => [
            r,
            secret(),
          ]),
        ),
        users: [
          {
            username: "compras.demo",
            name: "Compras de demostración",
            role: "compras",
            password: secret(),
          },
          {
            username: "recepcion.demo",
            name: "Recepción de demostración",
            role: "recepcion",
            password: secret(),
          },
          {
            username: "administracion.demo",
            name: "Administración de demostración",
            role: "administracion",
            password: secret(),
          },
        ],
      };
      writeFileSync(configFile, JSON.stringify(c, null, 2));
      writeFileSync(resolve(local, "init-password"), c.passwords.compras_admin);
      await portFree(c.port);
      run("initdb", [
        "-D",
        resolve(local, "pgdata"),
        "-U",
        "compras_admin",
        "-A",
        "scram-sha-256",
        "--pwfile=" + resolve(local, "init-password"),
        "--encoding=UTF8",
        "--locale=C",
      ]);
    }
    const c = config();
    await start(c);
    await prepare(c);
    await migrate(c);
    await seed(c);
    writeFileSync(
      resolve(local, "app.env"),
      `COMPRAS_DATABASE_URL=${url(c, "compras_dev", "compras_runtime")}\nCOMPRAS_PORT=3193\nCOMPRAS_ORIGIN=http://127.0.0.1:3193\nCOMPRAS_SECURE_COOKIE=false\n`,
    );
    console.log("Configuración y cuentas: .local/config.json (privado).");
    return;
  }
  const c = config();
  if (command === "start") await start(c);
  else if (command === "stop") {
    const p = await admin(c);
    try {
      await verify(c, p);
    } finally {
      await p.end();
    }
    run("pg_ctl", ["-D", resolve(local, "pgdata"), "-m", "fast", "-w", "stop"]);
  } else if (command === "migrate") {
    const p = await admin(c);
    try {
      await verify(c, p);
    } finally {
      await p.end();
    }
    await migrate(c);
  } else if (command === "seed") await seed(c);
  else throw Error("Comando desconocido");
}
if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
  main(process.argv[2]).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
