export async function recoveryStep(page, step, data) {
  if (new URL(page.url()).origin !== "http://127.0.0.1:3193")
    throw Error("Origen de ensayo incorrecto");
  const check = (v, m) => {
      if (!v) throw Error(m);
    },
    idle = () => page.locator('main[aria-busy="false"]').waitFor();
  const click = async (name) =>
    page.getByRole("button", { name, exact: true }).evaluate((n) => n.click());
  const read = (path) =>
    page.evaluate(async (path) => {
      const r = await fetch("/api" + path);
      if (!r.ok) throw Error("Consulta " + r.status);
      return r.json();
    }, path);
  async function orders() {
    const r = page.waitForResponse((r) => r.url().includes("/api/orders?"));
    await click("Pedidos y conciliación");
    await r;
    await idle();
  }
  async function open(id) {
    const o = await read("/orders/" + id);
    await orders();
    await page
      .getByLabel("Estado del pedido", { exact: true })
      .selectOption("all");
    await page
      .getByLabel("Situación operativa", { exact: true })
      .selectOption("all");
    await page
      .getByLabel("Proveedor del pedido", { exact: true })
      .selectOption("");
    await page
      .getByLabel("Buscar pedido o proveedor", { exact: true })
      .fill(" ");
    const r = page.waitForResponse(
      (r) =>
        r.url().includes("/api/orders?") &&
        new URL(r.url()).searchParams.get("q") === o.number,
    );
    await page
      .getByLabel("Buscar pedido o proveedor", { exact: true })
      .fill(o.number);
    await r;
    await idle();
    await click("Abrir pedido " + o.number);
    await page
      .locator(".page-title .eyebrow")
      .filter({ hasText: "PEDIDO " + o.number })
      .waitFor();
    await idle();
    return o;
  }
  async function mutation(name, path, method = "POST", status) {
    const p = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api" + path &&
        r.request().method() === method,
    );
    await click(name);
    const r = await p,
      b = await r.json();
    check(
      status ? r.status() === status : r.ok(),
      "Mutación rechazada " + r.status(),
    );
    await page.waitForFunction(
      () => !document.querySelector("fieldset[disabled]"),
      null,
      { polling: 100 },
    );
    await idle();
    return b;
  }
  if (step === "consult") {
    const o = await open(data.ids.partial);
    await click("Documentos");
    await page
      .getByRole("heading", { name: /Documentos/ })
      .first()
      .waitFor();
    for (const d of o.documents)
      check(
        (await page.locator("main").innerText()).includes(d.reference),
        "Documento histórico ausente",
      );
    await click("Actividad");
    check(
      (await page.locator("main").innerText()).includes(
        "Factura ficticia registrada",
      ),
      "Actividad ausente",
    );
    await orders();
    await page
      .getByLabel("Estado del pedido", { exact: true })
      .selectOption("confirmed");
    await page
      .getByLabel("Proveedor del pedido", { exact: true })
      .selectOption(o.supplier_id);
    const p = page.waitForResponse(
      (r) =>
        r.url().includes("/api/orders?") &&
        new URL(r.url()).searchParams.get("situation") ===
          "invoiced_unreceived",
    );
    await page
      .getByLabel("Situación operativa", { exact: true })
      .selectOption("invoiced_unreceived");
    await p;
    await idle();
    await click("Abrir pedido " + o.number);
    await page
      .locator(".page-title .eyebrow")
      .filter({ hasText: "PEDIDO " + o.number })
      .waitFor();
    const back = page.waitForResponse((r) => r.url().includes("/api/orders?"));
    await click("← Volver a pedidos");
    await back;
    await idle();
    check(
      (await page
        .getByLabel("Estado del pedido", { exact: true })
        .inputValue()) === "confirmed",
      "Estado perdido",
    );
    check(
      (await page
        .getByLabel("Proveedor del pedido", { exact: true })
        .inputValue()) === o.supplier_id,
      "Proveedor perdido",
    );
    check(
      (await page
        .getByLabel("Situación operativa", { exact: true })
        .inputValue()) === "invoiced_unreceived",
      "Situación perdida",
    );
    const chain = await open(data.ids.chain);
    await click("Documentos");
    for (const d of chain.documents)
      check(
        (await page.locator("main").innerText()).includes(d.reference),
        "Cadena de sustitución incompleta",
      );
    const closed = await open(data.ids.closed);
    await click("Ciclo del pedido");
    check(
      (await page.locator("main").innerText()).includes("Cerrado"),
      "Estado terminal ausente",
    );
    check(
      (await page
        .getByRole("button", { name: "Confirmar pedido", exact: true })
        .count()) === 0,
      "Reabre cerrado",
    );
    await open(data.ids.cancelledDraft);
    check(
      (await page.locator("main").innerText()).includes("Cancelado"),
      "Cancelación ausente",
    );
    return {
      documents: o.documents.length,
      chainDocuments: chain.documents.length,
      history: true,
      filtersAndReturn: true,
      closedAndCancelled: true,
    };
  }
  if (step === "new-operation" || step === "prepare-keyboard") {
    await orders();
    await click("Nuevo pedido");
    await page
      .getByLabel("Proveedor", { exact: true })
      .selectOption(data.supplier);
    await page
      .getByLabel("Referencia 1", { exact: true })
      .selectOption(data.extra);
    await page.getByLabel("Cantidad 1", { exact: true }).fill("2.125");
    await page.getByLabel("Precio unitario 1", { exact: true }).fill("12.3456");
    const created = await mutation("Crear borrador", "/orders");
    await page
      .getByRole("heading", { name: "Confirmación del pedido", exact: true })
      .waitFor();
    if (step === "prepare-keyboard")
      return {
        id: created.id,
        number: (await read("/orders/" + created.id)).number,
      };
    await page.getByLabel("Cantidad 1", { exact: true }).fill("-1");
    await mutation("Guardar borrador", "/orders/" + created.id, "PUT", 400);
    await page
      .getByRole("alert")
      .filter({ hasText: "Revisa los campos" })
      .waitFor();
    await click("Consultar estado vigente");
    await idle();
    await click("Descartar intento tras consultar el estado");
    await page.getByLabel("Cantidad 1", { exact: true }).fill("2.250");
    await mutation("Guardar borrador", "/orders/" + created.id, "PUT", 200);
    await mutation(
      "Confirmar pedido",
      "/orders/" + created.id + "/confirm",
      "POST",
      200,
    );
    const o = await read("/orders/" + created.id);
    check(o.total === "27.78", "Importe decimal incorrecto");
    check(o.status === "confirmed", "Confirmación ausente");
    return {
      id: o.id,
      number: o.number,
      total: o.total,
      createdEditedConfirmed: true,
      validationErrorChecked: true,
      activation: "DOM",
    };
  }
  throw Error("Paso desconocido");
}
