import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import {
  root,
  cluster,
  databases,
  databaseIdentity,
  backup,
  restore,
  copyCandidate,
  markTarget,
  provisionRestore,
  privateCommand,
  json,
  save,
  installDependencies,
  validateArchive,
  freePort,
} from "./recovery-tools.mjs";
export async function main(command, args = []) {
  if (command === "inspect") {
    console.log(
      JSON.stringify(
        {
          cluster: await cluster(),
          databases: await Promise.all(
            databases.map(([d, p]) => databaseIdentity(root, d, p)),
          ),
        },
        null,
        2,
      ),
    );
    return;
  }
  if (command === "backup") {
    const result = await backup();
    const folder = resolve(
      root,
      "docs/evidence",
      "backup-" + new Date().toISOString().replaceAll(":", "-"),
    );
    mkdirSync(folder, { recursive: true });
    save(resolve(folder, "manifest.json"), result.manifest);
    console.log(
      JSON.stringify(
        {
          privateFolder: result.folder,
          publicManifest: resolve(folder, "manifest.json"),
          complete: true,
        },
        null,
        2,
      ),
    );
    return;
  }
  if (command === "restore") {
    if (args.length !== 2)
      throw Error(
        "Uso: restore <instalación propia vacía> <carpeta de respaldo>",
      );
    console.log(
      JSON.stringify(
        await restore(resolve(args[0]), resolve(args[1])),
        null,
        2,
      ),
    );
    return;
  }
  if (command === "init-restore") {
    if (args.length !== 2)
      throw Error(
        "Uso: init-restore <instalación nueva> <carpeta de respaldo>",
      );
    const installation = resolve(args[0]),
      source = resolve(args[1]);
    const manifest = json(resolve(source, "manifest.json"));
    if (!manifest.complete) throw Error("Respaldo incompleto");
    for (const e of manifest.databases) validateArchive(e, source);
    await freePort(55473);
    const files = copyCandidate(installation);
    markTarget(installation, "restored");
    save(resolve(installation, ".local/source-correspondence.json"), files);
    await installDependencies(
      installation,
      resolve(installation, ".local/install.log"),
    );
    await provisionRestore(
      installation,
      json(resolve(source, "application-accounts.json")),
      resolve(installation, ".local/provision.log"),
    );
    console.log(
      JSON.stringify({ installation, emptyTargetPrepared: true }, null, 2),
    );
    return;
  }
  throw Error(
    "Comandos: inspect, backup, restore; recorrido completo: node scripts/verify-recovery.mjs",
  );
}
if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
  main(process.argv[2], process.argv.slice(3)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
