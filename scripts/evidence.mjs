import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
const folder = `docs/evidence/integration-${new Date().toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`;
mkdirSync(folder, { recursive: true });
const result = spawnSync(
  process.execPath,
  [
    "--test",
    "--test-concurrency=1",
    "--test-reporter=spec",
    "tests/integration.ts",
    "tests/price-decisions.ts",
    "tests/migration-fingerprints.ts",
    "tests/document-rectifications.ts",
    "tests/order-lifecycle.ts",
  ],
  { encoding: "utf8", windowsHide: true },
);
writeFileSync(
  `${folder}/results.txt`,
  (result.stdout ?? "") + (result.stderr ?? ""),
);
writeFileSync(
  `${folder}/run.json`,
  JSON.stringify(
    {
      command: "npm run evidence",
      testCommand:
        "node --test --test-concurrency=1 --test-reporter=spec tests/integration.ts tests/price-decisions.ts tests/migration-fingerprints.ts tests/document-rectifications.ts tests/order-lifecycle.ts",
      exitCode: result.status,
      recordedAt: new Date().toISOString(),
      database: "compras_test",
      host: "127.0.0.1",
      port: 55473,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    null,
    2,
  ),
);
console.log((result.stdout ?? "") + (result.stderr ?? ""));
console.log("Evidencias:", folder);
process.exitCode = result.status ?? 1;
