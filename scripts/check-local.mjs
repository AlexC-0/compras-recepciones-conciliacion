import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { config, url } from "./local-db.mjs";
import { poolFor, identity } from "../apps/api/src/db.ts";
const c = config(),
  pool = poolFor(url(c, "compras_dev", "compras_runtime"));
const info = await identity(pool, "development");
await pool.end();
await new Promise((ok, no) => {
  const probe = createServer();
  probe.once("error", no);
  probe.listen(3193, "127.0.0.1", () => probe.close(ok));
});
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("COMPRAS_")),
);
env.NODE_ENV = "development";
const folder = `docs/evidence/local-check-${new Date().toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`;
mkdirSync(folder, { recursive: true });
const child = spawn(
  process.execPath,
  ["--env-file=.local/app.env", "apps/api/src/server.ts"],
  { cwd: process.cwd(), env, windowsHide: true, stdio: "ignore" },
);
const result = {
  command: "node --env-file=.local/app.env apps/api/src/server.ts",
  database: info,
  platform: process.platform,
  node: process.version,
  passed: false,
};
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch("http://127.0.0.1:3193/api/session");
      if (r.status === 401) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((ok) => setTimeout(ok, 50));
  }
  assert.equal(ready, true);
  const index = await fetch("http://127.0.0.1:3193");
  assert.equal(index.status, 200);
  assert.match(await index.text(), /Compras, recepciones y conciliación/);
  assert.equal((await fetch("http://127.0.0.1:3193/favicon.svg")).status, 200);
  const u = c.users.find((u) => u.role === "compras");
  const headers = {
    "Content-Type": "application/json",
    Origin: "http://127.0.0.1:3193",
    "X-Compras-Request": "1",
  };
  const login = await fetch("http://127.0.0.1:3193/api/login", {
    method: "POST",
    headers,
    body: JSON.stringify({ username: u.username, password: u.password }),
  });
  assert.equal(login.status, 200);
  const user = await login.json(),
    cookie = login.headers.get("set-cookie").split(";")[0];
  const orders = await fetch("http://127.0.0.1:3193/api/orders", {
    headers: { Cookie: cookie },
  });
  assert.equal(orders.status, 200);
  const logout = await fetch("http://127.0.0.1:3193/api/logout", {
    method: "POST",
    headers: { ...headers, Cookie: cookie, "X-CSRF-Token": user.csrf },
    body: "{}",
  });
  assert.equal(logout.status, 200);
  result.passed = true;
  result.checks = {
    index: 200,
    favicon: 200,
    anonymousSession: 401,
    login: 200,
    orders: 200,
    logout: 200,
  };
} finally {
  child.kill();
  await new Promise((ok) => child.once("exit", ok));
  result.finishedAt = new Date().toISOString();
  writeFileSync(`${folder}/run.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  console.log("Evidencias:", folder);
}
