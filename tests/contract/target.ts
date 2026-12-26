import { z } from "zod";
import { migrate, MIGRATIONS_DIR } from "../../server/src/db/migrate.js";
import { startTestApp } from "../integration/helpers/app.js";
import { createTestDb } from "../integration/helpers/test-db.js";

export interface Target {
  url: string;
  /** True if a match goes on there by itself. */
  live: boolean;
  admin: { email: string; password: string };
  close: () => Promise<void>;
}

/** The address in BASE_URL (see vitest.config.ts), or else the app started here on an empty schema. */
export async function openTarget(): Promise<Target> {
  const { CONTRACT_URL: url = "" } = process.env;
  // The public logins of README.md.
  const admin = { email: "admin@krikbuzz.test", password: "krikbuzz-admin-2026" };
  if (url !== "") return { url: url.replace(/\/$/, ""), live: true, admin, close: () => Promise.resolve() };

  const db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  const app = await startTestApp(db.pool, { commentary: true });
  await call(app.url, "/api/auth/signup", { body: { ...admin, name: "Test admin" } });
  await db.pool.query("UPDATE users SET role = 'admin'");
  return {
    url: app.url,
    live: false,
    admin,
    async close() {
      await app.close();
      await db.close();
    },
  };
}

export interface Reply {
  status: number;
  headers: Headers;
  body: unknown;
}

export async function call(url: string, path: string, { token, body, raw }: { token?: string | undefined; body?: unknown; raw?: string } = {}): Promise<Reply> {
  const sent = raw ?? (body === undefined ? undefined : JSON.stringify(body));
  const request = () =>
    fetch(url + path, {
      method: sent === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", ...(token !== undefined && { authorization: `Bearer ${token}` }) },
      ...(sent !== undefined && { body: sent }),
    });
  const response = await request().catch((error: unknown) => {
    // Nothing was sent, so asking again cannot do anything twice. Any other failure is a result, not a reason to repeat.
    if (!neverConnected(error)) throw error;
    console.warn(`no connection for ${path}, trying once more`);
    return request();
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

const NetworkError = z.object({ cause: z.object({ code: z.enum(["UND_ERR_CONNECT_TIMEOUT", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH"]) }) });
const neverConnected = (error: unknown) => NetworkError.safeParse(error).success;
