import { execFileSync } from "node:child_process";
import { orderLifecycleStep } from "../tests/order-lifecycle-ui.mjs";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { rectificationStep } from "../tests/document-rectifications-ui.mjs";
import { priceDecisionStep } from "../tests/price-decisions-ui.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { config, url } from "./local-db.mjs";
import { poolFor, identity } from "../apps/api/src/db.ts";
const endpoint = process.env.COMPRAS_CDP_URL;
if (!endpoint)
  throw Error(
    "Falta COMPRAS_CDP_URL del Chrome autorizado. No se abre otro navegador. Consulta docs/DEMO.md para usar la conexión de navegador disponible.",
  );
const c = config(),
  pool = poolFor(url(c, "compras_test", "compras_runtime"));
await identity(pool, "test");
await pool.end();
const browser = await chromium.connectOverCDP(endpoint);
const pages = browser
  .contexts()
  .flatMap((c) => c.pages())
  .filter((p) => p.url().startsWith("http://127.0.0.1:3194/"));
if (pages.length !== 1) {
  console.error(
    "Debe existir una sola pestaña autorizada en http://127.0.0.1:3194",
  );
  process.exit(1);
}
const page = pages[0];
page.setDefaultTimeout(15000);
const folder = `docs/evidence/ui-${new Date().toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`;
mkdirSync(folder, { recursive: true });
const supplier = "Suministros de montaje " + Date.now(),
  code = "TORNILLO-" + Date.now();
async function button(name) {
  await page.getByRole("button", { name, exact: true }).click();
}
async function fill(label, value) {
  await page.getByLabel(label, { exact: true }).fill(value);
}
async function login(role) {
  const u = c.users.find((u) => u.role === role);
  await fill("Usuario", u.username);
  await fill("Contraseña", u.password);
  await button("Entrar");
  await page.getByRole("heading", { name: "Pedidos", exact: true }).waitFor();
}
async function logout() {
  await button("Cerrar sesión");
  await page.getByRole("button", { name: "Entrar", exact: true }).waitFor();
}
async function open() {
  await page
    .getByRole("row")
    .filter({ hasText: supplier })
    .getByRole("button")
    .click();
}
const result = {
  startedAt: new Date().toISOString(),
  database: "compras_test",
  browser: await browser.version(),
  platform: process.platform,
  completed: false,
};
try {
  await page.goto("http://127.0.0.1:3194");
  if (
    await page
      .getByRole("button", { name: "Cerrar sesión", exact: true })
      .count()
  )
    await logout();
  await login("compras");
  await button("Proveedores y referencias");
  await fill("Nombre del proveedor", supplier);
  await button("Crear proveedor");
  await page
    .locator(".catalog-list")
    .getByText(supplier, { exact: true })
    .waitFor();
  await page
    .getByLabel("Proveedor", { exact: true })
    .selectOption({ label: supplier });
  await fill("Código", code);
  await fill("Unidad de medida", "unidad");
  await fill("Descripción", "Tornillo de acero de demostración");
  await button("Crear referencia");
  await page
    .locator(".catalog-list")
    .getByText(code, { exact: true })
    .waitFor();
  await button("Pedidos y conciliación");
  await button("Nuevo pedido");
  await page
    .getByLabel("Proveedor", { exact: true })
    .selectOption({ label: supplier });
  await page.getByLabel("Referencia 1", { exact: true }).selectOption({
    label: code + " · Tornillo de acero de demostración (unidad)",
  });
  await fill("Cantidad 1", "10");
  await fill("Precio unitario 1", "12.5000");
  await button("Crear borrador");
  await button("Confirmar pedido");
  await page
    .getByRole("heading", { name: "Conciliación de cantidades", exact: true })
    .waitFor();
  await logout();
  await login("recepcion");
  await open();
  await button("Nueva recepción");
  await fill("Referencia documental", "Albarán ficticio " + Date.now());
  await fill("Cantidad " + code, "6");
  await button("Registrar recepción");
  await fill(
    "Referencia documental",
    "Albarán ficticio excedido " + Date.now(),
  );
  await fill("Cantidad " + code, "5");
  await button("Registrar recepción");
  await page
    .getByRole("alert")
    .filter({ hasText: "La cantidad supera lo pendiente del pedido." })
    .waitFor();
  await logout();
  await login("administracion");
  await open();
  for (const [q, p] of [
    ["4", "12.5000"],
    ["2", "13.0000"],
  ]) {
    await button("Nueva factura");
    await fill("Referencia documental", "Factura ficticia " + Date.now());
    await fill("Cantidad " + code, q);
    await fill("Precio " + code, p);
    await button("Registrar factura ficticia");
    await button("Conciliación");
    if (q === "4") {
      const row = await page
        .getByRole("table")
        .first()
        .getByRole("row")
        .nth(1)
        .innerText();
      if (!row.includes("4,000") || !row.includes("2,000"))
        throw Error("Saldos intermedios incorrectos");
    }
  }
  await page.getByText("Precio distinto", { exact: true }).waitFor();
  const mismatch = await page
    .getByRole("row")
    .filter({ hasText: "Precio distinto" })
    .innerText();
  for (const text of ["26,00 EUR", "25,00 EUR", "1,00 EUR"])
    if (!mismatch.includes(text)) throw Error("Importe incorrecto " + text);
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: `${folder}/reconciliation-${width}.png`,
      fullPage: true,
    });
    if (
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      )
    )
      throw Error("Desbordamiento global");
  }

  result.supplier = supplier;
  result.expected = {
    received: "6.000",
    invoiced: "6.000",
    pendingReceipt: "4.000",
    invoiceTotals: ["50.00", "26.00"],
    difference: "1.00",
  };
  await logout();
  const decisionProof = {};
  let data = { directory: resolve(folder) };
  for (const [role, steps] of [
    ["compras", ["prepare"]],
    ["recepcion", ["receive"]],
    ["administracion", ["accept"]],
    ["compras", ["read"]],
    ["recepcion", ["read", "change"]],
    ["administracion", ["review-reopen", "zero", "recovery"]],
  ]) {
    await login(role);
    for (const step of steps) {
      const observed = await priceDecisionStep(page, step, data);
      decisionProof[role + ":" + step] = observed;
      if (step === "prepare") data = observed;
    }
    await logout();
  }
  result.priceDecisions = decisionProof;
  const rectificationProof = {};
  const rectificationFolder = folder + "/rectifications";
  mkdirSync(rectificationFolder, { recursive: true });
  let rectificationData = { directory: resolve(rectificationFolder) };
  for (const [role, steps] of [
    ["compras", ["prepare"]],
    ["recepcion", ["receive"]],
    ["administracion", ["accept"]],
    ["recepcion", ["annul-receipt", "replace-receipt", "chain"]],
    ["administracion", ["annul-invoice", "replace-invoice", "read", "visual"]],
    ["compras", ["read"]],
    ["recepcion", ["read"]],
  ]) {
    await login(role);
    for (const step of steps) {
      const observed = ["prepare", "receive", "accept"].includes(step)
        ? await priceDecisionStep(page, step, rectificationData)
        : await rectificationStep(page, step, rectificationData);
      rectificationProof[role + ":" + step] = observed;
      if (step === "prepare") rectificationData = observed;
    }
    await logout();
  }
  result.documentRectifications = rectificationProof;
  const lifecycleProof = {};
  const cycleFolder = folder + "/order-cycle";
  mkdirSync(cycleFolder, { recursive: true });
  let cycleData = { directory: resolve(cycleFolder) };
  for (const [role, steps] of [
    ["compras", ["prepare", "draft-and-empty-cancel"]],
    ["recepcion", ["receive", "history-receipt"]],
    ["administracion", ["accept", "history-invoice"]],
    ["compras", ["blocked-cancel-and-partial-close"]],
    ["recepcion", ["annul-receipt-and-complete"]],
    ["administracion", ["annul-invoice-and-complete"]],
    ["compras", ["history-cancel-and-review-block"]],
    ["administracion", ["review-price"]],
    [
      "compras",
      [
        "prepare-close",
        "stale-and-recover-close",
        "read",
        "pagination",
        "visual",
      ],
    ],
    ["recepcion", ["read"]],
    ["administracion", ["read"]],
  ]) {
    await login(role);
    for (const step of steps) {
      const observed = ["prepare", "receive", "accept"].includes(step)
        ? await priceDecisionStep(page, step, cycleData)
        : await orderLifecycleStep(page, step, cycleData);
      lifecycleProof[role + ":" + step] = observed;
      if (["prepare", "draft-and-empty-cancel"].includes(step))
        cycleData = { ...cycleData, ...observed };
      if (step === "prepare-close") {
        lifecycleProof.concurrentDecisions = JSON.parse(
          execFileSync(
            process.execPath,
            ["tests/lifecycle-decisions-request.mjs", cycleData.orderId],
            { encoding: "utf8", windowsHide: true },
          ),
        );
      }
    }
    await logout();
  }
  result.orderLifecycle = lifecycleProof;
  result.completed = true;
} catch (error) {
  result.error =
    "Fallo en prueba de interfaz: " +
    (error instanceof Error ? error.name : "desconocido");
} finally {
  result.finishedAt = new Date().toISOString();
  writeFileSync(`${folder}/run.json`, JSON.stringify(result, null, 2));
  // Termina exclusivamente este ejecutor: su socket se desconecta sin enviar órdenes de cierre al navegador compartido.
  process.stdout.write("Evidencias: " + folder + "\n", () =>
    process.exit(result.completed ? 0 : 1),
  );
}
