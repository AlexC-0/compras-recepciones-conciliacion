import { resolve, dirname } from "node:path";
import { existsSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  root,
  json,
  save,
  cluster,
  targetDescriptor,
  localCommand,
  startApi,
  freePort,
} from "./recovery-tools.mjs";
const leasePath = resolve(root, ".local/recovery-serve-process.json"),
  state = existsSync(resolve(root, ".local/recovery-latest.json"))
    ? json(resolve(root, ".local/recovery-latest.json"))
    : null;
function processIdentity(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw Error("PID inválido");
  const query = `$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if($p){@{pid=$p.ProcessId;executable=$p.ExecutablePath;command=$p.CommandLine;created=$p.CreationDate.ToUniversalTime().ToString('o');listens=@(Get-NetTCPConnection -State Listen -LocalPort 3193 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess)}|ConvertTo-Json -Compress}`;
  const out = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", query],
    { encoding: "utf8", windowsHide: true },
  );
  return out.trim() ? JSON.parse(out) : null;
}
const command = process.argv[2];
if (command === "stop") {
  if (!existsSync(leasePath)) throw Error("No hay API propia registrada");
  const lease = json(leasePath);
  targetDescriptor(lease.installation);
  await cluster(lease.installation);
  const current = processIdentity(lease.pid);
  if (current) {
    if (
      current.created !== lease.process.created ||
      current.command !== lease.process.command ||
      current.executable !== lease.process.executable ||
      !current.listens.includes(lease.pid)
    )
      throw Error("El proceso ya no coincide con la API propia");
    process.kill(lease.pid);
    for (let n = 0; n < 100; n++) {
      try {
        await freePort(3193);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    await freePort(3193);
  }
  await localCommand(
    lease.installation,
    "stop",
    resolve(dirname(lease.installation), "serve-commands.log"),
  );
  renameSync(
    leasePath,
    resolve(dirname(lease.installation), "api-stopped-" + Date.now() + ".json"),
  );
  console.log("API y clúster de ensayo propios detenidos");
} else if (["clean", "restored", "--installation"].includes(command)) {
  if (existsSync(leasePath))
    throw Error(
      "Hay una API registrada; detenerla expresamente antes de cambiar de destino",
    );
  const installation =
    command === "--installation"
      ? resolve(process.argv[3] ?? "")
      : state?.[command];
  if (!installation) throw Error("Falta una instalación propia registrada");
  targetDescriptor(installation);
  await localCommand(
    installation,
    "start",
    resolve(dirname(installation), "serve-commands.log"),
  );
  const identity = await cluster(installation);
  const child = await startApi(
    installation,
    resolve(installation, ".local/browser-api.log"),
  );
  const actual = processIdentity(child.pid);
  if (!actual?.listens.includes(child.pid)) {
    child.kill();
    throw Error("No se acredita la API propia");
  }
  save(leasePath, {
    kind: targetDescriptor(installation).kind,
    installation,
    identifier: identity.identifier,
    pid: child.pid,
    process: actual,
    createdAt: new Date().toISOString(),
  }); // El proceso mantiene la API referenciada hasta su parada explícita.
  console.log(
    JSON.stringify(
      {
        kind: targetDescriptor(installation).kind,
        installation,
        identifier: identity.identifier,
        pid: child.pid,
        origin: "http://127.0.0.1:3193",
      },
      null,
      2,
    ),
  );
} else
  throw Error(
    "Uso: node scripts/recovery-serve.mjs clean|restored|stop|--installation <ruta propia>",
  );
