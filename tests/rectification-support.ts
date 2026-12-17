import { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.ts";
import { poolFor, identity } from "../apps/api/src/db.ts";
import { config, url } from "../scripts/local-db.mjs";
const cfg = config();
export const pool = poolFor(url(cfg, "compras_test", "compras_runtime")),
  owner = poolFor(url(cfg, "compras_test", "compras_owner"));
export const origin = "http://127.0.0.1:3194";
export type Body = any;
export type Actor = { cookie: string; csrf: string; id: string };
let server: Server,
  base = "",
  failBeforeCommit = false;
export let purchasing: Actor, receiving: Actor, administration: Actor;
let commitHook: (() => Promise<void>) | null = null;
export const setCommitHook = (hook: (() => Promise<void>) | null) => {
  commitHook = hook;
};
export const setFailure = (value: boolean) => {
  failBeforeCommit = value;
};
export async function call(
  actor: Actor | null,
  path: string,
  body?: unknown,
  opts: {
    key?: string;
    csrf?: boolean;
    origin?: string;
    request?: boolean;
    method?: string;
  } = {},
) {
  const res = await fetch(base + "/api" + path, {
    method: opts.method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      "Content-Type": "application/json",
      Origin: opts.origin ?? origin,
      ...(opts.request === false ? {} : { "X-Compras-Request": "1" }),
      ...(actor
        ? {
            Cookie: actor.cookie,
            ...(opts.csrf === false ? {} : { "X-CSRF-Token": actor.csrf }),
          }
        : {}),
      "Idempotency-Key": opts.key ?? randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: res.status,
    body: (await res.json()) as Body,
    replayed: res.headers.get("Idempotency-Replayed") === "true",
  };
}
export async function login(role: string) {
  const u = cfg.users.find((u) => u.role === role)!;
  const res = await fetch(base + "/api/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      "X-Compras-Request": "1",
    },
    body: JSON.stringify({ username: u.username, password: u.password }),
  });
  assert.equal(res.status, 200);
  const b = (await res.json()) as Body;
  return {
    cookie: res.headers.get("set-cookie")!.split(";")[0],
    csrf: b.csrf,
    id: b.id,
  };
}
export async function create(
  a: Actor,
  path: string,
  body: unknown,
  key = randomUUID(),
) {
  const r = await call(a, path, body, { key });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { id: r.body.id as string, path, body, key, result: r.body };
}
export async function detail(id: string, a = administration) {
  const r = await call(a, "/orders/" + id);
  assert.equal(r.status, 200);
  return r.body;
}
export function doc(
  o: Body,
  q = "2",
  price?: string,
  line = 0,
  reference = "Documento ficticio de rectificación " + randomUUID(),
) {
  return {
    supplierId: o.supplier_id,
    reference,
    documentDate: "2026-12-15",
    lines: [
      {
        orderLineId: o.lines[line].id,
        quantity: q,
        ...(price === undefined ? {} : { price }),
      },
    ],
  };
}
export async function fixture(twoLines = false) {
  const supplierId = (
      await create(purchasing, "/suppliers", {
        name: "Suministros de rectificación " + randomUUID(),
      })
    ).id,
    products = [];
  for (let i = 0; i < (twoLines ? 2 : 1); i++)
    products.push(
      (
        await create(purchasing, "/products", {
          supplierId,
          code: "VALVULA-" + randomUUID(),
          description: "Válvula de demostración",
          unit: "unidad",
        })
      ).id,
    );
  const id = (
    await create(purchasing, "/orders", {
      supplierId,
      lines: products.map((productId) => ({
        productId,
        quantity: "10",
        price: "12.5000",
      })),
    })
  ).id;
  assert.equal(
    (await call(purchasing, "/orders/" + id + "/confirm", { version: 1 }))
      .status,
    200,
  );
  let o = await detail(id);
  const receipt = await create(
    receiving,
    "/orders/" + id + "/receipts",
    doc(o, "6"),
  );
  const invoice = await create(
    administration,
    "/orders/" + id + "/invoices",
    doc(o, "2", "13.0000"),
  );
  return { o: await detail(id), receipt, invoice };
}
export function pre(o: Body, id: string) {
  return {
    expectedDocumentVersion: o.documents.find((d: Body) => d.id === id)
      .rectification_version,
    expectedOrderRevision: o.orderRevision,
  };
}
export function route(o: Body, id: string, action = "annul", kind?: string) {
  const k = kind ?? o.documents.find((d: Body) => d.id === id)?.kind;
  return (
    "/orders/" +
    o.id +
    "/" +
    (k === "receipt" ? "receipts" : "invoices") +
    "/" +
    id +
    "/" +
    action
  );
}
export function annulBody(
  o: Body,
  id: string,
  reason = "Corrección íntegra del documento registrado",
) {
  return { ...pre(o, id), reason };
}
export function substituteBody(o: Body, id: string, q = "3", price?: string) {
  return { ...doc(o, q, price), ...pre(o, id) };
}
export async function annul(o: Body, id: string, reason?: string) {
  const r = await call(
    o.documents.find((d: Body) => d.id === id).kind === "receipt"
      ? receiving
      : administration,
    route(o, id),
    annulBody(o, id, reason),
  );
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return detail(o.id);
}
export async function accept(o: Body, line = 0) {
  const d = o.priceDecisions.find(
    (d: Body) =>
      d.current.orderLineId === o.lines[line].id && d.state === "pending",
  );
  const r = await call(
    administration,
    `/orders/${o.id}/price-decisions/${d.invoiceLineId}/accept`,
    {
      reason: "Diferencia acreditada por suministro excepcional",
      expectedDecisionVersion: d.decisionVersion,
      expectedSupportRevision: d.supportRevision,
    },
  );
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return detail(o.id);
}
export async function counts(id: string) {
  return (
    await owner.query(
      `SELECT (SELECT count(*)::int FROM documents WHERE order_id=$1) documents,(SELECT count(*)::int FROM document_lines WHERE order_id=$1) lines,(SELECT count(*)::int FROM document_annulments WHERE order_id=$1) annulments,(SELECT count(*)::int FROM document_substitutions WHERE order_id=$1) substitutions,(SELECT count(*)::int FROM support_changes WHERE order_id=$1) support,(SELECT count(*)::int FROM price_decision_actions WHERE order_id=$1) decisions,(SELECT count(*)::int FROM events WHERE entity_id=$1 OR entity_id IN(SELECT id FROM documents WHERE order_id=$1) OR entity_id IN(SELECT id FROM price_decision_actions WHERE order_id=$1)) events,(SELECT count(*)::int FROM receipts WHERE operation LIKE '%'||$1||'%') receipts`,
      [id],
    )
  ).rows[0];
}
export async function originals(id: string) {
  return (
    await owner.query(
      "SELECT jsonb_build_object('orders',(SELECT jsonb_agg(to_jsonb(o)) FROM orders o WHERE id=$1),'lines',(SELECT jsonb_agg(to_jsonb(l) ORDER BY id) FROM order_lines l WHERE order_id=$1),'documents',(SELECT jsonb_agg(to_jsonb(d) ORDER BY id) FROM documents d WHERE order_id=$1),'documentLines',(SELECT jsonb_agg(to_jsonb(dl) ORDER BY id) FROM document_lines dl WHERE order_id=$1)) value",
      [id],
    )
  ).rows[0].value;
}
before(async () => {
  console.log(
    "Identidad de pruebas:",
    JSON.stringify(await identity(pool, "test")),
  );
  await identity(owner, "test", true);
  assert.equal(
    (
      await owner.query(
        "SELECT count(*)::int n FROM migrations WHERE name='005_document_rectifications.sql'",
      )
    ).rows[0].n,
    1,
  );
  server = createApp(pool, {
    origin,
    loginLimit: 200,
    beforeCommit: async (c) => {
      if (commitHook) await commitHook();
      if (failBeforeCommit) await c.query("SELECT 1/0");
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((ok) => server.once("listening", ok));
  base = "http://127.0.0.1:" + (server.address() as { port: number }).port;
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
