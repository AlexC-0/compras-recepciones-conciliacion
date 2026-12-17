import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { D, Fault, hash, text } from "./domain.ts";
export const cancellationSchema = z
  .object({
    expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
    reason: text(1000),
    confirm: z.literal(true),
  })
  .strict();
export const closingSchema = cancellationSchema.omit({ reason: true });
export const listingSchema = z
  .object({
    status: z
      .enum(["all", "draft", "confirmed", "cancelled", "closed"])
      .default("all"),
    supplierId: z.uuid().optional(),
    q: z.string().trim().max(160).default(""),
    situation: z
      .enum([
        "all",
        "pending_receipt",
        "pending_invoice",
        "invoiced_unreceived",
        "pending_price",
        "ready_to_close",
      ])
      .default("all"),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export async function assertOperational(
  c: PoolClient,
  orderId: string,
  role: string,
) {
  const {
    rows: [o],
  } = await c.query(
    "SELECT status,ever_confirmed FROM order_states WHERE id=$1",
    [orderId],
  );
  if (o && ["cancelled", "closed"].includes(o.status)) {
    if (role !== "compras" && !o.ever_confirmed)
      throw new Fault(404, "Pedido no encontrado.");
    throw new Fault(
      409,
      "El pedido está " +
        (o.status === "closed" ? "cerrado" : "cancelado") +
        ". Solo permite consulta; no admite nuevas operaciones.",
    );
  }
}
export async function lifecycle(c: PoolClient, orderId: string) {
  const {
    rows: [o],
  } = await c.query("SELECT * FROM order_states WHERE id=$1", [orderId]);
  const { rows: lines } = await c.query(
    "SELECT * FROM closing_quantities WHERE order_id=$1 ORDER BY order_line_id",
    [orderId],
  );
  const { rows: prices } = await c.query(
    "SELECT * FROM closing_prices WHERE order_id=$1 ORDER BY document_id,invoice_line_id",
    [orderId],
  );
  const { rows: documents } = await c.query(
    "SELECT id,kind,reference,document_date::text,total FROM active_documents WHERE order_id=$1 ORDER BY created_at,id",
    [orderId],
  );
  const {
    rows: [counts],
  } = await c.query(
    "SELECT (SELECT count(*)::text FROM support_changes WHERE order_id=$1) support,(SELECT count(*)::text FROM price_decision_actions WHERE order_id=$1) decisions",
    [orderId],
  );
  const {
    rows: [terminal],
  } = await c.query(
    "SELECT t.*,u.display_name actor FROM order_transitions t JOIN users u ON u.id=t.actor_id WHERE t.order_id=$1",
    [orderId],
  );
  const revision = hash(
    JSON.stringify({
      id: orderId,
      version: o.version,
      status: o.status,
      support: counts.support,
      decisions: counts.decisions,
      transition: terminal?.id ?? null,
    }),
  );
  const work = (
    await c.query("SELECT ready_to_close FROM order_work WHERE id=$1", [
      orderId,
    ])
  ).rows[0];
  const blockers: string[] = [];
  if (o.status !== "confirmed")
    blockers.push("Solo un pedido confirmado puede cerrarse.");
  if (!lines.length) blockers.push("El pedido no tiene líneas.");
  for (const l of lines) {
    if (!new D(l.received).eq(l.ordered))
      blockers.push(l.code + ": falta completar la recepción.");
    if (!new D(l.invoiced).eq(l.ordered))
      blockers.push(l.code + ": falta completar la facturación.");
  }
  for (const p of prices)
    if (!p.valid)
      blockers.push(
        p.reference +
          ": " +
          (p.decision_action === "reopened"
            ? "aceptación reabierta."
            : p.decision_action === "accepted"
              ? "aceptación que requiere revisión."
              : "diferencia pendiente de justificar."),
      );
  const cancellationBlockers: string[] = [];
  if (!["draft", "confirmed"].includes(o.status))
    cancellationBlockers.push("El estado del pedido es terminal.");
  if (documents.length)
    cancellationBlockers.push(
      "Hay recepciones o facturas activas; deben rectificarse antes de cancelar.",
    );
  return {
    agreement: {
      version: o.version,
      total: o.total,
      currency: o.currency,
      supplierId: o.supplier_id,
    },
    revision,
    status: o.status,
    readyToClose: work.ready_to_close,
    canCancel: cancellationBlockers.length === 0,
    blockers,
    cancellationBlockers,
    lines,
    prices,
    documents,
    terminal: terminal ?? null,
    supportRevision: counts.support,
    decisionRevision: counts.decisions,
  };
}
export async function transitionOrder(
  c: PoolClient,
  actorId: string,
  operationId: string,
  orderId: string,
  action: "cancel" | "close",
  body: { expectedRevision: string; reason?: string },
) {
  const state = await lifecycle(c, orderId);
  if (body.expectedRevision !== state.revision)
    throw new Fault(
      409,
      "El pedido, los documentos o las decisiones han cambiado. Consulta la información vigente y prepara otra operación.",
    );
  const blockers =
    action === "cancel" ? state.cancellationBlockers : state.blockers;
  if (blockers.length) throw new Fault(409, blockers.join(" "));
  const transitionId = randomUUID(),
    to = action === "cancel" ? "cancelled" : "closed";
  const snapshot = {
    orderId,
    from: state.status,
    to,
    revision: state.revision,
    supportRevision: state.supportRevision,
    decisionRevision: state.decisionRevision,
    agreement: state.agreement,
    lines: state.lines,
    prices: state.prices,
    activeDocuments: state.documents,
    requirementsMet: true,
  };
  await c.query(
    "INSERT INTO order_transitions(id,order_id,from_status,to_status,reason,actor_id,operation_id,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [
      transitionId,
      orderId,
      state.status,
      to,
      action === "cancel" ? body.reason : null,
      actorId,
      operationId,
      snapshot,
    ],
  );
  return {
    id: orderId,
    detail: {
      orderId,
      transitionId,
      from: state.status,
      to,
      ...(body.reason ? { reason: body.reason } : {}),
    },
    response: { resultKind: "original_operation", transitionId },
  };
}
