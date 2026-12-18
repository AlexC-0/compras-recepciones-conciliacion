import { randomUUID, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { passwordHash } from "../apps/api/src/domain.ts";
import { configuration, connect, digest } from "./recovery-tools.mjs";
const origin = "http://127.0.0.1:3193";
export async function login(installation, role) {
  const account = configuration(installation).users.find(
    (u) => u.role === role,
  );
  const r = await fetch(origin + "/api/login", {
    method: "POST",
    headers: {
      Origin: origin,
      "X-Compras-Request": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      username: account.username,
      password: account.password,
    }),
  });
  assert.equal(r.status, 200, "Acceso de " + role);
  const user = await r.json();
  return {
    role,
    id: user.id,
    csrf: user.csrf,
    cookie: r.headers.get("set-cookie").split(";")[0],
  };
}
export async function request(actor, path, body, options = {}) {
  const r = await fetch(origin + "/api" + path, {
    method: options.method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      Origin: origin,
      "X-Compras-Request": "1",
      "Content-Type": "application/json",
      ...(actor ? { Cookie: actor.cookie, "X-CSRF-Token": actor.csrf } : {}),
      "Idempotency-Key": options.key ?? randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: r.status,
    body: await r.json(),
    replayed: r.headers.get("Idempotency-Replayed") === "true",
  };
}
export async function actors(installation) {
  return Object.fromEntries(
    await Promise.all(
      ["compras", "recepcion", "administracion"].map(async (role) => [
        role,
        await login(installation, role),
      ]),
    ),
  );
}
async function create(a, path, body, key = randomUUID()) {
  const r = await request(a, path, body, { key });
  assert.equal(r.status, 201, "Alta " + path);
  return { id: r.body.id, path, body, key, result: r.body, role: a.role };
}
async function read(a, id) {
  const r = await request(a, "/orders/" + id);
  assert.equal(r.status, 200, "Consulta de caso");
  return r.body;
}
const document = (o, q, price) => ({
  supplierId: o.supplier_id,
  reference: "Documento de recuperación " + randomUUID(),
  documentDate: "2026-12-18",
  lines: [
    { orderLineId: o.lines[0].id, quantity: q, ...(price ? { price } : {}) },
  ],
});
async function decide(a, o) {
  const d = o.priceDecisions.find(
    (d) => d.state === "pending" || d.state === "review_required",
  );
  const r = await request(
    a,
    `/orders/${o.id}/price-decisions/${d.invoiceLineId}/accept`,
    {
      reason: "Condición de precio conservada para recuperación",
      expectedDecisionVersion: d.decisionVersion,
      expectedSupportRevision: d.supportRevision,
    },
  );
  assert.equal(r.status, 201);
}
async function annul(a, o, documentId) {
  const d = o.documents.find((d) => d.id === documentId),
    base = `/orders/${o.id}/${d.kind === "receipt" ? "receipts" : "invoices"}/${documentId}`;
  const r = await request(a, base + "/annul", {
    reason: "Rectificación trazable de demostración de recuperación",
    expectedDocumentVersion: d.rectification_version,
    expectedOrderRevision: o.orderRevision,
  });
  assert.equal(r.status, 201);
  return base;
}
export async function prepareCases(installation) {
  const a = await actors(installation),
    supplier = (
      await create(a.compras, "/suppliers", {
        name: "Suministros de recuperación " + randomUUID(),
      })
    ).id;
  const product = (
    await create(a.compras, "/products", {
      supplierId: supplier,
      code: "CIERRE-" + randomUUID(),
      description: "Cierre para conservación y recuperación",
      unit: "unidad",
    })
  ).id;
  const extra = (
    await create(a.compras, "/products", {
      supplierId: supplier,
      code: "SOPORTE-" + randomUUID(),
      description: "Soporte disponible para operaciones nuevas",
      unit: "unidad",
    })
  ).id;
  async function order(confirmed = true) {
    const f = await create(a.compras, "/orders", {
      supplierId: supplier,
      lines: [{ productId: product, quantity: "10", price: "12.5000" }],
    });
    if (confirmed)
      assert.equal(
        (await request(a.compras, `/orders/${f.id}/confirm`, { version: 1 }))
          .status,
        200,
      );
    return read(a.compras, f.id);
  }
  const ids = {},
    draft = await order(false);
  ids.draft = draft.id;
  let partial = await order();
  ids.partial = partial.id;
  await create(
    a.recepcion,
    `/orders/${partial.id}/receipts`,
    document(partial, "4"),
  );
  const known = await create(
    a.administracion,
    `/orders/${partial.id}/invoices`,
    document(partial, "6", "13"),
  );
  let accepted = await order();
  ids.accepted = accepted.id;
  await create(
    a.recepcion,
    `/orders/${accepted.id}/receipts`,
    document(accepted, "10"),
  );
  await create(
    a.administracion,
    `/orders/${accepted.id}/invoices`,
    document(accepted, "10", "13"),
  );
  accepted = await read(a.compras, accepted.id);
  await decide(a.administracion, accepted);
  let stale = await order();
  ids.stale = stale.id;
  await create(
    a.administracion,
    `/orders/${stale.id}/invoices`,
    document(stale, "4", "13"),
  );
  stale = await read(a.compras, stale.id);
  await decide(a.administracion, stale);
  await create(
    a.recepcion,
    `/orders/${stale.id}/receipts`,
    document(stale, "1"),
  );
  let chain = await order();
  ids.chain = chain.id;
  let previous = (
    await create(
      a.recepcion,
      `/orders/${chain.id}/receipts`,
      document(chain, "3"),
    )
  ).id;
  for (const q of ["3", "2"]) {
    chain = await read(a.compras, chain.id);
    const path = await annul(a.recepcion, chain, previous);
    chain = await read(a.compras, chain.id);
    const d = chain.documents.find((d) => d.id === previous);
    previous = (
      await create(a.recepcion, path + "/substitute", {
        ...document(chain, q),
        expectedDocumentVersion: d.rectification_version,
        expectedOrderRevision: chain.orderRevision,
      })
    ).id;
  }
  for (const [name, confirmed] of [
    ["cancelledDraft", false],
    ["cancelledConfirmed", true],
  ]) {
    const o = await order(confirmed);
    ids[name] = o.id;
    assert.equal(
      (
        await request(a.compras, `/orders/${o.id}/cancel`, {
          expectedRevision: o.lifecycle.revision,
          reason: "Necesidad cancelada y conservada para recuperación",
          confirm: true,
        })
      ).status,
      201,
    );
  }
  let closed = await order();
  ids.closed = closed.id;
  await create(
    a.recepcion,
    `/orders/${closed.id}/receipts`,
    document(closed, "10"),
  );
  await create(
    a.administracion,
    `/orders/${closed.id}/invoices`,
    document(closed, "10", "12.5"),
  );
  closed = await read(a.compras, closed.id);
  assert.equal(
    (
      await request(a.compras, `/orders/${closed.id}/close`, {
        expectedRevision: closed.lifecycle.revision,
        confirm: true,
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await request(
        a.compras,
        "/products/" + product,
        { version: 1, active: false },
        { method: "PUT" },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await request(
        a.compras,
        "/suppliers/" + supplier,
        {
          version: 1,
          name: "Suministros conservados de recuperación " + randomUUID(),
        },
        { method: "PUT" },
      )
    ).status,
    200,
  );
  const inactive = {
    id: randomUUID(),
    username: "cuenta.inactiva." + randomUUID(),
    password: randomBytes(32).toString("hex"),
  };
  const c = await connect(installation, "compras_dev", "compras_owner");
  try {
    await c.query(
      "INSERT INTO users(id,username,display_name,role,password_hash,active) VALUES($1,$2,$3,$4,$5,false)",
      [
        inactive.id,
        inactive.username,
        "Cuenta ficticia inactiva de recuperación",
        "compras",
        passwordHash(inactive.password),
      ],
    );
  } finally {
    await c.end();
  }
  const cases = {
    ids,
    supplier,
    product,
    extra,
    known,
    inactive,
    oldCookie: a.compras.cookie,
    originalUsers: Object.fromEntries(
      Object.entries(a).map(([role, actor]) => [role, actor.id]),
    ),
  };
  cases.photo = await photograph(a, cases);
  return cases;
}
export async function photograph(a, cases) {
  const orders = {};
  for (const [name, id] of Object.entries(cases.ids))
    orders[name] = await read(a.compras, id);
  const products = (await request(a.compras, "/products")).body.filter(
    (p) => p.supplier_id === cases.supplier,
  );
  const supplier = (await request(a.compras, "/suppliers")).body.find(
    (s) => s.id === cases.supplier,
  );
  return {
    orders,
    products,
    supplier,
    history: {
      supplier: (
        await request(a.compras, `/suppliers/${cases.supplier}/history`)
      ).body,
      product: (await request(a.compras, `/products/${cases.product}/history`))
        .body,
    },
  };
}
export async function verifyCases(
  installation,
  cases,
  { restored = false } = {},
) {
  const oldSession=await fetch(origin+'/api/session',{headers:{Cookie:cases.oldCookie}});
  assert.equal(oldSession.status,restored?401:200,restored?'Sesión antigua no reactivada':'Sesión del origen conservada en reinicios normales');
  const a = await actors(installation);
  assert.deepEqual(
    Object.fromEntries(Object.entries(a).map(([r, v]) => [r, v.id])),
    cases.originalUsers,
    "Identidades de cuentas",
  );
  const photo = await photograph(a, cases);
  assert.deepEqual(photo, cases.photo, "Fotografía funcional exacta");
  assert.equal(photo.orders.draft.status, "draft");
  assert.equal(photo.orders.draft.catalogue.stale, true);
  assert.equal(photo.orders.closed.status, "closed");
  assert.equal(photo.orders.cancelledDraft.status, "cancelled");
  assert.equal(
    photo.products.find((p) => p.id === cases.product).active,
    false,
  );
  assert.equal(photo.orders.accepted.priceDecisions[0].state, "accepted");
  assert.notEqual(photo.orders.stale.priceDecisions[0].state, "accepted");
  assert.equal(photo.orders.chain.documents.length, 3);
  assert.equal(
    photo.orders.chain.documents.filter((d) => d.is_active).length,
    1,
  );
  for (const role of ["recepcion", "administracion"]) {
    assert.equal(
      (await request(a[role], "/orders/" + cases.ids.draft)).status,
      404,
    );
    assert.equal(
      (await request(a[role], "/orders/" + cases.ids.cancelledDraft)).status,
      404,
    );
    assert.equal(
      (await request(a[role], "/orders/" + cases.ids.closed)).status,
      200,
    );
    assert.equal((await request(a[role], "/products")).status, 403);
    assert.equal(
      (
        await request(
          a[role],
          "/suppliers/" + cases.supplier,
          { version: 2, active: false },
          { method: "PUT" },
        )
      ).status,
      403,
    );
  }
  assert.equal((await request(null, "/orders")).status, 401);
  for (const id of [cases.ids.cancelledDraft, cases.ids.closed]) {
    const o =
      photo.orders[id === cases.ids.closed ? "closed" : "cancelledDraft"];
    assert.equal(
      (
        await request(a.compras, `/orders/${id}/confirm`, {
          version: o.version,
        })
      ).status,
      409,
    );
    assert.equal(
      (await request(a.recepcion, `/orders/${id}/receipts`, document(o, "1")))
        .status,
      id === cases.ids.cancelledDraft ? 404 : 409,
    );
  }
  const inactiveLogin = await fetch(origin + "/api/login", {
    method: "POST",
    headers: {
      Origin: origin,
      "X-Compras-Request": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      username: cases.inactive.username,
      password: cases.inactive.password,
    }),
  });
  assert.equal(inactiveLogin.status, 401, "Cuenta inactiva conservada");
  const replay = await request(
    a[cases.known.role],
    cases.known.path,
    cases.known.body,
    { key: cases.known.key },
  );
  assert.equal(replay.status, 201);
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.body, cases.known.result);
  return {
    cases: Object.keys(cases.ids).length,
    photoSha256: digest(photo),
    accountsAndRolesPreserved: true,
    inactiveAccountRejected: true,
    terminalMutationsRejected: true,
    knownReplayUnchanged: true,
    oldSessionsRejected: restored,
  };
}
export async function newOperation(installation, cases) {
  const a = await login(installation, "compras");
  const supplier = (
      await create(a, "/suppliers", {
        name: "Operación nueva tras recuperación " + randomUUID(),
      })
    ).id,
    product = (
      await create(a, "/products", {
        supplierId: supplier,
        code: "BISAGRA-" + randomUUID(),
        description: "Bisagra nueva tras recuperación",
        unit: "unidad",
      })
    ).id;
  const created = await create(a, "/orders", {
    supplierId: supplier,
    lines: [{ productId: product, quantity: "2.125", price: "12.3456" }],
  });
  const o = await read(a, created.id);
  assert.equal(o.total, "26.23");
  if (cases)
    assert.ok(
      BigInt(o.number) >
        Object.values(cases.photo.orders).reduce(
          (max, x) => (BigInt(x.number) > max ? BigInt(x.number) : max),
          0n,
        ),
    );
  return {
    id: o.id,
    number: o.number,
    total: o.total,
    supplier,
    product,
    sequenceContinues: true,
  };
}
