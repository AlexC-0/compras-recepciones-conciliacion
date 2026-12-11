import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.ts";
import { poolFor, identity } from "../apps/api/src/db.ts";
import { config, url } from "../scripts/local-db.mjs";
import { verifyFingerprint } from "../scripts/migration-fingerprints.mjs";
const cfg = config(),
  pool = poolFor(url(cfg, "compras_test", "compras_runtime")),
  owner = poolFor(url(cfg, "compras_test", "compras_owner"));
const origin = "http://127.0.0.1:3193";
let base = "",
  server: Server;
type Actor = { cookie: string; csrf: string };
let purchasing: Actor, receiving: Actor, administration: Actor;
// Los contratos se verifican en tiempo de ejecución contra respuestas HTTP reales.
type Body = any;
async function call(
  actor: Actor | null,
  path: string,
  body?: unknown,
  options: {
    method?: string;
    key?: string;
    csrf?: boolean;
    origin?: string;
    base?: string;
  } = {},
) {
  const response = await fetch((options.base ?? base) + "/api" + path, {
    method: options.method ?? (body === undefined ? "GET" : "POST"),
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
    status: response.status,
    body: (await response.json()) as Body,
    headers: response.headers,
  };
}
async function login(role: string, alternate?: string) {
  const u = cfg.users.find((u: { role: string }) => u.role === role);
  assert.ok(u);
  const r = await call(
    null,
    "/login",
    { username: u.username, password: u.password },
    { base: alternate },
  );
  assert.equal(r.status, 200);
  assert.match(r.headers.get("set-cookie") ?? "", /HttpOnly/);
  assert.match(r.headers.get("set-cookie") ?? "", /SameSite=Strict/);
  return {
    cookie: r.headers.get("set-cookie")!.split(";")[0],
    csrf: r.body.csrf,
  };
}
async function created(actor: Actor, path: string, body: unknown) {
  const r = await call(actor, path, body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as string;
}
let supplier: string,
  product: string,
  otherSupplier: string,
  otherProduct: string;
async function draft(quantity = "10", price = "12.5000", products = [product]) {
  return created(purchasing, "/orders", {
    supplierId: supplier,
    lines: products.map((productId) => ({ productId, quantity, price })),
  });
}
async function detail(order: string, actor = purchasing) {
  const r = await call(actor, `/orders/${order}`);
  assert.equal(r.status, 200);
  return r.body;
}
async function confirm(order: string) {
  const d = await detail(order);
  const r = await call(purchasing, `/orders/${order}/confirm`, {
    version: d.version,
  });
  assert.equal(r.status, 200);
  return detail(order);
}
async function order(quantity = "10", price = "12.5000", products = [product]) {
  return confirm(await draft(quantity, price, products));
}
const doc = (
  o: Body,
  quantity: string,
  price?: string,
  reference = "Documento ficticio " + randomUUID(),
) => ({
  supplierId: o.supplier_id,
  reference,
  documentDate: "2026-12-11",
  lines: [
    {
      orderLineId: o.lines[0].id,
      quantity,
      ...(price === undefined ? {} : { price }),
    },
  ],
});
async function counts(orderId: string) {
  const {
    rows: [r],
  } = await owner.query(
    `SELECT (SELECT count(*)::int FROM documents WHERE order_id=$1) documents,(SELECT count(*)::int FROM document_lines WHERE order_id=$1) lines,(SELECT count(*)::int FROM events WHERE entity_id=$1 OR entity_id IN(SELECT id FROM documents WHERE order_id=$1)) events,(SELECT count(*)::int FROM receipts WHERE operation LIKE '%'||$1||'%') receipts`,
    [orderId],
  );
  return r;
}
before(async () => {
  console.log(
    "Base de pruebas verificada:",
    JSON.stringify(await identity(pool, "test")),
  );
  await identity(owner, "test", true);
  server = createApp(pool, { origin, loginLimit: 200 }).listen(0, "127.0.0.1");
  await new Promise<void>((ok) => server.once("listening", ok));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  purchasing = await login("compras");
  receiving = await login("recepcion");
  administration = await login("administracion");
  supplier = await created(purchasing, "/suppliers", {
    name: "Suministros de taller " + randomUUID(),
  });
  otherSupplier = await created(purchasing, "/suppliers", {
    name: "Material de oficina " + randomUUID(),
  });
  product = await created(purchasing, "/products", {
    supplierId: supplier,
    code: "TORNILLO",
    description: "Tornillo de acero",
    unit: "unidad",
  });
  otherProduct = await created(purchasing, "/products", {
    supplierId: otherSupplier,
    code: "PAPEL",
    description: "Papel blanco",
    unit: "paquete",
  });
});
after(async () => {
  if (server)
    await new Promise<void>((ok, no) =>
      server.close((e) => (e ? no(e) : ok())),
    );
  await pool.end();
  await owner.end();
});
test("Recorrido completo: pedido, recepción de 6, factura de 4, diferencia de precio y rechazo sin efectos", async () => {
  const o = await order();
  assert.equal(o.total, "125.00");
  await created(receiving, `/orders/${o.id}/receipts`, doc(o, "6"));
  await created(
    administration,
    `/orders/${o.id}/invoices`,
    doc(o, "4", "12.5000"),
  );
  let d = await detail(o.id),
    b = d.reconciliation[0];
  assert.equal(b.pendingReceipt, "4.000");
  assert.equal(b.receivedUninvoiced, "2.000");
  assert.equal(b.prices[0].subtotal, "50.00");
  assert.equal(b.prices[0].priceMismatch, false);
  await created(
    administration,
    `/orders/${o.id}/invoices`,
    doc(o, "2", "13.0000"),
  );
  d = await detail(o.id);
  const p = d.reconciliation[0].prices.find((p: Body) => p.priceMismatch);
  assert.equal(p.subtotal, "26.00");
  assert.equal(p.expected, "25.00");
  assert.equal(p.difference, "1.00");
  const before = await counts(o.id);
  assert.equal(
    (await call(receiving, `/orders/${o.id}/receipts`, doc(o, "5"))).status,
    409,
  );
  assert.deepEqual(await counts(o.id), before);
});
test("Borrador editable, versión obsoleta y edición concurrente protegida", async () => {
  const key = await draft();
  let o = await detail(key);
  const b = {
    supplierId: supplier,
    version: o.version,
    lines: [{ productId: product, quantity: "9", price: "12.5000" }],
  };
  const results = await Promise.all([
    call(purchasing, `/orders/${key}`, b, { method: "PUT" }),
    call(
      purchasing,
      `/orders/${key}`,
      {
        ...b,
        lines: [{ productId: product, quantity: "8", price: "12.5000" }],
      },
      { method: "PUT" },
    ),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  o = await detail(key);
  assert.equal(o.version, 2);
  assert.equal(
    (await call(purchasing, `/orders/${key}`, b, { method: "PUT" })).status,
    409,
  );
});
test("Pedido confirmado inmutable en API y en PostgreSQL", async () => {
  const o = await order();
  const b = {
    supplierId: supplier,
    version: o.version,
    lines: [{ productId: product, quantity: "2", price: "1" }],
  };
  assert.equal(
    (await call(purchasing, `/orders/${o.id}`, b, { method: "PUT" })).status,
    409,
  );
  await assert.rejects(
    owner.query("UPDATE orders SET total=0 WHERE id=$1", [o.id]),
    { code: "23514" },
  );
  await assert.rejects(
    owner.query("UPDATE order_lines SET quantity=1 WHERE order_id=$1", [o.id]),
    { code: "23514" },
  );
});
test("Facturación anterior a recepción y cantidades acumuladas excedidas", async () => {
  const o = await order();
  await created(
    administration,
    `/orders/${o.id}/invoices`,
    doc(o, "6", "12.5000"),
  );
  const d = await detail(o.id);
  assert.equal(d.reconciliation[0].invoicedUnreceived, "6.000");
  const before = await counts(o.id);
  assert.equal(
    (
      await call(
        administration,
        `/orders/${o.id}/invoices`,
        doc(o, "5", "12.5000"),
      )
    ).status,
    409,
  );
  assert.deepEqual(await counts(o.id), before);
});
test("Varias recepciones y facturas parciales completan cantidades sin discrepancia de precio", async () => {
  const o = await order();
  for (const q of ["4", "6"]) {
    await created(receiving, `/orders/${o.id}/receipts`, doc(o, q));
    await created(
      administration,
      `/orders/${o.id}/invoices`,
      doc(o, q, "12.5000"),
    );
  }
  const b = (await detail(o.id)).reconciliation[0];
  assert.equal(b.pendingReceipt, "0.000");
  assert.equal(b.pendingInvoice, "0.000");
  assert.equal(
    b.prices.some((p: Body) => p.priceMismatch),
    false,
  );
});
test("Referencia de proveedor distinto rechazada sin crear pedido", async () => {
  const r = await call(purchasing, "/orders", {
    supplierId: supplier,
    lines: [{ productId: otherProduct, quantity: "1", price: "1" }],
  });
  assert.equal(r.status, 400);
});
test("Código de referencia único normalizado por proveedor", async () => {
  const r = await call(purchasing, "/products", {
    supplierId: supplier,
    code: " tornillo ",
    description: "Duplicada",
    unit: "unidad",
  });
  assert.equal(r.status, 409);
});
test("Líneas ajenas y proveedor ajeno rechazados en ambos documentos", async () => {
  const a = await order(),
    b = await order();
  for (const [actor, suffix, p] of [
    [receiving, "receipts", undefined],
    [administration, "invoices", "1"],
  ] as const) {
    const request = doc(a, "1", p);
    request.lines[0].orderLineId = b.lines[0].id;
    assert.equal(
      (await call(actor, `/orders/${a.id}/${suffix}`, request)).status,
      400,
    );
    const bad = { ...doc(a, "1", p), supplierId: otherSupplier };
    assert.equal(
      (await call(actor, `/orders/${a.id}/${suffix}`, bad)).status,
      400,
    );
  }
});
test("No repetir líneas en pedido, recepción o factura", async () => {
  const r = await call(purchasing, "/orders", {
    supplierId: supplier,
    lines: [
      { productId: product, quantity: "1", price: "1" },
      { productId: product, quantity: "1", price: "1" },
    ],
  });
  assert.equal(r.status, 400);
  const o = await order();
  for (const [actor, suffix, p] of [
    [receiving, "receipts", undefined],
    [administration, "invoices", "1"],
  ] as const) {
    const b = doc(o, "1", p);
    b.lines.push({ ...b.lines[0] });
    assert.equal(
      (await call(actor, `/orders/${o.id}/${suffix}`, b)).status,
      400,
    );
  }
});
test("Referencias documentales únicas entre pedidos, normalizadas y separadas por tipo", async () => {
  const a = await order(),
    b = await order();
  const ref = "Albarán ficticio " + randomUUID();
  await created(
    receiving,
    `/orders/${a.id}/receipts`,
    doc(a, "1", undefined, " " + ref + " "),
  );
  assert.equal(
    (
      await call(
        receiving,
        `/orders/${b.id}/receipts`,
        doc(b, "1", undefined, ref.toUpperCase()),
      )
    ).status,
    409,
  );
  await created(
    administration,
    `/orders/${a.id}/invoices`,
    doc(a, "1", "1", ref),
  );
  assert.equal(
    (
      await call(
        administration,
        `/orders/${b.id}/invoices`,
        doc(b, "1", "1", ref.toLowerCase()),
      )
    ).status,
    409,
  );
  assert.equal(
    (await detail(a.id)).documents.find((d: Body) => d.kind === "receipt")
      .reference,
    " " + ref + " ",
  );
});
test("Idempotencia secuencial y simultánea en recepción y factura; contenido diferente en conflicto", async () => {
  const o = await order();
  for (const [actor, suffix, p] of [
    [receiving, "receipts", undefined],
    [administration, "invoices", "1"],
  ] as const) {
    const b = doc(o, "2", p),
      key = randomUUID(),
      path = `/orders/${o.id}/${suffix}`;
    const r = await Promise.all([
      call(actor, path, b, { key }),
      call(actor, path, b, { key }),
    ]);
    assert.deepEqual(
      r.map((r) => r.status),
      [201, 201],
    );
    assert.equal(r[0].body.id, r[1].body.id);
    const replay = await call(actor, path, b, { key });
    assert.equal(replay.body.id, r[0].body.id);
    assert.equal(
      (
        await call(
          actor,
          path,
          { ...b, reference: "Otra referencia ficticia" },
          { key },
        )
      ).status,
      409,
    );
    assert.equal((await call(actor, path, b)).status, 409);
  }
  assert.equal((await counts(o.id)).documents, 2);
});
test("Idempotencia de proveedor, referencia, borrador, edición y confirmación", async () => {
  for (const [path, b] of [
    ["/suppliers", { name: "Proveedor repetible " + randomUUID() }],
    [
      "/products",
      {
        supplierId: supplier,
        code: randomUUID(),
        description: "Arandela plana",
        unit: "unidad",
      },
    ],
    [
      "/orders",
      {
        supplierId: supplier,
        lines: [{ productId: product, quantity: "1", price: "1" }],
      },
    ],
  ] as const) {
    const key = randomUUID();
    const r = await Promise.all([
      call(purchasing, path, b, { key }),
      call(purchasing, path, b, { key }),
    ]);
    assert.equal(r[0].status, 201);
    assert.equal(r[0].body.id, r[1].body.id);
  }
  const key = await draft();
  const d = await detail(key),
    b = {
      supplierId: supplier,
      version: d.version,
      lines: [{ productId: product, quantity: "8", price: "1" }],
    },
    editKey = randomUUID();
  assert.equal(
    (
      await call(purchasing, `/orders/${key}`, b, {
        key: editKey,
        method: "PUT",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call(purchasing, `/orders/${key}`, b, {
        key: editKey,
        method: "PUT",
      })
    ).status,
    200,
  );
  const c = { version: 2 },
    confirmation = randomUUID();
  assert.equal(
    (await call(purchasing, `/orders/${key}/confirm`, c, { key: confirmation }))
      .status,
    200,
  );
  assert.equal(
    (await call(purchasing, `/orders/${key}/confirm`, c, { key: confirmation }))
      .status,
    200,
  );
});
test("Dos recepciones concurrentes de 7 y 6 contra 10: solo una confirmada", async () => {
  const o = await order();
  const rs = await Promise.all(
    ["7", "6"].map((q) =>
      call(receiving, `/orders/${o.id}/receipts`, doc(o, q)),
    ),
  );
  assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409]);
  const d = await detail(o.id);
  assert.equal(d.documents.length, 1);
  assert.ok(["6.000", "7.000"].includes(d.reconciliation[0].received));
  assert.deepEqual(await counts(o.id), {
    documents: 1,
    lines: 1,
    events: 3,
    receipts: 2,
  });
});
test("Dos facturas concurrentes de 6 contra 10: solo una confirmada", async () => {
  const o = await order();
  const rs = await Promise.all(
    [1, 2].map(() =>
      call(administration, `/orders/${o.id}/invoices`, doc(o, "6", "12.5000")),
    ),
  );
  assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await detail(o.id)).reconciliation[0].invoiced, "6.000");
  assert.deepEqual(await counts(o.id), {
    documents: 1,
    lines: 1,
    events: 3,
    receipts: 2,
  });
});
test("Documento multilínea inválido: rollback de documento, líneas, evento y recibo", async () => {
  const p = await created(purchasing, "/products", {
    supplierId: supplier,
    code: randomUUID(),
    description: "Tuerca de acero",
    unit: "unidad",
  });
  const o = await order("10", "1", [product, p]);
  for (const [actor, suffix, price] of [
    [receiving, "receipts", undefined],
    [administration, "invoices", "1"],
  ] as const) {
    const b = {
      supplierId: supplier,
      reference: "Documento multilínea ficticio " + randomUUID(),
      documentDate: "2026-12-11",
      lines: [
        {
          orderLineId: o.lines[0].id,
          quantity: "1",
          ...(price ? { price } : {}),
        },
        {
          orderLineId: o.lines[1].id,
          quantity: "11",
          ...(price ? { price } : {}),
        },
      ],
    };
    const before = await counts(o.id);
    assert.equal(
      (await call(actor, `/orders/${o.id}/${suffix}`, b)).status,
      409,
    );
    assert.deepEqual(await counts(o.id), before);
  }
});
test("Fallo interno después de escribir y antes del commit: ningún efecto parcial", async () => {
  const o = await order();
  const broken = createApp(pool, {
    origin,
    beforeCommit: async (c) => {
      await c.query("SELECT 1/0");
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((ok) => broken.once("listening", ok));
  const alternate = `http://127.0.0.1:${(broken.address() as { port: number }).port}`;
  try {
    for (const [actor, suffix, p] of [
      [receiving, "receipts", undefined],
      [administration, "invoices", "1"],
    ] as const) {
      const before = await counts(o.id);
      assert.equal(
        (
          await call(actor, `/orders/${o.id}/${suffix}`, doc(o, "1", p), {
            base: alternate,
          })
        ).status,
        500,
      );
      assert.deepEqual(await counts(o.id), before);
    }
  } finally {
    await new Promise<void>((ok) => broken.close(() => ok()));
  }
});
test("Cada perfil recibe 403 en todas sus escrituras prohibidas y en replay ajeno", async () => {
  const o = await order();
  const writes: [string, unknown, string, string][] = [
    ["/suppliers", { name: "Proveedor no autorizado" }, "POST", "compras"],
    [
      "/products",
      {
        supplierId: supplier,
        code: "OTRO",
        description: "Otra referencia",
        unit: "unidad",
      },
      "POST",
      "compras",
    ],
    [
      "/orders",
      {
        supplierId: supplier,
        lines: [{ productId: product, quantity: "1", price: "1" }],
      },
      "POST",
      "compras",
    ],
    [
      `/orders/${o.id}`,
      {
        supplierId: supplier,
        version: o.version,
        lines: [{ productId: product, quantity: "1", price: "1" }],
      },
      "PUT",
      "compras",
    ],
    [`/orders/${o.id}/confirm`, { version: o.version }, "POST", "compras"],
    [`/orders/${o.id}/receipts`, doc(o, "1"), "POST", "recepcion"],
    [`/orders/${o.id}/invoices`, doc(o, "1", "1"), "POST", "administracion"],
  ];
  for (const [role, a] of [
    ["compras", purchasing],
    ["recepcion", receiving],
    ["administracion", administration],
  ] as const)
    for (const [path, b, method, allowed] of writes)
      if (role !== allowed)
        assert.equal(
          (await call(a, path, b, { method })).status,
          403,
          `${role} ${path}`,
        );
  const key = randomUUID(),
    b = doc(o, "1");
  assert.equal(
    (await call(receiving, `/orders/${o.id}/receipts`, b, { key })).status,
    201,
  );
  assert.equal(
    (await call(administration, `/orders/${o.id}/receipts`, b, { key })).status,
    403,
  );
});
test("Borradores ocultos a Recepción y Administración; escritura solo tras confirmar", async () => {
  const o = await detail(await draft());
  for (const actor of [receiving, administration])
    assert.equal((await call(actor, `/orders/${o.id}`)).status, 404);
  assert.equal(
    (await call(receiving, `/orders/${o.id}/receipts`, doc(o, "1"))).status,
    409,
  );
  assert.equal(
    (await call(administration, `/orders/${o.id}/invoices`, doc(o, "1", "1")))
      .status,
    409,
  );
});
test("Autenticación, caducidad y autorización antes de replay; CSRF y origen", async () => {
  assert.equal((await call(null, "/orders")).status, 401);
  assert.equal(
    (await call(null, "/suppliers", { name: "Sin sesión" })).status,
    401,
  );
  assert.equal(
    (
      await call(
        purchasing,
        "/suppliers",
        { name: "Sin CSRF" },
        { csrf: false },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        purchasing,
        "/suppliers",
        { name: "Origen ajeno" },
        { origin: "https://example.invalid" },
      )
    ).status,
    403,
  );
  const a = await login("recepcion"),
    o = await order(),
    key = randomUUID(),
    b = doc(o, "1");
  assert.equal(
    (await call(a, `/orders/${o.id}/receipts`, b, { key })).status,
    201,
  );
  await owner.query(
    "UPDATE sessions SET expires_at=now()-interval '1 second' WHERE csrf=$1",
    [a.csrf],
  );
  assert.equal(
    (await call(a, `/orders/${o.id}/receipts`, b, { key })).status,
    401,
  );
  assert.equal((await call(a, "/orders")).status, 401);
});
test("Sesión invalidada mientras espera el bloqueo impide escritura", async () => {
  const a = await login("recepcion"),
    o = await order();
  const blocker = await owner.connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM orders WHERE id=$1 FOR UPDATE", [o.id]);
    const pending = call(a, `/orders/${o.id}/receipts`, doc(o, "1"));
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
    await owner.query("DELETE FROM sessions WHERE csrf=$1", [a.csrf]);
    await blocker.query("COMMIT");
    assert.equal((await pending).status, 401);
    assert.equal((await counts(o.id)).documents, 0);
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
});
test("Decimales: redondeo por línea, total 3.03 y precio distinto con efecto redondeado cero", async () => {
  const p1 = await created(purchasing, "/products", {
      supplierId: supplier,
      code: randomUUID(),
      description: "Junta pequeña",
      unit: "unidad",
    }),
    p2 = await created(purchasing, "/products", {
      supplierId: supplier,
      code: randomUUID(),
      description: "Junta grande",
      unit: "unidad",
    });
  const o = await order("1", "1.0050", [product, p1, p2]);
  assert.equal(o.total, "3.03");
  assert.ok(o.lines.every((l: Body) => l.subtotal === "1.01"));
  const s = await order("1", "1.0000");
  await created(
    administration,
    `/orders/${s.id}/invoices`,
    doc(s, "1", "1.0001"),
  );
  const p = (await detail(s.id)).reconciliation[0].prices[0];
  assert.equal(p.priceMismatch, true);
  assert.equal(p.difference, "0.00");
});
test("Límites de cantidad y precio, formatos no admitidos y máxima precisión", async () => {
  for (const bad of [
    "0",
    "-1",
    "1.0001",
    "1000000000",
    "1e2",
    "NaN",
    "Infinity",
    "01",
    " 1",
    "1,5",
    1,
    null,
  ]) {
    const r = await call(purchasing, "/orders", {
      supplierId: supplier,
      lines: [{ productId: product, quantity: bad, price: "1" }],
    });
    assert.equal(r.status, 400, String(bad));
  }
  for (const bad of [
    "-1",
    "1.00001",
    "10000000000",
    "1e1",
    "NaN",
    "Infinity",
    "01",
    1,
    null,
  ])
    assert.equal(
      (
        await call(purchasing, "/orders", {
          supplierId: supplier,
          lines: [{ productId: product, quantity: "1", price: bad }],
        })
      ).status,
      400,
      String(bad),
    );
  const key = await draft("999999999.999", "9999999999.9999");
  assert.equal((await detail(key)).lines[0].quantity, "999999999.999");
  const zero = await draft("1", "0");
  assert.equal((await detail(zero)).total, "0.00");
});
test("Fechas sin desplazamiento, máximo 200 líneas, entradas estrictas y límite de cuerpo", async () => {
  const o = await order();
  assert.equal(
    (
      await call(receiving, `/orders/${o.id}/receipts`, {
        ...doc(o, "1"),
        documentDate: "2026-02-30",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(purchasing, "/orders", {
        supplierId: supplier,
        lines: Array.from({ length: 201 }, () => ({
          productId: product,
          quantity: "1",
          price: "1",
        })),
      })
    ).status,
    400,
  );
  assert.equal(
    (await call(purchasing, "/suppliers", { name: "Prueba", role: "compras" }))
      .status,
    400,
  );
  assert.equal(
    (await call(purchasing, "/suppliers", { name: "x".repeat(200000) })).status,
    413,
  );
  await created(receiving, `/orders/${o.id}/receipts`, doc(o, "1"));
  assert.equal((await detail(o.id)).documents[0].document_date, "2026-12-11");
});
test("Documentos y auditoría inmutables; rol runtime sin TRUNCATE ni administración", async () => {
  const o = await order();
  const d = await created(receiving, `/orders/${o.id}/receipts`, doc(o, "1"));
  for (const table of ["documents", "document_lines", "events", "receipts"])
    await assert.rejects(
      owner.query(
        `UPDATE ${table} SET ${table === "events" ? "action=action" : table === "receipts" ? "operation=operation" : "id=id"} WHERE false`,
      ),
      { code: "23514" },
    );
  await assert.rejects(pool.query("TRUNCATE documents"), { code: "42501" });
  const {
    rows: [r],
  } = await owner.query(
    "SELECT rolcreatedb,rolcreaterole,rolsuper FROM pg_roles WHERE rolname='compras_runtime'",
  );
  assert.deepEqual(r, {
    rolcreatedb: false,
    rolcreaterole: false,
    rolsuper: false,
  });
  const response = await detail(o.id);
  assert.ok(response.documents.some((v: Body) => v.id === d));
  assert.doesNotMatch(
    JSON.stringify(response),
    /password_hash|token_hash|fingerprint|csrf/,
  );
});
test("Logout revoca sesión y el limitador de acceso devuelve 429", async () => {
  const a = await login("compras");
  assert.equal((await call(a, "/logout", {})).status, 200);
  assert.equal((await call(a, "/orders")).status, 401);
  const limited = createApp(pool, { origin, loginLimit: 2 }).listen(
    0,
    "127.0.0.1",
  );
  await new Promise<void>((ok) => limited.once("listening", ok));
  const alternate = `http://127.0.0.1:${(limited.address() as { port: number }).port}`;
  try {
    for (let i = 0; i < 2; i++)
      assert.equal(
        (
          await call(
            null,
            "/login",
            { username: "inexistente", password: "incorrecta" },
            { base: alternate },
          )
        ).status,
        401,
      );
    assert.equal(
      (
        await call(
          null,
          "/login",
          { username: "inexistente", password: "incorrecta" },
          { base: alternate },
        )
      ).status,
      429,
    );
  } finally {
    await new Promise<void>((ok) => limited.close(() => ok()));
  }
});

test("Cambio de proveedor y referencias en borrador, congelado al confirmar", async () => {
  const key = await draft();
  let current = await detail(key);
  const changed = {
    supplierId: otherSupplier,
    version: current.version,
    lines: [{ productId: otherProduct, quantity: "3", price: "2.5000" }],
  };
  assert.equal(
    (await call(purchasing, `/orders/${key}`, changed, { method: "PUT" }))
      .status,
    200,
  );
  current = await detail(key);
  assert.equal(current.supplier_id, otherSupplier);
  assert.equal(current.lines[0].product_id, otherProduct);
  assert.equal(current.total, "7.50");
  await confirm(key);
  assert.equal(
    (
      await call(
        purchasing,
        `/orders/${key}`,
        { ...changed, version: 3 },
        { method: "PUT" },
      )
    ).status,
    409,
  );
});

test("Migraciones conservadas y seed repetible sin sustituir ni reactivar cuentas", async () => {
  const { execFileSync } = await import("node:child_process");
  const { readFileSync, readdirSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const snapshot = async () => {
    const { rows } = await owner.query(
      "SELECT id,username,password_hash,active FROM users ORDER BY id",
    );
    return rows;
  };
  const before = await snapshot();
  for (const command of ["migrate", "seed", "migrate", "seed"])
    execFileSync(process.execPath, ["scripts/local-db.mjs", command], {
      cwd: process.cwd(),
      windowsHide: true,
      stdio: "pipe",
    });
  assert.deepEqual(await snapshot(), before);
  const { rows } = await owner.query(
    "SELECT name,sha256 FROM migrations ORDER BY name",
  );
  assert.equal(
    rows.length,
    readdirSync("db/migrations").filter((name) => name.endsWith(".sql")).length,
  );
  for (const row of rows) {
    const contents = readFileSync("db/migrations/" + row.name, "utf8").replace(
      /^\uFEFF/,
      "",
    );
    verifyFingerprint(row.name, contents, row.sha256);
  }
});
