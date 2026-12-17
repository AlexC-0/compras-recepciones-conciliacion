export async function catalogueStep(page, step, data = {}) {
  if (new URL(page.url()).origin !== "http://127.0.0.1:3194")
    throw Error("Origen no autorizado");
  const check = (v, m) => {
    if (!v) throw Error(m);
  };
  const wait = (fn) => page.waitForFunction(fn, null, { polling: 100 });
  const idle = () => page.locator('main[aria-busy="false"]').waitFor();
  const click = async (name) => {
    await page
      .getByRole("button", { name, exact: true })
      .evaluate((n) => n.click());
  };
  const mutation = async (name, suffix, method = "POST") => {
    const pending = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api" + suffix &&
        r.request().method() === method,
    );
    await click(name);
    const response = await pending;
    const result = await response.json();
    check(response.ok(), JSON.stringify(result));
    await wait(() => !document.querySelector("fieldset[disabled]"));
    await idle();
    return result;
  };
  const read = (path) =>
    page.evaluate(async (path) => {
      const r = await fetch("/api" + path);
      if (!r.ok) throw Error("Consulta " + r.status);
      return r.json();
    }, path);
  const nav = async (name) => {
    const response = page.waitForResponse((r) =>
      r.url().includes("/api/orders?"),
    );
    await click(name);
    await response;
    await idle();
  };
  const open = async (number) => {
    await nav("Pedidos y conciliación");
    const search = page.getByLabel("Buscar pedido o proveedor", {
      exact: true,
    });
    const pending = page.waitForResponse(
      (r) =>
        r.url().includes("/api/orders?") &&
        new URL(r.url()).searchParams.get("q") === number,
    );
    await search.fill(number);
    await pending;
    await idle();
    await click("Abrir pedido " + number);
    await page
      .locator(".page-title .eyebrow")
      .filter({ hasText: "PEDIDO " + number })
      .waitFor();
    await idle();
  };
  if (step === "setup") {
    const tag = Date.now().toString(),
      name = "Suministros del catálogo " + tag,
      code = "BISAGRA-" + tag;
    await nav("Proveedores y referencias");
    await page.getByLabel("Nombre del proveedor", { exact: true }).fill(name);
    const supplier = (await mutation("Crear proveedor", "/suppliers")).id;
    await page.getByLabel("Proveedor", { exact: true }).selectOption(supplier);
    await page.getByLabel("Código", { exact: true }).fill(code);
    await page
      .getByLabel("Descripción", { exact: true })
      .fill("Bisagra original de demostración");
    await page.getByLabel("Unidad de medida", { exact: true }).fill("unidad");
    const product = (await mutation("Crear referencia", "/products")).id;
    const orders = [];
    for (let i = 0; i < 2; i++) {
      await nav("Pedidos y conciliación");
      await click("Nuevo pedido");
      await page
        .getByLabel("Proveedor", { exact: true })
        .selectOption(supplier);
      await page
        .getByLabel("Referencia 1", { exact: true })
        .selectOption(product);
      await page.getByLabel("Cantidad 1", { exact: true }).fill("10");
      await page.getByLabel("Precio unitario 1", { exact: true }).fill("12.5");
      const created = await mutation("Crear borrador", "/orders");
      await page
        .getByRole("heading", { name: "Confirmación del pedido", exact: true })
        .waitFor();
      let o = await read("/orders/" + created.id);
      if (i === 0) {
        await mutation(
          "Confirmar pedido",
          "/orders/" + created.id + "/confirm",
        );
        o = await read("/orders/" + created.id);
      }
      orders.push(o);
    }
    await page.evaluate((value) => (window.localCatalogueTest = value), {
      supplier,
      product,
      name,
      code,
      orders,
    });
    return {
      supplier,
      product,
      name,
      code,
      orders: orders.map((o) => ({
        id: o.id,
        number: o.number,
        status: o.status,
      })),
      activation: "DOM",
    };
  }
  const d = (await page.evaluate(() => window.localCatalogueTest)) ?? data;
  check(d?.orders, "Preparación ausente");
  if (step === "receipt" || step === "invoice") {
    const invoice = step === "invoice",
      o = d.orders[0];
    await open(o.number);
    await click(invoice ? "Nueva factura" : "Nueva recepción");
    await page
      .getByLabel("Referencia documental", { exact: true })
      .fill(
        (invoice
          ? "Factura anticipada del catálogo "
          : "Recepción parcial del catálogo ") + Date.now(),
      );
    await page
      .getByLabel("Cantidad " + d.code, { exact: true })
      .fill(invoice ? "6" : "4");
    if (invoice)
      await page.getByLabel("Precio " + d.code, { exact: true }).fill("13");
    await mutation(
      invoice ? "Registrar factura ficticia" : "Registrar recepción",
      "/orders/" + o.id + (invoice ? "/invoices" : "/receipts"),
    );
    const now = await read("/orders/" + o.id);
    check(
      (await page
        .getByRole("button", { name: "Proveedores y referencias", exact: true })
        .count()) === 0,
      "Expone mantenimiento a otro perfil",
    );
    return {
      role: invoice ? "Administración" : "Recepción",
      received: now.reconciliation[0].received,
      invoiced: now.reconciliation[0].invoiced,
      invoicedUnreceived: now.reconciliation[0].invoicedUnreceived,
    };
  }
  if (step === "late-response") {
    await nav("Pedidos y conciliación");
    let release, entered;
    const held = new Promise((r) => (release = r)),
      ready = new Promise((r) => (entered = r)),
      pattern = "**/api/orders?**";
    await page.route(pattern, async (route) => {
      if (
        new URL(route.request().url()).searchParams.get("q") ===
        "consulta-tardia"
      ) {
        entered();
        await held;
      }
      await route.continue();
    });
    try {
      await page
        .getByLabel("Buscar pedido o proveedor", { exact: true })
        .fill("consulta-tardia");
      await ready;
      const latest = page.waitForResponse(
        (r) =>
          r.url().includes("/api/orders?") &&
          new URL(r.url()).searchParams.get("q") === d.orders[0].number,
      );
      await page
        .getByLabel("Buscar pedido o proveedor", { exact: true })
        .fill(d.orders[0].number);
      await latest;
      await idle();
      const old = page.waitForResponse(
        (r) =>
          r.url().includes("/api/orders?") &&
          new URL(r.url()).searchParams.get("q") === "consulta-tardia",
      );
      release();
      await old;
      await page.waitForLoadState("networkidle");
      check(
        (await page
          .getByRole("button", {
            name: "Abrir pedido " + d.orders[0].number,
            exact: true,
          })
          .count()) === 1,
        "Respuesta tardía sustituyó la consulta vigente",
      );
      return { lateOrderResponseDiscarded: true };
    } finally {
      release();
      await page.unroute(pattern);
    }
  }
  if (step === "maintain") {
    await nav("Proveedores y referencias");
    await page.getByLabel("Buscar en catálogo", { exact: true }).fill(d.name);
    await wait(
      () => document.querySelector('section[aria-busy="false"]') !== null,
    );
    await page
      .getByRole("button", { name: "Consultar " + d.name, exact: true })
      .waitFor();
    await click("Consultar " + d.name);
    await page
      .getByLabel("Nombre vigente propuesto", { exact: true })
      .fill(d.name + " actualizado");
    await mutation(
      "Guardar cambio de catálogo",
      "/suppliers/" + d.supplier,
      "PUT",
    );
    await page
      .getByRole("button", {
        name: "Preparar nueva decisión con estos valores",
        exact: true,
      })
      .waitFor();
    await click("Preparar nueva decisión con estos valores");
    await page
      .getByLabel("Elementos", { exact: true })
      .selectOption("products");
    await page.getByLabel("Buscar en catálogo", { exact: true }).fill(d.code);
    await page
      .getByRole("button", { name: "Consultar " + d.code, exact: true })
      .waitFor();
    await click("Consultar " + d.code);
    await page
      .getByLabel("Descripción vigente propuesta", { exact: true })
      .fill("Bisagra con descripción revisada");
    await mutation(
      "Guardar cambio de catálogo",
      "/products/" + d.product,
      "PUT",
    );
    const confirmed = await read("/orders/" + d.orders[0].id),
      draft = await read("/orders/" + d.orders[1].id);
    check(confirmed.supplier_name === d.name, "Acuerdo confirmado alterado");
    check(
      confirmed.lines[0].description === "Bisagra original de demostración",
      "Referencia histórica alterada",
    );
    check(draft.catalogue.stale, "Borrador no detecta cambio");
    await open(draft.number);
    await page
      .getByRole("button", { name: "Confirmar pedido", exact: true })
      .evaluate((n) => n.click());
    await page
      .getByRole("alert")
      .filter({ hasText: "El catálogo cambió o está inactivo" })
      .waitFor();
    await click("Consultar valores actuales del catálogo");
    await wait(() =>
      document
        .querySelector('select[aria-label="Proveedor"]')
        ?.textContent?.includes("actualizado"),
    );
    await mutation("Guardar borrador", "/orders/" + draft.id, "PUT");
    const reviewed = await read("/orders/" + draft.id);
    check(
      reviewed.supplier_name === d.name + " actualizado",
      "No guardó revisión",
    );
    check(
      reviewed.lines[0].description === "Bisagra con descripción revisada",
      "No revisó descripción",
    );
    await click("Descartar intento tras consultar el estado");
    await mutation("Confirmar pedido", "/orders/" + draft.id + "/confirm");
    return {
      historicalAgreementPreserved: true,
      staleConfirmationRejected: true,
      explicitReviewSaved: true,
      confirmedDraft: draft.id,
    };
  }
  if (step === "availability") {
    await nav("Proveedores y referencias");
    await page
      .getByLabel("Elementos", { exact: true })
      .selectOption("products");
    await page.getByLabel("Buscar en catálogo", { exact: true }).fill(d.code);
    await page
      .getByRole("button", { name: "Consultar " + d.code, exact: true })
      .waitFor();
    await click("Consultar " + d.code);
    await mutation("Desactivar elemento", "/products/" + d.product, "PUT");
    await click("Consultar catálogo vigente e historial");
    await page
      .getByRole("button", {
        name: "Preparar nueva decisión con estos valores",
        exact: true,
      })
      .waitFor();
    await click("Preparar nueva decisión con estos valores");
    check(
      (await read("/products")).find((p) => p.id === d.product).active ===
        false,
      "Referencia no desactivada",
    );
    await nav("Pedidos y conciliación");
    await click("Nuevo pedido");
    await page
      .getByLabel("Proveedor", { exact: true })
      .selectOption(d.supplier);
    check(
      (await page
        .getByLabel("Referencia 1", { exact: true })
        .locator('option[value="' + d.product + '"]')
        .count()) === 0,
      "Selector incluye referencia inactiva",
    );
    await nav("Proveedores y referencias");
    await page.getByLabel("Buscar en catálogo", { exact: true }).fill(d.name);
    await page
      .getByRole("button", {
        name: "Consultar " + d.name + " actualizado",
        exact: true,
      })
      .waitFor();
    await click("Consultar " + d.name + " actualizado");
    await mutation("Desactivar elemento", "/suppliers/" + d.supplier, "PUT");
    await page
      .getByRole("button", {
        name: "Preparar nueva decisión con estos valores",
        exact: true,
      })
      .waitFor();
    await click("Preparar nueva decisión con estos valores");
    await mutation("Reactivar elemento", "/suppliers/" + d.supplier, "PUT");
    check(
      (await read("/products")).find((p) => p.id === d.product).active ===
        false,
      "Reactivó referencia de forma implícita",
    );
    return {
      inactiveReferenceExcluded: true,
      supplierReactivated: true,
      referenceRemainsInactive: true,
      history: (await read("/suppliers/" + d.supplier + "/history")).length,
    };
  }
  if (step === "filters") {
    await nav("Pedidos y conciliación");
    await page
      .getByLabel("Buscar pedido o proveedor", { exact: true })
      .fill(" ");
    await page
      .getByLabel("Situación operativa", { exact: true })
      .selectOption("all");
    await page
      .getByLabel("Proveedor del pedido", { exact: true })
      .selectOption(d.supplier);
    await page
      .getByLabel("Estado del pedido", { exact: true })
      .selectOption("confirmed");
    const r = page.waitForResponse(
      (r) =>
        r.url().includes("/api/orders?") &&
        new URL(r.url()).searchParams.get("situation") === "pending_receipt",
    );
    await page
      .getByLabel("Situación operativa", { exact: true })
      .selectOption("pending_receipt");
    await r;
    await idle();
    const before = await page.locator("tbody").innerText();
    await click("Abrir pedido " + d.orders[0].number);
    await page
      .locator(".page-title .eyebrow")
      .filter({ hasText: "PEDIDO " + d.orders[0].number })
      .waitFor();
    await click("← Volver a pedidos");
    await idle();
    check(
      (await page
        .getByLabel("Proveedor del pedido", { exact: true })
        .inputValue()) === d.supplier,
      "Perdió proveedor",
    );
    check(
      (await page
        .getByLabel("Estado del pedido", { exact: true })
        .inputValue()) === "confirmed",
      "Perdió estado",
    );
    check(
      (await page
        .getByLabel("Situación operativa", { exact: true })
        .inputValue()) === "pending_receipt",
      "Perdió situación",
    );
    check(
      (await page.locator("tbody").innerText()) === before,
      "Cambió listado al volver",
    );
    const p = page.waitForResponse(
      (r) =>
        r.url().includes("/api/orders?") &&
        new URL(r.url()).searchParams.get("situation") === "ready_to_close",
    );
    await page
      .getByLabel("Situación operativa", { exact: true })
      .selectOption("ready_to_close");
    await p;
    await idle();
    check(
      (await page.locator("tbody tr").count()) === 0,
      "Preparado para cerrar incorrecto",
    );
    return {
      combinedFilters: true,
      returnPreservesContext: true,
      emptyReadyToClose: true,
    };
  }
  if (step === "lost-response") {
    await nav("Proveedores y referencias");
    await page.getByLabel("Buscar en catálogo", { exact: true }).fill(d.name);
    await page
      .getByRole("button", {
        name: "Consultar " + d.name + " actualizado",
        exact: true,
      })
      .waitFor();
    await click("Consultar " + d.name + " actualizado");
    await page
      .getByLabel("Nombre vigente propuesto", { exact: true })
      .fill(d.name + " recuperado");
    const pattern = "**/api/suppliers/" + d.supplier;
    await page.route(pattern, async (route) => {
      if (route.request().method() === "PUT") {
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    });
    await click("Guardar cambio de catálogo");
    await page
      .getByRole("button", {
        name: "Descartar intento tras consultar el estado",
        exact: true,
      })
      .waitFor();
    await page.unroute(pattern);
    await click("Consultar catálogo vigente e historial");
    await page
      .getByRole("button", {
        name: "Preparar nueva decisión con estos valores",
        exact: true,
      })
      .waitFor();
    const before = (await read("/suppliers/" + d.supplier + "/history")).length;
    await mutation(
      "Guardar cambio de catálogo",
      "/suppliers/" + d.supplier,
      "PUT",
    );
    const after = (await read("/suppliers/" + d.supplier + "/history")).length;
    check(after === before, "Replay duplicó mantenimiento");
    check(
      (await read("/suppliers")).find((s) => s.id === d.supplier).name ===
        d.name + " recuperado",
      "Resultado perdido no conservado",
    );
    return {
      lostResponseRecovered: true,
      historyCount: after,
      duplicateEffects: false,
    };
  }
  throw Error("Paso desconocido");
}
