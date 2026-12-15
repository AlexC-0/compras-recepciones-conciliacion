import { useState } from "react";
import { Operation, decimal, money } from "./operations.tsx";
import type { User } from "./operations.tsx";
type Snapshot = {
  orderId: string;
  orderNumber: string;
  orderLineId: string;
  invoiceId: string;
  invoiceLineId: string;
  invoiceReference: string;
  invoiceDate: string;
  code: string;
  description: string;
  unit: string;
  invoiceQuantity: string;
  ordered: string;
  received: string;
  invoiced: string;
  agreedPrice: string;
  invoicedPrice: string;
  invoicedSubtotal: string;
  expectedSubtotal: string;
  difference: string;
  supportRevision: string;
  pendingReceipt: string;
  receivedUninvoiced: string;
  invoicedUnreceived: string;
};
type Action = {
  id: string;
  version: number;
  action: "accepted" | "reopened";
  support_revision: string;
  reason: string;
  actor: string;
  occurred_at: string;
  snapshot: Snapshot;
};
export type PriceDecision = {
  invoiceLineId: string;
  state:
    "no_difference" | "pending" | "accepted" | "review_required" | "annulled";
  decisionVersion: number;
  supportRevision: string;
  current: Snapshot;
  latest: Action | null;
  history: Action[];
  changesSinceAcceptance: {
    revision: string;
    document_id: string;
    change_kind: string;
    occurred_at: string;
    reference: string;
  }[];
};
const changeLabels: Record<string, string> = {
  receipt: "Recepción",
  invoice: "Factura",
  annulled_receipt: "Anulación de recepción",
  annulled_invoice: "Anulación de factura",
  substituted_receipt: "Recepción sustituta",
  substituted_invoice: "Factura sustituta",
};
const labels = {
  annulled: "Factura anulada · historial sin efecto operativo",
  no_difference: "Sin diferencia",
  pending: "Diferencia pendiente de justificar",
  accepted: "Diferencia aceptada con justificación",
  review_required: "Aceptación que requiere revisión",
};
function Photograph({ value }: { value: Snapshot }) {
  return (
    <dl className="decision-values">
      {[
        ["Pedido", `#${value.orderNumber}`],
        ["Referencia de pedido", `${value.code} · ${value.description}`],
        ["Factura ficticia", value.invoiceReference],
        ["Fecha documental", value.invoiceDate],
        [
          "Cantidad de factura",
          `${decimal(value.invoiceQuantity)} ${value.unit}`,
        ],
        ["Precio acordado", money(value.agreedPrice)],
        ["Precio facturado", money(value.invoicedPrice)],
        ["Subtotal esperado", money(value.expectedSubtotal)],
        ["Subtotal facturado", money(value.invoicedSubtotal)],
        ["Diferencia original", money(value.difference)],
        ["Cantidad pedida", decimal(value.ordered)],
        ["Recibida acumulada", decimal(value.received)],
        ["Facturada acumulada", decimal(value.invoiced)],
        ["Pendiente de recibir", decimal(value.pendingReceipt)],
        ["Recibida pendiente de facturar", decimal(value.receivedUninvoiced)],
        ["Facturada pendiente de recibir", decimal(value.invoicedUnreceived)],
        ["Revisión del sustento", value.supportRevision],
      ].map(([label, text]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}
export function PriceDecisions({
  user,
  decisions,
  reload,
  onDocuments,
  readOnly = false,
}: {
  user: User;
  decisions: PriceDecision[];
  reload: () => Promise<void>;
  onDocuments: () => void;
  readOnly?: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null),
    [reason, setReason] = useState(""),
    [notice, setNotice] = useState("");
  const [intent, setIntent] = useState<{
    action: "accept" | "reopen";
    version: number;
    revision: string;
    serial: number;
  } | null>(null);
  const decision = decisions.find((d) => d.invoiceLineId === selected);
  function inspect(id: string) {
    setSelected(id);
    setIntent(null);
    setReason("");
    setNotice("");
  }
  function prepare(action: "accept" | "reopen") {
    if (!decision) return;
    setIntent({
      action,
      version: decision.decisionVersion,
      revision: decision.supportRevision,
      serial: (intent?.serial ?? 0) + 1,
    });
    setReason("");
    setNotice("");
  }
  const stale =
    !!decision &&
    !!intent &&
    (intent.version !== decision.decisionVersion ||
      intent.revision !== decision.supportRevision);
  return (
    <section className="price-decisions">
      <h2>Justificaciones de diferencias</h2>
      <p className="muted">
        Aceptar una diferencia conserva los precios e importes originales y no
        completa las cantidades pendientes.
      </p>
      {decisions.length === 0 && <p>No hay líneas de factura registradas.</p>}
      <ul className="decision-list">
        {decisions.map((d) => (
          <li key={d.invoiceLineId}>
            <div>
              <strong>
                {d.current.invoiceReference} · {d.current.code}
              </strong>
              <p>{labels[d.state]}</p>
            </div>
            <button
              type="button"
              className="secondary"
              onClick={() => inspect(d.invoiceLineId)}
            >
              Inspeccionar {d.current.invoiceReference}
            </button>
          </li>
        ))}
      </ul>
      {decision && (
        <article
          className="decision-detail"
          aria-label="Detalle de la diferencia"
        >
          <h3>
            {decision.current.invoiceReference} · {decision.current.code}
          </h3>
          <p className="decision-state">
            <strong>{labels[decision.state]}</strong> · Versión de decisión{" "}
            {decision.decisionVersion} · Sustento {decision.supportRevision}
          </p>
          <div className="actions">
            <button type="button" className="secondary" onClick={reload}>
              Consultar información vigente
            </button>
            <button type="button" className="text-button" onClick={onDocuments}>
              Ver documentos de origen
            </button>
          </div>
          {decision.state === "annulled" && (
            <p className="notice">
              La factura original y sus fotografías permanecen consultables. Sus
              aceptaciones no tienen efecto en la conciliación activa y no se
              permiten nuevas aceptaciones ni reaperturas.
            </p>
          )}
          <h3>Información actual</h3>
          <Photograph value={decision.current} />
          {decision.latest && (
            <p className="notice">
              Última actuación:{" "}
              {decision.latest.action === "accepted"
                ? "aceptación"
                : "reapertura"}{" "}
              por {decision.latest.actor},{" "}
              {new Date(decision.latest.occurred_at).toLocaleString("es-ES")}.
              Motivo: {decision.latest.reason}
            </p>
          )}
          {decision.state === "review_required" && (
            <div className="notice">
              <strong>El sustento cambió después de la aceptación.</strong>
              <p>
                Recibida entonces: {decimal(decision.latest!.snapshot.received)}
                ; recibida actual: {decimal(decision.current.received)}.
                Facturada entonces:{" "}
                {decimal(decision.latest!.snapshot.invoiced)}; facturada actual:{" "}
                {decimal(decision.current.invoiced)}.
              </p>
              <ul>
                {decision.changesSinceAcceptance.map((c) => (
                  <li key={c.revision}>
                    Revisión {c.revision}:{" "}
                    {changeLabels[c.change_kind] ?? c.change_kind} {c.reference}
                    , {new Date(c.occurred_at).toLocaleString("es-ES")}.
                  </li>
                ))}
              </ul>
              <p>
                La fotografía histórica se conserva. Hace falta una nueva
                decisión justificada.
              </p>
            </div>
          )}
          {!readOnly &&
            user.role === "administracion" &&
            decision.state !== "no_difference" &&
            decision.state !== "annulled" && (
              <>
                <div className="actions">
                  {decision.state !== "accepted" && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => prepare("accept")}
                    >
                      Preparar aceptación con datos vigentes
                    </button>
                  )}
                  {decision.latest?.action === "accepted" && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => prepare("reopen")}
                    >
                      Preparar reapertura con datos vigentes
                    </button>
                  )}
                </div>
                {intent && (
                  <div className="decision-form">
                    <h3>
                      {intent.action === "accept"
                        ? "Aceptar diferencia con justificación"
                        : "Reabrir aceptación con motivo"}
                    </h3>
                    {stale && (
                      <p className="notice">
                        La información consultada cambió. El intento conserva
                        sus versiones y contenido. Consulta el estado y prepara
                        una nueva decisión consciente antes de modificarlo.
                      </p>
                    )}
                    <Operation
                      key={`${selected}:${intent.serial}`}
                      label={
                        intent.action === "accept"
                          ? "Aceptar diferencia"
                          : "Reabrir aceptación"
                      }
                      path={`/orders/${decision.current.orderId}/price-decisions/${decision.invoiceLineId}/${intent.action}`}
                      user={user}
                      data={{
                        reason,
                        expectedDecisionVersion: intent.version,
                        expectedSupportRevision: intent.revision,
                      }}
                      onDone={async () => {
                        setIntent(null);
                        setNotice(
                          "Resultado de la operación recibido. El estado vigente se obtiene mediante una nueva consulta.",
                        );
                        await reload();
                      }}
                    >
                      <label>
                        Motivo de la decisión
                        <textarea
                          aria-label="Motivo de la decisión"
                          required
                          maxLength={1000}
                          rows={4}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </label>
                      <small>
                        Obligatorio; máximo 1000 caracteres. Versiones del
                        intento: decisión {intent.version}, sustento{" "}
                        {intent.revision}.
                      </small>
                    </Operation>
                  </div>
                )}
              </>
            )}
          {user.role !== "administracion" && (
            <p className="muted">
              Tu perfil permite consultar las decisiones y su historial.
            </p>
          )}
          {notice && <p role="status">{notice}</p>}
          <h3>Historial de decisiones</h3>
          {decision.history.length === 0 ? (
            <p>Todavía no hay decisiones sobre esta línea.</p>
          ) : (
            <ol className="decision-history">
              {decision.history.map((a) => (
                <li key={a.id}>
                  <h4>
                    Versión {a.version} ·{" "}
                    {a.action === "accepted"
                      ? "Aceptación justificada"
                      : "Reapertura"}
                  </h4>
                  <p>
                    {a.actor} ·{" "}
                    {new Date(a.occurred_at).toLocaleString("es-ES")} · Sustento{" "}
                    {a.support_revision}
                  </p>
                  <p>
                    <strong>Motivo:</strong> {a.reason}
                  </p>
                  <details>
                    <summary>
                      Fotografía histórica de la actuación {a.version}
                    </summary>
                    <Photograph value={a.snapshot} />
                  </details>
                </li>
              ))}
            </ol>
          )}
        </article>
      )}
    </section>
  );
}
