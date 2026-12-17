import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { catalogueStep } from "../tests/catalogue-ui.mjs";
import { config, url } from "./local-db.mjs";
import { poolFor, identity } from "../apps/api/src/db.ts";
const endpoint = process.env.COMPRAS_CDP_URL;
if (!endpoint)
  throw Error(
    "Falta COMPRAS_CDP_URL del Chrome autorizado. No se abre otro navegador.",
  );
const cfg = config(),
  pool = poolFor(url(cfg, "compras_test", "compras_runtime"));
await identity(pool, "test");
await pool.end();
const browser = await chromium.connectOverCDP(endpoint);
const pages = browser
  .contexts()
  .flatMap((c) => c.pages())
  .filter((p) => new URL(p.url()).origin === "http://127.0.0.1:3194");
if (pages.length !== 1)
  throw Error(
    "Debe existir una sola pestaña propia de pruebas en el Chrome autorizado.",
  );
const page = pages[0],
  folder =
    "docs/evidence/catalogue-ui-" +
    new Date().toISOString().replaceAll(":", "-") +
    "-" +
    randomUUID().slice(0, 8);
mkdirSync(folder, { recursive: true });
const report = {
  startedAt: new Date().toISOString(),
  database: "compras_test",
  browser: await browser.version(),
  platform: process.platform,
  activation: "DOM",
  physicalKeyboard: false,
  steps: {},
  completed: false,
};
async function role(name) {
  if (
    await page
      .getByRole("button", { name: "Cerrar sesión", exact: true })
      .count()
  ) {
    await page
      .getByRole("button", { name: "Cerrar sesión", exact: true })
      .evaluate((n) => n.click());
    await page.getByRole("button", { name: "Entrar", exact: true }).waitFor();
  }
  const u = cfg.users.find((u) => u.role === name);
  await page.getByLabel("Usuario", { exact: true }).fill(u.username);
  await page.getByLabel("Contraseña", { exact: true }).fill(u.password);
  await page
    .getByRole("button", { name: "Entrar", exact: true })
    .evaluate((n) => n.click());
  await page.locator("header .badge").waitFor();
  await page.locator('main[aria-busy="false"]').waitFor();
}
try {
  await role("compras");
  const data = await catalogueStep(page, "setup");
  report.steps.setup = data;
  for (const step of ["maintain", "availability", "filters", "lost-response"])
    report.steps[step] = await catalogueStep(page, step, data);
  await role("recepcion");
  report.steps.receipt = await catalogueStep(page, "receipt", data);
  await role("administracion");
  report.steps.invoice = await catalogueStep(page, "invoice", data);
  report.steps.late = await catalogueStep(page, "late-response", data);
  report.documentVisibility = await page.evaluate(
    () => document.visibilityState,
  );
  report.completed = true;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(folder + "/run.json", JSON.stringify(report, null, 2) + "\n");
  if (
    await page
      .getByRole("button", { name: "Cerrar sesión", exact: true })
      .count()
  ) {
    await page
      .getByRole("button", { name: "Cerrar sesión", exact: true })
      .evaluate((n) => n.click());
    await page.getByRole("button", { name: "Entrar", exact: true }).waitFor();
  }
  // Finalizar este proceso desconecta su cliente; nunca cerrar el navegador compartido.
  console.log("Evidencias:", folder);
  process.exit(report.completed ? 0 : 1);
}
