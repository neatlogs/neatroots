import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { describeInputError, formatJUnit, formatJUnitError } from "../src/checks/junit.js";
import type { OfflineRun } from "../src/checks/offline.js";

// Issue #212: an opt-in JUnit XML report for `neatroots check`, beside the text and JSON output.

const run = (over: Partial<OfflineRun> = {}): OfflineRun => ({ file: "a.json", trace_id: "0123456789abcdef0123456789abcdef", root_name: "refund-agent", findings: [], ...over });
const finding = (over: Partial<OfflineRun["findings"][number]> = {}) => ({ check_id: "repeated-tool-call", title: "Same tool called repeatedly", evidence_span_ids: ["aa11", "bb22"], params: {}, ...over });
const names = (xml: string) => [...xml.matchAll(/<testcase classname="[^"]*" name="([^"]*)"/g)].map((m) => m[1]);
const classes = (xml: string) => [...xml.matchAll(/<testcase classname="([^"]*)"/g)].map((m) => m[1]);

describe("the JUnit report", () => {
  it("has one passing testcase per clean run, and the totals", () => {
    const xml = formatJUnit({ runs: [run()], errors: [] });
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<testsuites name="neatroots check" tests="1" failures="0" errors="0" skipped="0">');
    expect(xml).toContain('<testcase classname="a.json" name="refund-agent 0123456789abcdef0123456789abcdef"/>');
    expect(xml).not.toContain("<failure");
  });

  it("fails a run with findings, naming each check, its title and its evidence spans", () => {
    const xml = formatJUnit({ runs: [run({ findings: [finding(), finding({ check_id: "tool-error-streak", title: "Several tool calls failed", evidence_span_ids: [] })] })], errors: [] });
    expect(xml).toContain('tests="1" failures="1" errors="0"');
    expect(xml).toContain('<failure message="repeated-tool-call, tool-error-streak" type="neatroots.finding">');
    expect(xml).toContain("repeated-tool-call: Same tool called repeatedly (evidence spans: aa11, bb22)");
    expect(xml).toContain("tool-error-streak: Several tool calls failed</failure>");
  });

  it("copies nothing from the run's own inputs or outputs", () => {
    const params = { args: "SECRET-TOOL-ARGS", error: "SECRET-ERROR-TEXT", tool: "SECRET-TOOL-NAME" };
    const xml = formatJUnit({ runs: [run({ findings: [finding({ params })] })], errors: [] });
    expect(xml).not.toContain("SECRET");
  });

  it("escapes XML and drops characters XML 1.0 cannot carry", () => {
    const title = `a <b> & "c" 'd'\u0000\u0008\ud800 end`;
    const xml = formatJUnit({ runs: [run({ file: `dir/x&y"<.json`, findings: [finding({ title, check_id: "id<1>" })] })], errors: [] });
    expect(xml).toContain('classname="dir/x&amp;y&quot;&lt;.json"');
    expect(xml).toContain('message="id&lt;1&gt;"');
    expect(xml).toContain("id&lt;1&gt;: a &lt;b&gt; &amp; &quot;c&quot; &apos;d&apos; end");
    expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\ud800-\udfff]/);
    // No raw markup characters are left inside any attribute value.
    for (const m of xml.matchAll(/="([^"]*)"/g)) expect(m[1]).not.toMatch(/[<>"]|&(?!(amp|lt|gt|quot|apos|#\d+);)/);
  });

  it("keeps a valid character outside the basic plane", () => {
    const xml = formatJUnit({ runs: [run({ findings: [finding({ title: "bad 😀 reply" })] })], errors: [] });
    expect(xml).toContain("bad 😀 reply");
  });

  it("gives every testcase its own name when a trace id repeats", () => {
    const same = { trace_id: "f".repeat(32) };
    const xml = formatJUnit({ runs: [run({ ...same, file: "one.json" }), run({ ...same, file: "two.json" }), run({ ...same, file: "one.json" })], errors: [] });
    const all = names(xml);
    expect(new Set(all).size).toBe(3);
    expect(all[1]).toMatch(/\(2\)$/);
    expect(all[2]).toMatch(/\(3\)$/);
    expect(classes(xml)).toEqual(["one.json", "two.json", "one.json"]);
  });

  it("reports check configuration errors as erroring testcases, never as a clean result", () => {
    const xml = formatJUnit({ runs: [run()], errors: ["rules/broken.yaml: unknown rule type\nsecond line"] });
    expect(xml).toContain('tests="2" failures="0" errors="1"');
    expect(xml).toContain('name="check configuration error 1"');
    expect(xml).toContain('<error message="rules/broken.yaml: unknown rule type" type="neatroots.error">rules/broken.yaml: unknown rule type\nsecond line</error>');
  });

  it("reports a run that could not finish as one erroring testcase", () => {
    const xml = formatJUnitError("trace.json: not valid JSON");
    expect(xml).toContain('tests="1" failures="0" errors="1"');
    expect(xml).toContain('<error message="trace.json: not valid JSON" type="neatroots.error">');
  });

  it("names a file that could not be read and where it stopped, without quoting the file", () => {
    const quoted = `bad.json: Unexpected token 'S', "SECRET-BOD"... is not valid JSON`;
    expect(describeInputError("dir/bad.json", quoted)).toBe("dir/bad.json: could not be read as a trace file");
    expect(describeInputError("dir/bad.json", "bad.json: Expected property name or '}' in JSON at position 2 (line 1 column 3)")).toBe("dir/bad.json: could not be read as a trace file (line 1 column 3)");
    expect(describeInputError("old.json", "old.json: Unexpected token } in JSON at position 5")).toBe("old.json: could not be read as a trace file (position 5)");
    expect(describeInputError("t.jsonl", `t.jsonl line 7: Unexpected token 'S', "SECRET"... is not valid JSON`)).toBe("t.jsonl: could not be read as a trace file (line 7)");
    expect(describeInputError("t.jsonl", "t.jsonl line 7: Expected ',' or '}' after property value in JSON at position 9 (line 1 column 10)")).toBe("t.jsonl: could not be read as a trace file (line 7 column 10)");
    expect(describeInputError("x.json", "x.json has no traces")).toBe("x.json: could not be read as a trace file");
  });
});

describe("neatroots check --junit", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neatroots-test-junit-"));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const trace = path.join(dir, "trace.json");
  fs.writeFileSync(
    trace,
    JSON.stringify({
      resourceSpans: [
        {
          resource: { attributes: [] },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: "0123456789abcdef0123456789abcdef",
                  spanId: "0123456789abcdef",
                  name: "done",
                  startTimeUnixNano: "1700000000000000000",
                  endTimeUnixNano: "1700000000010000000",
                  attributes: [
                    { key: "neatlogs.span.kind", value: { stringValue: "workflow" } },
                    { key: "neatlogs.workflow.output", value: { stringValue: "complete" } },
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
  const rule = (id: string, pattern: string) => `id: ${id}\nkind: rule\ntitle: Rule ${id}\nrule: {type: match, field: name, pattern: ${pattern}}\n`;
  function folder(name: string, ...files: string[]) {
    const f = path.join(dir, name);
    fs.mkdirSync(f, { recursive: true });
    files.forEach((body, i) => fs.writeFileSync(path.join(f, `rule${i}.yaml`), body));
    return f;
  }
  function cli(args: string[]) {
    return spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "check", ...args], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: { ...process.env, NEATROOTS_HOME: path.join(dir, "home") },
      encoding: "utf8",
    });
  }
  const clean = () => folder("clean", rule("never", "never-matches"));
  const firing = () => folder("firing", rule("hit", "done"));

  it("writes a clean report and leaves the text output and exit code alone", () => {
    const out = path.join(dir, "reports", "nested", "clean.xml");
    const without = cli([trace, "--checks", clean()]);
    const withIt = cli([trace, "--checks", clean(), "--junit", out]);
    expect(withIt.status).toBe(0);
    expect(withIt.stdout).toBe(without.stdout);
    const xml = fs.readFileSync(out, "utf8");
    expect(xml).toContain('tests="1" failures="0" errors="0"');
    expect(xml).toMatch(/<testcase classname="[^"]*trace\.json" name="done [0-9a-f]{32}"\/>/);
  });

  it("fails the run in the report when a rule fires, and still exits 1", () => {
    const out = path.join(dir, "firing.xml");
    const r = cli([trace, "--checks", firing(), "--junit", out]);
    expect(r.status).toBe(1);
    const xml = fs.readFileSync(out, "utf8");
    expect(xml).toContain('tests="1" failures="1" errors="0"');
    expect(xml).toContain('<failure message="hit" type="neatroots.finding">hit: Rule hit (evidence spans: 0123456789abcdef)</failure>');
  });

  it("works together with --json, which keeps printing JSON", () => {
    const out = path.join(dir, "both.xml");
    const r = cli([trace, "--checks", firing(), "--json", "--junit", out]);
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).runs[0].findings[0].check_id).toBe("hit");
    expect(fs.readFileSync(out, "utf8")).toContain('failures="1"');
  });

  it("reports a broken check as an error beside the valid results, and exits 2", () => {
    const out = path.join(dir, "config.xml");
    const f = folder("mixed", rule("hit", "done"), "id: broken\nkind: rule\nrule: {type: unknown}\n");
    const r = cli([trace, "--checks", f, "--junit", out]);
    expect(r.status).toBe(2);
    const xml = fs.readFileSync(out, "utf8");
    expect(xml).toContain('failures="1" errors="1"');
    expect(xml).toContain('name="check configuration error 1"');
  });

  it("reports unreadable input as an error report, never a clean one, and exits 2", () => {
    const bad = path.join(dir, "bad.json");
    fs.writeFileSync(bad, "SECRET-BODY-TEXT is not json");
    const out = path.join(dir, "invalid.xml");
    const r = cli([bad, "--checks", clean(), "--junit", out]);
    expect(r.status).toBe(2);
    const xml = fs.readFileSync(out, "utf8");
    expect(xml).toContain('tests="1" failures="0" errors="1"');
    expect(xml).not.toContain('errors="0"');
    expect(xml).toContain("bad.json: could not be read as a trace file");
    // The parser's message quotes part of the file; the console keeps it, the report must not.
    expect(r.stderr).toContain("is not valid JSON");
    expect(xml).not.toContain("SECRET");
  });

  it("still prints the result, then exits 2, when the report cannot be written", () => {
    const r = cli([trace, "--checks", clean(), "--junit", dir]);
    expect(r.status).toBe(2);
    expect(r.stdout).toContain("1 run, 0 with findings");
    expect(r.stderr).toContain("couldn't write the JUnit report");
  });

  it("writes no report unless asked", () => {
    const checks = clean();
    cli([trace, "--checks", checks]); // the first run creates neatroots' own home folder
    const before = fs.readdirSync(dir).sort();
    cli([trace, "--checks", checks]);
    expect(fs.readdirSync(dir).sort()).toEqual(before);
  });
});
