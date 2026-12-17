import { CatalogueMaintenance } from "./CatalogueMaintenance.tsx";
import React, { useEffect, useRef, useState } from "react";
import type { ReactNode, FormEvent } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import {
  api,
  ErrorView,
  Operation,
  decimal,
  money,
  roleNames,
} from "./operations.tsx";
import type { User } from "./operations.tsx";
import { PriceDecisions } from "./PriceDecisions.tsx";
import type { PriceDecision } from "./PriceDecisions.tsx";
import { Documents } from "./Documents.tsx";
import type { DocumentRecord } from "./Documents.tsx";
import { Lifecycle, orderStatusLabels } from "./Lifecycle.tsx";
import type { OrderLifecycle } from "./Lifecycle.tsx";
type Supplier = { id: string; name: string; active: boolean; version: number };
type Product = {
  id: string;
  supplier_id: string;
  active: boolean;
  version: number;
  available: boolean;
  code: string;
  description: string;
  unit: string;
};
type Summary = {
  id: string;
  number: string;
  supplier_name: string;
  status: string;
  version: number;
  total: string;
};
type Line = {
  id: string;
  product_id: string;
  code: string;
  description: string;
  unit: string;
  quantity: string;
  price: string;
  subtotal: string;
};
type Price = {
  documentId: string;
  reference: string;
  lineId: string;
  quantity: string;
  price: string;
  subtotal: string;
  expected: string;
  difference: string;
  priceMismatch: boolean;
};
type Balance = {
  orderLineId: string;
  ordered: string;
  received: string;
  invoiced: string;
  pendingReceipt: string;
  receivedUninvoiced: string;
  invoicedUnreceived: string;
  pendingInvoice: string;
  agreedPrice: string;
  prices: Price[];
};
type OrderPage = {
  suppliers: { id: string; name: string }[];
  items: Summary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
type Detail = Summary & {
  catalogue: null | {
    stale: boolean;
    available: boolean;
    saved: { supplier: number; products: Record<string, number> };
    versions: { supplier: number; products: Record<string, number> };
  };
  lifecycle: OrderLifecycle;
  supplier_id: string;
  lines: Line[];
  documents: DocumentRecord[];
  orderRevision: string;
  operationalTotals: { receivedValue: string; invoicedValue: string };
  documentLines: {
    id: string;
    document_id: string;
    order_line_id: string;
    quantity: string;
    price: string;
    subtotal: string;
  }[];
  reconciliation: Balance[];
  priceDecisions: PriceDecision[];
  events: { id: string; actor: string; action: string; occurred_at: string }[];
};
function Field({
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
        required={required}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={type === "password" ? "current-password" : "off"}
      />
    </label>
  );
}
function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <div className="login-brand">
        <span className="eyebrow">CONTROL DE COMPRAS</span>
        <h1>Compras, recepciones y conciliación</h1>
        <p>
          Del pedido al documento.
          <br />
          Cantidades y precios, siempre a la vista.
        </p>
        <div className="flow">
          Pedido <span>→</span> Recepción <span>→</span> Conciliación
        </div>
      </div>
      <section className="login-form">
        <h2>Acceso al espacio de trabajo</h2>
        <p>Introduce tu cuenta local autorizada.</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              onLogin(
                await api<User>("/login", "POST", { username, password }),
              );
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          <fieldset disabled={busy}>
            <Field label="Usuario" value={username} onChange={setUsername} />
            <Field
              label="Contraseña"
              value={password}
              onChange={setPassword}
              type="password"
            />
            <button>{busy ? "Accediendo…" : "Entrar"}</button>
          </fieldset>
          <ErrorView error={error} />
        </form>
        <small>Acceso limitado a Compras, Recepción y Administración.</small>
      </section>
    </main>
  );
}
function Catalog({
  user,
  suppliers,
  products,
  refresh,
}: {
  user: User;
  suppliers: Supplier[];
  products: Product[];
  refresh: () => Promise<void>;
}) {
  const [name, setName] = useState(""),
    [supplier, setSupplier] = useState(suppliers[0]?.id ?? ""),
    [code, setCode] = useState(""),
    [description, setDescription] = useState(""),
    [unit, setUnit] = useState("unidad");
  return (
    <>
      <div className="page-title">
        <div>
          <span className="eyebrow">CATÁLOGO</span>
          <h1>Proveedores y referencias</h1>
        </div>
        <span className="badge">Compras</span>
      </div>
      <CatalogueMaintenance
        user={user}
        suppliers={suppliers}
        onChange={refresh}
      />
      <div className="split">
        <section>
          <h2>Nuevo proveedor</h2>
          <Operation
            label="Crear proveedor"
            path="/suppliers"
            data={{ name }}
            user={user}
            onDone={async () => {
              setName("");
              await refresh();
            }}
          >
            <Field
              label="Nombre del proveedor"
              value={name}
              onChange={setName}
            />
          </Operation>
        </section>
        <section>
          <h2>Nueva referencia</h2>
          <Operation
            label="Crear referencia"
            path="/products"
            data={{ supplierId: supplier, code, description, unit }}
            user={user}
            onDone={async () => {
              setCode("");
              setDescription("");
              await refresh();
            }}
          >
            <label>
              Proveedor
              <select
                aria-label="Proveedor"
                required
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
              >
                <option value="">Selecciona proveedor</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-grid">
              <Field label="Código" value={code} onChange={setCode} />
              <Field label="Unidad de medida" value={unit} onChange={setUnit} />
            </div>
            <Field
              label="Descripción"
              value={description}
              onChange={setDescription}
            />
          </Operation>
        </section>
      </div>
    </>
  );
}
type DraftLine = { productId: string; quantity: string; price: string };
function OrderEditor({
  user,
  suppliers,
  products,
  order,
  onDone,
}: {
  user: User;
  suppliers: Supplier[];
  products: Product[];
  order?: Detail;
  onDone: (r: { id: string }) => Promise<void>;
}) {
  const [supplier, setSupplier] = useState(order?.supplier_id ?? ""),
    [lines, setLines] = useState<DraftLine[]>(
      order
        ? order.lines.map((l) => ({
            productId: l.product_id,
            quantity: l.quantity,
            price: l.price,
          }))
        : [{ productId: "", quantity: "", price: "" }],
    );
  const [catalogSuppliers, setCatalogSuppliers] = useState(suppliers),
    [catalogProducts, setCatalogProducts] = useState(products),
    [baseVersion, setBaseVersion] = useState(order?.version),
    [consultError, setConsultError] = useState<unknown>(null);
  async function consultCatalogue() {
    try {
      const [s, p] = await Promise.all([
        api<Supplier[]>("/suppliers"),
        api<Product[]>("/products"),
      ]);
      setCatalogSuppliers(s);
      setCatalogProducts(p);
      setConsultError(null);
    } catch (e) {
      setConsultError(e);
    }
  }
  const data = {
    supplierId: supplier,
    lines,
    catalogue: {
      supplier: catalogSuppliers.find((s) => s.id === supplier)?.version ?? 0,
      products: Object.fromEntries(
        lines
          .filter((l) => l.productId)
          .map((l) => [
            l.productId,
            catalogProducts.find((p) => p.id === l.productId)?.version ?? 0,
          ]),
      ),
    },
    ...(order ? { version: baseVersion } : {}),
  };
  const available = catalogProducts.filter(
    (p) =>
      p.supplier_id === supplier &&
      (p.available || lines.some((l) => l.productId === p.id)),
  );
  function change(i: number, key: keyof DraftLine, value: string) {
    setLines((ls) => ls.map((l, n) => (n === i ? { ...l, [key]: value } : l)));
  }
  return (
    <section>
      <h2>{order ? "Editar borrador" : "Nuevo pedido"}</h2>
      {order && (
        <div>
          <p>
            Fotografía guardada: {order.supplier_name} · versión {order.version}
            . Versión de edición preparada: {baseVersion}.
          </p>
          <ul>
            {order.lines.map((l) => (
              <li key={l.id}>
                {l.code} · {l.description} ({l.unit}) · cantidad {l.quantity} ·
                precio {l.price} EUR
              </li>
            ))}
          </ul>
          {order.version !== baseVersion && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setBaseVersion(order.version);
                setSupplier(order.supplier_id);
                setLines(
                  order.lines.map((l) => ({
                    productId: l.product_id,
                    quantity: l.quantity,
                    price: l.price,
                  })),
                );
              }}
            >
              Preparar nueva edición desde el borrador consultado
            </button>
          )}
        </div>
      )}
      <p className="muted">
        EUR · Cantidades con hasta 3 decimales · Precios con hasta 4 decimales.
        Usa punto decimal.
      </p>
      {order?.catalogue?.stale && (
        <p role="alert">
          El catálogo cambió desde el guardado. Consulta los valores actuales,
          compara con el acuerdo mostrado y guarda expresamente el borrador
          antes de confirmar.
        </p>
      )}
      <ErrorView error={consultError} />
      <button
        type="button"
        className="secondary"
        onClick={() => void consultCatalogue()}
      >
        Consultar valores actuales del catálogo
      </button>
      <Operation
        label={order ? "Guardar borrador" : "Crear borrador"}
        path={order ? `/orders/${order.id}` : "/orders"}
        method={order ? "PUT" : "POST"}
        data={data}
        user={user}
        onDone={async (r) => {
          if (baseVersion !== undefined) setBaseVersion(baseVersion + 1);
          await onDone(r);
        }}
      >
        <label>
          Proveedor
          <select
            aria-label="Proveedor"
            required
            value={supplier}
            onChange={(e) => {
              setSupplier(e.target.value);
              setLines([{ productId: "", quantity: "", price: "" }]);
            }}
          >
            <option value="">Selecciona proveedor</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id} disabled={!s.active}>
                {s.name}
                {!s.active ? " · Inactivo" : ""}
              </option>
            ))}
          </select>
        </label>
        {lines.map((l, i) => (
          <div className="line-editor" key={i}>
            <label>
              Referencia {i + 1}
              <select
                aria-label={`Referencia ${i + 1}`}
                required
                value={l.productId}
                onChange={(e) => change(i, "productId", e.target.value)}
              >
                <option value="">Selecciona referencia</option>
                {available.map((p) => (
                  <option key={p.id} value={p.id} disabled={!p.available}>
                    {p.code} · {p.description} ({p.unit})
                    {!p.available ? " · No disponible" : ""}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label={`Cantidad ${i + 1}`}
              value={l.quantity}
              onChange={(v) => change(i, "quantity", v)}
            />
            <Field
              label={`Precio unitario ${i + 1}`}
              value={l.price}
              onChange={(v) => change(i, "price", v)}
            />
            {lines.length > 1 && (
              <button
                className="secondary"
                type="button"
                onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))}
              >
                Quitar línea {i + 1}
              </button>
            )}
          </div>
        ))}
        {lines.length < 200 && (
          <button
            className="secondary"
            type="button"
            onClick={() =>
              setLines((ls) => [
                ...ls,
                { productId: "", quantity: "", price: "" },
              ])
            }
          >
            Añadir línea
          </button>
        )}
      </Operation>
    </section>
  );
}
function DocumentEditor({
  user,
  order,
  kind,
  onDone,
}: {
  user: User;
  order: Detail;
  kind: "receipt" | "invoice";
  onDone: () => Promise<void>;
}) {
  const [reference, setReference] = useState(""),
    [date, setDate] = useState(new Date().toLocaleDateString("en-CA")),
    [quantities, setQuantities] = useState<Record<string, string>>({}),
    [prices, setPrices] = useState<Record<string, string>>(
      Object.fromEntries(order.lines.map((l) => [l.id, l.price])),
    );
  const invoice = kind === "invoice";
  const lines = order.lines
    .filter((l) => (quantities[l.id] ?? "") !== "")
    .map((l) => ({
      orderLineId: l.id,
      quantity: quantities[l.id],
      ...(invoice ? { price: prices[l.id] } : {}),
    }));
  return (
    <section>
      <h2>
        {invoice ? "Registrar factura ficticia" : "Registrar recepción parcial"}
      </h2>
      {invoice && (
        <p className="notice">Documento ficticio sin validez fiscal.</p>
      )}
      <Operation
        label={invoice ? "Registrar factura ficticia" : "Registrar recepción"}
        path={`/orders/${order.id}/${invoice ? "invoices" : "receipts"}`}
        data={{
          supplierId: order.supplier_id,
          reference,
          documentDate: date,
          lines,
        }}
        user={user}
        onDone={async () => {
          setReference("");
          setQuantities({});
          await onDone();
        }}
      >
        <div className="form-grid">
          <Field
            label="Referencia documental"
            value={reference}
            onChange={setReference}
          />
          <Field
            label="Fecha del documento"
            value={date}
            onChange={setDate}
            type="date"
          />
        </div>
        <p className="muted">
          Deja vacías las líneas que no vas a registrar. Usa punto decimal.
        </p>
        {order.lines.map((l) => (
          <div className="line-editor" key={l.id}>
            <div>
              <strong>{l.code}</strong>
              <p>
                {l.description} · {l.unit}
              </p>
            </div>
            <Field
              required={false}
              label={`Cantidad ${l.code}`}
              value={quantities[l.id] ?? ""}
              onChange={(s) => setQuantities((q) => ({ ...q, [l.id]: s }))}
            />
            {invoice && (
              <Field
                label={`Precio ${l.code}`}
                value={prices[l.id]}
                onChange={(s) => setPrices((q) => ({ ...q, [l.id]: s }))}
              />
            )}
          </div>
        ))}
      </Operation>
    </section>
  );
}
function OrderDetail({
  user,
  order,
  products,
  suppliers,
  reload,
  onBack,
}: {
  user: User;
  order: Detail;
  products: Product[];
  suppliers: Supplier[];
  reload: () => Promise<void>;
  onBack: () => void;
}) {
  const [tab, setTab] = useState("balances");
  const terminal = ["cancelled", "closed"].includes(order.status);
  const quantitiesComplete = order.reconciliation.every(
    (l) => l.pendingReceipt === "0.000" && l.pendingInvoice === "0.000",
  );
  const differences = order.reconciliation
    .flatMap((l) => l.prices)
    .filter((l) => l.priceMismatch);
  return (
    <>
      <button className="text-button" onClick={onBack}>
        ← Volver a pedidos
      </button>
      <div className="page-title">
        <div>
          <span className="eyebrow">PEDIDO {order.number}</span>
          <h1>{order.supplier_name}</h1>
          <p className="muted">Versión {order.version} · EUR</p>
        </div>
        <span
          className={`badge ${order.status === "confirmed" ? "green" : ""}`}
        >
          {orderStatusLabels[order.status]}
        </span>
      </div>
      <div className="metrics">
        <div>
          <small>Importe del pedido</small>
          <strong>{money(order.total)}</strong>
        </div>
        <div>
          <small>Cantidades</small>
          <strong>{quantitiesComplete ? "Completas" : "Pendientes"}</strong>
        </div>
        <div>
          <small>Precios facturados activos</small>
          <strong>
            {differences.length
              ? `${differences.length} diferencia(s)`
              : "Sin diferencias activas"}
          </strong>
        </div>
      </div>
      <div className="actions">
        <button className="secondary" onClick={reload}>
          Consultar estado vigente
        </button>
      </div>
      <div
        hidden={order.status !== "draft" && tab !== "lifecycle" && !terminal}
      >
        <Lifecycle
          orderId={order.id}
          data={order.lifecycle}
          user={user}
          reload={reload}
        />
      </div>
      {terminal && (
        <p className="notice">
          Pedido {orderStatusLabels[order.status].toLowerCase()}: solo consulta.
          Puedes revisar documentos, justificaciones y el ciclo del pedido.
        </p>
      )}
      {order.status === "confirmed" && order.lifecycle.readyToClose && (
        <p className="notice">
          Preparado para cerrar. Hace falta el cierre explícito de Compras.
        </p>
      )}
      {order.status === "draft" && user.role === "compras" ? (
        <>
          <OrderEditor
            user={user}
            suppliers={suppliers}
            products={products}
            order={order}
            onDone={reload}
          />
          <section>
            <h2>Confirmación del pedido</h2>
            <p>
              Al confirmar se fijan proveedor, referencias, unidades, cantidades
              y precios.
            </p>
            <Operation
              label="Confirmar pedido"
              path={`/orders/${order.id}/confirm`}
              data={{ version: order.version }}
              user={user}
              onDone={reload}
            />
          </section>
        </>
      ) : (
        <>
          <nav className="tabs" aria-label="Detalle del pedido">
            {[
              ["balances", "Conciliación"],
              ["documents", "Documentos"],
              ["history", "Actividad"],
              ["lifecycle", "Ciclo del pedido"],
              ...(order.status === "confirmed" && user.role === "recepcion"
                ? [["receipt", "Nueva recepción"]]
                : []),
              ...(order.status === "confirmed" && user.role === "administracion"
                ? [["invoice", "Nueva factura"]]
                : []),
            ].map(([value, label]) => (
              <button
                key={value}
                className={tab === value ? "selected" : ""}
                aria-current={tab === value ? "page" : undefined}
                onClick={() => setTab(value)}
              >
                {label}
              </button>
            ))}
          </nav>

          {tab === "balances" && (
            <>
              <section>
                <h2>Conciliación de cantidades</h2>
                <p className="muted">
                  Solo documentos activos, acumulados por línea de pedido. Las
                  facturas no se asignan a una recepción concreta.
                </p>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Referencia",
                          "Pedida",
                          "Recibida",
                          "Facturada",
                          "Pendiente de recibir",
                          "Recibida pendiente de facturar",
                          "Facturada pendiente de recibir",
                        ].map((t) => (
                          <th key={t}>{t}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {order.reconciliation.map((b) => (
                        <tr key={b.orderLineId}>
                          <td>
                            <strong>
                              {
                                order.lines.find((l) => l.id === b.orderLineId)
                                  ?.code
                              }
                            </strong>
                            <small>
                              {
                                order.lines.find((l) => l.id === b.orderLineId)
                                  ?.unit
                              }
                            </small>
                          </td>
                          {[
                            b.ordered,
                            b.received,
                            b.invoiced,
                            b.pendingReceipt,
                            b.receivedUninvoiced,
                            b.invoicedUnreceived,
                          ].map((s, i) => (
                            <td key={i}>{decimal(s)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <section>
                <h2>Precios e importes activos</h2>
                {order.lines.map((l) => (
                  <div className="price-line" key={l.id}>
                    <h3>
                      {l.code} · {l.description}
                    </h3>
                    <p>
                      Precio acordado: <strong>{money(l.price)}</strong> ·
                      Subtotal pedido: {money(l.subtotal)}
                    </p>
                    {!order.reconciliation.find((b) => b.orderLineId === l.id)
                      ?.prices.length ? (
                      <p className="muted">
                        Sin facturas activas para esta línea.
                      </p>
                    ) : (
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              {[
                                "Factura / línea",
                                "Cantidad",
                                "Precio facturado",
                                "Subtotal",
                                "Esperado",
                                "Diferencia",
                                "Situación",
                              ].map((t) => (
                                <th key={t}>{t}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {order.reconciliation
                              .find((b) => b.orderLineId === l.id)
                              ?.prices.map((p) => (
                                <tr key={p.lineId}>
                                  <td>
                                    <button
                                      className="text-button"
                                      onClick={() => setTab("documents")}
                                    >
                                      {p.reference}
                                    </button>
                                    <small>{p.lineId}</small>
                                  </td>
                                  <td>{decimal(p.quantity)}</td>
                                  <td>{money(p.price)}</td>
                                  <td>{money(p.subtotal)}</td>
                                  <td>{money(p.expected)}</td>
                                  <td>{money(p.difference)}</td>
                                  <td>
                                    <span
                                      className={`badge ${p.priceMismatch ? "amber" : "green"}`}
                                    >
                                      {p.priceMismatch
                                        ? "Precio distinto"
                                        : "Precio acordado"}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </section>
              <PriceDecisions
                user={user}
                decisions={order.priceDecisions}
                readOnly={terminal}
                reload={reload}
                onDocuments={() => setTab("documents")}
              />
            </>
          )}
          {tab === "documents" && (
            <Documents
              order={order}
              user={user}
              reload={reload}
              onPrices={() => setTab("balances")}
            />
          )}
          {tab === "history" && (
            <section>
              <h2>Actividad del pedido</h2>
              <ol className="timeline">
                {order.events.map((e) => (
                  <li key={e.id}>
                    <strong>
                      {(
                        {
                          "order.create": "Pedido creado",
                          "order.edit": "Borrador actualizado",
                          "order.confirm": "Pedido confirmado",
                          "order.cancel": "Pedido cancelado",
                          "order.close": "Pedido cerrado",
                          "receipt.create": "Recepción registrada",
                          "invoice.create": "Factura ficticia registrada",
                          "receipt.annul": "Recepción anulada",
                          "invoice.annul": "Factura ficticia anulada",
                          "receipt.substitute":
                            "Recepción sustituta registrada",
                          "invoice.substitute":
                            "Factura ficticia sustituta registrada",
                          "price.accept":
                            "Diferencia aceptada con justificación",
                          "price.reopen": "Aceptación reabierta",
                        } as Record<string, string>
                      )[e.action.split(":")[0]] ?? e.action}
                    </strong>
                    <span>
                      {e.actor} ·{" "}
                      {new Date(e.occurred_at).toLocaleString("es-ES")}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {tab === "receipt" &&
            order.status === "confirmed" &&
            user.role === "recepcion" && (
              <DocumentEditor
                user={user}
                order={order}
                kind="receipt"
                onDone={reload}
              />
            )}
          {tab === "invoice" &&
            order.status === "confirmed" &&
            user.role === "administracion" && (
              <DocumentEditor
                user={user}
                order={order}
                kind="invoice"
                onDone={reload}
              />
            )}
        </>
      )}
    </>
  );
}
function Workspace({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => Promise<void>;
}) {
  const [view, setView] = useState("orders"),
    [suppliers, setSuppliers] = useState<Supplier[]>([]),
    [products, setProducts] = useState<Product[]>([]),
    [orders, setOrders] = useState<Summary[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState<unknown>(null),
    [loading, setLoading] = useState(false);
  const [supplierFilter, setSupplierFilter] = useState(""),
    [search, setSearch] = useState(""),
    [situation, setSituation] = useState("all"),
    [supplierOptions, setSupplierOptions] = useState<
      { id: string; name: string }[]
    >([]);
  const [statusFilter, setStatusFilter] = useState("all"),
    [page, setPage] = useState(1),
    [pageInput, setPageInput] = useState("1");
  const [pageInfo, setPageInfo] = useState({ total: 0, totalPages: 1 });
  const generation = useRef(0);
  async function refresh() {
    const revision = ++generation.current;
    setLoading(true);
    try {
      const [o, s, p] = await Promise.all([
        api<OrderPage>(
          "/orders?" +
            new URLSearchParams({
              status: statusFilter,
              page: String(page),
              pageSize: "20",
              q: search,
              situation,
              ...(supplierFilter ? { supplierId: supplierFilter } : {}),
            }),
        ),
        user.role === "compras"
          ? api<Supplier[]>("/suppliers")
          : Promise.resolve([]),
        user.role === "compras"
          ? api<Product[]>("/products")
          : Promise.resolve([]),
      ]);
      if (revision === generation.current) {
        if (page > o.totalPages) {
          setPage(o.totalPages);
          return;
        }
        setOrders(o.items);
        setSupplierOptions(o.suppliers);
        setPageInfo({ total: o.total, totalPages: o.totalPages });
        setSuppliers(s);
        setProducts(p);
        setError(null);
      }
    } catch (e) {
      if (revision === generation.current) setError(e);
    } finally {
      if (revision === generation.current) setLoading(false);
    }
  }
  async function open(key: string) {
    const revision = ++generation.current;
    setLoading(true);
    try {
      const d = await api<Detail>(`/orders/${key}`);
      if (revision === generation.current) {
        setSelected(key);
        setDetail(d);
        setView("detail");
        setError(null);
      }
    } catch (e) {
      if (revision === generation.current) setError(e);
    } finally {
      if (revision === generation.current) setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
    return () => {
      generation.current++;
    };
  }, [statusFilter, page, supplierFilter, search, situation]);
  useEffect(() => setPageInput(String(page)), [page]);
  return (
    <div className="app-shell">
      <aside>
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setView("orders");
            setSelected(null);
            void refresh();
          }}
        >
          <span className="brand-mark">C</span>
          <span>
            Compras, recepciones
            <br />y conciliación
          </span>
        </a>
        <span className="eyebrow nav-label">ESPACIO DE TRABAJO</span>
        <nav aria-label="Principal">
          <button
            className={view !== "catalog" ? "active" : ""}
            onClick={() => {
              setView("orders");
              setSelected(null);
              void refresh();
            }}
          >
            Pedidos y conciliación
          </button>
          {user.role === "compras" && (
            <button
              className={view === "catalog" ? "active" : ""}
              onClick={() => {
                setView("catalog");
                setSelected(null);
                void refresh();
              }}
            >
              Proveedores y referencias
            </button>
          )}
        </nav>
        <div className="sidebar-foot">
          Entorno local
          <br />
          <span>Documentos de demostración</span>
        </div>
      </aside>
      <div className="work-area">
        <header>
          <span>CONTROL OPERATIVO · EUR</span>
          <div>
            <strong>{user.name}</strong>
            <span className="badge">{roleNames[user.role]}</span>
            <button className="text-button" onClick={() => void onLogout()}>
              Cerrar sesión
            </button>
          </div>
        </header>
        <main aria-busy={loading}>
          <ErrorView error={error} />
          {loading && <p role="status">Consultando datos…</p>}
          {view === "catalog" && user.role === "compras" && (
            <Catalog
              user={user}
              suppliers={suppliers}
              products={products}
              refresh={refresh}
            />
          )}
          {view === "new" && (
            <>
              <div className="page-title">
                <h1>Preparar pedido</h1>
                <button className="secondary" onClick={() => setView("orders")}>
                  Volver
                </button>
              </div>
              <OrderEditor
                user={user}
                suppliers={suppliers}
                products={products}
                onDone={async (r) => open(r.id)}
              />
            </>
          )}
          {view === "orders" && (
            <>
              <div className="page-title">
                <div>
                  <span className="eyebrow">COMPRAS Y SEGUIMIENTO</span>
                  <h1>Pedidos</h1>
                  <p className="muted">
                    Consulta cada pedido, sus documentos y sus saldos.
                  </p>
                </div>
                {user.role === "compras" && (
                  <button onClick={() => setView("new")}>Nuevo pedido</button>
                )}
              </div>
              <section>
                <div className="section-title">
                  <h2>Listado de pedidos</h2>
                  <button
                    className="text-button"
                    onClick={() => void refresh()}
                  >
                    Actualizar
                  </button>
                </div>
                <div className="order-list-controls">
                  <label>
                    Buscar pedido o proveedor
                    <input
                      value={search}
                      maxLength={160}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                      }}
                    />
                  </label>
                  <label>
                    Proveedor del pedido
                    <select
                      aria-label="Proveedor del pedido"
                      value={supplierFilter}
                      onChange={(e) => {
                        setSupplierFilter(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="">
                        Todos los proveedores autorizados
                      </option>
                      {supplierOptions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Situación operativa
                    <select
                      aria-label="Situación operativa"
                      value={situation}
                      onChange={(e) => {
                        setSituation(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="all">Todas</option>
                      <option value="pending_receipt">
                        Pendiente de recibir
                      </option>
                      <option value="pending_invoice">
                        Pendiente de facturar
                      </option>
                      <option value="invoiced_unreceived">
                        Facturado pendiente de recepción
                      </option>
                      <option value="pending_price">
                        Diferencias pendientes de justificar o revisar
                      </option>
                      <option value="ready_to_close">
                        Preparado para cerrar
                      </option>
                    </select>
                  </label>
                  <label>
                    Estado del pedido
                    <select
                      aria-label="Estado del pedido"
                      value={statusFilter}
                      onChange={(e) => {
                        setStatusFilter(e.target.value);
                        setPage(1);
                        setPageInput("1");
                      }}
                    >
                      <option value="all">Todos</option>
                      {Object.entries(orderStatusLabels).map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <nav className="pagination" aria-label="Páginas de pedidos">
                    <button
                      className="secondary"
                      disabled={loading || page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Página anterior
                    </button>
                    <span aria-live="polite">
                      Página {page} de {pageInfo.totalPages} · {pageInfo.total}{" "}
                      pedidos
                    </span>
                    <button
                      className="secondary"
                      disabled={loading || page >= pageInfo.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Página siguiente
                    </button>
                  </nav>
                  <form
                    className="pagination-jump"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const n = Number(pageInput);
                      if (
                        Number.isInteger(n) &&
                        n >= 1 &&
                        n <= pageInfo.totalPages
                      )
                        setPage(n);
                    }}
                  >
                    <label>
                      Ir a página
                      <input
                        aria-label="Ir a página"
                        type="number"
                        min="1"
                        max={pageInfo.totalPages}
                        required
                        value={pageInput}
                        onChange={(e) => setPageInput(e.target.value)}
                      />
                    </label>
                    <button className="secondary" disabled={loading}>
                      Ir a página
                    </button>
                  </form>
                </div>
                {orders.length === 0 ? (
                  <div className="empty">
                    <h3>No hay pedidos con estos filtros</h3>
                    <p>
                      {user.role === "compras"
                        ? "Revisa proveedor, búsqueda, estado y situación. Si aún no hay pedidos, crea un proveedor y una referencia para prepararlos."
                        : "Revisa los filtros. Solo se muestran pedidos que llegaron a confirmarse por Compras."}
                    </p>
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Pedido</th>
                          <th>Proveedor</th>
                          <th>Estado</th>
                          <th>Total</th>
                          <th>Detalle</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orders.map((o) => (
                          <tr key={o.id}>
                            <td>#{o.number}</td>
                            <td>{o.supplier_name}</td>
                            <td>
                              <span
                                className={`badge ${o.status === "confirmed" ? "green" : ""}`}
                              >
                                {orderStatusLabels[o.status]}
                              </span>
                            </td>
                            <td>{money(o.total)}</td>
                            <td>
                              <button
                                className="text-button"
                                onClick={() => void open(o.id)}
                              >
                                Abrir pedido {o.number}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
          {view === "detail" && detail && selected && (
            <OrderDetail
              user={user}
              order={detail}
              products={products}
              suppliers={suppliers}
              reload={() => open(selected)}
              onBack={() => {
                setView("orders");
                setSelected(null);
                void refresh();
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
function App() {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let active = true;
    api<User>("/session")
      .then((u) => {
        if (active) setUser(u);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setReady(true);
      });
    const expired = () => {
      setUser(null);
      setError(new Error("La sesión ha caducado. Vuelve a acceder."));
    };
    window.addEventListener("session-expired", expired);
    return () => {
      active = false;
      window.removeEventListener("session-expired", expired);
    };
  }, []);
  if (!ready) return <p role="status">Comprobando sesión…</p>;
  return (
    <>
      <ErrorView error={error} />
      {user ? (
        <Workspace
          key={user.id}
          user={user}
          onLogout={async () => {
            try {
              await api("/logout", "POST", {}, user);
              setUser(null);
            } catch (e) {
              setError(e);
            }
          }}
        />
      ) : (
        <Login
          onLogin={(u) => {
            setError(null);
            setUser(u);
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
