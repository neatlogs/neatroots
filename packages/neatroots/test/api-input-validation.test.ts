import { afterEach, describe, expect, it } from "vitest";
import { batch, hex, makeRoots, span, type TestRoots } from "./helpers.js";

// The API is JSON in and JSON out, and the routes below trusted their TypeScript
// types at runtime. A value of the wrong JSON type either answered 500 (a .trim()
// or length call threw) or was silently read as something else (#311, #318, #320).

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanup.splice(0)) await c();
});

async function served(): Promise<TestRoots> {
  const tb = await makeRoots({ serve: true, noEngine: true });
  cleanup.push(tb.close);
  return tb;
}

function post(tb: TestRoots, route: string, body: unknown) {
  return fetch(`${tb.url}${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: tb.url.replace("127.0.0.1", "localhost") },
    body: JSON.stringify(body),
  });
}

function addRun(tb: TestRoots): string {
  const traceId = hex(16);
  tb.roots.store.ingest([batch([span({ traceId, name: "run", kind: "workflow" })])]);
  return traceId;
}

describe("run pin endpoint", () => {
  it("pins and unpins on real booleans", async () => {
    const tb = await served();
    const t = addRun(tb);
    expect((await post(tb, `/api/runs/${t}/pin`, { pinned: true })).status).toBe(200);
    expect(Boolean(tb.roots.store.getRun(t)?.pinned)).toBe(true);
    expect((await post(tb, `/api/runs/${t}/pin`, { pinned: false })).status).toBe(200);
    expect(Boolean(tb.roots.store.getRun(t)?.pinned)).toBe(false);
  });

  it("refuses a string or a missing value instead of pinning", async () => {
    const tb = await served();
    const t = addRun(tb);
    for (const body of [{ pinned: "false" }, { pinned: "true" }, { pinned: 0 }, { pinned: null }, {}]) {
      const res = await post(tb, `/api/runs/${t}/pin`, body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toMatch(/pinned must be true or false/);
      expect(Boolean(tb.roots.store.getRun(t)?.pinned)).toBe(false);
    }
  });
});

describe("key routes", () => {
  it("answers 400, not 500, for a non-string cloud key", async () => {
    const tb = await served();
    for (const key of [12345678, ["12345678"], { value: "12345678" }, true]) {
      const res = await post(tb, "/api/cloud/key", { key });
      expect(res.status).toBe(400);
    }
  });

  it("refuses a whitespace-only cloud key and stores a real one trimmed", async () => {
    const tb = await served();
    expect((await post(tb, "/api/cloud/key", { key: "        " })).status).toBe(400);
    expect((await post(tb, "/api/cloud/key", { key: "  cloud-key-1234  " })).status).toBe(200);
    expect(tb.roots.config.cloud).toBeTruthy();
  });

  it("answers 400 for a non-string or whitespace-only provider key", async () => {
    const tb = await served();
    for (const key of [42, ["12345678"], "        "]) {
      const res = await post(tb, "/api/llm/key", { provider: "anthropic", key });
      expect(res.status).toBe(400);
    }
    expect((await post(tb, "/api/llm/key", { provider: "anthropic", key: "sk-ant-12345678" })).status).toBe(200);
  });

  it("answers 400 for a non-string or whitespace-only TypeSafe key", async () => {
    const tb = await served();
    for (const key of [7, { key: "x" }, "        "]) {
      const res = await post(tb, "/api/classifier/jev-key", { key });
      expect(res.status).toBe(400);
    }
    expect((await post(tb, "/api/classifier/jev-key", { key: "  typesafe-1234  " })).status).toBe(200);
  });
});

describe("replay target settings", () => {
  it("answers 400 for a non-string field instead of 500", async () => {
    const tb = await served();
    for (const body of [{ command: 5 }, { cwd: 5 }, { url: 5 }, { url: [] }, { command: {} }]) {
      const res = await post(tb, "/api/projects/demo/rerun", body);
      expect(res.status).toBe(400);
    }
    expect(tb.roots.config.rerun.demo).toBeUndefined();
  });

  it("still saves trimmed strings and still clears the target", async () => {
    const tb = await served();
    const saved = await post(tb, "/api/projects/demo/rerun", { command: "  echo hi  " });
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { rerun: { command: string } }).rerun.command).toBe("echo hi");

    const cleared = await post(tb, "/api/projects/demo/rerun", { command: null });
    expect(cleared.status).toBe(200);
    expect(tb.roots.config.rerun.demo).toBeUndefined();
  });
});
