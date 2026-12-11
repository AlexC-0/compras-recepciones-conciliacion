export type LocalConfig = {
  port: number;
  identifier?: string;
  passwords: Record<string, string>;
  users: { username: string; name: string; role: string; password: string }[];
};
export const root: string;
export function config(): LocalConfig;
export function url(c: LocalConfig, database: string, user: string): string;
export function main(command: string): Promise<void>;
