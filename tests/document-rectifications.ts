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
  detail,
  doc,
  fixture,
  pre,
  route,
  annulBody,
  substituteBody,
  annul,
  accept,
  counts,
  originals,
  setFailure,
  purchasing,
  receiving,
  administration,
} from "./rectification-support.ts";
import type { Body } from "./rectification-support.ts";

test("Anular recepción conserva originales, actor, motivo, instante y operación; recalcula saldos y sustento", async () => {
  let { o, receipt } = await fixture();
  o = await accept(o);
  const before = await originals(o.id),
    decision = o.priceDecisions[0],
    at = new Date();
  o = await annul(o, receipt.id, "  Cantidad registrada por duplicado  ");
  assert.deepEqual(await originals(o.id), before);
  const d = o.documents.find((d: Body) => d.id === receipt.id),
    b = o.reconciliation[0];
  assert.equal(d.document_status, "annulled");
  assert.equal(d.is_active, false);
  assert.equal(d.annulment_reason, "Cantidad registrada por duplicado");
  assert.equal(d.annulment_actor_id, receiving.id);
  assert.ok(new Date(d.annulled_at) >= at);
  const e = o.events.find((e: Body) => e.action.startsWith("receipt.annul:"));
  assert.equal(e.operation_id, d.annulment_operation_id);
  assert.equal(b.received, "0.000");
  assert.equal(b.pendingReceipt, "10.000");
  assert.equal(b.invoicedUnreceived, "2.000");
  assert.equal(o.operationalTotals.receivedValue, "0.00");
  assert.equal(o.operationalTotals.invoicedValue, "26.00");
  assert.equal(o.priceDecisions[0].state, "review_required");
  assert.deepEqual(o.priceDecisions[0].history, decision.history);
  assert.equal(
    o.priceDecisions[0].changesSinceAcceptance.at(-1).change_kind,
    "annulled_receipt",
  );
});
test("Anular factura mantiene historia sin efecto operativo y libera cantidades; no admite nuevas decisiones", async () => {
  let { o, invoice } = await fixture();
  o = await accept(o);
  const before = await originals(o.id),
    prior = o.priceDecisions[0];
  o = await annul(o, invoice.id);
  assert.deepEqual(await originals(o.id), before);
  assert.equal(o.reconciliation[0].invoiced, "0.000");
  assert.equal(o.reconciliation[0].receivedUninvoiced, "6.000");
  assert.equal(o.reconciliation[0].prices.length, 0);
  assert.equal(o.operationalTotals.invoicedValue, "0.00");
  assert.equal(o.priceDecisions[0].state, "annulled");
  assert.deepEqual(o.priceDecisions[0].history, prior.history);
  for (const action of ["accept", "reopen"])
    assert.equal(
      (
        await call(
          administration,
          `/orders/${o.id}/price-decisions/${prior.invoiceLineId}/${action}`,
          {
            reason: "Otra revisión",
            expectedDecisionVersion: prior.decisionVersion,
            expectedSupportRevision: o.priceDecisions[0].supportRevision,
          },
        )
      ).status,
      409,
    );
  await create(
    administration,
    "/orders/" + o.id + "/invoices",
    doc(o, "10", "12.5"),
  );
  assert.equal((await detail(o.id)).reconciliation[0].invoiced, "10.000");
});
test("Los tres perfiles leen anulaciones; permisos cruzados de ambas acciones se rechazan por HTTP", async () => {
  let { o, receipt, invoice } = await fixture();
  for (const [id, allowed] of [
    [receipt.id, receiving],
    [invoice.id, administration],
  ] as const) {
    for (const a of [purchasing, receiving, administration].filter(
      (a) => a !== allowed,
    ))
      for (const action of ["annul", "substitute"])
        assert.equal(
          (
            await call(
              a,
              route(o, id, action),
              action === "annul"
                ? annulBody(o, id)
                : substituteBody(
                    o,
                    id,
                    "1",
                    id === invoice.id ? "12.5" : undefined,
                  ),
            )
          ).status,
          403,
        );
    o = await annul(o, id);
  }
  for (const a of [purchasing, receiving, administration])
    assert.equal(
      (await detail(o.id, a)).documents.filter((x: Body) => !x.is_active)
        .length,
      2,
    );
});
test("Motivo obligatorio recortado y máximo 1000; no se acepta actor del cliente", async () => {
  const { o, receipt } = await fixture(),
    before = await counts(o.id);
  for (const reason of ["", "   ", "x".repeat(1001)])
    assert.equal(
      (
        await call(
          receiving,
          route(o, receipt.id),
          annulBody(o, receipt.id, reason),
        )
      ).status,
      400,
    );
  assert.equal(
    (
      await call(receiving, route(o, receipt.id), {
        ...annulBody(o, receipt.id),
        actorId: administration.id,
      })
    ).status,
    400,
  );
  assert.deepEqual(await counts(o.id), before);
  await annul(o, receipt.id, "x".repeat(1000));
});
test("Sesión ausente, expirada y revocada deniega las dos acciones antes de replay", async () => {
  for (const mode of ["missing", "expired", "revoked"])
    for (const action of ["annul", "substitute"]) {
      const actor = await login("recepcion");
      let { o, receipt } = await fixture();
      if (action === "substitute") o = await annul(o, receipt.id);
      const request =
          action === "annul"
            ? annulBody(o, receipt.id)
            : substituteBody(o, receipt.id),
        key = randomUUID();
      assert.equal(
        (await call(actor, route(o, receipt.id, action), request, { key }))
          .status,
        201,
      );
      if (mode === "expired")
        await owner.query(
          "UPDATE sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE csrf=$1",
          [actor.csrf],
        );
      if (mode === "revoked")
        await owner.query("DELETE FROM sessions WHERE csrf=$1", [actor.csrf]);
      const before = await counts(o.id);
      assert.equal(
        (
          await call(
            mode === "missing" ? null : actor,
            route(o, receipt.id, action),
            request,
            { key },
          )
        ).status,
        401,
      );
      assert.deepEqual(await counts(o.id), before);
    }
});
test("Origen, cabecera y CSRF protegen las dos rectificaciones", async () => {
  let { o, receipt } = await fixture();
  for (const action of ["annul", "substitute"]) {
    if (action === "substitute") o = await annul(o, receipt.id);
    const b =
        action === "annul"
          ? annulBody(o, receipt.id)
          : substituteBody(o, receipt.id),
      before = await counts(o.id);
    for (const opts of [
      { csrf: false },
      { origin: "http://example.invalid" },
      { request: false },
    ])
      assert.equal(
        (await call(receiving, route(o, receipt.id, action), b, opts)).status,
        403,
      );
    assert.deepEqual(await counts(o.id), before);
  }
});
test("Documento inexistente, de otro pedido y de otro tipo se rechazan sin efectos", async () => {
  const f = await fixture(),
    other = await fixture(),
    before = await counts(f.o.id);
  for (const id of [randomUUID(), other.receipt.id, f.invoice.id])
    for (const action of ["annul", "substitute"]) {
      const b =
        action === "annul"
          ? {
              reason: "Error",
              expectedDocumentVersion: 0,
              expectedOrderRevision: f.o.orderRevision,
            }
          : {
              ...doc(f.o),
              expectedDocumentVersion: 0,
              expectedOrderRevision: f.o.orderRevision,
            };
      assert.equal(
        (await call(receiving, route(f.o, id, action, "receipt"), b)).status,
        404,
      );
    }
  assert.deepEqual(await counts(f.o.id), before);
});
test("Segunda anulación rechazada; original no se reactiva y referencia sigue reservada", async () => {
  let { o, receipt } = await fixture();
  o = await annul(o, receipt.id);
  const before = await counts(o.id);
  assert.equal(
    (await call(receiving, route(o, receipt.id), annulBody(o, receipt.id)))
      .status,
    409,
  );
  assert.deepEqual(await counts(o.id), before);
  assert.equal(
    (await call(receiving, "/orders/" + o.id + "/receipts", receipt.body))
      .status,
    409,
  );
  assert.equal(
    (await detail(o.id)).documents.find((d: Body) => d.id === receipt.id)
      .is_active,
    false,
  );
});
test("Sustituto de recepción: nueva referencia, saldos activos y vínculo auditado; original intacto", async () => {
  let { o, receipt } = await fixture();
  o = await annul(o, receipt.id);
  const before = await originals(o.id);
  const r = await create(
    receiving,
    route(o, receipt.id, "substitute"),
    substituteBody(o, receipt.id, "4"),
  );
  o = await detail(o.id);
  const original = o.documents.find((d: Body) => d.id === receipt.id),
    replacement = o.documents.find((d: Body) => d.id === r.id);
  assert.equal(original.document_status, "replaced");
  assert.equal(original.successor_id, r.id);
  assert.equal(replacement.predecessor_id, receipt.id);
  assert.equal(replacement.is_active, true);
  assert.equal(o.reconciliation[0].received, "4.000");
  assert.equal(o.operationalTotals.receivedValue, "50.00");
  assert.deepEqual(
    (await originals(o.id)).documents.filter((d: Body) => d.id !== r.id),
    before.documents,
  );
  const e = o.events.find((e: Body) =>
    e.action.startsWith("receipt.substitute:"),
  );
  assert.equal(e.operation_id, original.substitution_operation_id);
  assert.equal(original.substitution_actor_id, receiving.id);
});
test("Sustituto de factura al precio acordado no hereda aceptaciones y conserva historial anulado", async () => {
  let { o, invoice } = await fixture();
  o = await accept(o);
  o = await annul(o, invoice.id);
  const replacement = await create(
    administration,
    route(o, invoice.id, "substitute"),
    substituteBody(o, invoice.id, "3", "12.5000"),
  );
  o = await detail(o.id);
  const old = o.priceDecisions.find(
      (d: Body) => d.current.invoiceId === invoice.id,
    ),
    fresh = o.priceDecisions.find(
      (d: Body) => d.current.invoiceId === replacement.id,
    );
  assert.equal(old.state, "annulled");
  assert.equal(old.history.length, 1);
  assert.equal(fresh.state, "no_difference");
  assert.equal(fresh.history.length, 0);
  assert.equal(fresh.decisionVersion, 0);
  assert.equal(o.operationalTotals.invoicedValue, "37.50");
  assert.equal(o.reconciliation[0].invoiced, "3.000");
});

test("Sustituir documento activo, con proveedor ajeno, tipo ajeno o pedido ajeno se rechaza", async () => {
  let { o, receipt } = await fixture(),
    other = await fixture();
  assert.equal(
    (
      await call(
        receiving,
        route(o, receipt.id, "substitute"),
        substituteBody(o, receipt.id),
      )
    ).status,
    409,
  );
  o = await annul(o, receipt.id);
  const before = await counts(o.id);
  assert.equal(
    (
      await call(receiving, route(o, receipt.id, "substitute"), {
        ...substituteBody(o, receipt.id),
        supplierId: other.o.supplier_id,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        administration,
        route(o, receipt.id, "substitute", "invoice"),
        substituteBody(o, receipt.id, "1", "12.5"),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await call(
        receiving,
        route(other.o, receipt.id, "substitute", "receipt"),
        {
          ...doc(other.o),
          expectedDocumentVersion: 1,
          expectedOrderRevision: other.o.orderRevision,
        },
      )
    ).status,
    404,
  );
  assert.deepEqual(await counts(o.id), before);
});
test("Un solo sustituto directo; sustituir un sustituto forma cadena sin bifurcación", async () => {
  let { o, receipt } = await fixture();
  o = await annul(o, receipt.id);
  const second = await create(
    receiving,
    route(o, receipt.id, "substitute"),
    substituteBody(o, receipt.id),
  );
  o = await detail(o.id);
  const before = await counts(o.id);
  assert.equal(
    (
      await call(
        receiving,
        route(o, receipt.id, "substitute"),
        substituteBody(o, receipt.id),
      )
    ).status,
    409,
  );
  assert.deepEqual(await counts(o.id), before);
  o = await annul(o, second.id);
  const third = await create(
    receiving,
    route(o, second.id, "substitute"),
    substituteBody(o, second.id, "5"),
  );
  o = await detail(o.id);
  assert.equal(
    o.documents.find((d: Body) => d.id === third.id).predecessor_id,
    second.id,
  );
  assert.equal(
    o.documents.find((d: Body) => d.id === second.id).successor_id,
    third.id,
  );
  assert.equal(o.reconciliation[0].received, "5.000");
  assert.equal((await counts(o.id)).substitutions, 2);
});
test("Restricciones SQL impiden ciclos, bifurcaciones y vínculos de otro pedido o tipo", async () => {
  let { o, receipt, invoice } = await fixture(),
    other = await fixture();
  o = await annul(o, receipt.id);
  const second = await create(
    receiving,
    route(o, receipt.id, "substitute"),
    substituteBody(o, receipt.id),
  );
  const insert = (a: string, b: string, order = o.id) =>
    pool.query(
      "INSERT INTO document_substitutions VALUES($1,$2,$3,$4,clock_timestamp(),$5)",
      [a, b, order, receiving.id, randomUUID()],
    );
  await assert.rejects(insert(receipt.id, other.receipt.id));
  await assert.rejects(insert(receipt.id, invoice.id));
  await assert.rejects(insert(receipt.id, second.id));
  o = await detail(o.id);
  o = await annul(o, second.id);
  await assert.rejects(insert(second.id, receipt.id));
  assert.equal((await counts(o.id)).substitutions, 1);
});
test("Sustituto inválido multilínea y exceso no dejan efectos parciales", async () => {
  let { o, receipt } = await fixture(true);
  o = await annul(o, receipt.id);
  const before = await counts(o.id),
    valid = substituteBody(o, receipt.id);
  for (const lines of [
    [
      { orderLineId: o.lines[0].id, quantity: "1" },
      { orderLineId: randomUUID(), quantity: "1" },
    ],
    [{ orderLineId: o.lines[0].id, quantity: "11" }],
    [
      { orderLineId: o.lines[0].id, quantity: "1" },
      { orderLineId: o.lines[0].id, quantity: "1" },
    ],
    [],
  ]) {
    assert.ok(
      [400, 409].includes(
        (
          await call(receiving, route(o, receipt.id, "substitute"), {
            ...valid,
            lines,
          })
        ).status,
      ),
    );
    assert.deepEqual(await counts(o.id), before);
  }
  assert.equal(
    (await detail(o.id)).documents.find((d: Body) => d.id === receipt.id)
      .document_status,
    "annulled",
  );
});
test("Límites y exactitud con saldos activos; factura antes de recepción permitida", async () => {
  for (const kind of ["receipt", "invoice"]) {
    let { o, receipt, invoice } = await fixture();
    const original = kind === "receipt" ? receipt : invoice,
      actor = kind === "receipt" ? receiving : administration;
    o = await annul(o, original.id);
    await create(
      actor,
      "/orders/" + o.id + "/" + (kind === "receipt" ? "receipts" : "invoices"),
      doc(o, "7", kind === "invoice" ? "1.0050" : undefined),
    );
    o = await detail(o.id);
    const before = await counts(o.id);
    assert.equal(
      (
        await call(
          actor,
          route(o, original.id, "substitute"),
          substituteBody(
            o,
            original.id,
            "4",
            kind === "invoice" ? "1.0050" : undefined,
          ),
        )
      ).status,
      409,
    );
    assert.deepEqual(await counts(o.id), before);
    const r = await create(
      actor,
      route(o, original.id, "substitute"),
      substituteBody(
        o,
        original.id,
        "3",
        kind === "invoice" ? "1.0050" : undefined,
      ),
    );
    o = await detail(o.id);
    assert.equal(
      o.reconciliation[0][kind === "receipt" ? "received" : "invoiced"],
      "10.000",
    );
    if (kind === "invoice") {
      assert.equal(o.documents.find((d: Body) => d.id === r.id).total, "3.02");
      assert.equal(o.operationalTotals.invoicedValue, "10.06");
      assert.equal(o.reconciliation[0].invoicedUnreceived, "4.000");
    }
  }
});
test("Anulación íntegra multilínea cambia cada sustento una vez y conserva otra línea", async () => {
  let { o } = await fixture(true);
  const second = await create(
    receiving,
    "/orders/" + o.id + "/receipts",
    doc(o, "2", undefined, 1),
  );
  o = await detail(o.id);
  const multi = {
    ...doc(o, "1"),
    lines: o.lines.map((l: Body) => ({ orderLineId: l.id, quantity: "1" })),
  };
  const r = await create(receiving, "/orders/" + o.id + "/receipts", multi);
  o = await detail(o.id);
  const before = await counts(o.id);
  o = await annul(o, r.id);
  assert.equal((await counts(o.id)).support, before.support + 2);
  assert.equal(o.reconciliation[0].received, "6.000");
  assert.equal(o.reconciliation[1].received, "2.000");
  const oldRev = o.priceDecisions[0].supportRevision;
  o = await annul(o, second.id);
  assert.equal(o.priceDecisions[0].supportRevision, oldRev);
});
test("Anular y sustituir otra línea mantiene una aceptación vigente", async () => {
  let { o } = await fixture(true);
  o = await accept(o);
  const prior = o.priceDecisions[0];
  const r = await create(
    receiving,
    "/orders/" + o.id + "/receipts",
    doc(o, "1", undefined, 1),
  );
  o = await detail(o.id);
  o = await annul(o, r.id);
  await create(receiving, route(o, r.id, "substitute"), {
    ...substituteBody(o, r.id),
    lines: [{ orderLineId: o.lines[1].id, quantity: "2" }],
  });
  const current = (await detail(o.id)).priceDecisions[0];
  assert.equal(current.state, "accepted");
  assert.equal(current.supportRevision, prior.supportRevision);
});
test("Sustituto cambia su sustento y la consulta identifica anulación y sustitución", async () => {
  let { o, receipt } = await fixture();
  o = await accept(o);
  o = await annul(o, receipt.id);
  const r = await create(
    receiving,
    route(o, receipt.id, "substitute"),
    substituteBody(o, receipt.id, "5"),
  );
  o = await detail(o.id);
  assert.equal(o.priceDecisions[0].state, "review_required");
  assert.deepEqual(
    o.priceDecisions[0].changesSinceAcceptance.map((x: Body) => x.change_kind),
    ["annulled_receipt", "substituted_receipt"],
  );
  assert.equal(
    o.priceDecisions[0].changesSinceAcceptance.at(-1).document_id,
    r.id,
  );
});
test("Replays secuenciales y simultáneos de las dos acciones no duplican efectos; otro contenido da conflicto", async () => {
  for (const kind of ["receipt", "invoice"]) {
    let { o, receipt, invoice } = await fixture();
    const source = kind === "receipt" ? receipt : invoice,
      actor = kind === "receipt" ? receiving : administration;
    for (const action of ["annul", "substitute"]) {
      const b =
          action === "annul"
            ? annulBody(o, source.id)
            : substituteBody(
                o,
                source.id,
                "2",
                kind === "invoice" ? "12.5" : undefined,
              ),
        key = randomUUID(),
        path = route(o, source.id, action);
      const [one, two] = await Promise.all([
        call(actor, path, b, { key }),
        call(actor, path, b, { key }),
      ]);
      assert.equal(one.status, 201);
      assert.equal(two.status, 201);
      assert.deepEqual(one.body, two.body);
      const before = await counts(o.id);
      assert.equal((await call(actor, path, b, { key })).replayed, true);
      assert.deepEqual(await counts(o.id), before);
      const changed =
        action === "annul"
          ? { ...b, reason: "Otro motivo" }
          : { ...b, reference: "Otra referencia " + randomUUID() };
      assert.equal((await call(actor, path, changed, { key })).status, 409);
      assert.deepEqual(await counts(o.id), before);
      o = await detail(o.id);
    }
    const n = await counts(o.id);
    assert.equal(n.annulments, 1);
    assert.equal(n.substitutions, 1);
  }
});
test("Replay de creación tras anular y sustituir no reactiva ni añade documentos", async () => {
  let { o, receipt } = await fixture();
  o = await annul(o, receipt.id);
  await create(
    receiving,
    route(o, receipt.id, "substitute"),
    substituteBody(o, receipt.id, "4"),
  );
  const before = await counts(o.id),
    r = await call(receiving, receipt.path, receipt.body, { key: receipt.key });
  assert.equal(r.status, 201);
  assert.equal(r.replayed, true);
  assert.deepEqual(r.body, receipt.result);
  assert.equal(r.body.resultKind, "original_operation");
  assert.deepEqual(await counts(o.id), before);
  o = await detail(o.id);
  assert.equal(
    o.documents.find((d: Body) => d.id === receipt.id).is_active,
    false,
  );
  assert.equal(o.reconciliation[0].received, "4.000");
});

test("Dos anulaciones simultáneas con claves distintas producen una sola efectiva", async () => {
  const { o, receipt } = await fixture(),
    b = annulBody(o, receipt.id);
  const results = await Promise.all([
    call(receiving, route(o, receipt.id), b),
    call(receiving, route(o, receipt.id), b),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await counts(o.id)).annulments, 1);
  console.log(
    "Anulaciones concurrentes:",
    results.map((r) => r.status).join("/"),
  );
});
test("Dos sustitutos simultáneos con claves distintas producen un solo vínculo", async () => {
  let { o, invoice } = await fixture();
  o = await annul(o, invoice.id);
  const path = route(o, invoice.id, "substitute");
  const results = await Promise.all([
    call(administration, path, substituteBody(o, invoice.id, "2", "12.5")),
    call(administration, path, substituteBody(o, invoice.id, "3", "12.5")),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await counts(o.id)).substitutions, 1);
  console.log(
    "Sustitutos concurrentes:",
    results.map((r) => r.status).join("/"),
  );
});
test("Anulación concurrente con recepción o factura respeta precondiciones y límites activos", async () => {
  for (const kind of ["receipt", "invoice"]) {
    let { o, receipt, invoice } = await fixture();
    const source = kind === "receipt" ? receipt : invoice,
      actor = kind === "receipt" ? receiving : administration;
    const [a, b] = await Promise.all([
      call(actor, route(o, source.id), annulBody(o, source.id)),
      call(
        actor,
        "/orders/" +
          o.id +
          "/" +
          (kind === "receipt" ? "receipts" : "invoices"),
        doc(o, "4", kind === "invoice" ? "12.5" : undefined),
      ),
    ]);
    assert.equal(b.status, 201);
    assert.ok([201, 409].includes(a.status));
    o = await detail(o.id);
    assert.equal(
      o.reconciliation[0][kind === "receipt" ? "received" : "invoiced"],
      a.status === 201 ? "4.000" : kind === "receipt" ? "10.000" : "6.000",
    );
    console.log("Anulación/" + kind + ":", a.status, b.status);
  }
});
test("Sustituto concurrente con alta ordinaria nunca sobrepasa lo pedido", async () => {
  for (const kind of ["receipt", "invoice"]) {
    let { o, receipt, invoice } = await fixture();
    const source = kind === "receipt" ? receipt : invoice,
      actor = kind === "receipt" ? receiving : administration;
    o = await annul(o, source.id);
    const results = await Promise.all([
      call(
        actor,
        route(o, source.id, "substitute"),
        substituteBody(
          o,
          source.id,
          "6",
          kind === "invoice" ? "12.5" : undefined,
        ),
      ),
      call(
        actor,
        "/orders/" +
          o.id +
          "/" +
          (kind === "receipt" ? "receipts" : "invoices"),
        doc(o, "6", kind === "invoice" ? "12.5" : undefined),
      ),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    o = await detail(o.id);
    assert.equal(
      o.reconciliation[0][kind === "receipt" ? "received" : "invoiced"],
      "6.000",
    );
  }
});
test("Decisión concurrente con anulación de recepción queda revisable o en conflicto", async () => {
  const { o, receipt } = await fixture(),
    d = o.priceDecisions[0];
  const [a, b] = await Promise.all([
    call(receiving, route(o, receipt.id), annulBody(o, receipt.id)),
    call(
      administration,
      `/orders/${o.id}/price-decisions/${d.invoiceLineId}/accept`,
      {
        reason: "Condición revisada",
        expectedDecisionVersion: d.decisionVersion,
        expectedSupportRevision: d.supportRevision,
      },
    ),
  ]);
  assert.equal(a.status, 201);
  assert.ok([201, 409].includes(b.status));
  assert.equal(
    (await detail(o.id)).priceDecisions[0].state,
    b.status === 201 ? "review_required" : "pending",
  );
});
test("Decisión concurrente con anulación de factura nunca queda operativa", async () => {
  const { o, invoice } = await fixture(),
    d = o.priceDecisions[0];
  const results = await Promise.all([
    call(administration, route(o, invoice.id), annulBody(o, invoice.id)),
    call(
      administration,
      `/orders/${o.id}/price-decisions/${d.invoiceLineId}/accept`,
      {
        reason: "Condición revisada",
        expectedDecisionVersion: d.decisionVersion,
        expectedSupportRevision: d.supportRevision,
      },
    ),
  ]);
  assert.equal(results[0].status, 201);
  assert.ok([201, 409].includes(results[1].status));
  assert.equal((await detail(o.id)).priceDecisions[0].state, "annulled");
});
test("Versiones documentales y saldos obsoletos se rechazan sin escritura parcial", async () => {
  let { o, receipt } = await fixture();
  const stale = annulBody(o, receipt.id);
  await create(
    administration,
    "/orders/" + o.id + "/invoices",
    doc(o, "1", "12.5"),
  );
  let before = await counts(o.id);
  assert.equal(
    (await call(receiving, route(o, receipt.id), stale)).status,
    409,
  );
  assert.deepEqual(await counts(o.id), before);
  o = await detail(o.id);
  o = await annul(o, receipt.id);
  const b = substituteBody(o, receipt.id);
  before = await counts(o.id);
  assert.equal(
    (
      await call(receiving, route(o, receipt.id, "substitute"), {
        ...b,
        expectedDocumentVersion: 0,
      })
    ).status,
    409,
  );
  assert.deepEqual(await counts(o.id), before);
});
test("Fallo antes de commit revierte anulación o sustituto, sustento, evento y recibo", async () => {
  let { o, receipt } = await fixture();
  for (const action of ["annul", "substitute"]) {
    if (action === "substitute") o = await annul(o, receipt.id);
    const before = await counts(o.id),
      b =
        action === "annul"
          ? annulBody(o, receipt.id)
          : substituteBody(o, receipt.id);
    setFailure(true);
    try {
      assert.equal(
        (await call(receiving, route(o, receipt.id, action), b)).status,
        500,
      );
    } finally {
      setFailure(false);
    }
    assert.deepEqual(await counts(o.id), before);
    assert.equal(
      (await detail(o.id)).documents.find((d: Body) => d.id === receipt.id)
        .document_status,
      action === "annul" ? "active" : "annulled",
    );
  }
});
test("Sesión revocada durante espera de anulación o sustitución deniega el intento", async () => {
  for (const action of ["annul", "substitute"]) {
    const actor = await login("recepcion");
    let { o, receipt } = await fixture();
    if (action === "substitute") o = await annul(o, receipt.id);
    const blocker = await owner.connect(),
      before = await counts(o.id);
    let pending: ReturnType<typeof call> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT id FROM orders WHERE id=$1 FOR UPDATE", [
        o.id,
      ]);
      pending = call(
        actor,
        route(o, receipt.id, action),
        action === "annul"
          ? annulBody(o, receipt.id)
          : substituteBody(o, receipt.id),
      );
      let waiting = false;
      for (let i = 0; i < 100; i++) {
        const r = (
          await owner.query(
            "SELECT count(*)::int n FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE a.usename='compras_runtime' AND a.datname=current_database() AND NOT l.granted",
          )
        ).rows[0];
        if (r.n > 0) {
          waiting = true;
          break;
        }
        await new Promise((ok) => setTimeout(ok, 20));
      }
      assert.equal(waiting, true);
      await owner.query("DELETE FROM sessions WHERE csrf=$1", [actor.csrf]);
      await blocker.query("COMMIT");
      assert.equal((await pending).status, 401);
      assert.deepEqual(await counts(o.id), before);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      if (pending) await pending;
    }
  }
});
test("Historial protegido frente a modificación, borrado y truncado; SQL deniega decisiones sobre anulada", async () => {
  let { o, invoice } = await fixture();
  o = await accept(o);
  o = await annul(o, invoice.id);
  await create(
    administration,
    route(o, invoice.id, "substitute"),
    substituteBody(o, invoice.id, "2", "12.5"),
  );
  for (const table of ["document_annulments", "document_substitutions"]) {
    for (const statement of [
      "UPDATE " + table + " SET order_id=order_id WHERE order_id=$1",
      "DELETE FROM " + table + " WHERE order_id=$1",
    ])
      await assert.rejects(pool.query(statement, [o.id]), { code: "42501" });
    await assert.rejects(pool.query("TRUNCATE " + table), { code: "42501" });
    for (const statement of [
      "UPDATE " + table + " SET order_id=order_id WHERE order_id=$1",
      "DELETE FROM " + table + " WHERE order_id=$1",
    ])
      await assert.rejects(owner.query(statement, [o.id]), { code: "23514" });
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await assert.rejects(c.query("TRUNCATE " + table + " CASCADE"), {
        code: "23514",
      });
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  }
  const d = o.priceDecisions[0],
    a = d.history[0];
  await assert.rejects(
    pool.query(
      "INSERT INTO price_decision_actions(id,invoice_line_id,invoice_id,order_line_id,order_id,version,previous_id,action,support_revision,reason,actor_id,snapshot) VALUES($1,$2,$3,$4,$5,2,$6,'reopened',$7,'No permitido',$8,$9)",
      [
        randomUUID(),
        d.invoiceLineId,
        invoice.id,
        d.current.orderLineId,
        o.id,
        a.id,
        d.supportRevision,
        administration.id,
        a.snapshot,
      ],
    ),
    { code: "23514" },
  );
});
test("Migración aditiva preserva filas existentes y reejecuta sin nuevas rectificaciones", async () => {
  const before = (
    await owner.query(
      "SELECT (SELECT count(*)::int FROM document_annulments) annulments,(SELECT count(*)::int FROM document_substitutions) substitutions",
    )
  ).rows;
  const hashes = (
    await owner.query("SELECT name,sha256 FROM migrations ORDER BY name")
  ).rows;
  execFileSync(
    process.execPath,
    ["scripts/check-rectifications-migration.mjs"],
    { windowsHide: true, stdio: "pipe" },
  );
  assert.deepEqual(
    (await owner.query("SELECT name,sha256 FROM migrations ORDER BY name"))
      .rows,
    hashes,
  );
  assert.deepEqual(
    (
      await owner.query(
        "SELECT (SELECT count(*)::int FROM document_annulments) annulments,(SELECT count(*)::int FROM document_substitutions) substitutions",
      )
    ).rows,
    before,
  );
});

test("Factura anulada mantiene referencia reservada incluso para su sustituto", async () => {
  let { o, invoice } = await fixture();
  o = await annul(o, invoice.id);
  const before = await counts(o.id);
  assert.equal(
    (
      await call(administration, route(o, invoice.id, "substitute"), {
        ...substituteBody(o, invoice.id, "2", "12.5"),
        reference: (invoice.body as Body).reference.toLowerCase(),
      })
    ).status,
    409,
  );
  assert.deepEqual(await counts(o.id), before);
});
test("Sustitución concurrente con aceptación sobre otra factura de la misma línea exige revisión o conflicto", async () => {
  let { o, receipt } = await fixture();
  o = await annul(o, receipt.id);
  const d = o.priceDecisions[0];
  const [replacement, decision] = await Promise.all([
    call(
      receiving,
      route(o, receipt.id, "substitute"),
      substituteBody(o, receipt.id, "5"),
    ),
    call(
      administration,
      `/orders/${o.id}/price-decisions/${d.invoiceLineId}/accept`,
      {
        reason: "Condición revisada",
        expectedDecisionVersion: d.decisionVersion,
        expectedSupportRevision: d.supportRevision,
      },
    ),
  ]);
  assert.equal(replacement.status, 201);
  assert.ok([201, 409].includes(decision.status));
  assert.equal(
    (await detail(o.id)).priceDecisions[0].state,
    decision.status === 201 ? "review_required" : "pending",
  );
});
