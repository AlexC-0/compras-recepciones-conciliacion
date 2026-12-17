import { useRef, useState } from "react";
import type { ReactNode, FormEvent } from "react";
export type User = {
  id: string;
  username: string;
  name: string;
  role: string;
  csrf: string;
};
class ApiError extends Error {
  status: number;
  fields: { path: string; message: string }[];
  constructor(
    status: number,
    b: { error?: string; fields?: { path: string; message: string }[] },
  ) {
    super(b.error ?? "No se pudo completar la solicitud.");
    this.status = status;
    this.fields = b.fields ?? [];
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  user?: User,
  key?: string,
): Promise<T> {
  const response = await fetch("/api" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Compras-Request": "1",
      ...(user ? { "X-CSRF-Token": user.csrf } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== "/login")
      window.dispatchEvent(new Event("session-expired"));
    throw new ApiError(response.status, data);
  }
  return data;
}
export const decimal = (s: string) => s.replace(".", ",");
export const money = (s: string) => `${decimal(s)} EUR`;
export const roleNames: Record<string, string> = {
  compras: "Compras",
  recepcion: "Recepción",
  administracion: "Administración",
};
export function ErrorView({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="error" role="alert">
      <strong>
        {error instanceof Error
          ? error.message
          : "No se pudo conectar. Reintenta la operación."}
      </strong>
      {error instanceof ApiError && error.fields.length > 0 && (
        <ul>
          {error.fields.map((f, i) => (
            <li key={i}>
              {f.path}: {f.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
export function Operation({
  label,
  path,
  method = "POST",
  data,
  user,
  onDone,
  children,
}: {
  label: string;
  path: string;
  method?: string;
  data: unknown;
  user: User;
  onDone: (value: { id: string }) => void | Promise<void>;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [pending, setPending] = useState(false);
  const attempt = useRef<{
    key: string;
    body: string;
    path: string;
    method: string;
  } | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = JSON.stringify(data);
    if (
      attempt.current &&
      (attempt.current.body !== body ||
        attempt.current.path !== path ||
        attempt.current.method !== method)
    ) {
      setError(
        new Error(
          "Hay un intento pendiente con otros datos. Consulta el estado vigente y descarta ese intento antes de iniciar uno nuevo.",
        ),
      );
      return;
    }
    if (!attempt.current)
      attempt.current = { key: crypto.randomUUID(), body, path, method };
    setBusy(true);
    setError(null);
    setPending(true);
    try {
      const result = await api<{ id: string }>(
        path,
        method,
        JSON.parse(attempt.current.body),
        user,
        attempt.current.key,
      );
      attempt.current = null;
      setPending(false);
      await onDone(result);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        {children}
        <div className="actions">
          <button type="submit">{busy ? "Guardando…" : label}</button>
          {pending && !busy && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                attempt.current = null;
                setPending(false);
                setError(null);
              }}
            >
              Descartar intento tras consultar el estado
            </button>
          )}
        </div>
      </fieldset>
      <ErrorView error={error} />
    </form>
  );
}
