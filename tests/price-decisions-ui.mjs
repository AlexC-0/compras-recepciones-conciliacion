// Pasos de interfaz reutilizables con una página autorizada y una sesión ya abierta.
// Cada paso termina antes de cambiar de perfil. No abre ni cierra ventanas o contextos.
export async function priceDecisionStep(page, step, data = {}) {
  if (!page.url().startsWith("http://127.0.0.1:3194/"))
    throw Error("Pestaña no autorizada para pruebas");
  const waitFunction = (fn, arg) =>
    page.waitForFunction(fn, arg, { polling: 100 });
  const click = async (name) => {
    await page.bringToFront();
    const listing =
      name === "Pedidos y conciliación"
        ? page.waitForResponse((r) => r.url().includes("/api/orders?"))
        : null;
    const mutation =
      /^(Crear|Confirmar|Registrar|Aceptar|Reabrir|Cerrar pedido|Recuperar resultado)/.test(
        name,
      )
        ? page.waitForResponse(
            (r) => r.url().includes("/api/") && r.request().method() === "POST",
          )
        : null;
    await page
      .getByRole("button", { name, exact: true })
      .evaluate((node) => node.click());
    if (listing) await listing;
    if (mutation) {
      await mutation;
      await waitFunction(() => !document.querySelector("fieldset[disabled]"));
    }
    await page.locator('main[aria-busy="false"]').waitFor();
  };
  const fill = async (label, value) =>
    page.getByLabel(label, { exact: true }).fill(value);
  const wait = async (name) =>
    page.getByRole("heading", { name, exact: true }).waitFor();
  const open = async (number) => {
    await click("Pedidos y conciliación");
    await page
      .getByRole("button", { name: "Abrir pedido " + number, exact: true })
      .evaluate((node) => node.click());
    await wait("Conciliación de cantidades");
  };
  const inspect = async (reference) => {
    await click("Inspeccionar " + reference);
    await page
      .getByRole("article", { name: "Detalle de la diferencia", exact: true })
      .waitFor();
  };
  const current = async (id) =>
    page.evaluate(async (key) => {
      const r = await fetch("/api/orders/" + key);
      if (!r.ok) throw Error("Consulta de pedido rechazada");
      return r.json();
    }, id);
  const check = (condition, message) => {
    if (!condition) throw Error(message);
  };
  const snapshot = async (name) => {
    if (data.directory) {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({
        path: data.directory + "/" + name + ".png",
        fullPage: true,
      });
    }
  };
  if (step === "prepare") {
    const suffix = Date.now().toString(),
      supplier = "Suministros de justificación " + suffix,
      code = "JUNTA-" + suffix,
      zeroCode = "ARANDELA-" + suffix;
    await click("Proveedores y referencias");
    await fill("Nombre del proveedor", supplier);
    await click("Crear proveedor");
    await page
      .locator(".catalog-list")
      .getByText(supplier, { exact: true })
      .waitFor();
    await page
      .getByLabel("Proveedor", { exact: true })
      .selectOption({ label: supplier });
    for (const [product, description] of [
      [code, "Junta de demostración"],
      [zeroCode, "Arandela de demostración"],
    ]) {
      await fill("Código", product);
      await fill("Descripción", description);
      await fill("Unidad de medida", "unidad");
      await click("Crear referencia");
      await page
        .locator(".catalog-list")
        .getByText(product, { exact: true })
        .waitFor();
    }
    const numbers = [];
    for (const [product, description, price] of [
      [code, "Junta de demostración", "12.5000"],
      [zeroCode, "Arandela de demostración", "1.0000"],
    ]) {
      await click("Pedidos y conciliación");
      await click("Nuevo pedido");
      await page
        .getByLabel("Proveedor", { exact: true })
        .selectOption({ label: supplier });
      await page
        .getByLabel("Referencia 1", { exact: true })
        .selectOption({ label: product + " · " + description + " (unidad)" });
      await fill("Cantidad 1", "10");
      await fill("Precio unitario 1", price);
      await click("Crear borrador");
      await click("Confirmar pedido");
      await wait("Conciliación de cantidades");
      numbers.push(
        (await page.locator(".page-title .eyebrow").innerText())
          .replace("PEDIDO ", "")
          .trim(),
      );
    }
    const list = await page.evaluate(async () => {
      const r = await fetch("/api/orders");
      return (await r.json()).items;
    });
    return {
      ...data,
      supplier,
      code,
      zeroCode,
      number: numbers[0],
      zeroNumber: numbers[1],
      orderId: list.find((o) => o.number === numbers[0]).id,
      zeroOrderId: list.find((o) => o.number === numbers[1]).id,
      firstReference: "Factura ficticia acordada " + suffix,
      differenceReference: "Factura ficticia con diferencia " + suffix,
      zeroReference: "Factura ficticia con efecto cero " + suffix,
      receiptReference: "Albarán ficticio de justificación " + suffix,
    };
  }
  if (step === "receive") {
    await open(data.number);
    await click("Nueva recepción");
    await fill("Referencia documental", data.receiptReference);
    await fill("Cantidad " + data.code, "6");
    await click("Registrar recepción");
    await click("Conciliación");
    const o = await current(data.orderId);
    check(
      o.reconciliation[0].received === "6.000",
      "Recepción inicial incorrecta",
    );
    return { received: "6.000" };
  }
  if (step === "accept") {
    await open(data.number);
    for (const [q, price, reference] of [
      ["4", "12.5000", data.firstReference],
      ["2", "13.0000", data.differenceReference],
    ]) {
      await click("Nueva factura");
      await fill("Referencia documental", reference);
      await fill("Cantidad " + data.code, q);
      await fill("Precio " + data.code, price);
      await click("Registrar factura ficticia");
      await click("Conciliación");
    }
    await inspect(data.differenceReference);
    const before = await current(data.orderId),
      d = before.priceDecisions.find((d) => d.state === "pending");
    check(
      d.current.invoicedSubtotal === "26.00" &&
        d.current.expectedSubtotal === "25.00" &&
        d.current.difference === "1.00",
      "Importes originales incorrectos",
    );
    await click("Ver documentos de origen");
    await wait("Documentos relacionados");
    await click("Conciliación");
    await inspect(data.differenceReference);
    await click("Preparar aceptación con datos vigentes");
    await fill(
      "Motivo de la decisión",
      "Precio excepcional de suministro urgente documentado",
    );
    await click("Aceptar diferencia");
    await page
      .locator(".decision-state")
      .getByText("Diferencia aceptada con justificación", { exact: true })
      .waitFor();
    const after = await current(data.orderId);
    for (const key of [
      "lines",
      "documents",
      "documentLines",
      "reconciliation",
      "total",
    ])
      check(
        JSON.stringify(before[key]) === JSON.stringify(after[key]),
        "Se modificaron originales: " + key,
      );
    await snapshot("accepted");
    return {
      state: "accepted",
      originalsUnchanged: true,
      subtotal: "26.00",
      expected: "25.00",
      difference: "1.00",
      pendingReceipt: after.reconciliation[0].pendingReceipt,
    };
  }
  if (step === "read") {
    await open(data.number);
    await inspect(data.differenceReference);
    check(
      (await page
        .getByRole("button", {
          name: "Preparar aceptación con datos vigentes",
          exact: true,
        })
        .count()) === 0,
      "Control de aceptación visible a otro perfil",
    );
    check(
      (await page
        .getByRole("button", {
          name: "Preparar reapertura con datos vigentes",
          exact: true,
        })
        .count()) === 0,
      "Control de reapertura visible a otro perfil",
    );
    check(
      (await page.locator(".decision-history").innerText()).includes(
        "Precio excepcional de suministro urgente documentado",
      ),
      "Motivo no visible",
    );
    await page
      .getByText("Fotografía histórica de la actuación 1", { exact: true })
      .click();
    const text = await page.locator(".decision-history").innerText();
    check(
      text.includes("26,00 EUR") && text.includes("1,00 EUR"),
      "Fotografía no visible",
    );
    return { historyReadable: true, writeControlsVisible: false };
  }
  if (step === "change") {
    await open(data.number);
    await click("Nueva recepción");
    await fill("Referencia documental", data.receiptReference + " adicional");
    await fill("Cantidad " + data.code, "1");
    await click("Registrar recepción");
    await click("Conciliación");
    await inspect(data.differenceReference);
    await page
      .locator(".decision-state")
      .getByText("Aceptación que requiere revisión", { exact: true })
      .waitFor();
    const o = await current(data.orderId),
      d = o.priceDecisions.find(
        (d) => d.current.invoiceReference === data.differenceReference,
      );
    check(
      d.latest.snapshot.received === "6.000" && d.current.received === "7.000",
      "Fotografía o acumulado incorrectos",
    );
    await snapshot("requires-review");
    return {
      state: d.state,
      receivedThen: d.latest.snapshot.received,
      receivedNow: d.current.received,
      changedDocuments: d.changesSinceAcceptance.map((c) => c.reference),
    };
  }
  if (step === "review-reopen") {
    await open(data.number);
    await inspect(data.differenceReference);
    await click("Preparar aceptación con datos vigentes");
    await fill(
      "Motivo de la decisión",
      "Aceptación revisada tras comprobar la recepción adicional",
    );
    await click("Aceptar diferencia");
    await page
      .locator(".decision-state")
      .getByText("Diferencia aceptada con justificación", { exact: true })
      .waitFor();
    await click("Preparar reapertura con datos vigentes");
    await fill(
      "Motivo de la decisión",
      "Reapertura para contrastar la condición de suministro",
    );
    await click("Reabrir aceptación");
    await page
      .locator(".decision-state")
      .getByText("Diferencia pendiente de justificar", { exact: true })
      .waitFor();
    const o = await current(data.orderId),
      d = o.priceDecisions.find(
        (d) => d.current.invoiceReference === data.differenceReference,
      );
    check(
      d.history.map((a) => a.action).join(",") === "accepted,accepted,reopened",
      "Historia incompleta",
    );
    check(
      d.history[0].snapshot.received === "6.000" &&
        d.history[1].snapshot.received === "7.000",
      "Fotografías históricas alteradas",
    );
    await click("Actividad");
    check(
      (await page.locator(".timeline").innerText()).includes(
        "Aceptación reabierta",
      ),
      "Actuación ausente de actividad",
    );
    await click("Conciliación");
    await inspect(data.differenceReference);
    await snapshot("reopened");
    return {
      state: d.state,
      history: d.history.map((a) => ({
        version: a.version,
        action: a.action,
        reason: a.reason,
        received: a.snapshot.received,
      })),
      pendingReceipt: o.reconciliation[0].pendingReceipt,
    };
  }
  if (step === "zero") {
    await open(data.zeroNumber);
    await click("Nueva factura");
    await fill("Referencia documental", data.zeroReference);
    await fill("Cantidad " + data.zeroCode, "1");
    await fill("Precio " + data.zeroCode, "1.0001");
    await click("Registrar factura ficticia");
    await click("Conciliación");
    await inspect(data.zeroReference);
    await click("Preparar aceptación con datos vigentes");
    await fill(
      "Motivo de la decisión",
      "Diferencia unitaria admitida aunque el efecto redondeado sea cero",
    );
    await click("Aceptar diferencia");
    await page
      .locator(".decision-state")
      .getByText("Diferencia aceptada con justificación", { exact: true })
      .waitFor();
    const o = await current(data.zeroOrderId),
      d = o.priceDecisions[0];
    check(
      d.state === "accepted" && d.current.difference === "0.00",
      "No se aceptó la diferencia con efecto cero",
    );
    await snapshot("zero-effect");
    return {
      state: d.state,
      agreed: d.current.agreedPrice,
      invoiced: d.current.invoicedPrice,
      difference: d.current.difference,
    };
  }
  if (step === "recovery") {
    await open(data.number);
    await inspect(data.differenceReference);
    await click("Preparar aceptación con datos vigentes");
    const reason = "Revisión deliberada antes de un cambio concurrente";
    await fill("Motivo de la decisión", reason);
    const before = await current(data.orderId),
      previous = before.priceDecisions.find(
        (d) => d.current.invoiceReference === data.differenceReference,
      );
    const written = await page.evaluate(
      async ({ orderId, reference }) => {
        const session = await (await fetch("/api/session")).json();
        const o = await (await fetch("/api/orders/" + orderId)).json();
        const r = await fetch("/api/orders/" + orderId + "/invoices", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Compras-Request": "1",
            "X-CSRF-Token": session.csrf,
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            supplierId: o.supplier_id,
            reference,
            documentDate: "2026-12-11",
            lines: [
              { orderLineId: o.lines[0].id, quantity: "1", price: "12.5000" },
            ],
          }),
        });
        return r.status;
      },
      {
        orderId: data.orderId,
        reference:
          data.differenceReference + " adicional para revisión " + Date.now(),
      },
    );
    check(written === 201, "No se pudo registrar el cambio concurrente");
    await click("Aceptar diferencia");
    await page
      .getByRole("alert")
      .filter({ hasText: "La decisión o su sustento han cambiado." })
      .waitFor();
    check(
      (await page
        .getByLabel("Motivo de la decisión", { exact: true })
        .inputValue()) === reason,
      "Se perdió el motivo tras conflicto",
    );
    await click("Consultar información vigente");
    await page
      .getByText("La información consultada cambió.", { exact: false })
      .waitFor();
    check(
      (await page
        .getByLabel("Motivo de la decisión", { exact: true })
        .inputValue()) === reason,
      "La consulta sustituyó el motivo",
    );
    await click("Preparar aceptación con datos vigentes");
    await fill(
      "Motivo de la decisión",
      "Nuevo sustento consultado y aceptado conscientemente",
    );
    await page.evaluate(() => {
      const original = window.fetch.bind(window);
      let lost = false;
      window.__decisionRetry = { keys: [] };
      window.fetch = async (...args) => {
        const [url, options] = args;
        if (
          typeof url === "string" &&
          url.includes("/price-decisions/") &&
          url.endsWith("/accept") &&
          options?.method === "POST"
        ) {
          window.__decisionRetry.keys.push(options.headers["Idempotency-Key"]);
          const response = await original(...args);
          if (!lost) {
            lost = true;
            throw new TypeError("Respuesta de decisión perdida de prueba");
          }
          return response;
        }
        return original(...args);
      };
    });
    await click("Aceptar diferencia");
    await page
      .getByRole("alert")
      .filter({ hasText: "Respuesta de decisión perdida de prueba" })
      .waitFor();
    await click("Aceptar diferencia");
    await page
      .locator(".decision-state")
      .getByText("Diferencia aceptada con justificación", { exact: true })
      .waitFor();
    const proof = await page.evaluate(() => ({
      attempts: window.__decisionRetry.keys.length,
      sameKey:
        window.__decisionRetry.keys[0] === window.__decisionRetry.keys[1],
    }));
    const after = await current(data.orderId),
      accepted = after.priceDecisions.find(
        (d) => d.current.invoiceReference === data.differenceReference,
      );
    check(
      accepted.decisionVersion === previous.decisionVersion + 1,
      "Decisión duplicada en reintento",
    );
    await snapshot("retry-recovered");
    await page.reload();
    await wait("Pedidos");
    return {
      ...proof,
      conflict: 409,
      draftPreserved: true,
      explicitNewDecision: true,
      newHistoryEntries: 1,
      state: accepted.state,
    };
  }
  throw Error("Paso de demostración desconocido");
}
