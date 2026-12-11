import { createApp } from "./app.ts";
import { poolFor, identity } from "./db.ts";
const url = process.env.COMPRAS_DATABASE_URL;
if (!url) throw Error("Falta COMPRAS_DATABASE_URL");
const pool = poolFor(url);
await identity(pool, "development");
const origin = process.env.COMPRAS_ORIGIN ?? "http://127.0.0.1:3193";
const secure = process.env.COMPRAS_SECURE_COOKIE === "true";
if (
  (origin.startsWith("https:") || process.env.NODE_ENV === "production") &&
  !secure
)
  throw Error("HTTPS/production exige cookie Secure");
const port = Number(process.env.COMPRAS_PORT ?? 3193);
const server = createApp(pool, {
  origin,
  secureCookie: secure,
  staticDir: "dist/web",
}).listen(port, "127.0.0.1", () =>
  console.log(`Compras, recepciones y conciliación: ${origin}`),
);
async function stop() {
  server.close(async () => {
    await pool.end();
    process.exitCode = 0;
  });
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
