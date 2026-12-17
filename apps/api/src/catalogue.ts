import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Fault, id, version, text, parse } from "./domain.ts";
export const catalogueVersion = z
  .object({ supplier: version, products: z.record(id, version) })
  .strict();
export const catalogueQuery = z
  .object({
    paged: z.literal("1").optional(),
    q: z.string().trim().max(160).default(""),
    activity: z.enum(["all", "active", "inactive", "available"]).default("all"),
    supplierId: id.optional(),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export const supplierChange = z
  .object({ version, name: text().optional(), active: z.boolean().optional() })
  .strict()
  .refine((b) => b.name !== undefined || b.active !== undefined);
export const productChange = z
  .object({
    version,
    description: text(240).optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((b) => b.description !== undefined || b.active !== undefined);
export async function catalogueSnapshot(
  c: PoolClient,
  supplierId: string,
  productIds: string[],
  lock = false,
) {
  const supplier = (
    await c.query(
      "SELECT * FROM suppliers WHERE id=$1" + (lock ? " FOR SHARE" : ""),
      [supplierId],
    )
  ).rows[0];
  const products = (
    await c.query(
      "SELECT * FROM products WHERE id=ANY($1::uuid[]) ORDER BY id" +
        (lock ? " FOR SHARE" : ""),
      [productIds],
    )
  ).rows;
  if (!supplier) throw new Fault(400, "Proveedor no encontrado.");
  if (
    products.length !== new Set(productIds).size ||
    products.some((p) => p.supplier_id !== supplierId)
  )
    throw new Fault(400, "La referencia no pertenece al proveedor del pedido.");
  return {
    supplier,
    products,
    versions: {
      supplier: supplier.version,
      products: Object.fromEntries(products.map((p) => [p.id, p.version])),
    },
    available: supplier.active && products.every((p) => p.active),
  };
}
export function sameVersions(a: unknown, b: unknown) {
  const canonical = (x: any) =>
    JSON.stringify({
      supplier: x?.supplier,
      products: Object.entries(x?.products ?? {}).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    });
  return canonical(a) === canonical(b);
}
export async function draftCatalogue(
  c: PoolClient,
  orderId: string,
  supplierId: string,
  productIds: string[],
  lock = false,
) {
  const current = await catalogueSnapshot(c, supplierId, productIds, lock);
  const saved = (
    await c.query("SELECT * FROM draft_catalogue WHERE order_id=$1", [orderId])
  ).rows[0];
  const expected = saved
    ? { supplier: saved.supplier_version, products: saved.product_versions }
    : null;
  return {
    ...current,
    saved: expected,
    stale: !sameVersions(current.versions, expected),
  };
}
export async function maintainCatalogue(
  c: PoolClient,
  kind: "supplier" | "product",
  key: string,
  body: any,
  actor: string,
  operation: string,
) {
  const table = kind === "supplier" ? "suppliers" : "products",
    field = kind === "supplier" ? "name" : "description";
  if (kind === "product") {
    const p = (
      await c.query("SELECT supplier_id FROM products WHERE id=$1", [key])
    ).rows[0];
    if (!p) throw new Fault(404, "Referencia no encontrada.");
    await c.query("SELECT id FROM suppliers WHERE id=$1 FOR SHARE", [
      p.supplier_id,
    ]);
  }
  const previous = (
    await c.query(`SELECT * FROM ${table} WHERE id=$1 FOR UPDATE`, [key])
  ).rows[0];
  if (!previous) throw new Fault(404, "Elemento de catálogo no encontrado.");
  if (previous.version !== body.version)
    throw new Fault(
      409,
      "El catálogo cambió. Consulta los valores actuales y decide expresamente otra modificación.",
    );
  const value = body[field] ?? previous[field],
    active = body.active ?? previous.active;
  if (value === previous[field] && active === previous.active)
    throw new Fault(409, "No hay cambios que guardar.");
  const next = (
    await c.query(
      `UPDATE ${table} SET ${field}=$2,active=$3,version=version+1 WHERE id=$1 RETURNING *`,
      [key, value, active],
    )
  ).rows[0];
  await c.query(
    "INSERT INTO catalogue_changes(id,entity_kind,entity_id,version,actor_id,operation_id,before_value,after_value) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [randomUUID(), kind, key, next.version, actor, operation, previous, next],
  );
  return {
    id: key,
    detail: { before: previous, after: next },
    response: { version: next.version },
  };
}
export async function catalogueList(
  c: PoolClient,
  kind: "supplier" | "product",
  input: unknown,
) {
  const q = parse(catalogueQuery, input),
    product = kind === "product";
  const from = product
    ? "products x JOIN suppliers s ON s.id=x.supplier_id"
    : "suppliers x";
  const available = product ? "x.active AND s.active" : "x.active";
  const where = `($1='all' OR ($1='active' AND x.active) OR ($1='inactive' AND NOT x.active) OR ($1='available' AND ${available})) AND ($2='' OR strpos(lower(${product ? "x.code||' '||x.description" : "x.name"}),lower($2))>0) ${product ? "AND ($3::uuid IS NULL OR x.supplier_id=$3)" : ""}`;
  const args: unknown[] = [
    q.activity,
    q.q,
    ...(product ? [q.supplierId ?? null] : []),
  ];
  const n = (
    await c.query(
      "SELECT count(*)::int n FROM " + from + " WHERE " + where,
      args,
    )
  ).rows[0].n;
  const pages = Math.max(1, Math.ceil(n / q.pageSize)),
    page = Math.min(q.page, pages),
    sort = product ? "x.code,x.id" : "x.name,x.id";
  const select = product
    ? "x.*,s.name supplier_name,s.active supplier_active,(x.active AND s.active) available"
    : "x.*";
  const items = (
    await c.query(
      `SELECT ${select} FROM ${from} WHERE ${where} ORDER BY ${sort}` +
        (q.paged
          ? ` LIMIT $${args.length + 1} OFFSET $${args.length + 2}`
          : ""),
      q.paged ? [...args, q.pageSize, (page - 1) * q.pageSize] : args,
    )
  ).rows;
  return q.paged
    ? { items, total: n, page, totalPages: pages, pageSize: q.pageSize }
    : items;
}
