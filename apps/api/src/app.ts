import {
  catalogueList,
  catalogueSnapshot,
  draftCatalogue,
  sameVersions,
  maintainCatalogue,
  supplierChange,
  productChange,
} from "./catalogue.ts";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { resolve } from "node:path";
import {
  D,
  Fault,
  hash,
  token,
  passwordValid,
  passwordHash,
  id,
  parse,
  supplierSchema,
  productSchema,
  orderSchema,
  editSchema,
  confirmSchema,
  documentSchema,
  unique,
  normalize,
  subtotal,
  total,
} from "./domain.ts";
import { transaction, databaseFault } from "./db.ts";
import { z } from "zod";
import {
  priceDecisions,
  decidePrice,
  decisionSchema,
} from "./price-decisions.ts";
import {
  createDocument,
  annulDocument,
  annulmentSchema,
  substitutionSchema,
  orderRevision,
} from "./documents.ts";
import {
  lifecycle,
  transitionOrder,
  assertOperational,
  listingSchema,
  cancellationSchema,
  closingSchema,
} from "./order-lifecycle.ts";
type Auth = {
  id: string;
  username: string;
  display_name: string;
  role: string;
  csrf: string;
};
type Options = {
  origin: string;
  secureCookie?: boolean;
  staticDir?: string;
  loginLimit?: number;
  beforeCommit?: (client: PoolClient) => Promise<void>;
};
const roles = {
  purchase: ["compras"],
  receipt: ["recepcion"],
  invoice: ["administracion"],
  read: ["compras", "recepcion", "administracion"],
};
export function createApp(pool: Pool, options: Options) {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          connectSrc: ["'self'"],
          imgSrc: ["'self'", "data:"],
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
  app.use(express.json({ limit: "192kb" }));
  const dummy = passwordHash(token());
  const cookie = (req: Request) => {
    const s = req.headers.cookie
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("compras_session="))
      ?.slice(16);
    return s && /^[a-f0-9]{64}$/.test(s) ? hash(s) : null;
  };
  const publicUser = (a: Auth) => ({
    id: a.id,
    username: a.username,
    name: a.display_name,
    role: a.role,
    csrf: a.csrf,
  });
  async function auth(
    c: Pool | PoolClient,
    req: Request,
    allowed = roles.read,
    lock = false,
  ): Promise<Auth> {
    const h = cookie(req);
    if (!h) throw new Fault(401, "Inicia sesión para continuar.");
    const {
      rows: [a],
    } = await c.query(
      lock
        ? "SELECT * FROM lock_session($1)"
        : "SELECT u.id,u.username,u.display_name,u.role,s.csrf FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>clock_timestamp() AND u.active",
      [h],
    );
    if (!a)
      throw new Fault(401, "La sesión ha caducado. Inicia sesión de nuevo.");
    if (!allowed.includes(a.role))
      throw new Fault(403, "Tu perfil no permite esta operación.");
    return a;
  }
  function origin(req: Request) {
    if (
      req.get("Origin") !== options.origin ||
      req.get("X-Compras-Request") !== "1"
    )
      throw new Fault(403, "Solicitud no autorizada.");
  }
  async function mutate(
    req: Request,
    allowed: string[],
    scope: string,
    body: unknown,
    orderId: string | null,
    work: (
      c: PoolClient,
      a: Auth,
      operationId: string,
    ) => Promise<{
      id: string;
      detail: unknown;
      response?: Record<string, unknown>;
    }>,
  ) {
    origin(req);
    const actor = await auth(pool, req, allowed);
    if (req.get("X-CSRF-Token") !== actor.csrf)
      throw new Fault(403, "La protección de la sesión no es válida.");
    const key = parse(id, req.get("Idempotency-Key"));
    const fingerprint = hash(JSON.stringify(body));
    return transaction(pool, async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `${actor.id}:${scope}:${key}`,
      ]);
      if (orderId) {
        const { rowCount } = await c.query(
          "SELECT id FROM orders WHERE id=$1 FOR UPDATE",
          [orderId],
        );
        if (!rowCount) throw new Fault(404, "Pedido no encontrado.");
      }
      const current = await auth(c, req, allowed, true);
      if (req.get("X-CSRF-Token") !== current.csrf)
        throw new Fault(403, "La protección de la sesión no es válida.");
      const {
        rows: [saved],
      } = await c.query(
        "SELECT fingerprint,result FROM receipts WHERE actor_id=$1 AND operation=$2 AND key=$3",
        [actor.id, scope, key],
      );
      if (saved) {
        if (saved.fingerprint !== fingerprint)
          throw new Fault(409, "La clave ya se utilizó con otro contenido.");
        await auth(c, req, allowed);
        req.res?.setHeader("Idempotency-Replayed", "true");
        return saved.result;
      }
      if (orderId) await assertOperational(c, orderId, current.role);
      const operation = randomUUID();
      const result = await work(c, current, operation);
      await c.query(
        "INSERT INTO events(id,actor_id,action,entity_id,operation_id,detail) VALUES($1,$2,$3,$4,$5,$6)",
        [
          randomUUID(),
          actor.id,
          scope,
          result.id,
          operation,
          JSON.stringify(result.detail),
        ],
      );
      const response = { id: result.id, ...result.response };
      await c.query("INSERT INTO receipts VALUES($1,$2,$3,$4,$5)", [
        actor.id,
        scope,
        key,
        fingerprint,
        JSON.stringify(response),
      ]);
      if (options.beforeCommit) await options.beforeCommit(c);
      await auth(c, req, allowed);
      return response;
    });
  }
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.post(
    "/api/login",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: options.loginLimit ?? 30,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        error: "Demasiados intentos. Espera antes de volver a acceder.",
      },
    }),
    async (req, res) => {
      origin(req);
      const body = parse(
        z
          .object({
            username: z.string().min(1).max(100),
            password: z.string().min(1).max(256),
          })
          .strict(),
        req.body,
      );
      const {
        rows: [u],
      } = await pool.query(
        "SELECT id,password_hash,active FROM users WHERE username=$1",
        [body.username],
      );
      const valid = passwordValid(body.password, u?.password_hash ?? dummy);
      if (!u?.active || !valid)
        throw new Fault(401, "Usuario o contraseña incorrectos.");
      const secret = token(),
        csrf = token();
      await pool.query(
        "INSERT INTO sessions VALUES($1,$2,$3,clock_timestamp()+interval '8 hours')",
        [hash(secret), u.id, csrf],
      );
      res.cookie("compras_session", secret, {
        httpOnly: true,
        sameSite: "strict",
        secure: options.secureCookie ?? false,
        maxAge: 8 * 60 * 60 * 1000,
        path: "/",
      });
      res.json(
        publicUser(
          await auth(pool, {
            ...req,
            headers: { ...req.headers, cookie: `compras_session=${secret}` },
          } as Request),
        ),
      );
    },
  );
  app.get("/api/session", async (req, res) =>
    res.json(publicUser(await auth(pool, req))),
  );
  app.post("/api/logout", async (req, res) => {
    origin(req);
    const a = await auth(pool, req);
    if (a.csrf !== req.get("X-CSRF-Token"))
      throw new Fault(403, "La protección de la sesión no es válida.");
    await pool.query("DELETE FROM sessions WHERE token_hash=$1", [cookie(req)]);
    res.clearCookie("compras_session", {
      httpOnly: true,
      sameSite: "strict",
      secure: options.secureCookie ?? false,
      path: "/",
    });
    res.json({ ok: true });
  });
  app.get("/api/suppliers", async (req, res) => {
    await auth(pool, req, roles.purchase);
    res.json(
      await transaction(pool, async (c) => {
        await c.query(
          "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
        );
        return catalogueList(c, "supplier", req.query);
      }),
    );
  });
  app.post("/api/suppliers", async (req, res) => {
    await auth(pool, req, roles.purchase);
    const b = parse(supplierSchema, req.body);
    res.status(201).json(
      await mutate(
        req,
        roles.purchase,
        "supplier.create",
        b,
        null,
        async (c) => {
          const key = randomUUID();
          await c.query("INSERT INTO suppliers(id,name) VALUES($1,$2)", [
            key,
            b.name,
          ]);
          return { id: key, detail: b };
        },
      ),
    );
  });
  app.get("/api/products", async (req, res) => {
    await auth(pool, req, roles.purchase);
    res.json(
      await transaction(pool, async (c) => {
        await c.query(
          "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
        );
        return catalogueList(c, "product", req.query);
      }),
    );
  });
  app.post("/api/products", async (req, res) => {
    await auth(pool, req, roles.purchase);
    const b = parse(productSchema, req.body);
    res.status(201).json(
      await mutate(
        req,
        roles.purchase,
        "product.create",
        b,
        null,
        async (c) => {
          const key = randomUUID();
          await c.query(
            "INSERT INTO products(id,supplier_id,code,description,unit) VALUES($1,$2,$3,$4,$5)",
            [key, b.supplierId, normalize(b.code), b.description, b.unit],
          );
          return { id: key, detail: b };
        },
      ),
    );
  });
  for (const [suffix, kind, schema] of [
    ["suppliers", "supplier", supplierChange],
    ["products", "product", productChange],
  ] as const) {
    app.put("/api/" + suffix + "/:id", async (req, res) => {
      await auth(pool, req, roles.purchase);
      const key = parse(id, req.params.id),
        body = parse(schema, req.body);
      res.json(
        await mutate(
          req,
          roles.purchase,
          kind + ".maintain:" + key,
          body,
          null,
          (c, a, operation) =>
            maintainCatalogue(c, kind, key, body, a.id, operation),
        ),
      );
    });
    app.get("/api/" + suffix + "/:id/history", async (req, res) => {
      await auth(pool, req, roles.purchase);
      const key = parse(id, req.params.id);
      res.json(
        (
          await pool.query(
            "SELECT h.id,h.version,h.occurred_at,h.operation_id,h.before_value,h.after_value,u.display_name actor FROM catalogue_changes h JOIN users u ON u.id=h.actor_id WHERE h.entity_kind=$1 AND h.entity_id=$2 ORDER BY h.version",
            [kind, key],
          )
        ).rows,
      );
    });
  }
  async function saveLines(
    c: PoolClient,
    orderId: string,
    b: z.infer<typeof orderSchema>,
  ) {
    unique(b.lines.map((l) => l.productId));
    const current = await catalogueSnapshot(
      c,
      b.supplierId,
      b.lines.map((l) => l.productId),
      true,
    );
    if (!current.available)
      throw new Fault(
        409,
        "El proveedor o una referencia están inactivos. Revisa el borrador.",
      );
    if (b.catalogue && !sameVersions(b.catalogue, current.versions))
      throw new Fault(
        409,
        "El catálogo cambió desde su consulta. Consulta los valores actuales y revisa el borrador.",
      );
    const out = [];
    for (const l of b.lines) {
      const {
        rows: [p],
      } = await c.query(
        "SELECT * FROM products WHERE id=$1 AND supplier_id=$2",
        [l.productId, b.supplierId],
      );
      if (!p)
        throw new Fault(
          400,
          "La referencia no pertenece al proveedor del pedido.",
        );
      out.push({
        ...l,
        id: randomUUID(),
        code: p.code,
        description: p.description,
        unit: p.unit,
        subtotal: subtotal(l.quantity, l.price),
      });
    }
    await c.query("DELETE FROM order_lines WHERE order_id=$1", [orderId]);
    const {
      rows: [supplier],
    } = await c.query("SELECT name FROM suppliers WHERE id=$1", [b.supplierId]);
    if (!supplier) throw new Fault(400, "Proveedor no encontrado.");
    await c.query(
      "UPDATE orders SET supplier_id=$2,supplier_name=$3 WHERE id=$1",
      [orderId, b.supplierId, supplier.name],
    );
    for (const l of out)
      await c.query(
        "INSERT INTO order_lines VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [
          l.id,
          orderId,
          b.supplierId,
          l.productId,
          l.code,
          l.description,
          l.unit,
          l.quantity,
          l.price,
          l.subtotal,
        ],
      );
    await c.query(
      "INSERT INTO draft_catalogue(order_id,supplier_version,product_versions) VALUES($1,$2,$3) ON CONFLICT(order_id) DO UPDATE SET supplier_version=EXCLUDED.supplier_version,product_versions=EXCLUDED.product_versions",
      [orderId, current.versions.supplier, current.versions.products],
    );
    return { lines: out, total: total(out) };
  }
  app.get("/api/orders", async (req, res) => {
    const actor = await auth(pool, req),
      query = parse(listingSchema, req.query);
    const result = await transaction(pool, async (c) => {
      await c.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
      );
      const base = "($1='compras' OR o.ever_confirmed)";
      const args = [
        actor.role,
        query.status,
        query.supplierId ?? null,
        query.q,
        query.situation,
      ];
      const where =
        base +
        " AND ($2='all' OR o.status=$2) AND ($3::uuid IS NULL OR o.supplier_id=$3) AND ($4='' OR strpos(lower(o.number::text||' '||o.supplier_name),lower($4))>0) AND ($5='all' OR CASE $5 WHEN 'pending_receipt' THEN w.pending_receipt WHEN 'pending_invoice' THEN w.pending_invoice WHEN 'invoiced_unreceived' THEN w.invoiced_unreceived WHEN 'pending_price' THEN w.pending_price WHEN 'ready_to_close' THEN w.ready_to_close ELSE false END)";
      const from = "order_states o JOIN order_work w ON w.id=o.id";
      const count = (
        await c.query(
          "SELECT count(*)::int total FROM " + from + " WHERE " + where,
          args,
        )
      ).rows[0];
      const totalPages = Math.max(1, Math.ceil(count.total / query.pageSize));
      const page = Math.min(query.page, totalPages);
      const items = (
        await c.query(
          "SELECT o.id,o.number,o.supplier_id,o.supplier_name,o.status,o.version,o.total,o.currency,o.ever_confirmed FROM " +
            from +
            " WHERE " +
            where +
            " ORDER BY o.number DESC,o.id DESC LIMIT $6 OFFSET $7",
          [...args, query.pageSize, (page - 1) * query.pageSize],
        )
      ).rows;
      const suppliers = (
        await c.query(
          "SELECT supplier_id id,supplier_name name FROM (SELECT DISTINCT ON(o.supplier_id) o.supplier_id,o.supplier_name,o.number FROM order_states o WHERE " +
            base +
            " ORDER BY o.supplier_id,o.number DESC,o.id DESC) authorized ORDER BY supplier_name,supplier_id",
          [actor.role],
        )
      ).rows;
      return {
        items,
        total: count.total,
        page,
        pageSize: query.pageSize,
        totalPages,
        status: query.status,
        suppliers,
      };
    });
    res.json(result);
  });
  for (const action of ["cancel", "close"] as const) {
    app.post(`/api/orders/:id/${action}`, async (req, res) => {
      await auth(pool, req, roles.purchase);
      const orderId = parse(id, req.params.id);
      const body =
        action === "cancel"
          ? parse(cancellationSchema, req.body)
          : parse(closingSchema, req.body);
      const result = await mutate(
        req,
        roles.purchase,
        `order.${action}:${orderId}`,
        body,
        orderId,
        (c, actor, operation) =>
          transitionOrder(c, actor.id, operation, orderId, action, body),
      );
      res.status(201).json(result);
    });
  }
  app.post("/api/orders", async (req, res) => {
    await auth(pool, req, roles.purchase);
    const b = parse(orderSchema, req.body);
    res.status(201).json(
      await mutate(req, roles.purchase, "order.create", b, null, async (c) => {
        const key = randomUUID();
        const {
          rows: [s],
        } = await c.query("SELECT name FROM suppliers WHERE id=$1", [
          b.supplierId,
        ]);
        if (!s) throw new Fault(400, "Proveedor no encontrado.");
        await c.query(
          "INSERT INTO orders(id,supplier_id,supplier_name,total) VALUES($1,$2,$3,0)",
          [key, b.supplierId, s.name],
        );
        const result = await saveLines(c, key, b);
        await c.query("UPDATE orders SET total=$2 WHERE id=$1", [
          key,
          result.total,
        ]);
        return { id: key, detail: result };
      }),
    );
  });
  app.put("/api/orders/:id", async (req, res) => {
    await auth(pool, req, roles.purchase);
    const key = parse(id, req.params.id),
      b = parse(editSchema, req.body);
    res.json(
      await mutate(
        req,
        roles.purchase,
        `order.edit:${key}`,
        b,
        key,
        async (c) => {
          const {
            rows: [o],
          } = await c.query("SELECT * FROM orders WHERE id=$1", [key]);
          if (o.status !== "draft")
            throw new Fault(409, "El pedido confirmado es inmutable.");
          if (o.version !== b.version)
            throw new Fault(
              409,
              "Versión obsoleta. Consulta el pedido vigente antes de decidir los cambios.",
            );
          const result = await saveLines(c, key, b);
          await c.query(
            "UPDATE orders SET total=$2,version=version+1 WHERE id=$1",
            [key, result.total],
          );
          return { id: key, detail: { fromVersion: b.version, ...result } };
        },
      ),
    );
  });
  app.post("/api/orders/:id/confirm", async (req, res) => {
    await auth(pool, req, roles.purchase);
    const key = parse(id, req.params.id),
      b = parse(confirmSchema, req.body);
    res.json(
      await mutate(
        req,
        roles.purchase,
        `order.confirm:${key}`,
        b,
        key,
        async (c) => {
          const {
            rows: [o],
          } = await c.query("SELECT * FROM orders WHERE id=$1", [key]);
          if (o.status !== "draft" || o.version !== b.version)
            throw new Fault(
              409,
              "El pedido cambió. Consulta la versión vigente.",
            );
          const { rows: lines } = await c.query(
            "SELECT * FROM order_lines WHERE order_id=$1",
            [key],
          );
          const catalogue = await draftCatalogue(
            c,
            key,
            o.supplier_id,
            lines.map((l) => l.product_id),
            true,
          );
          if (!catalogue.available || catalogue.stale)
            throw new Fault(
              409,
              "El catálogo cambió o está inactivo. Consulta los valores actuales, revisa y guarda expresamente el borrador antes de confirmar.",
            );
          if (!lines.length || lines.length > 200 || total(lines) !== o.total)
            throw new Fault(400, "El pedido no es válido.");
          await c.query(
            "UPDATE orders SET status='confirmed',version=version+1 WHERE id=$1",
            [key],
          );
          return {
            id: key,
            detail: {
              from: "draft",
              to: "confirmed",
              lines: lines.map((l) => l.id),
              total: o.total,
            },
          };
        },
      ),
    );
  });
  for (const [suffix, kind, allowed] of [
    ["receipts", "receipt", roles.receipt],
    ["invoices", "invoice", roles.invoice],
  ] as const) {
    app.post(`/api/orders/:id/${suffix}`, async (req, res) => {
      await auth(pool, req, [...allowed]);
      const key = parse(id, req.params.id),
        b = parse(documentSchema, req.body);
      res
        .status(201)
        .json(
          await mutate(
            req,
            [...allowed],
            `${kind}.create:${key}`,
            b,
            key,
            (c) => createDocument(c, key, kind, b),
          ),
        );
    });
    app.post(
      `/api/orders/:id/${suffix}/:documentId/annul`,
      async (req, res) => {
        await auth(pool, req, [...allowed]);
        const orderId = parse(id, req.params.id),
          documentId = parse(id, req.params.documentId),
          body = parse(annulmentSchema, req.body);
        const result = await mutate(
          req,
          [...allowed],
          `${kind}.annul:${orderId}:${documentId}`,
          body,
          orderId,
          (c, actor, operation) =>
            annulDocument(
              c,
              actor.id,
              operation,
              orderId,
              documentId,
              kind,
              body,
            ),
        );
        res.status(201).json(result);
      },
    );
    app.post(
      `/api/orders/:id/${suffix}/:documentId/substitute`,
      async (req, res) => {
        await auth(pool, req, [...allowed]);
        const orderId = parse(id, req.params.id),
          documentId = parse(id, req.params.documentId),
          body = parse(substitutionSchema, req.body);
        const result = await mutate(
          req,
          [...allowed],
          `${kind}.substitute:${orderId}:${documentId}`,
          body,
          orderId,
          (c, actor, operation) =>
            createDocument(c, orderId, kind, body, {
              originalId: documentId,
              actorId: actor.id,
              operationId: operation,
              expected: body,
            }),
        );
        res.status(201).json(result);
      },
    );
  }
  for (const [suffix, action] of [
    ["accept", "accepted"],
    ["reopen", "reopened"],
  ] as const) {
    app.post(
      `/api/orders/:id/price-decisions/:invoiceLineId/${suffix}`,
      async (req, res) => {
        await auth(pool, req, roles.invoice);
        const orderId = parse(id, req.params.id),
          lineId = parse(id, req.params.invoiceLineId),
          body = parse(decisionSchema, req.body);
        const result = await mutate(
          req,
          roles.invoice,
          `price.${suffix}:${orderId}:${lineId}`,
          body,
          orderId,
          (c, actor) => decidePrice(c, actor, orderId, lineId, body, action),
        );
        res.status(201).json(result);
      },
    );
  }
  app.get("/api/orders/:id", async (req, res) => {
    const a = await auth(pool, req),
      key = parse(id, req.params.id);
    // Una sola instantánea impide combinar cabeceras, líneas y acumulados de commits diferentes.
    const result = await transaction(pool, async (c) => {
      await c.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
      );
      const {
        rows: [o],
      } = await c.query(
        "SELECT * FROM order_states WHERE id=$1 AND ($2='compras' OR ever_confirmed)",
        [key, a.role],
      );
      if (!o) throw new Fault(404, "Pedido no encontrado.");
      const { rows: lines } = await c.query(
        "SELECT * FROM order_lines WHERE order_id=$1 ORDER BY id",
        [key],
      );
      const { rows: documents } = await c.query(
        "SELECT * ,document_date::text FROM document_states WHERE order_id=$1 ORDER BY created_at,id",
        [key],
      );
      const { rows: documentLines } = await c.query(
        "SELECT dl.* FROM document_lines dl WHERE order_id=$1 ORDER BY id",
        [key],
      );
      const reconciliation = lines.map((l) => {
        const src = documentLines.filter(
          (dl) =>
            dl.order_line_id === l.id &&
            documents.some((d) => d.id === dl.document_id && d.is_active),
        );
        const received = src
          .filter(
            (dl) =>
              documents.find((d) => d.id === dl.document_id)?.kind ===
              "receipt",
          )
          .reduce((s, dl) => s.plus(dl.quantity), new D(0));
        const invoices = src.filter(
          (dl) =>
            documents.find((d) => d.id === dl.document_id)?.kind === "invoice",
        );
        const billed = invoices.reduce(
          (s, dl) => s.plus(dl.quantity),
          new D(0),
        );
        return {
          orderLineId: l.id,
          ordered: l.quantity,
          received: received.toFixed(3),
          invoiced: billed.toFixed(3),
          pendingReceipt: new D(l.quantity).minus(received).toFixed(3),
          receivedUninvoiced: D.max(received.minus(billed), 0).toFixed(3),
          invoicedUnreceived: D.max(billed.minus(received), 0).toFixed(3),
          pendingInvoice: new D(l.quantity).minus(billed).toFixed(3),
          agreedPrice: l.price,
          prices: invoices.map((dl) => {
            const expected = subtotal(dl.quantity, l.price);
            return {
              documentId: dl.document_id,
              reference: documents.find((d) => d.id === dl.document_id)!
                .reference,
              lineId: dl.id,
              quantity: dl.quantity,
              price: dl.price,
              subtotal: dl.subtotal,
              expected,
              difference: new D(dl.subtotal).minus(expected).toFixed(2),
              priceMismatch: !new D(dl.price).eq(l.price),
            };
          }),
        };
      });
      const { rows: events } = await c.query(
        "SELECT e.id,e.action,e.occurred_at,e.operation_id,e.detail,u.display_name actor FROM events e JOIN users u ON u.id=e.actor_id WHERE e.entity_id=$1 OR e.entity_id IN(SELECT id FROM documents WHERE order_id=$1) OR e.entity_id IN(SELECT id FROM price_decision_actions WHERE order_id=$1) ORDER BY occurred_at,e.id",
        [key],
      );
      const decisions = await priceDecisions(c, key);
      return {
        ...o,
        lines,
        documents,
        documentLines,
        reconciliation,
        events,
        priceDecisions: decisions,
        catalogue:
          o.status === "draft"
            ? await draftCatalogue(
                c,
                key,
                o.supplier_id,
                lines.map((l) => l.product_id),
              )
            : null,
        lifecycle: await lifecycle(c, key),
        orderRevision: await orderRevision(c, key),
        operationalTotals: {
          receivedValue: total(
            documents
              .filter((d) => d.is_active && d.kind === "receipt")
              .map((d) => ({ subtotal: d.total })),
          ),
          invoicedValue: total(
            documents
              .filter((d) => d.is_active && d.kind === "invoice")
              .map((d) => ({ subtotal: d.total })),
          ),
        },
      };
    });
    res.json(result);
  });
  app.use("/api", (_req, res) =>
    res.status(404).json({ error: "Ruta no encontrada." }),
  );
  if (options.staticDir) {
    app.use(express.static(resolve(options.staticDir)));
    app.get("/", (_req, res) =>
      res.sendFile(resolve(options.staticDir!, "index.html")),
    );
  }
  app.use(
    (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const e = databaseFault(error);
      if (e instanceof Fault) {
        res.status(e.status).json({ error: e.message, fields: e.fields });
        return;
      }
      const status = (error as { status?: number }).status;
      if (status === 413 || status === 400) {
        res
          .status(status)
          .json({ error: "El contenido no es válido o supera el límite." });
        return;
      }
      console.error("Fallo interno de operación", {
        code: (error as { code?: string }).code ?? "application",
      });
      res.status(500).json({
        error:
          "No se pudo completar la operación. Reintenta con la misma clave.",
      });
    },
  );
  return app;
}
