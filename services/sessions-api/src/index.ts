import { neon } from "@neondatabase/serverless";
import { createSessionsApp, type SqlBatchRunner, type SqlQuery, type SqlRow } from "./app.ts";

let cachedRunner: SqlBatchRunner | null = null;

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

function normalizeRows(result: unknown): SqlRow[] {
  if (!Array.isArray(result)) {
    throw new Error("Database driver returned non-array rows.");
  }
  return result.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new Error("Database driver returned malformed row.");
    }
    return row as SqlRow;
  });
}

function resolveRunner(): SqlBatchRunner | null {
  if (cachedRunner) return cachedRunner;
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return null;
  if (!isValidPostgresUrl(raw)) {
    console.error("Invalid DATABASE_URL scheme or host.");
    return null;
  }
  try {
    const client = neon(raw);
    cachedRunner = async (queries: readonly SqlQuery[]): Promise<SqlRow[][]> => {
      const results: unknown[] = await client.transaction((txn) =>
        queries.map((q) => txn.query(q.text, q.values)),
      );
      return results.map(normalizeRows);
    };
    return cachedRunner;
  } catch (err) {
    console.error("Neon client initialization failed:", err instanceof Error ? err.name : "Error");
    return null;
  }
}

const app = createSessionsApp(resolveRunner);

export default app;
