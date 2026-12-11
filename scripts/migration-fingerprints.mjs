import { createHash } from "node:crypto";
// Huellas sin BOM acreditadas por el inventario original y el blob Git publicado.
export const historicalFingerprints = Object.freeze({
  "001_purchasing.sql": Object.freeze([
    "7d0fe9cc9b25b11f1b4a773182e52be973bd56137a7799c014e985fcd3ee950a",
    "d01c1c2cca2bf5a8cc7ba84fdc9385bb99ebd0f3a87494d883714baa5f2d1290",
  ]),
  "002_session_lock.sql": Object.freeze([
    "324eb15c381276a6496b396ad9fd477270a9524f7692cf7d58004f876e41c3b7",
    "f423c2abda6b5c4a150484baa8da1be91c45ec25819f4b36b598925ea6ea10ed",
  ]),
});
export const sqlFingerprint = (text) =>
  createHash("sha256")
    .update(text.replace(/^\uFEFF/, ""))
    .digest("hex");
export function verifyFingerprint(name, text, saved) {
  if (
    !historicalFingerprints[name] &&
    (text.includes("\r") || text.startsWith("\uFEFF"))
  )
    throw Error("Representación no permitida para migración nueva: " + name);
  const actual = sqlFingerprint(text),
    known = historicalFingerprints[name];
  if (
    known ? !known.includes(actual) || !known.includes(saved) : actual !== saved
  )
    throw Error("Migración aplicada modificada: " + name);
  return { sha256: actual, compatibleRepresentation: actual !== saved };
}
export function validateNewMigration(name, text) {
  if (
    !historicalFingerprints[name] &&
    (text.includes("\r") || text.startsWith("\uFEFF"))
  )
    throw Error(
      "La nueva migración debe usar UTF-8 sin BOM y saltos LF: " + name,
    );
  if (historicalFingerprints[name])
    verifyFingerprint(name, text, sqlFingerprint(text));
}
