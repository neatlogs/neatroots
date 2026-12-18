import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { staticResponse } from "../src/server/app.js";

// The SPA fallback answered 200 index.html for a missing /assets/* path, but decided
// the cache header from the requested path, so a mistyped asset URL was served with
// `public, max-age=31536000, immutable` and the browser kept the app shell for a year
// under a JS URL (#323).

const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), "neatroots-test-ui-"));
fs.writeFileSync(path.join(uiDir, "index.html"), "<!doctype html><title>app</title>");
fs.mkdirSync(path.join(uiDir, "assets"));
fs.writeFileSync(path.join(uiDir, "assets", "app-abc123.js"), "console.log(1)");
afterAll(() => fs.rmSync(uiDir, { recursive: true, force: true }));

describe("the built-UI static handler", () => {
  it("keeps the immutable header on a real content-hashed asset", async () => {
    const res = staticResponse(uiDir, "/assets/app-abc123.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("javascript");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(await res.text()).toBe("console.log(1)");
  });

  it("does not mark a missing asset immutable, and serves the app shell instead", async () => {
    for (const p of ["/assets/does-not-exist.js", "/assets/", "/assets", "/assets/nested/missing.css"]) {
      const res = staticResponse(uiDir, p);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/html");
      expect(res.headers.get("cache-control")).toBeNull();
      expect(await res.text()).toContain("<title>app</title>");
    }
  });

  it("serves an app route as the shell with no immutable header", () => {
    const res = staticResponse(uiDir, "/runs/abc");
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("cache-control")).toBeNull();
  });

  it("does not reach a sibling directory through a traversal path", () => {
    const res = staticResponse(uiDir, "/../secret.txt");
    expect(res.headers.get("content-type")).toContain("text/html");
  });
});
