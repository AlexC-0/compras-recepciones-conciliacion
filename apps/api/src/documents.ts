import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  D,
  Fault,
  documentSchema,
  text,
  unique,
  subtotal,
  total,
  normalize,
} from "./domain.ts";
import { recordSupportChange } from "./price-decisions.ts";
const preconditions = {
  expectedDocumentVersion: z.number().int().min(0).max(2),
  expectedOrderRevision: z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
};
export const annulmentSchema = z
  .object({ reason: text(1000), ...preconditions })
  .strict();
export const substitutionSchema = documentSchema.extend(preconditions);
type Kind = "receipt" | "invoice";
type Input = z.infer<typeof documentSchema>;
type Expected = {
  expectedDocumentVersion: number;
  expectedOrderRevision: string;
};
export async function orderRevision(c: PoolClient, orderId: string) {
  return (
    await c.query(
      "SELECT count(*)::text revision FROM support_changes WHERE order_id=$1",
      [orderId],
    )
  ).rows[0].revision as string;
}
export async function rectificationSource(
  c: PoolClient,
  orderId: string,
  documentId: string,
  kind: Kind,
  expected: Expected,
) {
  const {
    rows: [document],
  } = await c.query(
    "SELECT * FROM document_states WHERE id=$1 AND order_id=$2 AND kind=$3",
    [documentId, orderId, kind],
  );
  if (!document)
    throw new Fault(
      404,
      "El documento no pertenece al pedido o tipo indicado.",
    );
  if (
    document.rectification_version !== expected.expectedDocumentVersion ||
    (await orderRevision(c, orderId)) !== expected.expectedOrderRevision
  )
    throw new Fault(
      409,
      "El documento o los saldos cambiaron. Consulta el estado vigente y prepara una nueva rectificación.",
    );
  return document;
}
export async function annulDocument(
  c: PoolClient,
  actorId: string,
  operationId: string,
  orderId: string,
  documentId: string,
  kind: Kind,
  input: z.infer<typeof annulmentSchema>,
) {
  const document = await rectificationSource(
    c,
    orderId,
    documentId,
    kind,
    input,
  );
  if (!document.is_active)
    throw new Fault(
      409,
      "El documento ya está anulado. La anulación no se puede deshacer.",
    );
  const annulmentId = randomUUID();
  await c.query(
    "INSERT INTO document_annulments(id,document_id,order_id,reason,actor_id,operation_id) VALUES($1,$2,$3,$4,$5,$6)",
    [annulmentId, documentId, orderId, input.reason, actorId, operationId],
  );
  const { rows } = await c.query(
    "SELECT order_line_id FROM document_lines WHERE document_id=$1 ORDER BY order_line_id",
    [documentId],
  );
  await recordSupportChange(
    c,
    orderId,
    documentId,
    rows.map((l) => l.order_line_id),
    "annulled_" + kind,
  );
  return {
    id: documentId,
    detail: {
      orderId,
      documentId,
      annulmentId,
      reason: input.reason,
      kind,
      lines: rows.map((l) => l.order_line_id),
      from: "active",
      to: "annulled",
    },
    response: { resultKind: "original_operation", annulmentId },
  };
}
// El llamador bloquea la cabecera y registra auditoría/recibo en esta misma transacción.
export async function createDocument(
  c: PoolClient,
  orderId: string,
  kind: Kind,
  input: Input,
  substitution?: {
    originalId: string;
    actorId: string;
    operationId: string;
    expected: Expected;
  },
) {
  if (kind === "invoice" && input.lines.some((l) => l.price === undefined))
    throw new Fault(400, "Indica el precio de cada línea.");
  if (kind === "receipt" && input.lines.some((l) => l.price !== undefined))
    throw new Fault(400, "La recepción utiliza el precio acordado.");
  unique(input.lines.map((l) => l.orderLineId));
  const {
    rows: [order],
  } = await c.query("SELECT * FROM orders WHERE id=$1", [orderId]);
  if (order.status !== "confirmed")
    throw new Fault(409, "El pedido debe estar confirmado.");
  if (order.supplier_id !== input.supplierId)
    throw new Fault(400, "El proveedor no coincide con el pedido.");
  if (substitution) {
    const original = await rectificationSource(
      c,
      orderId,
      substitution.originalId,
      kind,
      substitution.expected,
    );
    if (original.is_active)
      throw new Fault(409, "Primero debes anular íntegramente el documento.");
    if (original.successor_id)
      throw new Fault(
        409,
        "El documento ya tiene un sustituto directo. Consulta la cadena.",
      );
  }
  const lines = [];
  for (const line of input.lines) {
    const {
      rows: [ol],
    } = await c.query("SELECT * FROM order_lines WHERE id=$1 AND order_id=$2", [
      line.orderLineId,
      orderId,
    ]);
    if (!ol) throw new Fault(400, "La línea no pertenece al pedido.");
    const {
      rows: [a],
    } = await c.query(
      "SELECT coalesce(sum(dl.quantity),0)::text accumulated FROM document_lines dl JOIN active_documents d ON d.id=dl.document_id WHERE dl.order_line_id=$1 AND d.kind=$2",
      [line.orderLineId, kind],
    );
    if (new D(a.accumulated).plus(line.quantity).gt(ol.quantity))
      throw new Fault(409, "La cantidad supera lo pendiente del pedido.");
    const price = kind === "receipt" ? ol.price : line.price!;
    lines.push({
      id: randomUUID(),
      orderLineId: line.orderLineId,
      quantity: line.quantity,
      price,
      subtotal: subtotal(line.quantity, price),
    });
  }
  const id = randomUUID(),
    sum = total(lines);
  await c.query(
    "INSERT INTO documents(id,order_id,supplier_id,kind,reference,normalized_reference,document_date,total) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [
      id,
      orderId,
      input.supplierId,
      kind,
      input.reference,
      normalize(input.reference),
      input.documentDate,
      sum,
    ],
  );
  for (const line of lines)
    await c.query("INSERT INTO document_lines VALUES($1,$2,$3,$4,$5,$6,$7)", [
      line.id,
      id,
      orderId,
      line.orderLineId,
      line.quantity,
      line.price,
      line.subtotal,
    ]);
  if (substitution)
    await c.query(
      "INSERT INTO document_substitutions(original_document_id,replacement_document_id,order_id,actor_id,operation_id) VALUES($1,$2,$3,$4,$5)",
      [
        substitution.originalId,
        id,
        orderId,
        substitution.actorId,
        substitution.operationId,
      ],
    );
  await recordSupportChange(
    c,
    orderId,
    id,
    lines.map((l) => l.orderLineId),
    (substitution ? "substituted_" : "") + kind,
  );
  return {
    id,
    detail: {
      orderId,
      reference: input.reference,
      lines,
      total: sum,
      ...(substitution ? { replaces: substitution.originalId } : {}),
    },
    response: { resultKind: "original_operation" },
  };
}
