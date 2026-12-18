import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

// #707: `check --json` called process.exit() right after one large
// console.log. On a pipe stdout is written asynchronously, so the process
// exited before the rest was written and a large result was cut off at
// 65,536 bytes, which is not parseable JSON. spawnSync gives the child a pipe,
// which is what makes this test cover the bug.

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neatroots-test-check-pipe-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const runs = 1200;
for (let i = 0; i < runs; i++) {
  fs.writeFileSync(
    path.join(dir, `t${i}.json`),
    JSON.stringify({
      resourceSpans: [
        {
          resource: { attributes: [] },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: (i + 1).toString(16).padStart(32, "0"),
                  spanId: "0123456789abcdef",
                  name: `run-${i}`,
                  startTimeUnixNano: "1700000000000000000",
                  endTimeUnixNano: "1700000000010000000",
                  attributes: [
                    {
                      key: "neatlogs.span.kind",
                      value: { stringValue: "workflow" },
                    },
                    {
                      key: "neatlogs.workflow.output",
                      value: { stringValue: "done" },
                    },
                  ],
                  status: { code: 1 },
                },
              ],
            },
          ],
        },
      ],
    }),
  );
}
const files = fs.readdirSync(dir).map((f) => path.join(dir, f));

function cli(args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "check", ...args, "--json"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, NEATROOTS_HOME: path.join(dir, "home") },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

describe("offline check --json over a pipe", () => {
  it("writes the whole result, not the first 64 KiB", () => {
    const result = cli(files);
    expect(result.status).toBe(0);
    // The bug cut the output at exactly 65,536 bytes; the real result here is
    // well past that.
    expect(result.stdout.length).toBeGreaterThan(65536);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.runs).toHaveLength(runs);
    expect(parsed.errors).toEqual([]);
  });

  it("still returns exit code 1 when a rule fires over the same large result", () => {
    const checks = path.join(dir, "hit");
    fs.mkdirSync(checks, { recursive: true });
    fs.writeFileSync(
      path.join(checks, "rule.yaml"),
      "id: hit\nkind: rule\nrule: {type: match, field: name, pattern: run}\n",
    );
    const result = cli([...files, "--checks", checks]);
    expect(result.status).toBe(1);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.runs.length).toBe(runs);
    expect(parsed.runs[0].findings[0].check_id).toBe("hit");
  });
});
