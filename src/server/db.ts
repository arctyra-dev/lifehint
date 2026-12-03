import "server-only";
import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";

let database: ReturnType<typeof postgres> | undefined;
export function getDb() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_UNAVAILABLE");
  return database ??= postgres(process.env.DATABASE_URL, { max: 8, prepare: false, idle_timeout: 20, transform: { undefined: null } });
}
export type Database = ReturnType<typeof getDb>;
export type Transaction = postgres.TransactionSql;
export async function withUser<T>(userId: string, callback: (sql: Transaction) => Promise<T>): Promise<T> {
  return await getDb().begin(async tx => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated", aal: "aal2" })}, true)`;
    // Route auth has already verified the live session and MFA. Direct SQL still explicitly scopes every query.
    return callback(tx);
  }) as T;
}
export function getAdminAuth() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("AUTH_UNAVAILABLE");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}
