import { config, url } from "./local-db.mjs";
import { poolFor, identity } from "../apps/api/src/db.ts";
import { createApp } from "../apps/api/src/app.ts";
const c = config(),
  pool = poolFor(url(c, "compras_test", "compras_runtime"));
await identity(pool, "test");
const server = createApp(pool, {
  origin: "http://127.0.0.1:3194",
  staticDir: "dist/web",
}).listen(3194, "127.0.0.1", () =>
  console.log("Prueba de interfaz: http://127.0.0.1:3194 · compras_test"),
);
process.on("SIGINT", () => server.close(() => void pool.end()));
process.on("SIGTERM", () => server.close(() => void pool.end()));
