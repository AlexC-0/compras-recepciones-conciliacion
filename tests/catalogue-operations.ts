import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  call,
  create,
  detail as rawDetail,
  purchasing,
  receiving,
  administration,
  owner,
  pool,
  login,
  setFailure,
  setCommitHook,
  originals,
  doc,
  annul,
  pre,
  route,
} from "./rectification-support.ts";
import type { Body, Actor } from "./rectification-support.ts";
import {
  draft,
  confirmed,
  complete,
  decide,
  close,
  cancel,
} from "./lifecycle-support.ts";
const detail = (id: string) => rawDetail(id, purchasing);
const put = (
  kind: string,
  id: string,
  body: Body,
  opts: Body = {},
  actor: Actor | null = purchasing,
) => call(actor, `/${kind}/${id}`, body, { method: "PUT", ...opts });
async function item(kind: string, id: string) {
  return (await call(purchasing, "/" + kind)).body.find(
    (i: Body) => i.id === id,
  );
}
async function effects(kind: string, id: string) {
  return (
    await owner.query(
      "SELECT (SELECT count(*)::int FROM catalogue_changes WHERE entity_kind=$1 AND entity_id=$2) history,(SELECT count(*)::int FROM events WHERE entity_id=$2) events,(SELECT count(*)::int FROM receipts WHERE operation=$1||'.maintain:'||$2::text) receipts",
      [kind, id],
    )
  ).rows[0];
}
async function listed(
  o: Body,
  situation: string,
  actor = purchasing,
  extra: Body = {},
) {
  return (
    await call(
      actor,
      "/orders?" +
        new URLSearchParams({ supplierId: o.supplier_id, situation, ...extra }),
    )
  ).body;
}
async function save(o: Body, catalogue?: Body) {
  return call(
    purchasing,
    "/orders/" + o.id,
    {
      supplierId: o.supplier_id,
      version: o.version,
      lines: o.lines.map((l: Body) => ({
        productId: l.product_id,
        quantity: l.quantity,
        price: l.price,
      })),
      ...(catalogue ? { catalogue } : {}),
    },
    { method: "PUT" },
  );
}
async function gate() {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>((r) => (enter = r)),
    held = new Promise<void>((r) => (release = r));
  let once = true;
  setCommitHook(async () => {
    if (once) {
      once = false;
      enter();
      await held;
    }
  });
  return {
    entered,
    release: () => {
      setCommitHook(null);
      release();
    },
  };
}
async function waitBlocked() {
  for (let i = 0; i < 100; i++) {
    if (
      (
        await owner.query(
          "SELECT count(*)::int n FROM pg_stat_activity WHERE usename='compras_runtime' AND cardinality(pg_blocking_pids(pid))>0",
        )
      ).rows[0].n
    )
      return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw Error("No se observó espera PostgreSQL");
}

test("Mantenimiento valida campos, identidad estable y autorización antes de replay", async () => {
  const { order: o } = await draft(),
    sid = o.supplier_id,
    pid = o.lines[0].product_id,
    key = randomUUID(),
    b = { version: 1, name: "Proveedor actualizado de prueba" };
  assert.equal((await put("suppliers", sid, b, { key })).status, 200);
  for (const a of [receiving, administration]) {
    assert.equal((await put("suppliers", sid, b, { key }, a)).status, 403);
    assert.equal((await call(a, "/suppliers")).status, 403);
    assert.equal((await call(a, `/suppliers/${sid}/history`)).status, 403);
    assert.equal(
      (await put("products", pid, { version: 1, active: false }, {}, a)).status,
      403,
    );
  }
  assert.equal((await put("suppliers", sid, b, { key }, null)).status, 401);
  for (const opts of [
    { csrf: false },
    { origin: "http://untrusted.invalid" },
    { request: false },
  ])
    assert.equal(
      (await put("suppliers", sid, b, { key, ...opts })).status,
      403,
    );
  for (const b of [
    { version: 1, name: " " },
    { version: 1, name: "x".repeat(161) },
    { version: 0, name: "Prueba" },
    { version: 1 },
    { version: 1, supplierId: randomUUID() },
    { version: 1, code: "CAMBIO" },
    { version: 1, unit: "caja" },
  ])
    assert.equal((await put("products", pid, b)).status, 400);
  assert.equal(
    (await put("suppliers", sid, { version: 2, name: "   " })).status,
    400,
  );
  assert.equal(
    (
      await put("products", pid, {
        version: 1,
        description: "Descripción corregida",
      })
    ).status,
    200,
  );
  const p = await item("products", pid);
  assert.equal(p.id, pid);
  assert.equal(p.supplier_id, sid);
  assert.equal(p.code, o.lines[0].code);
  assert.equal(p.unit, o.lines[0].unit);
});
test("Sesión expirada o revocada no recupera resultados de catálogo", async () => {
  const { order: o } = await draft(),
    key = randomUUID(),
    b = { version: 1, active: false },
    a = await login("compras");
  assert.equal(
    (await put("suppliers", o.supplier_id, b, { key }, a)).status,
    200,
  );
  await owner.query(
    "UPDATE sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE csrf=$1",
    [a.csrf],
  );
  assert.equal(
    (await put("suppliers", o.supplier_id, b, { key }, a)).status,
    401,
  );
  const z = await login("compras");
  await owner.query("DELETE FROM sessions WHERE csrf=$1", [z.csrf]);
  assert.equal(
    (await put("suppliers", o.supplier_id, { version: 2, active: true }, {}, z))
      .status,
    401,
  );
});
test("Versiones obsoletas y cambios simultáneos conservan un único ganador", async () => {
  for (const kind of ["suppliers", "products"]) {
    const { order: o } = await draft(),
      id = kind === "suppliers" ? o.supplier_id : o.lines[0].product_id,
      field = kind === "suppliers" ? "name" : "description";
    const r = await Promise.all([
      put(kind, id, { version: 1, [field]: "Primer valor" }),
      put(kind, id, { version: 1, [field]: "Segundo valor" }),
    ]);
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
    assert.equal((await item(kind, id)).version, 2);
    assert.equal(
      (await effects(kind === "suppliers" ? "supplier" : "product", id))
        .history,
      1,
    );
  }
});
test("Idempotencia simultánea y secuencial conserva resultado y auditoría con operación única", async () => {
  for (const kind of ["suppliers", "products"]) {
    const { order: o } = await draft(),
      id = kind === "suppliers" ? o.supplier_id : o.lines[0].product_id,
      k = kind === "suppliers" ? "supplier" : "product",
      key = randomUUID(),
      b = { version: 1, active: false };
    const r = await Promise.all([
      put(kind, id, b, { key }),
      put(kind, id, b, { key }),
    ]);
    assert.ok(r.every((x) => x.status === 200));
    assert.deepEqual(r[0].body, r[1].body);
    assert.equal((await put(kind, id, b, { key })).replayed, true);
    assert.equal(
      (await put(kind, id, { version: 1, active: true }, { key })).status,
      409,
    );
    assert.deepEqual(await effects(k, id), {
      history: 1,
      events: 2,
      receipts: 1,
    });
    const h = (await call(purchasing, `/${kind}/${id}/history`)).body;
    assert.equal(h[0].actor, "Compras de demostración");
    assert.equal(h[0].before_value.active, true);
    assert.equal(h[0].after_value.active, false);
    assert.equal(h[0].version, 2);
    assert.ok(new Date(h[0].occurred_at).getTime() > 0);
    const e = (
      await owner.query(
        "SELECT operation_id FROM events WHERE entity_id=$1 AND operation_id=$2",
        [id, h[0].operation_id],
      )
    ).rows;
    assert.equal(e.length, 1);
  }
});
test("Fallo previo al commit revierte catálogo, historial, evento y recibo y permite reintento", async () => {
  const { order: o } = await draft(),
    id = o.supplier_id,
    key = randomUUID(),
    b = { version: 1, name: "Nombre tras recuperación" },
    before = await effects("supplier", id),
    original = await item("suppliers", id);
  setFailure(true);
  try {
    assert.equal((await put("suppliers", id, b, { key })).status, 500);
  } finally {
    setFailure(false);
  }
  assert.deepEqual(await item("suppliers", id), original);
  assert.deepEqual(await effects("supplier", id), before);
  assert.equal((await put("suppliers", id, b, { key })).status, 200);
});
test("Disponibilidad efectiva, reserva de código y reactivación conservan identidad y marcas propias", async () => {
  const { order: o } = await draft(),
    pid = o.lines[0].product_id,
    sid = o.supplier_id;
  assert.equal(
    (await put("products", pid, { version: 1, active: false })).status,
    200,
  );
  assert.equal(
    (
      await call(purchasing, "/products", {
        supplierId: sid,
        code: o.lines[0].code,
        description: "Otra descripción",
        unit: "unidad",
      })
    ).status,
    409,
  );
  await put("suppliers", sid, { version: 1, active: false });
  await put("suppliers", sid, { version: 2, active: true });
  assert.equal((await item("products", pid)).active, false);
  await put("products", pid, { version: 2, active: true });
  assert.equal((await item("products", pid)).id, pid);
  assert.equal((await item("products", pid)).available, true);
  await put("suppliers", sid, { version: 3, active: false });
  assert.equal((await item("products", pid)).active, true);
  assert.equal((await item("products", pid)).available, false);
  const filtered = (
    await call(
      purchasing,
      "/products?paged=1&activity=available&supplierId=" + sid,
    )
  ).body;
  assert.equal(filtered.total, 0);
});
test("API rechaza altas y confirmaciones con referencia o proveedor inactivo; borrador sigue cancelable", async () => {
  for (const kind of ["suppliers", "products"]) {
    const { order: o, creation } = await draft(),
      id = kind === "suppliers" ? o.supplier_id : o.lines[0].product_id;
    await put(kind, id, { version: 1, active: false });
    assert.equal(
      (await call(purchasing, "/orders", creation.body)).status,
      409,
    );
    assert.equal((await save(o)).status, 409);
    assert.equal(
      (await call(purchasing, "/orders/" + o.id + "/confirm", { version: 1 }))
        .status,
      409,
    );
    assert.equal((await detail(o.id)).status, "draft");
    assert.equal((await cancel(o)).status, "cancelled");
  }
});
test("Borrador detecta cambios y reactivaciones independientes; consulta, revisión y guardado son explícitos", async () => {
  const { order: o } = await draft(),
    pid = o.lines[0].product_id;
  await put("suppliers", o.supplier_id, {
    version: 1,
    name: "Proveedor con denominación actualizada",
  });
  await put("products", pid, {
    version: 1,
    description: "Referencia revisada",
  });
  const now = await detail(o.id);
  assert.equal(now.version, o.version);
  assert.equal(now.catalogue.stale, true);
  assert.equal(now.supplier_name, o.supplier_name);
  assert.equal(now.lines[0].description, o.lines[0].description);
  assert.equal(
    (
      await call(purchasing, "/orders/" + o.id + "/confirm", {
        version: o.version,
      })
    ).status,
    409,
  );
  assert.equal((await save(o, o.catalogue.versions)).status, 409);
  assert.equal((await save(now, now.catalogue.versions)).status, 200);
  const saved = await detail(o.id);
  assert.equal(saved.catalogue.stale, false);
  assert.equal(saved.supplier_name, "Proveedor con denominación actualizada");
  assert.equal(saved.lines[0].description, "Referencia revisada");
  assert.equal(saved.total, o.total);
  assert.equal(saved.lines[0].quantity, o.lines[0].quantity);
  assert.equal(saved.lines[0].price, o.lines[0].price);
  assert.equal(
    (
      await call(purchasing, "/orders/" + o.id + "/confirm", {
        version: saved.version,
      })
    ).status,
    200,
  );
  const { order: z } = await draft();
  await put("suppliers", z.supplier_id, { version: 1, active: false });
  await put("suppliers", z.supplier_id, { version: 2, active: true });
  assert.equal(
    (await call(purchasing, "/orders/" + z.id + "/confirm", { version: 1 }))
      .status,
    409,
  );
});
test("Confirmados, documentos, sustento, aceptaciones y cierres conservan fotografías exactas", async () => {
  const { order: o } = await complete({ mismatch: true, accept: true }),
    before = await originals(o.id),
    decision = o.priceDecisions,
    revision = o.lifecycle.revision;
  await put("suppliers", o.supplier_id, {
    version: 1,
    name: "Denominación nueva",
    active: false,
  });
  await put("products", o.lines[0].product_id, {
    version: 1,
    description: "Descripción nueva",
    active: false,
  });
  const now = await detail(o.id);
  assert.deepEqual(await originals(o.id), before);
  assert.deepEqual(now.priceDecisions, decision);
  assert.equal(now.lifecycle.revision, revision);
  assert.equal(now.lifecycle.readyToClose, true);
  const closed = await close(now),
    snapshot = closed.lifecycle.terminal.snapshot;
  await put("suppliers", o.supplier_id, { version: 2, active: true });
  assert.deepEqual((await detail(o.id)).lifecycle.terminal.snapshot, snapshot);
  assert.deepEqual(await originals(o.id), before);
});
test("Confirmados con catálogo inactivo continúan recepción, factura, rectificación y cierre", async () => {
  const { order: o } = await confirmed();
  await put("suppliers", o.supplier_id, { version: 1, active: false });
  await put("products", o.lines[0].product_id, { version: 1, active: false });
  const r = await create(receiving, `/orders/${o.id}/receipts`, doc(o, "10"));
  await create(
    administration,
    `/orders/${o.id}/invoices`,
    doc(o, "10", "12.5"),
  );
  let now = await detail(o.id);
  now = await annul(now, r.id);
  await create(receiving, route(now, r.id, "substitute"), {
    ...doc(now, "10"),
    ...pre(now, r.id),
  });
  assert.equal((await close(await detail(o.id))).status, "closed");
});
for (const kind of ["suppliers", "products"])
  for (const action of ["edit", "deactivate"])
    for (const first of ["catalogue", "confirm"])
      test(`Carrera PostgreSQL ${kind} ${action}: ${first} confirma primero`, async () => {
        const { order: o } = await draft(),
          id = kind === "suppliers" ? o.supplier_id : o.lines[0].product_id,
          b = {
            version: 1,
            ...(action === "deactivate"
              ? { active: false }
              : {
                  [kind === "suppliers" ? "name" : "description"]:
                    "Valor concurrente",
                }),
          },
          g = await gate();
        const change = () => put(kind, id, b),
          confirm = () =>
            call(purchasing, `/orders/${o.id}/confirm`, { version: 1 });
        const one = first === "catalogue" ? change() : confirm();
        let two: ReturnType<typeof confirm> | undefined;
        try {
          await g.entered;
          two = first === "catalogue" ? confirm() : change();
          await waitBlocked();
        } finally {
          g.release();
        }
        assert.equal((await one).status, 200);
        assert.equal((await two!).status, first === "catalogue" ? 409 : 200);
        const now = await detail(o.id);
        assert.equal(now.status, first === "catalogue" ? "draft" : "confirmed");
        if (first === "confirm") {
          assert.equal(now.supplier_name, o.supplier_name);
          assert.equal(now.lines[0].description, o.lines[0].description);
        }
      });
test("Historial inmutable y permisos SQL limitados protegen identidad, versiones y acuerdos", async () => {
  const { order: o } = await draft(),
    id = o.lines[0].product_id;
  await put("products", id, { version: 1, description: "Texto auditado" });
  for (const sql of [
    "UPDATE catalogue_changes SET version=version",
    "DELETE FROM catalogue_changes",
    "TRUNCATE catalogue_changes",
    "UPDATE products SET code='OTRO' WHERE id=$1",
    "DELETE FROM products WHERE id=$1",
    "DELETE FROM suppliers WHERE id=$1",
    "UPDATE products SET version=99 WHERE id=$1",
  ])
    await assert.rejects(pool.query(sql, sql.includes("$1") ? [id] : []));
  assert.equal((await item("products", id)).version, 2);
  assert.equal((await effects("product", id)).history, 1);
  assert.equal(
    (await call(purchasing, "/orders/" + o.id + "/confirm", { version: 1 }))
      .status,
    409,
  );
});
test("Catálogo paginado busca signos literales, combina proveedor y actividad y ajusta página vacía", async () => {
  const name = "Suministros %_ " + randomUUID(),
    sid = (await create(purchasing, "/suppliers", { name })).id;
  for (let i = 0; i < 3; i++)
    await create(purchasing, "/products", {
      supplierId: sid,
      code: "TUBO-" + i,
      description: "Tubería %_ de prueba",
      unit: "m",
    });
  const a = (
    await call(
      purchasing,
      "/products?" +
        new URLSearchParams({
          paged: "1",
          q: "%_",
          supplierId: sid,
          pageSize: "2",
          page: "2",
        }),
    )
  ).body;
  assert.equal(a.total, 3);
  assert.equal(a.items.length, 1);
  assert.equal(a.page, 2);
  const p = a.items[0];
  await put("products", p.id, { version: 1, active: false });
  const b = (
    await call(
      purchasing,
      "/products?" +
        new URLSearchParams({
          paged: "1",
          q: "%_",
          supplierId: sid,
          activity: "available",
          pageSize: "2",
          page: "2",
        }),
    )
  ).body;
  assert.equal(b.page, 1);
  assert.equal(b.items.length, 2);
  assert.equal(
    (await call(purchasing, "/suppliers?paged=1&q=" + encodeURIComponent(name)))
      .body.total,
    1,
  );
});
test("Filtros operativos reflejan parciales, factura anticipada, reapertura y sustento obsoleto", async () => {
  const { order: o } = await confirmed();
  for (const s of ["pending_receipt", "pending_invoice"])
    assert.equal((await listed(o, s)).total, 1);
  assert.equal((await listed(o, "invoiced_unreceived")).total, 0);
  const inv = await create(
    administration,
    `/orders/${o.id}/invoices`,
    doc(o, "6", "13"),
  );
  assert.equal((await listed(o, "invoiced_unreceived")).total, 1);
  assert.equal((await listed(o, "pending_price")).total, 1);
  let now = await decide(await detail(o.id));
  assert.equal((await listed(o, "pending_price")).total, 0);
  now = await decide(now, "reopen");
  assert.equal((await listed(o, "pending_price")).total, 1);
  now = await decide(now);
  const rec = await create(
    receiving,
    `/orders/${o.id}/receipts`,
    doc(now, "2"),
  );
  assert.equal((await listed(o, "pending_price")).total, 1);
  now = await detail(o.id);
  await annul(now, inv.id);
  assert.equal((await listed(o, "pending_price")).total, 0);
  assert.equal((await listed(o, "invoiced_unreceived")).total, 0);
  assert.equal((await listed(o, "pending_invoice")).total, 1);
  assert.ok(rec.id);
});
test("Preparado para cerrar comparte criterio real y excluye cerrados y cancelados", async () => {
  const { order: o } = await complete({ mismatch: true });
  assert.equal((await listed(o, "ready_to_close")).total, 0);
  const now = await decide(o);
  assert.equal(now.lifecycle.readyToClose, true);
  assert.equal((await listed(o, "ready_to_close")).total, 1);
  const closed = await close(now);
  for (const s of [
    "ready_to_close",
    "pending_receipt",
    "pending_invoice",
    "pending_price",
    "invoiced_unreceived",
  ])
    assert.equal((await listed(closed, s)).total, 0);
  const { order: z } = await confirmed();
  await cancel(z);
  assert.equal((await listed(z, "pending_receipt")).total, 0);
});
test("Consulta combina proveedor, número, nombre, estado y situación, con orden estable y sin fugas", async () => {
  const { order: o, creation } = await draft();
  await create(purchasing, "/orders", creation.body);
  const one = (
    await call(
      purchasing,
      "/orders?" +
        new URLSearchParams({
          supplierId: o.supplier_id,
          q: o.supplier_name,
          status: "draft",
          pageSize: "1",
        }),
    )
  ).body;
  assert.equal(one.total, 2);
  assert.equal(one.totalPages, 2);
  const two = (
    await call(
      purchasing,
      "/orders?" +
        new URLSearchParams({
          supplierId: o.supplier_id,
          q: o.supplier_name,
          status: "draft",
          pageSize: "1",
          page: "2",
        }),
    )
  ).body;
  assert.equal(two.items[0].id, o.id);
  assert.notEqual(one.items[0].id, two.items[0].id);
  for (const a of [receiving, administration]) {
    const r = await listed(o, "all", a);
    assert.equal(r.total, 0);
    assert.equal(
      r.suppliers.some((s: Body) => s.id === o.supplier_id),
      false,
    );
    assert.equal(
      (await call(a, "/orders?q=" + o.number)).body.items.some(
        (x: Body) => x.id === o.id,
      ),
      false,
    );
  }
  await call(purchasing, `/orders/${o.id}/confirm`, { version: 1 });
  for (const a of [receiving, administration]) {
    const r = await listed(o, "pending_receipt", a, {
      q: o.number,
      status: "confirmed",
    });
    assert.equal(r.total, 1);
    assert.equal(r.items[0].id, o.id);
    assert.equal(
      r.suppliers.some((s: Body) => s.id === o.supplier_id),
      true,
    );
  }
  const empty = await listed(o, "pending_price", purchasing, { page: "999" });
  assert.equal(empty.page, 1);
  assert.equal(empty.total, 0);
  assert.equal(
    (await call(purchasing, "/orders?situation=invalid")).status,
    400,
  );
});
test("Seed repetido conserva catálogo mantenido y cuentas existentes", async () => {
  const { order: o } = await draft();
  await put("suppliers", o.supplier_id, {
    version: 1,
    name: "Nombre conservado",
    active: false,
  });
  await put("products", o.lines[0].product_id, {
    version: 1,
    description: "Descripción conservada",
    active: false,
  });
  const s = await item("suppliers", o.supplier_id),
    p = await item("products", o.lines[0].product_id),
    users = (
      await owner.query("SELECT to_jsonb(u) value FROM users u ORDER BY id")
    ).rows;
  for (let i = 0; i < 2; i++)
    execFileSync(process.execPath, ["scripts/local-db.mjs", "seed"], {
      windowsHide: true,
    });
  assert.deepEqual(await item("suppliers", o.supplier_id), s);
  assert.deepEqual(await item("products", o.lines[0].product_id), p);
  assert.deepEqual(
    (await owner.query("SELECT to_jsonb(u) value FROM users u ORDER BY id"))
      .rows,
    users,
  );
});

test("Caducidad durante espera de catálogo revierte modificación y recibo antes de commit", async () => {
  const { order: o } = await draft(),
    a = await login("compras"),
    c = await owner.connect(),
    before = await effects("supplier", o.supplier_id);
  await owner.query(
    "UPDATE sessions SET expires_at=clock_timestamp()+interval '1 second' WHERE csrf=$1",
    [a.csrf],
  );
  let pending: ReturnType<typeof put> | undefined;
  try {
    await c.query("BEGIN");
    await c.query("SELECT id FROM suppliers WHERE id=$1 FOR UPDATE", [
      o.supplier_id,
    ]);
    pending = put(
      "suppliers",
      o.supplier_id,
      { version: 1, active: false },
      {},
      a,
    );
    await waitBlocked();
    await c.query("SELECT pg_sleep(1.1)");
    await c.query("COMMIT");
    assert.equal((await pending).status, 401);
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
  assert.equal((await item("suppliers", o.supplier_id)).active, true);
  assert.deepEqual(await effects("supplier", o.supplier_id), before);
});
