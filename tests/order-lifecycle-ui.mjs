// Recorridos de ciclo sobre la pestaña propia ya autenticada; activación mediante controles del formulario.
export async function orderLifecycleStep(page, step, data) {
  if (!page.url().startsWith("http://127.0.0.1:3194/"))
    throw Error("Origen de pruebas no autorizado");
  await page.bringToFront();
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
  const check = (c, m) => {
    if (!c) throw Error(m);
  };
  const current = (id) =>
    page.evaluate(async (id) => {
      const r = await fetch("/api/orders/" + id);
      if (!r.ok) throw Error("Pedido no consultable");
      return r.json();
    }, id);
  const cycle = async () => {
    if (
      await page
        .getByRole("button", { name: "Ciclo del pedido", exact: true })
        .count()
    )
      await click("Ciclo del pedido");
    await page
      .getByRole("heading", { name: "Ciclo del pedido", exact: true })
      .waitFor();
  };
  const open = async (number) => {
    await click("Pedidos y conciliación");
    await page.getByRole("heading", { name: "Pedidos", exact: true }).waitFor();
    await page.locator('main[aria-busy="false"]').waitFor();
    const filter = page.getByLabel("Estado del pedido", { exact: true });
    if ((await filter.inputValue()) !== "all") {
      const r = page.waitForResponse(
        (r) =>
          r.url().includes("/api/orders?") &&
          new URL(r.url()).searchParams.get("status") === "all",
      );
      await filter.selectOption("all");
      await r;
      await page.locator('main[aria-busy="false"]').waitFor();
    }
    await click("Abrir pedido " + number);
    await page
      .locator(".page-title .eyebrow")
      .filter({ hasText: new RegExp("^PEDIDO " + number + "$") })
      .waitFor();
  };
  const confirm = () =>
    page
      .getByRole("checkbox", {
        name: "Confirmo la transición terminal del pedido",
        exact: true,
      })
      .evaluate((node) => {
        if (!node.checked) node.click();
      });
  const prepareCancel = async (reason) => {
    await cycle();
    await click("Preparar cancelación con datos vigentes");
    await fill("Motivo de cancelación", reason);
    await confirm();
  };
  const prepareClose = async () => {
    await cycle();
    await click("Preparar cierre con datos vigentes");
    await confirm();
  };
  const expectState = (state) =>
    page
      .locator(".lifecycle-state")
      .getByText(state, { exact: true })
      .waitFor();
  const newOrder = async () => {
    await click("Pedidos y conciliación");
    await click("Nuevo pedido");
    await page
      .getByLabel("Proveedor", { exact: true })
      .selectOption({ label: data.supplier });
    await page
      .getByLabel("Referencia 1", { exact: true })
      .selectOption({ label: data.code + " · Junta de demostración (unidad)" });
    await fill("Cantidad 1", "10");
    await fill("Precio unitario 1", "12.5000");
    await click("Crear borrador");
    await page
      .getByRole("heading", { name: "Editar borrador", exact: true })
      .waitFor();
    const number = (await page.locator(".page-title .eyebrow").innerText())
      .replace("PEDIDO ", "")
      .trim();
    const orders = await page.evaluate(
      async () => (await (await fetch("/api/orders")).json()).items,
    );
    return { number, id: orders.find((o) => o.number === number).id };
  };
  const register = async (number, kind, reference, q, price) => {
    await open(number);
    await click(kind === "receipt" ? "Nueva recepción" : "Nueva factura");
    await fill("Referencia documental", reference);
    await fill("Cantidad " + data.code, q);
    if (price) await fill("Precio " + data.code, price);
    await click(
      kind === "receipt" ? "Registrar recepción" : "Registrar factura ficticia",
    );
    await waitFunction(
      () =>
        Array.from(document.querySelectorAll("label"))
          .find((l) => l.textContent?.trim() === "Referencia documental")
          ?.querySelector("input")?.value === "",
    );
    await page
      .getByLabel("Referencia documental", { exact: true })
      .inputValue()
      .then((v) => check(v === "", "Registro aún pendiente"));
  };
  const annulDocument = async (number, reference, reason) => {
    await open(number);
    await click("Documentos");
    await click("Inspeccionar documento " + reference);
    await click("Preparar anulación con datos vigentes");
    await fill("Motivo de anulación", reason);
    await page
      .getByRole("checkbox", {
        name: "Confirmo la anulación íntegra y su efecto sobre los saldos",
        exact: true,
      })
      .evaluate((node) => {
        if (!node.checked) node.click();
      });
    await click("Confirmar anulación íntegra");
    await page
      .locator(".rectification-detail")
      .getByText("Anulado · sustituto pendiente", { exact: true })
      .waitFor();
  };
  if (step === "draft-and-empty-cancel") {
    const draft = await newOrder();
    await prepareCancel("Necesidad retirada antes de confirmar");
    await click("Confirmar cancelación");
    await expectState("Cancelado");
    const privateOrder = await current(draft.id);
    check(!privateOrder.ever_confirmed, "Se hizo público el borrador");
    await open(data.zeroNumber);
    await prepareCancel("Pedido confirmado sin documentos ya innecesario");
    await click("Confirmar cancelación");
    await expectState("Cancelado");
    const history = await newOrder();
    await click("Confirmar pedido");
    await page
      .getByRole("heading", { name: "Conciliación de cantidades", exact: true })
      .waitFor();
    return {
      draftId: draft.id,
      draftNumber: draft.number,
      historyId: history.id,
      historyNumber: history.number,
      privateCancellation: true,
      confirmedCancellation: true,
    };
  }
  if (step === "history-receipt") {
    await register(
      data.historyNumber,
      "receipt",
      data.receiptReference + " histórica",
      "1",
    );
    return { historyReceipt: true };
  }
  if (step === "history-invoice") {
    await register(
      data.historyNumber,
      "invoice",
      data.differenceReference + " histórica",
      "1",
      "12.5000",
    );
    return { historyInvoice: true };
  }
  if (step === "blocked-cancel-and-partial-close") {
    await open(data.historyNumber);
    await prepareCancel("Cancelar tras comprobar documentos");
    await click("Confirmar cancelación");
    await page.getByRole("alert").filter({ hasText: "activas" }).waitFor();
    await open(data.number);
    await prepareClose();
    await click("Cerrar pedido explícitamente");
    await page
      .getByRole("alert")
      .filter({ hasText: "falta completar" })
      .waitFor();
    return { activeCancellationRejected: true, partialClosingRejected: true };
  }
  if (step === "annul-receipt-and-complete") {
    await annulDocument(
      data.historyNumber,
      data.receiptReference + " histórica",
      "Recepción histórica íntegramente corregida",
    );
    await register(
      data.number,
      "receipt",
      data.receiptReference + " final",
      "4",
    );
    const o = await current(data.orderId);
    check(o.reconciliation[0].received === "10.000", "Recepción incompleta");
    return {
      received: "10.000",
      priceState: o.priceDecisions.find((d) => d.state === "review_required")
        ?.state,
    };
  }
  if (step === "annul-invoice-and-complete") {
    await annulDocument(
      data.historyNumber,
      data.differenceReference + " histórica",
      "Factura histórica íntegramente corregida",
    );
    await register(
      data.number,
      "invoice",
      data.firstReference + " final",
      "4",
      "12.5000",
    );
    const o = await current(data.orderId);
    check(o.reconciliation[0].invoiced === "10.000", "Factura incompleta");
    check(!o.lifecycle.readyToClose, "Aceptación obsoleta no bloquea");
    return { invoiced: "10.000", obsoleteAcceptanceBlocks: true };
  }
  if (step === "history-cancel-and-review-block") {
    await open(data.historyNumber);
    await prepareCancel("Pedido cancelado con documentos históricos anulados");
    await click("Confirmar cancelación");
    await expectState("Cancelado");
    const history = await current(data.historyId);
    check(
      history.documents.every((d) => !d.is_active),
      "Quedan documentos activos",
    );
    await open(data.number);
    await prepareClose();
    await click("Cerrar pedido explícitamente");
    await page
      .getByRole("alert")
      .filter({ hasText: "requiere revisión" })
      .waitFor();
    return {
      historyRetained: true,
      historyDocuments: history.documents.length,
      obsoleteAcceptanceRejected: true,
    };
  }
  if (step === "review-price") {
    await open(data.number);
    await click("Conciliación");
    await click("Inspeccionar " + data.differenceReference);
    await click("Preparar aceptación con datos vigentes");
    await fill(
      "Motivo de la decisión",
      "Precio excepcional revisado con cantidades completas",
    );
    await click("Aceptar diferencia");
    await page
      .locator(".decision-state")
      .getByText("Diferencia aceptada con justificación", { exact: true })
      .waitFor();
    const o = await current(data.orderId);
    check(o.lifecycle.readyToClose, "El cierre no está preparado");
    return {
      ready: true,
      activeInvoicedValue: o.operationalTotals.invoicedValue,
      agreedTotal: o.total,
    };
  }
  if (step === "prepare-close") {
    await open(data.number);
    await prepareClose();
    return {
      preparedRevision: (await current(data.orderId)).lifecycle.revision,
    };
  }
  if (step === "stale-and-recover-close") {
    await click("Cerrar pedido explícitamente");
    await page
      .getByRole("alert")
      .filter({ hasText: "las decisiones han cambiado" })
      .waitFor();
    await click("Consultar ciclo vigente");
    await page.locator('main[aria-busy="false"]').waitFor();
    await page
      .locator(".lifecycle-form .notice")
      .filter({ hasText: "El intento conserva" })
      .waitFor();
    await prepareClose();
    await page.evaluate(() => {
      const original = window.fetch;
      window.lifecycleLoss = { calls: [], lost: false, original };
      window.fetch = async (input, init) => {
        const response = await original(input, init);
        if (String(input).endsWith("/close") && init?.method === "POST") {
          window.lifecycleLoss.calls.push({
            key: init.headers["Idempotency-Key"],
            body: init.body,
          });
          if (response.ok && !window.lifecycleLoss.lost) {
            window.lifecycleLoss.lost = true;
            throw Error(
              "Respuesta de cierre interrumpida para comprobar recuperación",
            );
          }
        }
        return response;
      };
    });
    await click("Cerrar pedido explícitamente");
    await page
      .getByRole("alert")
      .filter({ hasText: "Respuesta de cierre interrumpida" })
      .waitFor();
    await click("Consultar ciclo vigente");
    await page.locator('main[aria-busy="false"]').waitFor();
    await expectState("Cerrado");
    await click("Recuperar resultado del intento");
    await waitFunction(() => window.lifecycleLoss?.calls.length === 2);
    const retry = await page.evaluate(() => {
      const x = window.lifecycleLoss;
      window.fetch = x.original;
      return {
        attempts: x.calls.length,
        sameKey: x.calls[0].key === x.calls[1].key,
        sameBody: x.calls[0].body === x.calls[1].body,
      };
    });
    const o = await current(data.orderId);
    check(o.status === "closed", "No se cerró");
    check(
      o.events.filter((e) => e.action.startsWith("order.close:")).length === 1,
      "Cierre duplicado",
    );
    check(retry.sameKey && retry.sameBody, "Intento cambiado");
    return {
      state: o.status,
      retry,
      closingTransitions: 1,
      photoLines: o.lifecycle.terminal.snapshot.lines.length,
      acceptedPricePreserved: true,
    };
  }

  if (step === "read") {
    await open(data.number);
    await cycle();
    await expectState("Cerrado");
    check(
      (await page
        .getByRole("button", {
          name: "Preparar cierre con datos vigentes",
          exact: true,
        })
        .count()) === 0,
      "Cierre visible en terminal",
    );
    check(
      (await page
        .getByRole("button", { name: "Nueva recepción", exact: true })
        .count()) === 0,
      "Alta visible en terminal",
    );
    check(
      (await page
        .getByRole("button", { name: "Nueva factura", exact: true })
        .count()) === 0,
      "Factura visible en terminal",
    );
    const checks = await page.evaluate(async (data) => {
      const user = await (await fetch("/api/session")).json(),
        privateResponse = await fetch("/api/orders/" + data.draftId),
        publicResponse = await fetch("/api/orders/" + data.historyId);
      return {
        role: user.role,
        privateStatus: privateResponse.status,
        publicStatus: publicResponse.status,
      };
    }, data);
    check(
      checks.privateStatus === (checks.role === "compras" ? 200 : 404) &&
        checks.publicStatus === 200,
      "Privacidad terminal incorrecta",
    );
    await click("Conciliación");
    await click("Inspeccionar " + data.differenceReference);
    check(
      (await page
        .getByRole("button", {
          name: "Preparar aceptación con datos vigentes",
          exact: true,
        })
        .count()) === 0,
      "Aceptación visible en cerrado",
    );
    check(
      (await page
        .getByRole("button", {
          name: "Preparar reapertura con datos vigentes",
          exact: true,
        })
        .count()) === 0,
      "Reapertura visible en cerrado",
    );
    await open(data.historyNumber);
    await click("Documentos");
    await click(
      "Inspeccionar documento " + data.receiptReference + " histórica",
    );
    check(
      (await page.locator(".rectification-detail").innerText()).includes(
        "no admite sustituto",
      ),
      "Sustituto pendiente presentado como ejecutable",
    );
    check(
      (await page
        .getByRole("button", {
          name: "Preparar sustituto con datos vigentes",
          exact: true,
        })
        .count()) === 0,
      "Sustitución visible en cancelado",
    );
    return {
      ...checks,
      terminalControlsHidden: true,
      historicalDocumentsReadable: true,
    };
  }
  if (step === "pagination") {
    await click("Pedidos y conciliación");
    await page.locator('main[aria-busy="false"]').waitFor();
    const select = page.getByLabel("Estado del pedido", { exact: true });
    async function filter(status) {
      if ((await select.inputValue()) === status) return;
      const response = page.waitForResponse(
        (r) =>
          r.url().includes("/api/orders?") &&
          new URL(r.url()).searchParams.get("status") === status,
      );
      await select.selectOption(status);
      await response;
      await page.locator('main[aria-busy="false"]').waitFor();
    }
    await filter("confirmed");
    const next = page.waitForResponse(
      (r) =>
        r.url().includes("/api/orders?") &&
        new URL(r.url()).searchParams.get("page") === "2",
    );
    await click("Página siguiente");
    await next;
    await page.locator('main[aria-busy="false"]').waitFor();
    const pageText = await page.locator(".pagination span").innerText();
    check(pageText.includes("Página 2 de"), "No se avanzó");
    const button = page.getByRole("button", { name: /^Abrir pedido / }).first(),
      name = await button.innerText();
    await button.evaluate((node) => node.click());
    await page
      .getByRole("heading", { name: "Conciliación de cantidades", exact: true })
      .waitFor();
    const back = page.waitForResponse(
      (r) =>
        r.url().includes("/api/orders?") &&
        new URL(r.url()).searchParams.get("page") === "2",
    );
    await click("← Volver a pedidos");
    await back;
    await page.locator('main[aria-busy="false"]').waitFor();
    check(
      (await select.inputValue()) === "confirmed" &&
        (await page.locator(".pagination span").innerText()).includes(
          "Página 2 de",
        ),
      "Se perdió filtro o página",
    );
    await filter("closed");
    await click("Abrir pedido " + data.number);
    await cycle();
    await expectState("Cerrado");
    return {
      secondPageOrder: name,
      filterAndPagePreserved: true,
      closedFoundByFilter: true,
    };
  }
  if (step === "visual") {
    await open(data.number);
    await cycle();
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
    await click("Actividad");
    const text = await page.locator(".timeline").innerText();
    check(
      text.includes("Pedido cerrado") && text.includes("Diferencia aceptada"),
      "Actividad incompleta",
    );
    return {
      widths,
      pageOverflow: false,
      activityComplete: true,
      userAgent: await page.evaluate(() => navigator.userAgent),
    };
  }
  throw Error("Recorrido desconocido: " + step);
}
