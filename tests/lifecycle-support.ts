import {
  create,
  call,
  detail as baseDetail,
  annul,
  doc,
  purchasing,
  receiving,
  administration,
} from "./rectification-support.ts";
import type { Body } from "./rectification-support.ts";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const detail = (id: string, actor = purchasing) => baseDetail(id, actor);
export async function draft(quantity = "10", price = "12.5000") {
  const supplierId = (
    await create(purchasing, "/suppliers", {
      name: "Suministros del ciclo de pedido " + randomUUID(),
    })
  ).id;
  const productId = (
    await create(purchasing, "/products", {
      supplierId,
      code: "GRIFO-" + randomUUID(),
      description: "Grifo de demostración",
      unit: "unidad",
    })
  ).id;
  const created = await create(purchasing, "/orders", {
    supplierId,
    lines: [{ productId, quantity, price }],
  });
  return { order: await detail(created.id), creation: created };
}
export async function confirmed(quantity = "10", price = "12.5000") {
  const f = await draft(quantity, price),
    key = randomUUID(),
    body = { version: f.order.version },
    path = "/orders/" + f.order.id + "/confirm";
  const r = await call(purchasing, path, body, { key });
  assert.equal(r.status, 200);
  return {
    ...f,
    order: await detail(f.order.id),
    confirmation: { path, body, key, result: r.body },
  };
}
export async function complete(
  options: { mismatch?: boolean; zero?: boolean; accept?: boolean } = {},
) {
  const f = await confirmed(
    options.zero ? "1" : "10",
    options.zero ? "1.0000" : "12.5000",
  );
  let o = f.order;
  const receipts = [];
  for (const q of options.zero ? ["1"] : ["4", "6"])
    receipts.push(
      await create(receiving, "/orders/" + o.id + "/receipts", doc(o, q)),
    );
  const invoice = await create(
    administration,
    "/orders/" + o.id + "/invoices",
    doc(
      o,
      options.zero ? "1" : "10",
      options.zero ? "1.0001" : options.mismatch ? "13.0000" : "12.5000",
    ),
  );
  o = await detail(o.id);
  if (options.accept) o = await decide(o);
  return { ...f, order: o, receipts, invoice };
}
export const terminalBody = (
  o: Body,
  reason = "Pedido cancelado por cambio de necesidad",
) => ({ expectedRevision: o.lifecycle.revision, confirm: true, reason });
export const closeBody = (o: Body) => ({
  expectedRevision: o.lifecycle.revision,
  confirm: true,
});
export async function cancel(o: Body, reason?: string) {
  const r = await call(
    purchasing,
    "/orders/" + o.id + "/cancel",
    terminalBody(o, reason),
  );
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return detail(o.id);
}
export async function close(o: Body) {
  const r = await call(purchasing, "/orders/" + o.id + "/close", closeBody(o));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return detail(o.id);
}
export async function decide(o: Body, action = "accept") {
  const d = o.priceDecisions.find(
    (d: Body) =>
      d.state !== "annulled" &&
      d.current.agreedPrice !== d.current.invoicedPrice,
  );
  const r = await call(
    administration,
    `/orders/${o.id}/price-decisions/${d.invoiceLineId}/${action}`,
    {
      reason: "Condición de precio comprobada para el cierre",
      expectedDecisionVersion: d.decisionVersion,
      expectedSupportRevision: d.supportRevision,
    },
  );
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return detail(o.id);
}
export const annulAll = async (o: Body) => {
  for (const d of o.documents.filter((d: Body) => d.is_active))
    o = await annul(o, d.id);
  return o;
};
