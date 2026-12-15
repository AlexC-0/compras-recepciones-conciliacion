// Revisión de precio por una sesión HTTP propia, sin alterar la sesión del navegador.
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { config, url } from "../scripts/local-db.mjs";
import { poolFor, identity } from "../apps/api/src/db.ts";
const orderId = process.argv[2];
assert.match(orderId ?? "", /^[a-f0-9-]{36}$/);
const cfg = config(),
  pool = poolFor(url(cfg, "compras_test", "compras_runtime"));
await identity(pool, "test");
await pool.end();
const origin = "http://127.0.0.1:3194",
  account = cfg.users.find((u) => u.role === "administracion");
let cookie = "",
  csrf = "";
async function request(path, body) {
  const response = await fetch(origin + "/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      "X-Compras-Request": "1",
      ...(cookie ? { Cookie: cookie, "X-CSRF-Token": csrf } : {}),
      "Idempotency-Key": randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok)
    throw Error("La operación de prueba fue rechazada: " + response.status);
  return { response, body: await response.json() };
}
try {
  const login = await request("/login", {
    username: account.username,
    password: account.password,
  });
  cookie = login.response.headers.get("set-cookie").split(";")[0];
  csrf = login.body.csrf;
  const before = (await request("/orders/" + orderId)).body;
  assert.equal(before.status, "confirmed");
  assert.equal(before.lifecycle.readyToClose, true);
  const id = before.priceDecisions.find(
    (d) => d.state === "accepted",
  ).invoiceLineId;
  for (const action of ["reopen", "accept"]) {
    const current = (await request("/orders/" + orderId)).body,
      d = current.priceDecisions.find((d) => d.invoiceLineId === id);
    await request(
      "/orders/" + orderId + "/price-decisions/" + id + "/" + action,
      {
        reason: "Condición de precio comprobada de nuevo antes del cierre",
        expectedDecisionVersion: d.decisionVersion,
        expectedSupportRevision: d.supportRevision,
      },
    );
  }
  const after = (await request("/orders/" + orderId)).body;
  assert.equal(after.orderRevision, before.orderRevision);
  assert.notEqual(after.lifecycle.revision, before.lifecycle.revision);
  assert.equal(after.lifecycle.readyToClose, true);
  console.log(
    JSON.stringify({
      supportRevisionUnchanged: true,
      decisionRevisionChanged: true,
      readyToClose: true,
    }),
  );
} finally {
  if (cookie) await request("/logout", {});
}
