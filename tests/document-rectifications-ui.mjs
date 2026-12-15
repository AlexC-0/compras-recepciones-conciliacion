// Recorridos con teclado sobre una página propia ya autenticada. No abre ni cierra ventanas.
export async function rectificationStep(page, step, data) {
  if (!page.url().startsWith("http://127.0.0.1:3194/"))
    throw Error("Pestaña no autorizada");
  const click = async (name) =>
    page.getByRole("button", { name, exact: true }).press("Enter");
  const fill = async (label, value) =>
    page.getByLabel(label, { exact: true }).fill(value);
  const check = (condition, message) => {
    if (!condition) throw Error(message);
  };
  const current = () =>
    page.evaluate(async (id) => {
      const r = await fetch("/api/orders/" + id);
      if (!r.ok) throw Error("Consulta rechazada");
      return r.json();
    }, data.orderId);
  const open = async () => {
    await click("Pedidos y conciliación");
    await click("Abrir pedido " + data.number);
    await page
      .getByRole("heading", { name: "Conciliación de cantidades", exact: true })
      .waitFor();
  };
  const inspect = async (reference) => {
    await click("Documentos");
    await click("Inspeccionar documento " + reference);
    await page
      .getByRole("article", { name: "Detalle documental", exact: true })
      .waitFor();
  };
  const source = (o, reference) =>
    o.documents.find((d) => d.reference === reference);
  const firstReceipt = data.receiptReference,
    firstReplacement = firstReceipt + " sustituto",
    secondReplacement = firstReceipt + " sustituto revisado";
  const retained = (before, after) =>
    before.documents.every((d) => {
      const n = after.documents.find((x) => x.id === d.id);
      return [
        "id",
        "kind",
        "reference",
        "document_date",
        "total",
        "created_at",
      ].every((k) => JSON.stringify(d[k]) === JSON.stringify(n[k]));
    }) &&
    before.documentLines.every(
      (l) =>
        JSON.stringify(l) ===
        JSON.stringify(after.documentLines.find((n) => n.id === l.id)),
    );
  const prepareAnnul = async (reason) => {
    await click("Preparar anulación con datos vigentes");
    await fill("Motivo de anulación", reason);
    await page
      .getByRole("checkbox", {
        name: "Confirmo la anulación íntegra y su efecto sobre los saldos",
        exact: true,
      })
      .press("Space");
  };
  const prepareSub = async (reference, quantity, price) => {
    await click("Preparar sustituto con datos vigentes");
    await fill("Nueva referencia documental", reference);
    await fill("Cantidad sustituta " + data.code, quantity);
    if (price) await fill("Precio sustituto " + data.code, price);
  };
  const installLoss = async (action) =>
    page.evaluate((action) => {
      const original = window.fetch;
      window.rectificationLoss = { calls: [], lost: false, original };
      window.fetch = async (input, init) => {
        const response = await original(input, init);
        if (String(input).endsWith("/" + action) && init?.method === "POST") {
          window.rectificationLoss.calls.push({
            key: init.headers["Idempotency-Key"],
            body: init.body,
          });
          if (response.ok && !window.rectificationLoss.lost) {
            window.rectificationLoss.lost = true;
            throw Error(
              "Respuesta de confirmación interrumpida para comprobar recuperación",
            );
          }
        }
        return response;
      };
    }, action);
  const recover = async (label) => {
    await click(label);
    await page
      .getByRole("alert")
      .filter({ hasText: "Respuesta de confirmación interrumpida" })
      .waitFor();
    await click(label);
    await page.waitForFunction(
      () => window.rectificationLoss?.calls.length === 2,
    );
    const observed = await page.evaluate(() => {
      const x = window.rectificationLoss;
      window.fetch = x.original;
      return {
        attempts: x.calls.length,
        sameKey: x.calls[0].key === x.calls[1].key,
        sameBody: x.calls[0].body === x.calls[1].body,
      };
    });
    check(
      observed.attempts === 2 && observed.sameKey && observed.sameBody,
      "Reintento distinto del original",
    );
    return observed;
  };
  if (step === "annul-receipt") {
    await open();
    const before = await current();
    await inspect(firstReceipt);
    await prepareAnnul(
      "Anulación por cantidad de recepción registrada erróneamente",
    );
    await installLoss("annul");
    const retry = await recover("Confirmar anulación íntegra");
    await page
      .locator(".rectification-detail")
      .getByText("Anulado · sustituto pendiente", { exact: true })
      .waitFor();
    const after = await current(),
      d = source(after, firstReceipt),
      decision = after.priceDecisions.find(
        (d) => d.current.invoiceReference === data.differenceReference,
      ),
      b = after.reconciliation[0];
    check(retained(before, after), "Originales alterados por anulación");
    check(
      !d.is_active &&
        b.received === "0.000" &&
        b.invoiced === "6.000" &&
        b.invoicedUnreceived === "6.000",
      "Saldos de anulación incorrectos",
    );
    check(
      decision.state === "review_required" && decision.history.length === 1,
      "Aceptación sin revisión",
    );
    check(
      after.events.filter((e) => e.action.startsWith("receipt.annul:"))
        .length === 1,
      "Anulación duplicada",
    );
    return {
      state: d.document_status,
      received: b.received,
      invoiced: b.invoiced,
      pendingReceipt: b.pendingReceipt,
      invoicedUnreceived: b.invoicedUnreceived,
      priceState: decision.state,
      originalsUnchanged: true,
      retry,
    };
  }
  if (step === "replace-receipt") {
    await inspect(firstReceipt);
    const before = await current();
    await prepareSub(firstReplacement, "5");
    await installLoss("substitute");
    const retry = await recover("Registrar sustituto");
    await page
      .locator(".rectification-detail")
      .getByText("Anulado · sustituido", { exact: true })
      .waitFor();
    const after = await current(),
      original = source(after, firstReceipt),
      replacement = source(after, firstReplacement),
      b = after.reconciliation[0];
    check(retained(before, after), "Originales alterados por sustitución");
    check(
      original.successor_id === replacement.id &&
        replacement.predecessor_id === original.id,
      "Vínculo perdido",
    );
    check(
      b.received === "5.000" && b.invoicedUnreceived === "1.000",
      "Saldo de sustitución incorrecto",
    );
    check(
      after.events.filter((e) => e.action.startsWith("receipt.substitute:"))
        .length === 1,
      "Sustituto duplicado",
    );
    await click("Ver documento siguiente: " + firstReplacement);
    await page
      .locator(".rectification-detail")
      .getByRole("heading", { name: firstReplacement, exact: true })
      .waitFor();
    return {
      state: replacement.document_status,
      received: b.received,
      invoicedUnreceived: b.invoicedUnreceived,
      originalsUnchanged: true,
      linked: true,
      retry,
    };
  }
  if (step === "chain") {
    await prepareAnnul("Revisión íntegra de la cantidad del primer sustituto");
    await click("Confirmar anulación íntegra");
    await page
      .locator(".rectification-detail")
      .getByText("Anulado · sustituto pendiente", { exact: true })
      .waitFor();
    await prepareSub(secondReplacement, "7");
    await click("Registrar sustituto");
    await page
      .locator(".rectification-detail")
      .getByText("Anulado · sustituido", { exact: true })
      .waitFor();
    const after = await current(),
      a = source(after, firstReceipt),
      b = source(after, firstReplacement),
      c = source(after, secondReplacement);
    check(
      a.successor_id === b.id &&
        b.successor_id === c.id &&
        c.predecessor_id === b.id,
      "Cadena incorrecta",
    );
    check(
      after.reconciliation[0].received === "7.000",
      "Cantidad de cadena incorrecta",
    );
    await click("Ver documento anterior: " + firstReceipt);
    await click("Ver documento siguiente: " + firstReplacement);
    await click("Ver documento siguiente: " + secondReplacement);
    return {
      chain: [a.reference, b.reference, c.reference],
      states: [a.document_status, b.document_status, c.document_status],
      received: "7.000",
      navigation: true,
    };
  }

  if (step === "annul-invoice") {
    await open();
    await click("Inspeccionar " + data.differenceReference);
    await click("Preparar aceptación con datos vigentes");
    await fill(
      "Motivo de la decisión",
      "Aceptación revisada tras comprobar la cadena de recepción",
    );
    await click("Aceptar diferencia");
    await page
      .locator(".decision-state")
      .getByText("Diferencia aceptada con justificación", { exact: true })
      .waitFor();
    await inspect(data.differenceReference);
    const reason = "Anulación de factura por precio registrado erróneamente";
    await prepareAnnul(reason);
    const concurrent = await page.evaluate(async (data) => {
      const user = await (await fetch("/api/session")).json(),
        o = await (await fetch("/api/orders/" + data.orderId)).json();
      const reference = "Factura ficticia concurrente " + Date.now();
      const r = await fetch("/api/orders/" + data.orderId + "/invoices", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Compras-Request": "1",
          "X-CSRF-Token": user.csrf,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          supplierId: o.supplier_id,
          reference,
          documentDate: "2026-12-15",
          lines: [
            { orderLineId: o.lines[0].id, quantity: "1", price: "12.5000" },
          ],
        }),
      });
      return { status: r.status, reference };
    }, data);
    check(concurrent.status === 201, "Alta concurrente rechazada");
    await click("Confirmar anulación íntegra");
    await page
      .getByRole("alert")
      .filter({ hasText: "El documento o los saldos cambiaron" })
      .waitFor();
    check(
      (await page
        .getByLabel("Motivo de anulación", { exact: true })
        .inputValue()) === reason,
      "Borrador perdido en conflicto",
    );
    await click("Consultar documentos vigentes");
    await page.locator('main[aria-busy="false"]').waitFor();
    check(
      (await page
        .getByLabel("Motivo de anulación", { exact: true })
        .inputValue()) === reason,
      "Consulta reemplazó el borrador",
    );
    await prepareAnnul(reason + " tras nueva consulta");
    await click("Confirmar anulación íntegra");
    await page
      .locator(".rectification-detail")
      .getByText("Anulado · sustituto pendiente", { exact: true })
      .waitFor();
    const after = await current(),
      d = after.priceDecisions.find(
        (d) => d.current.invoiceReference === data.differenceReference,
      ),
      b = after.reconciliation[0];
    check(
      d.state === "annulled" && d.history.length === 2,
      "Historial de factura anulado incorrecto",
    );
    check(
      b.invoiced === "5.000" && b.receivedUninvoiced === "2.000",
      "Saldos de factura anulada incorrectos",
    );
    await click("Consultar historial de precios");
    await click("Inspeccionar " + data.differenceReference);
    check(
      (await page
        .getByRole("button", {
          name: "Preparar aceptación con datos vigentes",
          exact: true,
        })
        .count()) === 0,
      "Aceptación visible para factura anulada",
    );
    check(
      (await page
        .getByRole("button", {
          name: "Preparar reapertura con datos vigentes",
          exact: true,
        })
        .count()) === 0,
      "Reapertura visible para factura anulada",
    );
    return {
      state: d.state,
      history: d.history.length,
      invoiced: b.invoiced,
      receivedUninvoiced: b.receivedUninvoiced,
      conflict: 409,
      draftPreserved: true,
      explicitNewPreparation: true,
      concurrentInvoice: concurrent.reference,
      writeControlsVisible: false,
    };
  }
  if (step === "replace-invoice") {
    await inspect(data.differenceReference);
    const before = await current();
    await prepareSub(data.differenceReference, "2", "12.5000");
    await click("Registrar sustituto");
    await page
      .getByRole("alert")
      .filter({ hasText: "La referencia ya existe" })
      .waitFor();
    check(
      (await current()).documents.length === before.documents.length,
      "Rechazo creó documento parcial",
    );
    await click("Consultar documentos vigentes");
    await page.locator('main[aria-busy="false"]').waitFor();
    await prepareSub(data.differenceReference + " corregida", "2", "12.5000");
    await click("Registrar sustituto");
    await page
      .locator(".rectification-detail")
      .getByText("Anulado · sustituido", { exact: true })
      .waitFor();
    const after = await current(),
      replacement = source(after, data.differenceReference + " corregida"),
      fresh = after.priceDecisions.find(
        (d) => d.current.invoiceId === replacement.id,
      ),
      old = after.priceDecisions.find(
        (d) => d.current.invoiceReference === data.differenceReference,
      );
    check(
      retained(before, after),
      "Se alteró el original al sustituir factura",
    );
    check(
      fresh.state === "no_difference" &&
        fresh.history.length === 0 &&
        old.state === "annulled",
      "Se heredaron decisiones",
    );
    check(
      after.reconciliation[0].invoiced === "7.000" &&
        after.operationalTotals.invoicedValue === "87.50",
      "Saldos finales incorrectos",
    );
    await click("Ver documento siguiente: " + replacement.reference);
    return {
      state: fresh.state,
      invoiced: "7.000",
      invoicedValue: "87.50",
      oldHistory: old.history.length,
      newHistory: fresh.history.length,
      referenceReserved: true,
      originalsUnchanged: true,
    };
  }
  if (step === "read") {
    await open();
    await inspect(secondReplacement);
    const role = await page.evaluate(async () => {
      const r = await fetch("/api/session");
      return (await r.json()).role;
    });
    const canAnnul = await page
      .getByRole("button", {
        name: "Preparar anulación con datos vigentes",
        exact: true,
      })
      .count();
    check(
      canAnnul === (role === "recepcion" ? 1 : 0),
      "Control de recepción incorrecto",
    );
    await inspect(data.differenceReference + " corregida");
    const invoiceAnnul = await page
      .getByRole("button", {
        name: "Preparar anulación con datos vigentes",
        exact: true,
      })
      .count();
    check(
      invoiceAnnul === (role === "administracion" ? 1 : 0),
      "Control de factura incorrecto",
    );
    await inspect(data.differenceReference);
    check(
      await page
        .locator(".rectification-detail")
        .innerText()
        .then((s) =>
          s.includes("Anulación de factura por precio registrado erróneamente"),
        ),
      "Motivo no consultable",
    );
    await click("Consultar historial de precios");
    await click("Inspeccionar " + data.differenceReference);
    check(
      await page
        .locator(".decision-history")
        .innerText()
        .then((s) =>
          s.includes(
            "Aceptación revisada tras comprobar la cadena de recepción",
          ),
        ),
      "Historia no consultable",
    );
    return {
      role,
      historyReadable: true,
      receiptControls: canAnnul,
      invoiceControls: invoiceAnnul,
    };
  }
  if (step === "visual") {
    await open();
    await inspect(firstReceipt);
    const widths = [];
    for (const width of [1440, 768, 375]) {
      await page.setViewportSize({ width, height: 1000 });
      check(
        !(await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )),
        "Desbordamiento global",
      );
      widths.push(width);
    }
    await page
      .getByRole("button", {
        name: "Consultar documentos vigentes",
        exact: true,
      })
      .focus();
    await page.keyboard.press("Tab");
    const next = await page.evaluate(() =>
      document.activeElement?.textContent?.trim(),
    );
    await click("Actividad");
    const activity = await page.locator(".timeline").innerText();
    for (const text of [
      "Recepción anulada",
      "Recepción sustituta registrada",
      "Factura ficticia anulada",
      "Factura ficticia sustituta registrada",
      "Diferencia aceptada con justificación",
    ])
      check(activity.includes(text), "Falta actividad " + text);
    return {
      widths,
      pageOverflow: false,
      nextFocusedControl: next,
      activityComplete: true,
      userAgent: await page.evaluate(() => navigator.userAgent),
      visibility: await page.evaluate(() => document.visibilityState),
    };
  }
  throw Error("Recorrido desconocido: " + step);
}
