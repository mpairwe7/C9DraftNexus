import { neon } from "@neondatabase/serverless";
import { createSessionsApp, type SqlRow, type SqlRunner } from "./app.ts";

let cachedSql: SqlRunner | null = null;

function isValidPostgresUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      (parsed.protocol === "postgresql:" || parsed.protocol === "postgres:") &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

function resolveSql(): SqlRunner | null {
  if (cachedSql) return cachedSql;
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return null;
  if (!isValidPostgresUrl(raw)) {
    console.error("Invalid DATABASE_URL scheme or host.");
    return null;
  }
  try {
    const client = neon(raw);
    cachedSql = async (strings: TemplateStringsArray, ...values: unknown[]): Promise<SqlRow[]> => {
      const result: unknown = await client(strings, ...values);
      if (!Array.isArray(result)) {
        throw new Error("Database driver returned non-array rows.");
      }
      return result.map((row) => {
        if (!row || typeof row !== "object" || Array.isArray(row)) {
          throw new Error("Database driver returned malformed row.");
        }
        return row as SqlRow;
      });
    };
    return cachedSql;
  } catch (err) {
    console.error("Neon client initialization failed:", err instanceof Error ? err.name : "Error");
    return null;
  }
}

const app = createSessionsApp(resolveSql);

export default app;
