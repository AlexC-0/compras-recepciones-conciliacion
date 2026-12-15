import { useState } from "react";
import { Operation, decimal, money } from "./operations.tsx";
import type { User } from "./operations.tsx";
export const orderStatusLabels: Record<string, string> = {
  draft: "Borrador",
  confirmed: "Confirmado",
  cancelled: "Cancelado",
  closed: "Cerrado",
};
type Quantity = {
  order_line_id: string;
  code: string;
  unit: string;
  ordered: string;
  received: string;
  invoiced: string;
  support_revision: string;
};
type Price = {
  invoice_line_id: string;
  reference: string;
  price_mismatch: boolean;
  agreed_price: string;
  invoiced_price: string;
  valid: boolean;
  decision_id: string | null;
  decision_version: number | null;
  support_revision: string;
};
type Snapshot = {
  lines: Quantity[];
  prices: Price[];
  activeDocuments: {
    id: string;
    reference: string;
    kind: string;
    total: string;
  }[];
};
export type OrderLifecycle = {
  revision: string;
  status: string;
  readyToClose: boolean;
  canCancel: boolean;
  blockers: string[];
  cancellationBlockers: string[];
  lines: Quantity[];
  prices: Price[];
  terminal: null | {
    id: string;
    to_status: string;
    from_status: string;
    actor: string;
    occurred_at: string;
    reason: string | null;
    operation_id: string;
    snapshot: Snapshot;
  };
};
export function Lifecycle({
  orderId,
  data,
  user,
  reload,
}: {
  orderId: string;
  data: OrderLifecycle;
  user: User;
  reload: () => Promise<void>;
}) {
  const [intent, setIntent] = useState<{
    action: "cancel" | "close";
    revision: string;
    serial: number;
  } | null>(null);
  const [reason, setReason] = useState(""),
    [notice, setNotice] = useState(""),
    [consulting, setConsulting] = useState(false);
  const terminal = !!data.terminal;
  const stale = !!intent && intent.revision !== data.revision;
  async function consult() {
    setConsulting(true);
    try {
      await reload();
    } finally {
      setConsulting(false);
    }
  }
  function prepare(action: "cancel" | "close") {
    setIntent({
      action,
      revision: data.revision,
      serial: (intent?.serial ?? 0) + 1,
    });
    setReason("");
    setNotice("");
  }
  const quantities = data.terminal ? data.terminal.snapshot.lines : data.lines;
  const prices = data.terminal ? data.terminal.snapshot.prices : data.prices;
  return (
    <section className="order-lifecycle">
      <h2>Ciclo del pedido</h2>
      <p className="lifecycle-state">
        <strong>{orderStatusLabels[data.status]}</strong>
        {data.status === "confirmed" &&
          data.readyToClose &&
          " · Preparado para cerrar"}
      </p>
      {terminal ? (
        <div className="notice">
          <strong>Pedido terminal: solo consulta</strong>
          <p>
            {data.terminal!.actor} ·{" "}
            {new Date(data.terminal!.occurred_at).toLocaleString("es-ES")}
          </p>
          {data.terminal!.reason && <p>Motivo: {data.terminal!.reason}</p>}
          <small>Operación: {data.terminal!.operation_id}</small>
          <p>
            Se conservan acuerdo, documentos, justificaciones e historial. No se
            puede reactivar ni modificar su conciliación.
          </p>
        </div>
      ) : (
        <>
          <h3>Requisitos de cierre</h3>
          {data.readyToClose ? (
            <p className="notice">
              Cantidades completas y precios coincidentes o aceptados con
              sustento vigente. El pedido permanece confirmado hasta cerrar
              expresamente.
            </p>
          ) : (
            <ul className="closing-blockers">
              {data.blockers.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          )}
          {!data.canCancel && (
            <p className="notice">
              Cancelación bloqueada: {data.cancellationBlockers.join(" ")}
            </p>
          )}
        </>
      )}
      <h3>
        {data.terminal?.to_status === "closed"
          ? "Criterios comprobados al cierre"
          : data.terminal
            ? "Cantidades y saldos al cancelar"
            : "Cantidades activas para el cierre"}
      </h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {[
                "Referencia",
                "Pedida",
                "Recibida neta",
                "Facturada neta",
                "Sustento",
              ].map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {quantities.map((l) => (
              <tr key={l.order_line_id}>
                <td>{l.code}</td>
                <td>{decimal(l.ordered)}</td>
                <td>{decimal(l.received)}</td>
                <td>{decimal(l.invoiced)}</td>
                <td>{l.support_revision}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {prices.filter((p) => p.price_mismatch).length > 0 ? (
        <ul className="closing-prices">
          {prices
            .filter((p) => p.price_mismatch)
            .map((p) => (
              <li key={p.invoice_line_id}>
                {p.reference}: acordado {money(p.agreed_price)}, facturado{" "}
                {money(p.invoiced_price)}.{" "}
                {p.valid
                  ? "Diferencia aceptada vigente"
                  : "Diferencia que bloquea el cierre"}
                .{" "}
                {p.decision_id && (
                  <>
                    Decisión {p.decision_version}, sustento {p.support_revision}
                    .
                  </>
                )}
              </li>
            ))}
        </ul>
      ) : (
        <p>No hay diferencias de precio activas.</p>
      )}
      {data.terminal?.to_status === "closed" && (
        <details>
          <summary>Documentos que respaldaron el cierre</summary>
          <ul>
            {data.terminal.snapshot.activeDocuments.map((d) => (
              <li key={d.id}>
                {d.kind === "receipt" ? "Recepción" : "Factura ficticia"} ·{" "}
                {d.reference} · {money(d.total)}
              </li>
            ))}
          </ul>
        </details>
      )}
      <button
        type="button"
        className="secondary"
        onClick={consult}
        disabled={consulting}
      >
        Consultar ciclo vigente
      </button>
      {!terminal && user.role === "compras" && (
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={consulting}
            onClick={() => prepare("cancel")}
          >
            Preparar cancelación con datos vigentes
          </button>
          {data.status === "confirmed" && (
            <button
              type="button"
              className="secondary"
              disabled={consulting}
              onClick={() => prepare("close")}
            >
              Preparar cierre con datos vigentes
            </button>
          )}
        </div>
      )}
      {intent && user.role === "compras" && (
        <div className="lifecycle-form">
          <h3>
            {intent.action === "cancel"
              ? "Cancelar pedido con motivo"
              : "Confirmar cierre operativo"}
          </h3>
          {stale && (
            <p className="notice">
              El pedido o sus decisiones han cambiado. El intento conserva sus
              datos. Consulta el estado y prepara conscientemente otra
              operación.
            </p>
          )}
          {terminal && (
            <p className="notice">
              Puedes recuperar el resultado de un intento anterior con su misma
              clave. Esto no modifica ni reactiva el pedido.
            </p>
          )}
          <Operation
            key={intent.serial}
            user={user}
            path={`/orders/${orderId}/${intent.action}`}
            label={
              terminal
                ? "Recuperar resultado del intento"
                : intent.action === "cancel"
                  ? "Confirmar cancelación"
                  : "Cerrar pedido explícitamente"
            }
            data={{
              expectedRevision: intent.revision,
              confirm: true,
              ...(intent.action === "cancel" ? { reason } : {}),
            }}
            onDone={async () => {
              setIntent(null);
              setNotice(
                "Resultado de la operación original recibido. El estado vigente procede de una nueva consulta.",
              );
              await reload();
            }}
          >
            {intent.action === "cancel" ? (
              <>
                <p>
                  La cancelación conserva el acuerdo y el historial. Solo se
                  permite sin documentos activos y no se puede deshacer.
                </p>
                <label>
                  Motivo de cancelación
                  <textarea
                    aria-label="Motivo de cancelación"
                    required
                    maxLength={1000}
                    rows={3}
                    disabled={terminal}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
              </>
            ) : (
              <p>
                Se cerrará expresamente con las cantidades y decisiones
                comprobadas. Las diferencias aceptadas conservan los precios
                originales. El cierre no se puede deshacer.
              </p>
            )}
            <label className="confirm-annulment">
              <input
                type="checkbox"
                required
                aria-label="Confirmo la transición terminal del pedido"
              />{" "}
              Confirmo la transición terminal del pedido.
            </label>
          </Operation>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
