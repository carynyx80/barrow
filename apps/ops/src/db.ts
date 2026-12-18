import pg from "pg";

/** Same TLS handling as apps/api: Railway private networking is plain TCP; public proxy URLs use TLS. */
export function pool(url: string) {
  const u = new URL(url);
  const mode = u.searchParams.get("sslmode");
  const internal = u.hostname.endsWith(".railway.internal") || u.hostname === "localhost" || u.hostname === "127.0.0.1";
  u.searchParams.delete("sslmode");
  const ssl = mode === "disable" || (internal && !mode) ? false : { rejectUnauthorized: false };
  return new pg.Pool({ connectionString: u.toString(), ssl, max: 2, connectionTimeoutMillis: 10_000, statement_timeout: 30_000 });
}
