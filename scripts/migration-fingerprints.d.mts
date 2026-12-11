export const historicalFingerprints: Readonly<
  Record<string, readonly string[]>
>;
export function sqlFingerprint(text: string): string;
export function verifyFingerprint(
  name: string,
  text: string,
  saved: string,
): { sha256: string; compatibleRepresentation: boolean };
export function validateNewMigration(name: string, text: string): void;
