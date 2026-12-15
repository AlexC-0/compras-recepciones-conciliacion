import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  pool,
  owner,
  call,
  login,
  create,
  detail as baseDetail,
  doc,
  pre,
  route,
  annulBody,
  substituteBody,
  annul,
  counts,
  originals,
  setFailure,
  purchasing,
  receiving,
  administration,
} from "./rectification-support.ts";
import type { Body, Actor } from "./rectification-support.ts";
import {
  draft,
  confirmed,
  complete,
  terminalBody,
  closeBody,
  cancel,
  close,
  decide,
  annulAll,
} from "./lifecycle-support.ts";
const detail = (id: string, actor = purchasing) => baseDetail(id, actor);
async function effects(id: string) {
  return {
    ...(await counts(id)),
    transitions: (
      await owner.query(
        "SELECT count(*)::int n FROM order_transitions WHERE order_id=$1",
        [id],
      )
    ).rows[0].n,
  };
}
test("Cancelar borrador conserva acuerdo, líneas y privacidad y registra motivo, actor, instante y operación", async () => {
  const f = await draft(),
    before = await originals(f.order.id),
    at = new Date();
  const o = await cancel(f.order, "  Necesidad retirada antes de confirmar  ");
  assert.equal(o.status, "cancelled");
  assert.equal(o.ever_confirmed, false);
  assert.deepEqual(await originals(o.id), before);
  const t = o.lifecycle.terminal;
  assert.equal(t.from_status, "draft");
  assert.equal(t.reason, "Necesidad retirada antes de confirmar");
  assert.equal(t.actor_id, purchasing.id);
  assert.ok(new Date(t.occurred_at) >= at);
  assert.equal(
    o.events.find((e: Body) => e.action.startsWith("order.cancel:"))
      .operation_id,
    t.operation_id,
  );
  for (const a of [receiving, administration])
    assert.equal((await call(a, "/orders/" + o.id)).status, 404);
});
test("Cancelar confirmado sin documentos conserva visibilidad para los tres perfiles", async () => {
  const f = await confirmed(),
    o = await cancel(f.order);
  for (const a of [purchasing, receiving, administration]) {
    const r = await detail(o.id, a);
    assert.equal(r.status, "cancelled");
    assert.equal(r.ever_confirmed, true);
    assert.equal(r.lifecycle.terminal.from_status, "confirmed");
  }
});
test("Cancelación rechazada con recepción o factura activa, sin efectos parciales", async () => {
  for (const kind of ["receipt", "invoice"]) {
    const f = await confirmed(),
      o = f.order;
    await create(
      kind === "receipt" ? receiving : administration,
      "/orders/" + o.id + "/" + (kind === "receipt" ? "receipts" : "invoices"),
      doc(o, "1", kind === "invoice" ? "12.5" : undefined),
    );
    const now = await detail(o.id),
      before = await effects(o.id);
    const r = await call(
      purchasing,
      "/orders/" + o.id + "/cancel",
      terminalBody(now),
    );
    assert.equal(r.status, 409);
    assert.match(r.body.error, /activas/);
    assert.deepEqual(await effects(o.id), before);
  }
});
test("Cancelación tras anular todos los documentos conserva referencias e historia", async () => {
  let { order: o, invoice } = await complete({ mismatch: true, accept: true });
  o = await annulAll(o);
  const before = await originals(o.id);
  o = await cancel(o);
  assert.deepEqual(await originals(o.id), before);
  assert.equal(
    o.documents.every((d: Body) => !d.is_active),
    true,
  );
  assert.equal(o.priceDecisions[0].history.length, 1);
  assert.equal(o.priceDecisions[0].state, "annulled");
  const r = await call(
    administration,
    "/orders/" + o.id + "/invoices",
    invoice.body,
  );
  assert.equal(r.status, 409);
});
test("Cancelación requiere motivo recortado de 1 a 1000 y confirmación; cierre no admite motivo inventado", async () => {
  const f = await draft(),
    o = f.order,
    before = await effects(o.id);
  for (const reason of ["", "  ", "x".repeat(1001)])
    assert.equal(
      (
        await call(
          purchasing,
          "/orders/" + o.id + "/cancel",
          terminalBody(o, reason),
        )
      ).status,
      400,
    );
  assert.equal(
    (
      await call(purchasing, "/orders/" + o.id + "/cancel", {
        ...terminalBody(o),
        confirm: false,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(purchasing, "/orders/" + o.id + "/cancel", {
        ...terminalBody(o),
        ready: true,
      })
    ).status,
    400,
  );
  assert.deepEqual(await effects(o.id), before);
  await cancel(o, "x".repeat(1000));
  const full = await complete();
  assert.equal(
    (
      await call(purchasing, "/orders/" + full.order.id + "/close", {
        ...closeBody(full.order),
        reason: "No requerido",
      })
    ).status,
    400,
  );
});
test("Solo Compras cancela y cierra: permisos HTTP antes de cualquier transición", async () => {
  const { order: o } = await complete(),
    before = await effects(o.id);
  for (const a of [receiving, administration])
    for (const action of ["cancel", "close"])
      assert.equal(
        (
          await call(
            a,
            "/orders/" + o.id + "/" + action,
            action === "cancel" ? terminalBody(o) : closeBody(o),
          )
        ).status,
        403,
      );
  assert.deepEqual(await effects(o.id), before);
});
test("Sesión ausente, expirada y revocada deniega transiciones y replay autorizado previamente", async () => {
  for (const action of ["cancel", "close"])
    for (const mode of ["missing", "expired", "revoked"]) {
      const actor = await login("compras"),
        { order: o } = action === "cancel" ? await draft() : await complete(),
        key = randomUUID(),
        b = action === "cancel" ? terminalBody(o) : closeBody(o),
        path = "/orders/" + o.id + "/" + action;
      assert.equal((await call(actor, path, b, { key })).status, 201);
      if (mode === "expired")
        await owner.query(
          "UPDATE sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE csrf=$1",
          [actor.csrf],
        );
      if (mode === "revoked")
        await owner.query("DELETE FROM sessions WHERE csrf=$1", [actor.csrf]);
      const before = await effects(o.id);
      assert.equal(
        (await call(mode === "missing" ? null : actor, path, b, { key }))
          .status,
        401,
      );
      assert.deepEqual(await effects(o.id), before);
    }
});
test("Origen y CSRF protegen cancelación y cierre sin alterar datos", async () => {
  for (const action of ["cancel", "close"]) {
    const { order: o } = action === "cancel" ? await draft() : await complete(),
      b = action === "cancel" ? terminalBody(o) : closeBody(o),
      before = await effects(o.id);
    for (const options of [
      { csrf: false },
      { origin: "http://example.invalid" },
      { request: false },
    ])
      assert.equal(
        (await call(purchasing, "/orders/" + o.id + "/" + action, b, options))
          .status,
        403,
      );
    assert.deepEqual(await effects(o.id), before);
  }
});
test("Cierre explícito con cantidades exactas y precios coincidentes conserva originales y fotografía", async () => {
  const { order: o } = await complete(),
    before = await originals(o.id);
  assert.equal(o.status, "confirmed");
  assert.equal(o.lifecycle.readyToClose, true);
  const closed = await close(o),
    t = closed.lifecycle.terminal;
  assert.equal(closed.status, "closed");
  assert.deepEqual(await originals(o.id), before);
  assert.equal(t.reason, null);
  assert.equal(t.actor_id, purchasing.id);
  assert.equal(t.snapshot.requirementsMet, true);
  assert.equal(t.snapshot.agreement.total, "125.00");
  assert.equal(t.snapshot.lines[0].ordered, "10.000");
  assert.equal(t.snapshot.lines[0].received, "10.000");
  assert.equal(t.snapshot.lines[0].invoiced, "10.000");
  assert.deepEqual(
    new Set(t.snapshot.activeDocuments.map((d: Body) => d.id)),
    new Set(
      o.documents.filter((d: Body) => d.is_active).map((d: Body) => d.id),
    ),
  );
  assert.equal(
    t.operation_id,
    closed.events.find((e: Body) => e.action.startsWith("order.close:"))
      .operation_id,
  );
  for (const a of [purchasing, receiving, administration])
    assert.equal((await detail(o.id, a)).status, "closed");
});
test("Cierre con diferencia aceptada vigente conserva el precio facturado y no exige igualdad de totales", async () => {
  let { order: o } = await complete({ mismatch: true, accept: true });
  assert.equal(o.operationalTotals.invoicedValue, "130.00");
  o = await close(o);
  const p = o.lifecycle.terminal.snapshot.prices[0];
  assert.equal(p.price_mismatch, true);
  assert.equal(p.valid, true);
  assert.ok(p.decision_id);
  assert.equal(p.agreed_price, "12.5000");
  assert.equal(p.invoiced_price, "13.0000");
  assert.equal(o.total, "125.00");
});
test("Precio distinto con efecto monetario cero necesita aceptación antes de cerrar", async () => {
  let { order: o } = await complete({ zero: true });
  assert.equal(o.priceDecisions[0].current.difference, "0.00");
  assert.equal(
    (await call(purchasing, "/orders/" + o.id + "/close", closeBody(o))).status,
    409,
  );
  o = await decide(o);
  o = await close(o);
  assert.equal(o.status, "closed");
});
test("Borrador no se cierra; recepción o facturación parcial bloquea con explicación concreta", async () => {
  const d = await draft();
  assert.equal(
    (
      await call(
        purchasing,
        "/orders/" + d.order.id + "/close",
        closeBody(d.order),
      )
    ).status,
    409,
  );
  for (const kind of ["receipt", "invoice"]) {
    let { order: o } = await confirmed();
    await create(
      kind === "receipt" ? receiving : administration,
      "/orders/" + o.id + "/" + (kind === "receipt" ? "receipts" : "invoices"),
      doc(o, "10", kind === "invoice" ? "12.5" : undefined),
    );
    o = await detail(o.id);
    assert.equal(o.lifecycle.readyToClose, false);
    const before = await effects(o.id);
    assert.equal(
      (await call(purchasing, "/orders/" + o.id + "/close", closeBody(o)))
        .status,
      409,
    );
    assert.deepEqual(await effects(o.id), before);
  }
});
test("Diferencia pendiente, reabierta o con sustento obsoleto bloquea el cierre", async () => {
  let { order: o, receipts } = await complete({ mismatch: true });
  assert.equal(
    (await call(purchasing, "/orders/" + o.id + "/close", closeBody(o))).status,
    409,
  );
  o = await decide(o);
  o = await decide(o, "reopen");
  assert.match(o.lifecycle.blockers.join(" "), /reabierta/);
  assert.equal(
    (await call(purchasing, "/orders/" + o.id + "/close", closeBody(o))).status,
    409,
  );
  o = await decide(o);
  o = await annul(o, receipts[0].id);
  await create(
    receiving,
    route(o, receipts[0].id, "substitute"),
    substituteBody(o, receipts[0].id, "4"),
  );
  o = await detail(o.id);
  assert.match(o.lifecycle.blockers.join(" "), /requiere revisión/);
  assert.equal(o.reconciliation[0].received, "10.000");
  assert.equal(
    (await call(purchasing, "/orders/" + o.id + "/close", closeBody(o))).status,
    409,
  );
  o = await decide(o);
  await close(o);
});
test("Diferencias históricas de facturas anuladas no bloquean el cierre", async () => {
  let { order: o, invoice } = await complete({ mismatch: true });
  o = await annul(o, invoice.id);
  await create(
    administration,
    route(o, invoice.id, "substitute"),
    substituteBody(o, invoice.id, "10", "12.5"),
  );
  o = await detail(o.id);
  assert.equal(
    o.priceDecisions.find((d: Body) => d.current.invoiceId === invoice.id)
      .state,
    "annulled",
  );
  assert.equal(o.lifecycle.readyToClose, true);
  o = await close(o);
  assert.equal(o.lifecycle.terminal.snapshot.prices.length, 1);
  assert.equal(o.lifecycle.terminal.snapshot.prices[0].price_mismatch, false);
});

test("Pedidos cancelados y cerrados rechazan todas las rutas de escritura, manteniendo consultas", async () => {
  const orders = [];
  orders.push(await cancel((await draft()).order));
  orders.push(
    await cancel(
      await annulAll((await complete({ mismatch: true, accept: true })).order),
    ),
  );
  orders.push(
    await close((await complete({ mismatch: true, accept: true })).order),
  );
  for (const o of orders) {
    const before = await effects(o.id),
      line = o.lines[0],
      documentId = o.documents[0]?.id ?? randomUUID(),
      d = o.priceDecisions[0];
    const operations = [
      [
        purchasing,
        "/orders/" + o.id,
        {
          supplierId: o.supplier_id,
          version: o.version,
          lines: [{ productId: line.product_id, quantity: "1", price: "1" }],
        },
        "PUT",
      ],
      [
        purchasing,
        "/orders/" + o.id + "/confirm",
        { version: o.version },
        "POST",
      ],
      [receiving, "/orders/" + o.id + "/receipts", doc(o, "1"), "POST"],
      [
        administration,
        "/orders/" + o.id + "/invoices",
        doc(o, "1", "12.5"),
        "POST",
      ],
      ...["receipt", "invoice"].flatMap((kind) =>
        ["annul", "substitute"].map((action) => [
          kind === "receipt" ? receiving : administration,
          route(o, documentId, action, kind),
          action === "annul"
            ? {
                reason: "No permitido",
                expectedDocumentVersion: 0,
                expectedOrderRevision: o.orderRevision,
              }
            : {
                ...doc(o, "1", kind === "invoice" ? "12.5" : undefined),
                expectedDocumentVersion: 1,
                expectedOrderRevision: o.orderRevision,
              },
          "POST",
        ]),
      ),
      ...["accept", "reopen"].map((action) => [
        administration,
        `/orders/${o.id}/price-decisions/${d?.invoiceLineId ?? randomUUID()}/${action}`,
        {
          reason: "No permitido",
          expectedDecisionVersion: d?.decisionVersion ?? 0,
          expectedSupportRevision: d?.supportRevision ?? "0",
        },
        "POST",
      ]),
      [purchasing, "/orders/" + o.id + "/cancel", terminalBody(o), "POST"],
      [purchasing, "/orders/" + o.id + "/close", closeBody(o), "POST"],
    ] as [Actor, string, unknown, string][];
    for (const [a, path, b, method] of operations) {
      const r = await call(a, path, b, { method });
      assert.equal(
        r.status,
        a !== purchasing && !o.ever_confirmed ? 404 : 409,
        JSON.stringify(r.body),
      );
      if (r.status === 409) assert.match(r.body.error, /Solo permite consulta/);
    }
    assert.deepEqual(await effects(o.id), before);
  }
});
test("Replays secuenciales y simultáneos de cancelación y cierre devuelven un único resultado original", async () => {
  for (const action of ["cancel", "close"]) {
    const { order: o } = action === "cancel" ? await draft() : await complete(),
      b = action === "cancel" ? terminalBody(o) : closeBody(o),
      path = "/orders/" + o.id + "/" + action,
      key = randomUUID();
    const [a, z] = await Promise.all([
      call(purchasing, path, b, { key }),
      call(purchasing, path, b, { key }),
    ]);
    assert.equal(a.status, 201);
    assert.equal(z.status, 201);
    assert.deepEqual(a.body, z.body);
    assert.equal(a.body.resultKind, "original_operation");
    const before = await effects(o.id);
    assert.equal(before.transitions, 1);
    assert.equal((await call(purchasing, path, b, { key })).replayed, true);
    assert.deepEqual(await effects(o.id), before);
    assert.equal(
      (
        await call(
          purchasing,
          path,
          {
            ...b,
            ...(action === "cancel"
              ? { reason: "Otro motivo" }
              : { expectedRevision: "0".repeat(64) }),
          },
          { key },
        )
      ).status,
      409,
    );
    assert.deepEqual(await effects(o.id), before);
  }
});
test("Replay de confirmación, documento y aceptación anteriores no modifica ni reactiva un pedido cerrado", async () => {
  const f = await complete({ mismatch: true }),
    o = f.order,
    d = o.priceDecisions[0],
    key = randomUUID(),
    path = `/orders/${o.id}/price-decisions/${d.invoiceLineId}/accept`,
    b = {
      reason: "Diferencia acreditada",
      expectedDecisionVersion: d.decisionVersion,
      expectedSupportRevision: d.supportRevision,
    };
  const accepted = await call(administration, path, b, { key });
  assert.equal(accepted.status, 201);
  const closed = await close(await detail(o.id)),
    before = await effects(o.id);
  for (const [a, p, body, k, result] of [
    [
      purchasing,
      f.confirmation.path,
      f.confirmation.body,
      f.confirmation.key,
      f.confirmation.result,
    ],
    [
      receiving,
      f.receipts[0].path,
      f.receipts[0].body,
      f.receipts[0].key,
      f.receipts[0].result,
    ],
    [administration, path, b, key, accepted.body],
  ] as const) {
    const r = await call(a, p, body, { key: k });
    assert.ok([200, 201].includes(r.status));
    assert.equal(r.replayed, true);
    assert.deepEqual(r.body, result);
  }
  assert.equal((await detail(o.id)).status, "closed");
  assert.deepEqual(await effects(o.id), before);
});
test("Cancelar con versión de borrador obsoleta no ejecuta una intención anterior", async () => {
  const f = await draft(),
    o = f.order,
    body = terminalBody(o);
  assert.equal(
    (
      await call(
        purchasing,
        "/orders/" + o.id,
        {
          supplierId: o.supplier_id,
          version: o.version,
          lines: [
            { productId: o.lines[0].product_id, quantity: "8", price: "12.5" },
          ],
        },
        { method: "PUT" },
      )
    ).status,
    200,
  );
  const before = await effects(o.id);
  assert.equal(
    (await call(purchasing, "/orders/" + o.id + "/cancel", body)).status,
    409,
  );
  assert.deepEqual(await effects(o.id), before);
  await cancel(await detail(o.id));
});
test("Precondición del cierre detecta cambios exclusivamente en decisiones sin alterar orderRevision", async () => {
  let { order: o } = await complete({ mismatch: true }),
    stale = closeBody(o),
    support = o.orderRevision;
  o = await decide(o);
  assert.equal(o.orderRevision, support);
  assert.notEqual(o.lifecycle.revision, stale.expectedRevision);
  const before = await effects(o.id);
  assert.equal(
    (await call(purchasing, "/orders/" + o.id + "/close", stale)).status,
    409,
  );
  assert.deepEqual(await effects(o.id), before);
  const acceptedRevision = o.lifecycle.revision;
  o = await decide(o, "reopen");
  assert.equal(o.orderRevision, support);
  assert.notEqual(o.lifecycle.revision, acceptedRevision);
  assert.equal(
    (
      await call(purchasing, "/orders/" + o.id + "/close", {
        expectedRevision: acceptedRevision,
        confirm: true,
      })
    ).status,
    409,
  );
});
test("Documentos nuevos invalidan precondiciones de cancelación y cierre", async () => {
  let { order: o } = await confirmed();
  const stale = terminalBody(o);
  await create(receiving, "/orders/" + o.id + "/receipts", doc(o, "1"));
  assert.equal(
    (await call(purchasing, "/orders/" + o.id + "/cancel", stale)).status,
    409,
  );
  const f = await complete(),
    old = closeBody(f.order);
  await annul(f.order, f.receipts[0].id);
  assert.equal(
    (await call(purchasing, "/orders/" + f.order.id + "/close", old)).status,
    409,
  );
});
test("Dos cancelaciones simultáneas con claves distintas producen una sola transición", async () => {
  const { order: o } = await confirmed(),
    path = "/orders/" + o.id + "/cancel",
    b = terminalBody(o);
  const results = await Promise.all([
    call(purchasing, path, b),
    call(purchasing, path, b),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await effects(o.id)).transitions, 1);
  console.log(
    "Cancelaciones concurrentes:",
    results.map((r) => r.status).join("/"),
  );
});
test("Dos cierres simultáneos con claves distintas producen una sola fotografía", async () => {
  const { order: o } = await complete(),
    path = "/orders/" + o.id + "/close",
    b = closeBody(o);
  const results = await Promise.all([
    call(purchasing, path, b),
    call(purchasing, path, b),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await effects(o.id)).transitions, 1);
  console.log("Cierres concurrentes:", results.map((r) => r.status).join("/"));
});
test("Cancelación frente a primera recepción o factura no deja cancelado con documentos activos", async () => {
  for (const kind of ["receipt", "invoice"]) {
    const { order: o } = await confirmed();
    const [a, b] = await Promise.all([
      call(purchasing, "/orders/" + o.id + "/cancel", terminalBody(o)),
      call(
        kind === "receipt" ? receiving : administration,
        "/orders/" +
          o.id +
          "/" +
          (kind === "receipt" ? "receipts" : "invoices"),
        doc(o, "1", kind === "invoice" ? "12.5" : undefined),
      ),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
    const now = await detail(o.id);
    if (now.status === "cancelled")
      assert.equal(now.documents.filter((d: Body) => d.is_active).length, 0);
    else assert.equal(now.status, "confirmed");
    console.log("Cancelación/" + kind + ":", a.status, b.status);
  }
});
test("Cierre frente a anulación conserva cierre completo o produce conflicto", async () => {
  const { order: o, receipts } = await complete();
  const [a, b] = await Promise.all([
    call(purchasing, "/orders/" + o.id + "/close", closeBody(o)),
    call(receiving, route(o, receipts[0].id), annulBody(o, receipts[0].id)),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  const now = await detail(o.id);
  if (now.status === "closed")
    assert.equal(now.reconciliation[0].received, "10.000");
  else {
    assert.equal(now.status, "confirmed");
    assert.equal(now.lifecycle.readyToClose, false);
  }
  console.log("Cierre/anulación:", a.status, b.status);
});
test("Cierre frente a reapertura nunca deja una diferencia pendiente en pedido cerrado", async () => {
  const { order: o } = await complete({ mismatch: true, accept: true }),
    d = o.priceDecisions[0];
  const [a, b] = await Promise.all([
    call(purchasing, "/orders/" + o.id + "/close", closeBody(o)),
    call(
      administration,
      `/orders/${o.id}/price-decisions/${d.invoiceLineId}/reopen`,
      {
        reason: "Revisión adicional",
        expectedDecisionVersion: d.decisionVersion,
        expectedSupportRevision: d.supportRevision,
      },
    ),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  const now = await detail(o.id);
  assert.equal(
    now.priceDecisions[0].state,
    now.status === "closed" ? "accepted" : "pending",
  );
  console.log("Cierre/reapertura:", a.status, b.status);
});
test("Fallo antes del commit revierte transición, fotografía, evento y resultado", async () => {
  for (const action of ["cancel", "close"]) {
    const { order: o } = action === "cancel" ? await draft() : await complete(),
      before = await effects(o.id),
      original = await originals(o.id);
    setFailure(true);
    try {
      assert.equal(
        (
          await call(
            purchasing,
            "/orders/" + o.id + "/" + action,
            action === "cancel" ? terminalBody(o) : closeBody(o),
          )
        ).status,
        500,
      );
    } finally {
      setFailure(false);
    }
    assert.deepEqual(await effects(o.id), before);
    assert.deepEqual(await originals(o.id), original);
    assert.equal((await detail(o.id)).lifecycle.terminal, null);
  }
});
test("Sesión revocada esperando cabecera deniega cancelación y cierre sin efectos", async () => {
  for (const action of ["cancel", "close"]) {
    const actor = await login("compras"),
      { order: o } = action === "cancel" ? await draft() : await complete(),
      before = await effects(o.id),
      blocker = await owner.connect();
    let pending: ReturnType<typeof call> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT id FROM orders WHERE id=$1 FOR UPDATE", [
        o.id,
      ]);
      pending = call(
        actor,
        "/orders/" + o.id + "/" + action,
        action === "cancel" ? terminalBody(o) : closeBody(o),
      );
      let waiting = false;
      for (let i = 0; i < 100; i++) {
        if (
          (
            await owner.query(
              "SELECT count(*)::int n FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE a.usename='compras_runtime' AND NOT l.granted",
            )
          ).rows[0].n > 0
        ) {
          waiting = true;
          break;
        }
        await new Promise((ok) => setTimeout(ok, 20));
      }
      assert.equal(waiting, true);
      await owner.query("DELETE FROM sessions WHERE csrf=$1", [actor.csrf]);
      await blocker.query("COMMIT");
      assert.equal((await pending).status, 401);
      assert.deepEqual(await effects(o.id), before);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      if (pending) await pending;
    }
  }
});

test("PostgreSQL protege acuerdos e historial terminal y rechaza escrituras documentales directas", async () => {
  const cancelled = await cancel((await draft()).order),
    f = await complete({ mismatch: true, accept: true }),
    closed = await close(f.order);
  for (const o of [cancelled, closed]) {
    for (const sql of [
      "UPDATE orders SET total=total WHERE id=$1",
      "DELETE FROM orders WHERE id=$1",
    ])
      await assert.rejects(owner.query(sql, [o.id]), { code: "23514" });
    await assert.rejects(
      pool.query("DELETE FROM order_lines WHERE order_id=$1", [o.id]),
      { code: "23514" },
    );
  }
  for (const sql of [
    "UPDATE order_transitions SET reason=reason WHERE order_id=$1",
    "DELETE FROM order_transitions WHERE order_id=$1",
  ]) {
    await assert.rejects(pool.query(sql, [closed.id]), { code: "42501" });
    await assert.rejects(owner.query(sql, [closed.id]), { code: "23514" });
  }
  await assert.rejects(pool.query("TRUNCATE order_transitions"), {
    code: "42501",
  });
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await assert.rejects(c.query("TRUNCATE order_transitions"), {
      code: "23514",
    });
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
  await assert.rejects(
    pool.query(
      "INSERT INTO documents(id,order_id,supplier_id,kind,reference,normalized_reference,document_date,total) VALUES($1,$2,$3,'receipt','Documento bloqueado',$4,'2026-12-15',0)",
      [randomUUID(), closed.id, closed.supplier_id, randomUUID()],
    ),
    { code: "23514" },
  );
  await assert.rejects(
    pool.query(
      "INSERT INTO document_annulments VALUES($1,$2,$3,'No permitido',$4,clock_timestamp(),$5)",
      [randomUUID(), f.receipts[0].id, closed.id, receiving.id, randomUUID()],
    ),
    { code: "23514" },
  );
  const d = closed.priceDecisions[0],
    a = d.history.at(-1);
  await assert.rejects(
    pool.query(
      "INSERT INTO price_decision_actions(id,invoice_line_id,invoice_id,order_line_id,order_id,version,previous_id,action,support_revision,reason,actor_id,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,'reopened',$8,'No permitido',$9,$10)",
      [
        randomUUID(),
        d.invoiceLineId,
        f.invoice.id,
        d.current.orderLineId,
        closed.id,
        a.version + 1,
        a.id,
        d.supportRevision,
        administration.id,
        a.snapshot,
      ],
    ),
    { code: "23514" },
  );
  assert.equal((await detail(closed.id)).priceDecisions[0].state, "accepted");
});
test("Restricciones SQL rechazan transición desde borrador a cerrado y cancelación con documentos activos", async () => {
  const a = (await draft()).order,
    b = (await complete()).order;
  for (const [o, to] of [
    [a, "closed"],
    [b, "cancelled"],
  ] as const) {
    const before = await effects(o.id);
    await assert.rejects(
      pool.query(
        "INSERT INTO order_transitions VALUES($1,$2,$3,$4,$5,$6,clock_timestamp(),$7,$8)",
        [
          randomUUID(),
          o.id,
          o.status,
          to,
          to === "cancelled" ? "No permitido" : null,
          purchasing.id,
          randomUUID(),
          {},
        ],
      ),
      { code: "23514" },
    );
    assert.deepEqual(await effects(o.id), before);
  }
});
test("Filtros y recuentos se autorizan en SQL antes de paginar; cancelados desde borrador no se filtran", async () => {
  const privateOrder = await cancel((await draft()).order),
    visible = await cancel((await confirmed()).order);
  await close((await complete()).order);
  for (const a of [purchasing, receiving, administration])
    for (const status of ["all", "draft", "confirmed", "cancelled", "closed"]) {
      const r = await call(
        a,
        "/orders?status=" + status + "&page=1&pageSize=50",
      );
      assert.equal(r.status, 200);
      assert.ok(Array.isArray(r.body.items));
      assert.ok(r.body.items.length <= 50);
      const expected = (
        await owner.query(
          "SELECT count(*)::int n FROM order_states WHERE ($1 OR ever_confirmed) AND ($2='all' OR status=$2)",
          [a === purchasing, status],
        )
      ).rows[0].n;
      assert.equal(r.body.total, expected);
      assert.ok(
        r.body.items.every(
          (o: Body) =>
            (status === "all" || o.status === status) &&
            (a === purchasing || o.ever_confirmed),
        ),
      );
      if (a !== purchasing)
        assert.ok(!r.body.items.some((o: Body) => o.id === privateOrder.id));
    }
  assert.equal(
    (await call(receiving, "/orders/" + privateOrder.id)).status,
    404,
  );
  assert.equal((await call(receiving, "/orders/" + visible.id)).status, 200);
  for (const query of [
    "?status=unknown",
    "?page=0",
    "?page=1.5",
    "?pageSize=51",
    "?unexpected=true",
  ])
    assert.equal((await call(purchasing, "/orders" + query)).status, 400);
});
test("Paginación explícita alcanza pedidos fuera de los primeros 200 con orden determinista", async () => {
  const f = await confirmed("1", "1"),
    o = f.order,
    createdIds: string[] = [];
  for (let i = 0; i < 205; i++) {
    const r = await create(purchasing, "/orders", {
      supplierId: o.supplier_id,
      lines: [{ productId: o.lines[0].product_id, quantity: "1", price: "1" }],
    });
    createdIds.push(r.id);
    assert.equal(
      (await call(purchasing, "/orders/" + r.id + "/confirm", { version: 1 }))
        .status,
      200,
    );
  }
  const first = await call(
      receiving,
      "/orders?status=confirmed&page=1&pageSize=20",
    ),
    again = await call(
      receiving,
      "/orders?status=confirmed&page=1&pageSize=20",
    ),
    second = await call(
      receiving,
      "/orders?status=confirmed&page=2&pageSize=20",
    );
  assert.ok(first.body.total > 200);
  assert.equal(first.body.items.length, 20);
  assert.deepEqual(first.body.items, again.body.items);
  assert.equal(
    first.body.items.some((o: Body) =>
      second.body.items.some((x: Body) => x.id === o.id),
    ),
    false,
  );
  const pageEleven = await call(
    receiving,
    "/orders?status=confirmed&page=11&pageSize=20",
  );
  assert.ok(pageEleven.body.items.some((o: Body) => o.id === createdIds[0]));
  assert.equal((await call(receiving, "/orders/" + createdIds[0])).status, 200);
  const last = await call(
    receiving,
    "/orders?status=confirmed&page=" + first.body.totalPages + "&pageSize=20",
  );
  assert.ok(last.body.items.length > 0);
  const ids = [...first.body.items, ...second.body.items].map((o: Body) =>
    BigInt(o.number),
  );
  assert.ok(ids.every((n: bigint, i: number) => i === 0 || ids[i - 1] > n));
  console.log(
    "Navegación más allá de 200:",
    JSON.stringify({
      created: 205,
      total: first.body.total,
      page11: pageEleven.body.items.length,
      oldestCreatedAccessible: true,
    }),
  );
});
test("Migración y reejecución conservan todas las filas e identidades sin crear transiciones adicionales", async () => {
  const before = (
    await owner.query("SELECT * FROM order_transitions ORDER BY id")
  ).rows;
  execFileSync(
    process.execPath,
    ["scripts/check-order-lifecycle-migration.mjs"],
    { stdio: "pipe", windowsHide: true },
  );
  assert.deepEqual(
    (await owner.query("SELECT * FROM order_transitions ORDER BY id")).rows,
    before,
  );
});
