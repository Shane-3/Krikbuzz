import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

let db: TestDb;
let app: TestApp;
let webDir: string;

beforeAll(async () => {
  webDir = mkdtempSync(path.join(tmpdir(), "krikbuzz-web-"));
  mkdirSync(path.join(webDir, "assets"));
  writeFileSync(path.join(webDir, "index.html"), "<!doctype html><title>Krikbuzz Live</title>");
  writeFileSync(path.join(webDir, "assets", "index-a1b2.js"), "// app");
  db = await createTestDb();
  app = await startTestApp(db.pool, { webDir });
});
afterAll(async () => {
  await app.close();
  await db.close();
  rmSync(webDir, { recursive: true });
});

describe("the web app", () => {
  it("is served at the root, and checked again on every visit so a release is seen at once", async () => {
    const response = await fetch(app.url);
    expect([response.status, response.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"]);
    expect(await response.text()).toContain("<title>Krikbuzz Live</title>");
    expect(response.headers.get("cache-control")).toBe("no-cache");
  });

  it("lets a browser keep the files whose names change with their content", async () => {
    const response = await fetch(`${app.url}/assets/index-a1b2.js`);
    expect([response.status, response.headers.get("cache-control")]).toEqual([200, "public, max-age=31536000, immutable"]);
  });

  it("runs no script but its own (section 8)", async () => {
    const policy = (await fetch(app.url)).headers.get("content-security-policy");
    expect(policy).toContain("script-src 'self';");
    expect(policy).toContain("default-src 'self';");
  });

  it("does not answer for the API or for a file that is not there", async () => {
    for (const address of ["/api/nothing", "/assets/old.js", "/..%2f..%2fpackage.json"]) {
      const response = await fetch(app.url + address);
      expect([address, response.status]).toEqual([address, 404]);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe("not_found");
    }
  });
});
