import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { D, Fault, subtotal, text } from "./domain.ts";
export const decisionSchema = z
  .object({
    reason: text(1000),
    expectedDecisionVersion: z.number().int().min(0).max(2147483646),
    expectedSupportRevision: z.string().regex(/^(0|[1-9][0-9]{0,17})$/),
  })
  .strict();
type Input = z.infer<typeof decisionSchema>;
type Actor = { id: string; display_name: string };
// Todos los llamadores deben bloquear previamente la misma cabecera del pedido.
// Altas documentales, anulaciones y sustitutos comparten este registro transaccional.
export async function recordSupportChange(
  c: PoolClient,
  orderId: string,
  documentId: string,
  lineIds: string[],
  kind: string,
) {
  for (const lineId of [...new Set(lineIds)].sort()) {
    const { rowCount } = await c.query(
      "INSERT INTO support_changes(order_line_id,revision,order_id,document_id,change_kind) SELECT ol.id,coalesce((SELECT max(revision) FROM support_changes WHERE order_line_id=ol.id),0)+1,ol.order_id,$3,$4 FROM order_lines ol WHERE ol.id=$1 AND ol.order_id=$2",
      [lineId, orderId, documentId, kind],
    );
    if (rowCount !== 1)
      throw new Fault(400, "La línea del sustento no pertenece al pedido.");
  }
}
export async function priceDecisions(c: PoolClient, orderId: string) {
  const { rows: contexts } = await c.query(
    `SELECT dl.id AS "invoiceLineId",d.id AS "invoiceId",d.reference AS "invoiceReference",d.document_date::text AS "invoiceDate",d.is_active AS "isActive",d.document_status AS "documentStatus",o.id AS "orderId",o.number::text AS "orderNumber",ol.id AS "orderLineId",ol.code,ol.description,ol.unit,ol.quantity AS ordered,dl.quantity AS "invoiceQuantity",ol.price AS "agreedPrice",dl.price AS "invoicedPrice",dl.subtotal AS "invoicedSubtotal",coalesce((SELECT max(sc.revision) FROM support_changes sc WHERE sc.order_line_id=ol.id),0)::text AS "supportRevision",coalesce((SELECT sum(x.quantity) FROM document_lines x JOIN active_documents xd ON xd.id=x.document_id WHERE x.order_line_id=ol.id AND xd.kind='receipt'),0)::numeric(12,3)::text AS received,coalesce((SELECT sum(x.quantity) FROM document_lines x JOIN active_documents xd ON xd.id=x.document_id WHERE x.order_line_id=ol.id AND xd.kind='invoice'),0)::numeric(12,3)::text AS invoiced FROM document_lines dl JOIN document_states d ON d.id=dl.document_id JOIN order_lines ol ON ol.id=dl.order_line_id JOIN orders o ON o.id=dl.order_id WHERE dl.order_id=$1 AND d.kind='invoice' ORDER BY d.created_at,d.id,dl.id`,
    [orderId],
  );
  const { rows: actions } = await c.query(
    "SELECT a.id,a.invoice_line_id,a.version,a.previous_id,a.action,a.support_revision::text,a.reason,a.actor_id,a.occurred_at,a.snapshot,u.display_name actor FROM price_decision_actions a JOIN users u ON u.id=a.actor_id WHERE a.order_id=$1 ORDER BY a.invoice_line_id,a.version,a.id",
    [orderId],
  );
  const { rows: changes } = await c.query(
    "SELECT sc.order_line_id,sc.revision::text,sc.document_id,sc.change_kind,sc.occurred_at,d.reference FROM support_changes sc JOIN documents d ON d.id=sc.document_id WHERE sc.order_id=$1 ORDER BY sc.order_line_id,sc.revision,sc.document_id",
    [orderId],
  );
  return contexts.map((context) => {
    const expected = subtotal(context.invoiceQuantity, context.agreedPrice);
    const current = {
      ...context,
      expectedSubtotal: expected,
      difference: new D(context.invoicedSubtotal).minus(expected).toFixed(2),
      pendingReceipt: new D(context.ordered).minus(context.received).toFixed(3),
      receivedUninvoiced: D.max(
        new D(context.received).minus(context.invoiced),
        0,
      ).toFixed(3),
      invoicedUnreceived: D.max(
        new D(context.invoiced).minus(context.received),
        0,
      ).toFixed(3),
    };
    const history = actions.filter(
      (a) => a.invoice_line_id === context.invoiceLineId,
    );
    const latest = history.at(-1),
      mismatch = !new D(context.invoicedPrice).eq(context.agreedPrice);
    const state = !context.isActive
      ? "annulled"
      : !mismatch
        ? "no_difference"
        : !latest || latest.action === "reopened"
          ? "pending"
          : latest.support_revision === context.supportRevision
            ? "accepted"
            : "review_required";
    const changesSinceAcceptance =
      latest?.action === "accepted"
        ? changes.filter(
            (sc) =>
              sc.order_line_id === context.orderLineId &&
              BigInt(sc.revision) > BigInt(latest.support_revision),
          )
        : [];
    return {
      invoiceLineId: context.invoiceLineId,
      state,
      decisionVersion: latest?.version ?? 0,
      supportRevision: context.supportRevision,
      current,
      latest: latest ?? null,
      history,
      changesSinceAcceptance,
    };
  });
}
export async function decidePrice(
  c: PoolClient,
  actor: Actor,
  orderId: string,
  lineId: string,
  input: Input,
  action: "accepted" | "reopened",
) {
  const decisions = await priceDecisions(c, orderId),
    decision = decisions.find((d) => d.invoiceLineId === lineId);
  if (!decision)
    throw new Fault(404, "La línea de factura no pertenece al pedido.");
  if (decision.state === "annulled")
    throw new Fault(
      409,
      "La factura está anulada. Su historial se conserva sin admitir nuevas decisiones.",
    );
  if (decision.state === "no_difference")
    throw new Fault(400, "La línea no presenta diferencia de precio.");
  if (
    input.expectedDecisionVersion !== decision.decisionVersion ||
    input.expectedSupportRevision !== decision.supportRevision
  )
    throw new Fault(
      409,
      "La decisión o su sustento han cambiado. Consulta la información vigente y decide de nuevo.",
    );
  if (action === "accepted" && decision.state === "accepted")
    throw new Fault(409, "La diferencia ya tiene una aceptación vigente.");
  if (action === "reopened" && decision.latest?.action !== "accepted")
    throw new Fault(409, "Solo se puede reabrir una aceptación.");
  const key = randomUUID(),
    version = decision.decisionVersion + 1;
  const snapshot = {
    ...decision.current,
    actor: { id: actor.id, name: actor.display_name },
  };
  await c.query(
    "INSERT INTO price_decision_actions(id,invoice_line_id,invoice_id,order_line_id,order_id,version,previous_id,action,support_revision,reason,actor_id,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
    [
      key,
      lineId,
      decision.current.invoiceId,
      decision.current.orderLineId,
      orderId,
      version,
      decision.latest?.id ?? null,
      action,
      decision.supportRevision,
      input.reason,
      actor.id,
      JSON.stringify(snapshot),
    ],
  );
  return {
    id: key,
    detail: {
      orderId,
      invoiceId: decision.current.invoiceId,
      invoiceLineId: lineId,
      orderLineId: decision.current.orderLineId,
      decisionVersion: version,
      supportRevision: decision.supportRevision,
      action,
      reason: input.reason,
    },
    response: {
      resultKind: "original_operation",
      decisionVersion: version,
      supportRevision: decision.supportRevision,
    },
  };
}
