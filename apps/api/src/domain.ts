import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { Decimal } from "decimal.js";
Decimal.set({ precision: 60, rounding: Decimal.ROUND_HALF_UP });
export const D = Decimal;
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = () => randomBytes(32).toString("hex");
export function passwordHash(password: string) {
  const salt = token();
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function passwordValid(password: string, encoded: string) {
  const [salt, key] = encoded.split(":");
  const actual = scryptSync(password, salt, 64);
  return timingSafeEqual(actual, Buffer.from(key, "hex"));
}
export class Fault extends Error {
  status: number;
  fields?: unknown;
  constructor(status: number, message: string, fields?: unknown) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}
export const id = z.uuid();
export const text = (max = 160) => z.string().trim().min(1).max(max);
export const version = z.number().int().positive();
function decimal(integer: number, scale: number, positive: boolean) {
  return z
    .string()
    .regex(
      new RegExp(`^(0|[1-9][0-9]{0,${integer - 1}})(\\.[0-9]{1,${scale}})?$`),
      "Decimal fuera de rango o precisión",
    )
    .refine(
      (s) => !positive || (/^[0-9]+(?:\.[0-9]+)?$/.test(s) && new D(s).gt(0)),
      "La cantidad debe ser positiva",
    );
}
export const quantity = decimal(9, 3, true),
  price = decimal(10, 4, false);
export const lineSchema = z.object({ productId: id, quantity, price }).strict();
export const orderSchema = z
  .object({
    supplierId: id,
    lines: z.array(lineSchema).min(1).max(200),
    catalogue: z
      .object({ supplier: version, products: z.record(id, version) })
      .strict()
      .optional(),
  })
  .strict();
export const editSchema = orderSchema.extend({ version });
export const confirmSchema = z.object({ version }).strict();
export const supplierSchema = z.object({ name: text() }).strict();
export const productSchema = z
  .object({
    supplierId: id,
    code: text(60),
    description: text(240),
    unit: text(30),
  })
  .strict();
export const documentSchema = z
  .object({
    supplierId: id,
    reference: z
      .string()
      .min(1)
      .max(120)
      .refine((s) => s.trim().length > 0, "Referencia obligatoria"),
    documentDate: z.iso.date(),
    lines: z
      .array(
        z
          .object({ orderLineId: id, quantity, price: price.optional() })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();
export const subtotal = (q: string, p: string) => new D(q).mul(p).toFixed(2);
export const total = (lines: { subtotal: string }[]) =>
  lines.reduce((s, l) => s.plus(l.subtotal), new D(0)).toFixed(2);
export const normalize = (s: string) => s.trim().toUpperCase();
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new Fault(
      400,
      "Revisa los campos indicados.",
      result.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    );
  return result.data;
}
export function unique(values: string[]) {
  if (new Set(values).size !== values.length)
    throw new Fault(
      400,
      "No repitas una referencia o línea dentro del documento.",
    );
}
