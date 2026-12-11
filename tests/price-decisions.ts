import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.ts";
import { poolFor, identity } from "../apps/api/src/db.ts";
import { config, url } from "../scripts/local-db.mjs";
const cfg = config(),
  pool = poolFor(url(cfg, "compras_test", "compras_runtime")),
  owner = poolFor(url(cfg, "compras_test", "compras_owner"));
const origin = "http://127.0.0.1:3194";
let server: Server,
  base = "",
  failBeforeCommit = false;
type Body = any;
type Actor = { cookie: string; csrf: string; id: string };
let purchasing: Actor, receiving: Actor, administration: Actor;
const baseline: Record<string, Record<string, Body[]>> = {};
async function call(
  actor: Actor | null,
  path: string,
  body?: unknown,
  options: { key?: string; csrf?: boolean; origin?: string } = {},
) {
  const res = await fetch(base + "/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: options.origin ?? origin,
      "X-Compras-Request": "1",
      ...(actor
        ? {
            Cookie: actor.cookie,
            ...(options.csrf === false ? {} : { "X-CSRF-Token": actor.csrf }),
          }
        : {}),
      "Idempotency-Key": options.key ?? randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: res.status,
    body: (await res.json()) as Body,
    replayed: res.headers.get("Idempotency-Replayed") === "true",
  };
}
async function login(role: string) {
  const u = cfg.users.find((u) => u.role === role)!;
  const r = await call(null, "/login", {
    username: u.username,
    password: u.password,
  });
  assert.equal(r.status, 200);
  const response = await fetch(base + "/api/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      "X-Compras-Request": "1",
    },
    body: JSON.stringify({ username: u.username, password: u.password }),
  });
  assert.equal(response.status, 200);
  const b = (await response.json()) as Body;
  return {
    cookie: response.headers.get("set-cookie")!.split(";")[0],
    csrf: b.csrf,
    id: b.id,
  };
}
async function create(a: Actor, path: string, body: unknown) {
  const r = await call(a, path, body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as string;
}
async function detail(id: string, a = administration) {
  const r = await call(a, `/orders/${id}`);
  assert.equal(r.status, 200);
  return r.body;
}
async function fixture(
  options: { twoLines?: boolean; zero?: boolean; matchedOnly?: boolean } = {},
) {
  const supplierId = await create(purchasing, "/suppliers", {
    name: "Suministros de justificación " + randomUUID(),
  });
  const products = [];
  for (let i = 0; i < (options.twoLines ? 2 : 1); i++)
    products.push(
      await create(purchasing, "/products", {
        supplierId,
        code: "JUNTA-" + randomUUID(),
        description: "Junta de demostración",
        unit: "unidad",
      }),
    );
  const agreed = options.zero ? "1.0000" : "12.5000";
  const id = await create(purchasing, "/orders", {
    supplierId,
    lines: products.map((productId) => ({
      productId,
      quantity: "10",
      price: agreed,
    })),
  });
  assert.equal(
    (await call(purchasing, `/orders/${id}/confirm`, { version: 1 })).status,
    200,
  );
  let o = await detail(id);
  await create(receiving, `/orders/${id}/receipts`, document(o, "6"));
  await create(
    administration,
    `/orders/${id}/invoices`,
    document(o, "4", agreed),
  );
  if (!options.matchedOnly)
    await create(
      administration,
      `/orders/${id}/invoices`,
      document(
        o,
        options.zero ? "1" : "2",
        options.zero ? "1.0001" : "13.0000",
      ),
    );
  o = await detail(id);
  return {
    order: o,
    decision:
      o.priceDecisions.find((d: Body) => d.state === "pending") ??
      o.priceDecisions[0],
  };
}
function document(
  o: Body,
  q: string,
  p?: string,
  line = 0,
  reference = "Documento ficticio de justificación " + randomUUID(),
) {
  return {
    supplierId: o.supplier_id,
    reference,
    documentDate: "2026-12-11",
    lines: [
      {
        orderLineId: o.lines[line].id,
        quantity: q,
        ...(p === undefined ? {} : { price: p }),
      },
    ],
  };
}
const body = (
  d: Body,
  reason = "Diferencia admitida por condición excepcional documentada",
) => ({
  reason,
  expectedDecisionVersion: d.decisionVersion,
  expectedSupportRevision: d.supportRevision,
});
const path = (o: Body, d: Body, action = "accept") =>
  `/orders/${o.id}/price-decisions/${d.invoiceLineId}/${action}`;
async function accepted(o: Body, d: Body, reason?: string) {
  const r = await call(administration, path(o, d), body(d, reason));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return (await detail(o.id)).priceDecisions.find(
    (v: Body) => v.invoiceLineId === d.invoiceLineId,
  );
}
async function counts(id: string) {
  return (
    await owner.query(
      `SELECT (SELECT count(*)::int FROM price_decision_actions WHERE order_id=$1) decisions,(SELECT count(*)::int FROM support_changes WHERE order_id=$1) revisions,(SELECT count(*)::int FROM documents WHERE order_id=$1) documents,(SELECT count(*)::int FROM document_lines WHERE order_id=$1) lines,(SELECT count(*)::int FROM events WHERE entity_id=$1 OR entity_id IN(SELECT id FROM documents WHERE order_id=$1) OR entity_id IN(SELECT id FROM price_decision_actions WHERE order_id=$1)) events,(SELECT count(*)::int FROM receipts WHERE operation LIKE '%'||$1||'%') receipts`,
      [id],
    )
  ).rows[0];
}
before(async () => {
  console.log(
    "Identidad de resoluciones:",
    JSON.stringify(await identity(pool, "test")),
  );
  await identity(owner, "test", true);
  for (const [database, purpose] of [
    ["compras_dev", "development"],
    ["compras_test", "test"],
  ] as const) {
    const p = poolFor(url(cfg, database, "compras_owner"));
    try {
      await identity(p, purpose, true);
      const tables = (
        await p.query(
          "SELECT tablename FROM pg_tables WHERE schemaname='compras' ORDER BY tablename",
        )
      ).rows.map((r) => r.tablename);
      const data: Record<string, Body[]> = {};
      for (const table of tables) {
        assert.match(table, /^[a-z_]+$/);
        data[table] = (
          await p.query(`SELECT to_jsonb(t) value FROM compras.${table} t`)
        ).rows.map((r) => r.value);
      }
      baseline[database] = data;
    } finally {
      await p.end();
    }
  }
  server = createApp(pool, {
    origin,
    loginLimit: 200,
    beforeCommit: async (c) => {
      if (failBeforeCommit) await c.query("SELECT 1/0");
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((ok) => server.once("listening", ok));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  purchasing = await login("compras");
  receiving = await login("recepcion");
  administration = await login("administracion");
});
after(async () => {
  failBeforeCommit = false;
  await new Promise<void>((ok) => server.close(() => ok()));
  await pool.end();
  await owner.end();
});
test("Aceptar guarda actor, motivo, fotografía, auditoría y resultado sin modificar documentos ni pendientes", async () => {
  const { order: o, decision: d } = await fixture(),
    initial = await counts(o.id);
  const r = await call(
    administration,
    path(o, d),
    body(d, "  Precio excepcional de compra urgente  "),
  );
  assert.equal(r.status, 201);
  assert.equal(r.body.resultKind, "original_operation");
  const after = await detail(o.id),
    decision = after.priceDecisions.find(
      (v: Body) => v.invoiceLineId === d.invoiceLineId,
    );
  assert.equal(decision.state, "accepted");
  assert.equal(decision.decisionVersion, 1);
  assert.equal(decision.supportRevision, d.supportRevision);
  assert.equal(decision.latest.reason, "Precio excepcional de compra urgente");
  assert.equal(decision.latest.actor_id, administration.id);
  assert.ok(Date.parse(decision.latest.occurred_at));
  assert.equal(decision.latest.snapshot.invoicedSubtotal, "26.00");
  assert.equal(decision.latest.snapshot.expectedSubtotal, "25.00");
  assert.equal(decision.latest.snapshot.difference, "1.00");
  assert.equal(decision.latest.snapshot.received, "6.000");
  assert.equal(decision.latest.snapshot.invoiced, "6.000");
  for (const key of [
    "lines",
    "documents",
    "documentLines",
    "reconciliation",
    "total",
  ])
    assert.deepEqual(after[key], o[key]);
  assert.equal((await counts(o.id)).revisions, initial.revisions);
  assert.equal(
    after.events.filter((e: Body) => e.action.startsWith("price.accept:"))
      .length,
    1,
  );
  console.log("Conservación de acuerdo, cantidades e importes: comprobada");
});
test("Los tres perfiles consultan decisiones y fotografías; Compras y Recepción no escriben ni reabren", async () => {
  const { order: o, decision: d } = await fixture();
  const a = await accepted(o, d);
  for (const actor of [purchasing, receiving, administration]) {
    const v = (await detail(o.id, actor)).priceDecisions.find(
      (v: Body) => v.invoiceLineId === d.invoiceLineId,
    );
    assert.equal(v.state, "accepted");
    assert.equal(v.history.length, 1);
  }
  for (const actor of [purchasing, receiving])
    for (const action of ["accept", "reopen"])
      assert.equal(
        (await call(actor, path(o, a, action), body(a))).status,
        403,
      );
});
test("Sesión ausente, expirada e invalidada se rechaza incluso antes de replay", async () => {
  const { order: o, decision: d } = await fixture();
  assert.equal((await call(null, path(o, d), body(d))).status, 401);
  for (const expired of [true, false]) {
    const actor = await login("administracion"),
      key = randomUUID(),
      current = (await detail(o.id)).priceDecisions.find(
        (x: Body) => x.invoiceLineId === d.invoiceLineId,
      );
    const action = current.state === "accepted" ? "reopen" : "accept";
    assert.equal(
      (await call(actor, path(o, current, action), body(current), { key }))
        .status,
      201,
    );
    if (expired)
      await owner.query(
        "UPDATE sessions SET expires_at=now()-interval '1 second' WHERE csrf=$1",
        [actor.csrf],
      );
    else await owner.query("DELETE FROM sessions WHERE csrf=$1", [actor.csrf]);
    assert.equal(
      (await call(actor, path(o, current, action), body(current), { key }))
        .status,
      401,
    );
  }
});
test("Origen y CSRF protegen aceptación y reapertura", async () => {
  const { order: o, decision: d } = await fixture();
  for (const options of [
    { csrf: false },
    { origin: "https://example.invalid" },
  ])
    assert.equal(
      (await call(administration, path(o, d), body(d), options)).status,
      403,
    );
  const a = await accepted(o, d);
  assert.equal(
    (await call(administration, path(o, a, "reopen"), body(a), { csrf: false }))
      .status,
    403,
  );
});
test("Motivo vacío o excesivo y fotografía o actor enviados por cliente son rechazados", async () => {
  const { order: o, decision: d } = await fixture(),
    before = await counts(o.id);
  for (const reason of ["", "   ", "x".repeat(1001)])
    assert.equal(
      (await call(administration, path(o, d), body(d, reason))).status,
      400,
    );
  assert.equal(
    (
      await call(administration, path(o, d), {
        ...body(d),
        snapshot: { difference: "0.00" },
        actorId: administration.id,
      })
    ).status,
    400,
  );
  assert.deepEqual(await counts(o.id), before);
});
test("Línea inexistente, de otro pedido y sin diferencia rechazadas", async () => {
  const { order: o, decision: d } = await fixture(),
    other = await fixture();
  assert.equal(
    (
      await call(
        administration,
        `/orders/${o.id}/price-decisions/${randomUUID()}/accept`,
        body(d),
      )
    ).status,
    404,
  );
  assert.equal(
    (await call(administration, path(o, other.decision), body(other.decision)))
      .status,
    404,
  );
  const matched = o.priceDecisions.find(
    (x: Body) => x.state === "no_difference",
  );
  assert.ok(matched);
  assert.equal(
    (await call(administration, path(o, matched), body(matched))).status,
    400,
  );
});
test("Precio distinto con efecto monetario cero admite aceptación y conserva comparación a cuatro decimales", async () => {
  const { order: o, decision: d } = await fixture({ zero: true });
  assert.equal(d.current.invoicedPrice, "1.0001");
  assert.equal(d.current.agreedPrice, "1.0000");
  assert.equal(d.current.difference, "0.00");
  assert.equal((await accepted(o, d)).state, "accepted");
});
test("Reabrir y volver a aceptar conserva toda la cadena y orden determinista", async () => {
  const { order: o, decision: d } = await fixture();
  let current = await accepted(o, d, "Precio extraordinario admitido");
  assert.equal(
    (
      await call(
        administration,
        path(o, current, "reopen"),
        body(current, "Nueva comprobación documental"),
      )
    ).status,
    201,
  );
  current = (await detail(o.id)).priceDecisions.find(
    (x: Body) => x.invoiceLineId === d.invoiceLineId,
  );
  assert.equal(current.state, "pending");
  current = await accepted(
    o,
    current,
    "Documentación comprobada tras reapertura",
  );
  assert.deepEqual(
    current.history.map((a: Body) => a.action),
    ["accepted", "reopened", "accepted"],
  );
  assert.deepEqual(
    current.history.map((a: Body) => a.version),
    [1, 2, 3],
  );
  assert.equal(current.history[0].reason, "Precio extraordinario admitido");
  assert.equal(current.history[1].previous_id, current.history[0].id);
  assert.deepEqual(
    (await detail(o.id)).priceDecisions.find(
      (x: Body) => x.invoiceLineId === d.invoiceLineId,
    ).history,
    current.history,
  );
});
test("Recepción nueva invalida solo el sustento; revisar añade aceptación y conserva la fotografía original", async () => {
  const { order: o, decision: d } = await fixture();
  const a = await accepted(o, d);
  await create(receiving, `/orders/${o.id}/receipts`, document(o, "1"));
  let current = (await detail(o.id)).priceDecisions.find(
    (x: Body) => x.invoiceLineId === d.invoiceLineId,
  );
  assert.equal(current.state, "review_required");
  assert.equal(current.decisionVersion, 1);
  assert.equal(BigInt(current.supportRevision), BigInt(a.supportRevision) + 1n);
  assert.equal(current.latest.snapshot.received, "6.000");
  assert.equal(current.current.received, "7.000");
  assert.equal(current.changesSinceAcceptance.length, 1);
  assert.equal(current.changesSinceAcceptance[0].change_kind, "receipt");
  current = await accepted(
    o,
    current,
    "Sustento revisado después de nueva recepción",
  );
  assert.equal(current.state, "accepted");
  assert.equal(current.history.length, 2);
  assert.equal(current.history[0].snapshot.received, "6.000");
  assert.equal(current.history[1].snapshot.received, "7.000");
  console.log(
    "Invalidación por recepción y dos fotografías históricas: comprobadas",
  );
});
test("Factura nueva invalida aceptaciones de esa línea y no modifica las diferencias anteriores", async () => {
  const { order: o, decision: d } = await fixture();
  const a = await accepted(o, d);
  await create(
    administration,
    `/orders/${o.id}/invoices`,
    document(o, "1", "12.5000"),
  );
  const current = (await detail(o.id)).priceDecisions.find(
    (x: Body) => x.invoiceLineId === d.invoiceLineId,
  );
  assert.equal(current.state, "review_required");
  assert.equal(current.current.difference, a.current.difference);
  assert.equal(current.latest.snapshot.invoiced, "6.000");
  assert.equal(current.current.invoiced, "7.000");
});
test("Recepción y factura que solo afectan a otra línea mantienen la vigencia", async () => {
  const { order: o, decision: d } = await fixture({ twoLines: true });
  const a = await accepted(o, d);
  await create(
    receiving,
    `/orders/${o.id}/receipts`,
    document(o, "1", undefined, 1),
  );
  await create(
    administration,
    `/orders/${o.id}/invoices`,
    document(o, "1", "12.5000", 1),
  );
  const current = (await detail(o.id)).priceDecisions.find(
    (x: Body) => x.invoiceLineId === d.invoiceLineId,
  );
  assert.equal(current.state, "accepted");
  assert.equal(current.supportRevision, a.supportRevision);
  assert.deepEqual(current.changesSinceAcceptance, []);
});
test("Documento rechazado y fallo antes de commit no cambian revisiones ni vigencia", async () => {
  const { order: o, decision: d } = await fixture();
  await accepted(o, d);
  const before = await counts(o.id);
  for (const [actor, suffix, p] of [
    [receiving, "receipts", undefined],
    [administration, "invoices", "13.0000"],
  ] as const) {
    assert.equal(
      (await call(actor, `/orders/${o.id}/${suffix}`, document(o, "11", p)))
        .status,
      409,
    );
    assert.deepEqual(await counts(o.id), before);
    failBeforeCommit = true;
    try {
      assert.equal(
        (await call(actor, `/orders/${o.id}/${suffix}`, document(o, "1", p)))
          .status,
        500,
      );
    } finally {
      failBeforeCommit = false;
    }
    assert.deepEqual(await counts(o.id), before);
  }
  assert.equal(
    (await detail(o.id)).priceDecisions.find(
      (x: Body) => x.invoiceLineId === d.invoiceLineId,
    ).state,
    "accepted",
  );
});
test("Replay documental no aumenta revisiones ni invalida una aceptación revisada", async () => {
  const { order: o, decision: d } = await fixture();
  await accepted(o, d);
  for (const [actor, suffix, p] of [
    [receiving, "receipts", undefined],
    [administration, "invoices", "12.5000"],
  ] as const) {
    const key = randomUUID(),
      b = document(o, "1", p);
    const first = await call(actor, `/orders/${o.id}/${suffix}`, b, { key });
    assert.equal(first.status, 201);
    let current = (await detail(o.id)).priceDecisions.find(
      (x: Body) => x.invoiceLineId === d.invoiceLineId,
    );
    current = await accepted(o, current);
    const before = await counts(o.id),
      replay = await call(actor, `/orders/${o.id}/${suffix}`, b, { key });
    assert.equal(replay.body.id, first.body.id);
    assert.equal(replay.replayed, true);
    assert.deepEqual(await counts(o.id), before);
    assert.equal(
      (await detail(o.id)).priceDecisions.find(
        (x: Body) => x.invoiceLineId === d.invoiceLineId,
      ).state,
      "accepted",
    );
  }
});
test("Aceptación y reapertura idempotentes: mismo resultado y ningún evento duplicado; otro contenido es conflicto", async () => {
  const { order: o, decision: d } = await fixture();
  let current = d;
  for (const action of ["accept", "reopen"]) {
    const key = randomUUID(),
      b = body(current);
    const [one, two] = await Promise.all([
      call(administration, path(o, current, action), b, { key }),
      call(administration, path(o, current, action), b, { key }),
    ]);
    assert.equal(one.status, 201);
    assert.equal(two.status, 201);
    assert.deepEqual(one.body, two.body);
    const before = await counts(o.id);
    assert.equal(
      (await call(administration, path(o, current, action), b, { key })).body
        .id,
      one.body.id,
    );
    assert.equal(
      (
        await call(
          administration,
          path(o, current, action),
          { ...b, reason: "Otro motivo" },
          { key },
        )
      ).status,
      409,
    );
    assert.deepEqual(await counts(o.id), before);
    current = (await detail(o.id)).priceDecisions.find(
      (x: Body) => x.invoiceLineId === d.invoiceLineId,
    );
  }
  assert.equal(current.history.length, 2);
});
test("Replay representa la operación original aunque el estado actual requiera revisión", async () => {
  const { order: o, decision: d } = await fixture(),
    key = randomUUID(),
    b = body(d);
  const original = await call(administration, path(o, d), b, { key });
  await create(receiving, `/orders/${o.id}/receipts`, document(o, "1"));
  const replay = await call(administration, path(o, d), b, { key });
  assert.deepEqual(replay.body, original.body);
  assert.equal(replay.body.resultKind, "original_operation");
  const current = (await detail(o.id)).priceDecisions.find(
    (x: Body) => x.invoiceLineId === d.invoiceLineId,
  );
  assert.equal(current.state, "review_required");
  assert.notEqual(current.supportRevision, replay.body.supportRevision);
});
test("Dos aceptaciones concurrentes sobre la misma versión producen una sola decisión efectiva", async () => {
  const { order: o, decision: d } = await fixture();
  const r = await Promise.all(
    ["Condición urgente", "Condición excepcional"].map((reason) =>
      call(administration, path(o, d), body(d, reason)),
    ),
  );
  assert.deepEqual(r.map((x) => x.status).sort(), [201, 409]);
  const current = (await detail(o.id)).priceDecisions.find(
    (x: Body) => x.invoiceLineId === d.invoiceLineId,
  );
  assert.equal(current.history.length, 1);
  assert.equal(current.decisionVersion, 1);
  console.log(
    "Aceptaciones concurrentes:",
    r
      .map((x) => x.status)
      .sort()
      .join("/"),
  );
});
test("Dos reaperturas concurrentes sobre una aceptación producen una sola actuación", async () => {
  const { order: o, decision: d } = await fixture();
  const a = await accepted(o, d);
  const r = await Promise.all(
    ["Revisar soporte", "Revisar condición"].map((reason) =>
      call(administration, path(o, a, "reopen"), body(a, reason)),
    ),
  );
  assert.deepEqual(r.map((x) => x.status).sort(), [201, 409]);
  assert.equal(
    (await detail(o.id)).priceDecisions.find(
      (x: Body) => x.invoiceLineId === d.invoiceLineId,
    ).history.length,
    2,
  );
});
test("Decisión concurrente con recepción o factura: conflicto o aceptación posteriormente invalidada", async () => {
  for (const kind of ["receipt", "invoice"]) {
    const { order: o, decision: d } = await fixture();
    const [decision, doc] = await Promise.all([
      call(administration, path(o, d), body(d)),
      call(
        kind === "receipt" ? receiving : administration,
        `/orders/${o.id}/${kind === "receipt" ? "receipts" : "invoices"}`,
        document(o, "1", kind === "invoice" ? "12.5000" : undefined),
      ),
    ]);
    assert.equal(doc.status, 201);
    assert.ok([201, 409].includes(decision.status));
    const current = (await detail(o.id)).priceDecisions.find(
      (x: Body) => x.invoiceLineId === d.invoiceLineId,
    );
    assert.equal(
      current.state,
      decision.status === 201 ? "review_required" : "pending",
    );
    assert.equal(current.history.length, decision.status === 201 ? 1 : 0);
    console.log(
      `Decisión/${kind}: ${decision.status}/${doc.status}; estado ${current.state}`,
    );
  }
});
test("Versiones obsoletas de decisión o sustento se rechazan sin efectos parciales", async () => {
  const { order: o, decision: d } = await fixture();
  const a = await accepted(o, d);
  let before = await counts(o.id);
  assert.equal(
    (await call(administration, path(o, d, "reopen"), body(d))).status,
    409,
  );
  assert.deepEqual(await counts(o.id), before);
  await create(receiving, `/orders/${o.id}/receipts`, document(o, "1"));
  before = await counts(o.id);
  assert.equal((await call(administration, path(o, a), body(a))).status, 409);
  assert.deepEqual(await counts(o.id), before);
});
test("Fallo después de escribir y antes de commit revierte decisión, historia, evento y resultado", async () => {
  const { order: o, decision: d } = await fixture(),
    before = await counts(o.id);
  failBeforeCommit = true;
  try {
    assert.equal((await call(administration, path(o, d), body(d))).status, 500);
  } finally {
    failBeforeCommit = false;
  }
  assert.deepEqual(await counts(o.id), before);
  assert.equal(
    (await detail(o.id)).priceDecisions.find(
      (x: Body) => x.invoiceLineId === d.invoiceLineId,
    ).history.length,
    0,
  );
});
test("Sesión revocada mientras la decisión espera la cabecera se rechaza", async () => {
  const actor = await login("administracion"),
    { order: o, decision: d } = await fixture();
  const blocker = await owner.connect();
  let pending: ReturnType<typeof call> | undefined;
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM orders WHERE id=$1 FOR UPDATE", [o.id]);
    pending = call(actor, path(o, d), body(d));
    let waiting = false;
    for (let i = 0; i < 100; i++) {
      const {
        rows: [r],
      } = await owner.query(
        "SELECT count(*)::int n FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE a.usename='compras_runtime' AND a.datname=current_database() AND NOT l.granted",
      );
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
    assert.equal((await counts(o.id)).decisions, 0);
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
    if (pending) await pending;
  }
});
test("Historial y revisiones protegidos frente a modificación, borrado y truncado", async () => {
  const { order: o, decision: d } = await fixture();
  await accepted(o, d);
  for (const table of ["price_decision_actions", "support_changes"]) {
    for (const statement of [
      `UPDATE ${table} SET order_id=order_id WHERE order_id=$1`,
      `DELETE FROM ${table} WHERE order_id=$1`,
    ])
      await assert.rejects(pool.query(statement, [o.id]), { code: "42501" });
    await assert.rejects(pool.query(`TRUNCATE ${table}`), { code: "42501" });
    await assert.rejects(
      owner.query(`UPDATE ${table} SET order_id=order_id WHERE order_id=$1`, [
        o.id,
      ]),
      { code: "23514" },
    );
  }
  assert.equal(
    (await detail(o.id)).priceDecisions.find(
      (x: Body) => x.invoiceLineId === d.invoiceLineId,
    ).history.length,
    1,
  );
});
test("Migración inicializa sustento histórico sin aceptaciones retroactivas y conserva filas existentes", async () => {
  const hash = (value: unknown) =>
    createHash("sha256").update(JSON.stringify(value)).digest("hex");
  for (const [database, purpose] of [
    ["compras_dev", "development"],
    ["compras_test", "test"],
  ] as const) {
    const p = poolFor(url(cfg, database, "compras_owner"));
    try {
      await identity(p, purpose, true);
      for (const [table, original] of Object.entries(baseline[database]) as [
        string,
        unknown[],
      ][]) {
        assert.match(table, /^[a-z_]+$/);
        const current = (
          await p.query(`SELECT to_jsonb(t) value FROM compras.${table} t`)
        ).rows.map((r) => hash(r.value));
        for (const row of original)
          assert.ok(
            current.includes(hash(row)),
            `Fila original conservada en ${database}.${table}`,
          );
      }
      const {
        rows: [r],
      } = await p.query(
        "SELECT count(*)::int missing FROM document_lines dl LEFT JOIN support_changes sc ON sc.order_line_id=dl.order_line_id AND sc.document_id=dl.document_id WHERE sc.order_line_id IS NULL",
      );
      assert.equal(r.missing, 0);
      const originals = (baseline[database].document_lines as Body[]).map(
        (d) => d.id,
      );
      if (originals.length) {
        const {
          rows: [count],
        } = await p.query(
          "SELECT count(*)::int n FROM price_decision_actions WHERE invoice_line_id=ANY($1::uuid[])",
          [originals],
        );
        assert.equal(
          count.n,
          baseline[database].price_decision_actions.filter((a) =>
            originals.includes(a.invoice_line_id),
          ).length,
        );
      }
    } finally {
      await p.end();
    }
  }
  execFileSync(process.execPath, ["scripts/local-db.mjs", "migrate"], {
    windowsHide: true,
    stdio: "pipe",
  });
  console.log(
    "Filas históricas preservadas en ambas bases; sustento reconstruido sin aceptaciones.",
  );
});
