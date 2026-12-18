import { resolve } from "node:path";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import {
  root,
  json,
  save,
  cluster,
  connect,
  databases,
  localCommand,
  snapshot,
  compareSnapshots,
  digest,
  targetDescriptor,
  freePort,
} from "./recovery-tools.mjs";
const run = json(resolve(root, ".local/recovery-latest.json")),
  folder = resolve(
    root,
    "docs/evidence/recovery-permissions-" +
      new Date().toISOString().replaceAll(":", "-"),
  );
mkdirSync(folder, { recursive: true });
async function permissions(installation, database) {
  const c = await connect(installation, database, "compras_owner");
  try {
    const queries = {
      relations: `SELECT c.relkind::text kind,c.relname name,pg_get_userbyid(c.relowner) owner,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END grantee,pg_get_userbyid(a.grantor) grantor,a.privilege_type,a.is_grantable FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a WHERE n.nspname='compras' AND c.relkind IN ('r','p','v','m','S') ORDER BY kind,name,grantee,grantor,a.privilege_type`,
      functions: `SELECT p.proname,pg_get_function_identity_arguments(p.oid) args,pg_get_userbyid(p.proowner) owner,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END grantee,pg_get_userbyid(a.grantor) grantor,a.privilege_type,a.is_grantable FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='compras' ORDER BY p.proname,args,grantee,grantor,a.privilege_type`,
      schemas: `SELECT n.nspname,pg_get_userbyid(n.nspowner) owner,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END grantee,pg_get_userbyid(a.grantor) grantor,a.privilege_type,a.is_grantable FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE n.nspname='compras' ORDER BY n.nspname,grantee,grantor,a.privilege_type`,
      database: `SELECT d.datname,pg_get_userbyid(d.datdba) owner,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END grantee,pg_get_userbyid(a.grantor) grantor,a.privilege_type,a.is_grantable FROM pg_database d CROSS JOIN LATERAL aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a WHERE d.datname=current_database() ORDER BY grantee,grantor,a.privilege_type`,
      memberships: `SELECT pg_get_userbyid(roleid) granted_role,pg_get_userbyid(member) member,admin_option,inherit_option,set_option FROM pg_auth_members WHERE pg_get_userbyid(roleid) IN ('compras_owner','compras_runtime') OR pg_get_userbyid(member) IN ('compras_owner','compras_runtime') ORDER BY granted_role,member`,
      defaults: `SELECT pg_get_userbyid(d.defaclrole) owner,coalesce(n.nspname,'*') schema,d.defaclobjtype::text kind,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END grantee,a.privilege_type,a.is_grantable FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace CROSS JOIN LATERAL aclexplode(d.defaclacl) a WHERE pg_get_userbyid(d.defaclrole) IN ('compras_owner','compras_runtime') ORDER BY owner,schema,kind,grantee,a.privilege_type`,
    };
    const value = {};
    for (const [name, sql] of Object.entries(queries))
      value[name] = (await c.query(sql)).rows;
    return value;
  } finally {
    await c.end();
  }
}
const report = {
  command: "node scripts/recovery-permissions.mjs",
  startedAt: new Date().toISOString(),
  complete: false,
  installations: [],
  comparison:
    "ACL of databases, schema, relations, sequences, functions, default grants and role memberships; normalized role names instead of OIDs",
};
let active = null,
  baseline;
try {
  await freePort(3193);
  await freePort(3194);
  await freePort(55473);
  for (const [kind, installation] of [
    ["source", root],
    ["restored", run.restored],
    ["clean", run.clean],
  ]) {
    if (kind !== "source") targetDescriptor(installation);
    await localCommand(
      installation,
      "start",
      resolve(run.privateFolder, "permissions-commands.log"),
    );
    active = installation;
    const identity = await cluster(installation),
      values = {};
    for (const [database, purpose] of databases) {
      values[database] = await permissions(installation, database);
      if (kind === "source") {
        const before = json(resolve(run.privateFolder, "source-prepared.json"));
        compareSnapshots(
          before[database],
          await snapshot(installation, database, purpose),
        );
      }
    }
    if (kind === "source") baseline = values;
    else
      assert.deepEqual(
        values,
        baseline,
        "Permisos efectivos conservados en " + kind,
      );
    report.installations.push({
      kind,
      installation,
      identifier: identity.identifier,
      databases: Object.entries(values).map(([database, data]) => ({
        database,
        sha256: digest(data),
        counts: Object.fromEntries(
          Object.entries(data).map(([key, v]) => [key, v.length]),
        ),
      })),
      matchesSource: true,
    });
    save(resolve(run.privateFolder, "permissions-" + kind + ".json"), values);
    await localCommand(
      installation,
      "stop",
      resolve(run.privateFolder, "permissions-commands.log"),
    );
    active = null;
  }
  report.complete = true;
  report.sourceBusinessPreserved = true;
} finally {
  if (active)
    await localCommand(
      active,
      "stop",
      resolve(run.privateFolder, "permissions-commands.log"),
    );
  report.finishedAt = new Date().toISOString();
  save(resolve(folder, "run.json"), report);
  console.log(JSON.stringify({ folder, complete: report.complete }, null, 2));
}
