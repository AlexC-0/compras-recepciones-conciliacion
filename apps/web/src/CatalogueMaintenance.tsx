import { useEffect, useRef, useState } from "react";
import { api, ErrorView, Operation } from "./operations.tsx";
import type { User } from "./operations.tsx";
type Item = {
  id: string;
  name?: string;
  description?: string;
  code?: string;
  unit?: string;
  supplier_name?: string;
  active: boolean;
  available?: boolean;
  version: number;
};
type Page = { items: Item[]; page: number; total: number; totalPages: number };
type History = {
  id: string;
  version: number;
  actor: string;
  occurred_at: string;
  before_value: Item;
  after_value: Item;
};
function values(i: Item) {
  return `${i.name ?? i.description} · ${i.active ? "Activo" : "Inactivo"}`;
}
export function CatalogueMaintenance({
  user,
  suppliers,
  onChange,
}: {
  user: User;
  suppliers: { id: string; name: string }[];
  onChange: () => Promise<void>;
}) {
  const [kind, setKind] = useState("suppliers"),
    [q, setQ] = useState(""),
    [activity, setActivity] = useState("all"),
    [supplier, setSupplier] = useState(""),
    [page, setPage] = useState(1);
  const [result, setResult] = useState<Page>({
      items: [],
      total: 0,
      page: 1,
      totalPages: 1,
    }),
    [selected, setSelected] = useState<Item | null>(null),
    [current, setCurrent] = useState<Item | null>(null),
    [value, setValue] = useState(""),
    [history, setHistory] = useState<History[]>([]),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  const generation = useRef(0),
    selection = useRef(0);
  async function load() {
    const rev = ++generation.current;
    setBusy(true);
    try {
      const p = await api<Page>(
        `/${kind}?` +
          new URLSearchParams({
            paged: "1",
            q,
            activity,
            page: String(page),
            ...(kind === "products" && supplier
              ? { supplierId: supplier }
              : {}),
          }),
      );
      if (rev === generation.current) {
        setResult(p);
        setPage(p.page);
        setError(null);
      }
    } catch (e) {
      if (rev === generation.current) setError(e);
    } finally {
      if (rev === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [kind, q, activity, supplier, page]);
  useEffect(
    () => () => {
      selection.current++;
    },
    [],
  );
  async function choose(item: Item) {
    const rev = ++selection.current;
    try {
      const h = await api<History[]>(`/${kind}/${item.id}/history`);
      if (rev !== selection.current) return;
      setSelected(item);
      setCurrent(null);
      setValue(item.name ?? item.description ?? "");
      setHistory(h);
      setError(null);
    } catch (e) {
      if (rev === selection.current) setError(e);
    }
  }
  async function consult() {
    if (!selected) return;
    const rev = ++selection.current;
    try {
      const [all, h] = await Promise.all([
        api<Item[]>(`/${kind}`),
        api<History[]>(`/${kind}/${selected.id}/history`),
      ]);
      if (rev !== selection.current) return;
      setCurrent(all.find((i) => i.id === selected.id) ?? null);
      setHistory(h);
      setError(null);
    } catch (e) {
      if (rev === selection.current) setError(e);
    }
  }
  async function done() {
    await load();
    await consult();
    await onChange();
  }
  return (
    <section aria-busy={busy}>
      <h2>Mantenimiento del catálogo</h2>
      <p>
        El nombre del proveedor y la descripción pueden editarse. Proveedor de
        pertenencia, código y unidad identifican la referencia y permanecen
        estables. Para corregirlos, crea otra referencia y desactiva la
        anterior. Desactivar conserva la identidad, el código reservado y los
        acuerdos confirmados.
      </p>
      <div className="order-list-controls">
        <label>
          Elementos
          <select
            aria-label="Elementos"
            value={kind}
            onChange={(e) => {
              selection.current++;
              setKind(e.target.value);
              setSelected(null);
              setPage(1);
            }}
          >
            <option value="suppliers">Proveedores</option>
            <option value="products">Referencias</option>
          </select>
        </label>
        <label>
          Buscar en catálogo
          <input
            value={q}
            maxLength={160}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label>
          Actividad
          <select
            aria-label="Actividad"
            value={activity}
            onChange={(e) => {
              setActivity(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Todos</option>
            <option value="active">Activos propios</option>
            <option value="inactive">Inactivos propios</option>
            <option value="available">Disponibles efectivos</option>
          </select>
        </label>
        {kind === "products" && (
          <label>
            Proveedor de referencia
            <select
              aria-label="Proveedor de referencia"
              value={supplier}
              onChange={(e) => {
                setSupplier(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Todos</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <ErrorView error={error} />
      <p role="status">
        {result.total} resultados · Página {result.page} de {result.totalPages}
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Elemento</th>
              <th>Actividad propia</th>
              <th>Disponibilidad</th>
              <th>Versión</th>
              <th>Consulta</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((i) => (
              <tr key={i.id}>
                <td>
                  {i.name ?? `${i.code} · ${i.description}`}
                  <small>
                    {i.supplier_name} {i.unit}
                  </small>
                </td>
                <td>{i.active ? "Activo" : "Inactivo"}</td>
                <td>
                  {(i.available ?? i.active) ? "Disponible" : "No disponible"}
                </td>
                <td>{i.version}</td>
                <td>
                  <button className="secondary" onClick={() => void choose(i)}>
                    Consultar {i.name ?? i.code}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!result.items.length && <p>No hay elementos con estos filtros.</p>}
      <div className="actions">
        <button
          className="secondary"
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
        >
          Página anterior del catálogo
        </button>
        <button
          className="secondary"
          disabled={page >= result.totalPages}
          onClick={() => setPage((p) => p + 1)}
        >
          Página siguiente del catálogo
        </button>
      </div>
      {selected && (
        <div>
          <h3>Ficha de {selected.name ?? selected.code}</h3>
          <p>
            Identidad: {selected.id}. Versión preparada: {selected.version}.{" "}
            {selected.code} {selected.unit}
          </p>
          <Operation
            label="Guardar cambio de catálogo"
            method="PUT"
            path={`/${kind}/${selected.id}`}
            user={user}
            data={{
              version: selected.version,
              [kind === "suppliers" ? "name" : "description"]: value,
            }}
            onDone={done}
          >
            <label>
              {kind === "suppliers"
                ? "Nombre vigente propuesto"
                : "Descripción vigente propuesta"}
              <input
                required
                maxLength={kind === "suppliers" ? 160 : 240}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
          </Operation>
          <Operation
            label={
              selected.active ? "Desactivar elemento" : "Reactivar elemento"
            }
            method="PUT"
            path={`/${kind}/${selected.id}`}
            user={user}
            data={{ version: selected.version, active: !selected.active }}
            onDone={done}
          >
            <p>
              Estado preparado: {selected.active ? "activo" : "inactivo"}. Esta
              acción no modifica las marcas propias de otras referencias.
            </p>
          </Operation>
          <button className="secondary" onClick={() => void consult()}>
            Consultar catálogo vigente e historial
          </button>
          {current && (
            <div role="status">
              <p>
                Consulta vigente: {values(current)} · versión {current.version}.
                El intento preparado conserva sus datos y clave.
              </p>
              <button
                className="secondary"
                onClick={() => {
                  setSelected(current);
                  setValue(current.name ?? current.description ?? "");
                  setCurrent(null);
                }}
              >
                Preparar nueva decisión con estos valores
              </button>
            </div>
          )}
          <h3>Historial de mantenimiento</h3>
          {!history.length && <p>Sin actuaciones de mantenimiento.</p>}
          <ol className="timeline">
            {history.map((h) => (
              <li key={h.id}>
                <strong>
                  Versión {h.version} · {h.actor}
                </strong>
                <span>{new Date(h.occurred_at).toLocaleString("es-ES")}</span>
                <span>Anterior: {values(h.before_value)}</span>
                <span>Posterior: {values(h.after_value)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
