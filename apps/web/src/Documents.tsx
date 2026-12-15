import { useState } from "react";
import { Operation, decimal, money } from "./operations.tsx";
import type { User } from "./operations.tsx";
export type DocumentRecord = {
  id: string;
  kind: string;
  reference: string;
  document_date: string;
  total: string;
  document_status: "active" | "annulled" | "replaced";
  is_active: boolean;
  rectification_version: number;
  predecessor_id: string | null;
  successor_id: string | null;
  annulment_reason: string | null;
  annulment_actor: string | null;
  annulled_at: string | null;
  annulment_operation_id: string | null;
  substitution_actor: string | null;
  substituted_at: string | null;
  substitution_operation_id: string | null;
};
type Order = {
  id: string;
  status: string;
  supplier_id: string;
  orderRevision: string;
  lines: {
    id: string;
    code: string;
    description: string;
    unit: string;
    quantity: string;
    price: string;
  }[];
  documents: DocumentRecord[];
  documentLines: {
    id: string;
    document_id: string;
    order_line_id: string;
    quantity: string;
    price: string;
    subtotal: string;
  }[];
  operationalTotals: { receivedValue: string; invoicedValue: string };
};
const labels = {
  active: "Activo",
  annulled: "Anulado · sustituto pendiente",
  replaced: "Anulado · sustituido",
};
function Input({
  label,
  value,
  onChange,
  type = "text",
  required = true,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  type?: string;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        aria-label={label}
        type={type}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function Documents({
  order,
  user,
  reload,
  onPrices,
}: {
  order: Order;
  user: User;
  reload: () => Promise<void>;
  onPrices: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [intent, setIntent] = useState<{
    action: "annul" | "substitute";
    version: number;
    revision: string;
    serial: number;
  } | null>(null);
  const [reason, setReason] = useState(""),
    [reference, setReference] = useState(""),
    [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [quantities, setQuantities] = useState<Record<string, string>>({}),
    [prices, setPrices] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [consulting, setConsulting] = useState(false);
  async function consult() {
    setConsulting(true);
    try {
      await reload();
    } finally {
      setConsulting(false);
    }
  }
  const terminal = ["cancelled", "closed"].includes(order.status);
  const documentLabel = (d: DocumentRecord) =>
    terminal && !d.is_active && !d.successor_id
      ? "Anulado · historial del pedido"
      : labels[d.document_status];
  const document = order.documents.find((d) => d.id === selected);
  function inspect(id: string) {
    setSelected(id);
    setIntent(null);
    setNotice("");
  }
  function prepare(action: "annul" | "substitute") {
    if (!document) return;
    setIntent({
      action,
      version: document.rectification_version,
      revision: order.orderRevision,
      serial: (intent?.serial ?? 0) + 1,
    });
    setReason("");
    setReference("");
    setNotice("");
    const original = order.documentLines.filter(
      (l) => l.document_id === document.id,
    );
    setQuantities(
      Object.fromEntries(original.map((l) => [l.order_line_id, l.quantity])),
    );
    setPrices(
      Object.fromEntries(
        order.lines.map((l) => [
          l.id,
          original.find((x) => x.order_line_id === l.id)?.price ?? l.price,
        ]),
      ),
    );
  }
  const writable =
    !!document &&
    !terminal &&
    user.role ===
      (document.kind === "receipt" ? "recepcion" : "administracion");
  const stale =
    !!document &&
    !!intent &&
    (intent.version !== document.rectification_version ||
      intent.revision !== order.orderRevision);
  const documentName = (id: string) =>
    order.documents.find((d) => d.id === id)?.reference ?? id;
  const lines = order.lines
    .filter((l) => (quantities[l.id] ?? "") !== "")
    .map((l) => ({
      orderLineId: l.id,
      quantity: quantities[l.id],
      ...(document?.kind === "invoice" ? { price: prices[l.id] } : {}),
    }));
  async function done() {
    setIntent(null);
    setNotice(
      "Resultado de la operación original recibido. Se consulta por separado el estado vigente.",
    );
    await reload();
  }
  return (
    <section className="documents-panel">
      <h2>Documentos relacionados</h2>
      <p>
        Solo los documentos activos contribuyen a los saldos. Los históricos
        conservan sus cantidades, precios e importes originales.
      </p>
      <div className="notice">
        Recepciones activas valoradas:{" "}
        {money(order.operationalTotals.receivedValue)}. Facturas activas:{" "}
        {money(order.operationalTotals.invoicedValue)}.
      </div>
      <button type="button" className="secondary" onClick={consult}>
        Consultar documentos vigentes
      </button>
      {!order.documents.length && <p>No hay documentos registrados.</p>}
      <ul className="decision-list">
        {order.documents.map((d) => (
          <li key={d.id}>
            <div>
              <strong>
                {d.kind === "invoice" ? "Factura ficticia" : "Recepción"} ·{" "}
                {d.reference}
              </strong>
              <p>{documentLabel(d)}</p>
              <small>
                {d.is_active ? "Importe activo" : "Importe histórico"}:{" "}
                {money(d.total)}
              </small>
              {d.predecessor_id && (
                <p>Sustituto de {documentName(d.predecessor_id)}</p>
              )}
            </div>
            <button
              type="button"
              className="secondary"
              onClick={() => inspect(d.id)}
            >
              Inspeccionar documento {d.reference}
            </button>
          </li>
        ))}
      </ul>
      {document && (
        <article
          className="document rectification-detail"
          aria-label="Detalle documental"
        >
          <h3>{document.reference}</h3>
          <p>
            <strong>{documentLabel(document)}</strong> ·{" "}
            {document.document_date} ·{" "}
            {document.is_active ? "Total activo" : "Total histórico"}:{" "}
            {money(document.total)}
          </p>
          {document.kind === "invoice" && (
            <p className="notice">Documento ficticio sin validez fiscal.</p>
          )}
          <ul>
            {order.documentLines
              .filter((l) => l.document_id === document.id)
              .map((l) => (
                <li key={l.id}>
                  {order.lines.find((x) => x.id === l.order_line_id)?.code}:{" "}
                  {decimal(l.quantity)} × {money(l.price)} = {money(l.subtotal)}
                </li>
              ))}
          </ul>
          <div className="actions">
            {document.predecessor_id && (
              <button
                type="button"
                className="text-button"
                onClick={() => inspect(document.predecessor_id!)}
              >
                Ver documento anterior: {documentName(document.predecessor_id)}
              </button>
            )}
            {document.successor_id && (
              <button
                type="button"
                className="text-button"
                onClick={() => inspect(document.successor_id!)}
              >
                Ver documento siguiente: {documentName(document.successor_id)}
              </button>
            )}
            {document.kind === "invoice" && (
              <button type="button" className="text-button" onClick={onPrices}>
                Consultar historial de precios
              </button>
            )}
          </div>
          {document.annulled_at && (
            <div className="notice">
              <strong>Anulación íntegra</strong>
              <p>
                {document.annulment_actor} ·{" "}
                {new Date(document.annulled_at).toLocaleString("es-ES")}
              </p>
              <p>Motivo: {document.annulment_reason}</p>
              <small>Operación: {document.annulment_operation_id}</small>
              {document.successor_id ? (
                <p>
                  Sustitución registrada por {document.substitution_actor},{" "}
                  {new Date(document.substituted_at!).toLocaleString("es-ES")}.
                  Operación: {document.substitution_operation_id}.
                </p>
              ) : (
                <p>
                  {terminal
                    ? "El pedido es terminal. El documento anulado se conserva como histórico y no admite sustituto."
                    : "El original permanece anulado. Todavía no tiene sustituto; un fallo al registrarlo no reactiva el original."}
                </p>
              )}
            </div>
          )}
          {writable && (
            <div className="actions">
              {document.is_active && (
                <button
                  type="button"
                  className="secondary"
                  disabled={consulting}
                  onClick={() => prepare("annul")}
                >
                  Preparar anulación con datos vigentes
                </button>
              )}
              {!document.is_active && !document.successor_id && (
                <button
                  type="button"
                  className="secondary"
                  disabled={consulting}
                  onClick={() => prepare("substitute")}
                >
                  Preparar sustituto con datos vigentes
                </button>
              )}
            </div>
          )}
          {writable && intent && (
            <div className="rectification-form">
              <h3>
                {intent.action === "annul"
                  ? "Anular documento íntegramente"
                  : "Registrar documento sustituto"}
              </h3>
              <p>
                Documento de origen: <strong>{document.reference}</strong>.
              </p>
              {stale && (
                <p className="notice">
                  El documento o los saldos han cambiado. Se conservan el
                  contenido y las versiones del intento. Consulta el estado y
                  prepara conscientemente otra rectificación.
                </p>
              )}
              <Operation
                key={selected + ":" + intent.serial}
                user={user}
                path={`/orders/${order.id}/${document.kind === "receipt" ? "receipts" : "invoices"}/${document.id}/${intent.action}`}
                label={
                  intent.action === "annul"
                    ? "Confirmar anulación íntegra"
                    : "Registrar sustituto"
                }
                data={{
                  expectedDocumentVersion: intent.version,
                  expectedOrderRevision: intent.revision,
                  ...(intent.action === "annul"
                    ? { reason }
                    : {
                        supplierId: order.supplier_id,
                        reference,
                        documentDate: date,
                        lines,
                      }),
                }}
                onDone={done}
              >
                {intent.action === "annul" ? (
                  <>
                    <p>
                      Se excluirán todas las líneas de este documento de los
                      saldos activos. No es una devolución física. La referencia
                      seguirá reservada y la anulación no se puede deshacer.
                    </p>
                    <p>
                      {document.kind === "invoice"
                        ? "Su historial de precios se conservará, pero no admitirá nuevas decisiones."
                        : "Las facturas permanecerán registradas; puede aumentar lo facturado pendiente de recibir."}{" "}
                      Las aceptaciones activas de las líneas afectadas
                      requerirán revisión.
                    </p>
                    <label>
                      Motivo de anulación
                      <textarea
                        aria-label="Motivo de anulación"
                        required
                        maxLength={1000}
                        rows={4}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </label>
                    <small>
                      De 1 a 1000 caracteres tras recortar espacios.
                    </small>
                    <label className="confirm-annulment">
                      <input
                        type="checkbox"
                        required
                        aria-label="Confirmo la anulación íntegra y su efecto sobre los saldos"
                      />{" "}
                      Confirmo la anulación íntegra y su efecto sobre los
                      saldos.
                    </label>
                  </>
                ) : (
                  <>
                    <p>
                      Nuevo documento del mismo pedido, proveedor y tipo. Exige
                      una referencia nueva y no hereda justificaciones. El
                      original seguirá anulado.
                    </p>
                    <div className="form-grid">
                      <Input
                        label="Nueva referencia documental"
                        value={reference}
                        onChange={setReference}
                      />
                      <Input
                        label="Fecha del sustituto"
                        type="date"
                        value={date}
                        onChange={setDate}
                      />
                    </div>
                    <p>
                      Usa punto decimal. Deja vacías las líneas que no vas a
                      registrar.
                    </p>
                    {order.lines.map((l) => (
                      <div className="line-editor" key={l.id}>
                        <div>
                          <strong>{l.code}</strong>
                          <p>
                            {l.description} · {l.unit}
                          </p>
                        </div>
                        <Input
                          label={"Cantidad sustituta " + l.code}
                          required={false}
                          value={quantities[l.id] ?? ""}
                          onChange={(s) =>
                            setQuantities((q) => ({ ...q, [l.id]: s }))
                          }
                        />
                        {document.kind === "invoice" && (
                          <Input
                            label={"Precio sustituto " + l.code}
                            value={prices[l.id]}
                            onChange={(s) =>
                              setPrices((q) => ({ ...q, [l.id]: s }))
                            }
                          />
                        )}
                      </div>
                    ))}
                  </>
                )}
              </Operation>
            </div>
          )}
          {notice && <p role="status">{notice}</p>}
        </article>
      )}
    </section>
  );
}
