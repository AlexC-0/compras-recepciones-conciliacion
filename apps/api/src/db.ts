import pg from "pg";
import type { PoolClient } from "pg";
import { Fault } from "./domain.ts";
export const marker = "compras-recepciones-conciliacion";
export function poolFor(url: string) {
  return new pg.Pool({
    connectionString: url,
    max: 12,
    options: "-c search_path=compras,public",
    connectionTimeoutMillis: 5000,
  });
}
export async function identity(
  pool: pg.Pool,
  purpose: "development" | "test",
  owner = false,
) {
  const {
    rows: [r],
  } = await pool.query(
    `SELECT current_database() db,current_user AS role,pg_get_userbyid(datdba) owner,host(inet_server_addr()) host,inet_server_port() port FROM pg_database WHERE datname=current_database()`,
  );
  const {
    rows: [m],
  } = await pool.query("SELECT marker,purpose FROM identity");
  if (
    r.db !== `compras_${purpose === "test" ? "test" : "dev"}` ||
    r.owner !== "compras_owner" ||
    r.role !== (owner ? "compras_owner" : "compras_runtime") ||
    r.host !== "127.0.0.1" ||
    r.port !== 55473 ||
    m?.marker !== marker ||
    m?.purpose !== purpose
  )
    throw new Error("Identidad de base de datos inesperada");
  return { ...r, ...m };
}
export async function transaction<T>(
  pool: pg.Pool,
  run: (c: PoolClient) => Promise<T>,
) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout='10s'");
    const out = await run(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export function databaseFault(error: unknown) {
  const code = (error as { code?: string }).code;
  if (code === "23505")
    return new Fault(
      409,
      "La referencia ya existe. Consulta el documento original.",
    );
  if (code === "23503" || code === "23514")
    return new Fault(400, "Las referencias o los datos no son válidos.");
  if (["40P01", "40001", "55P03"].includes(code ?? ""))
    return new Fault(
      409,
      "La operación está ocupada. Reintenta con la misma clave.",
    );
  return error;
}
