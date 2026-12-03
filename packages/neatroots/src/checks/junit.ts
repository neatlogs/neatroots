import type { OfflineRun } from "./offline.js";

const SUITE = "neatroots check";
const CONFIG_CLASS = "neatroots.check";

// Characters XML 1.0 cannot carry at all, including a lone surrogate half. They are dropped.
const NOT_XML = /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

function esc(s: string): string {
  return s
    .replace(NOT_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/\r/g, "&#13;")
    .replace(/\n/g, "&#10;")
    .replace(/\t/g, "&#9;");
}

/** Text for an element body: line breaks stay, so a report with several findings reads as a list. */
function body(s: string): string {
  return esc(s).replace(/&#10;/g, "\n");
}

const wrap = (cases: string[], failures: number, errors: number): string => {
  const counts = `tests="${cases.length}" failures="${failures}" errors="${errors}" skipped="0"`;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<testsuites name="${SUITE}" ${counts}>`,
    `  <testsuite name="${SUITE}" ${counts}>`,
    ...cases,
    `  </testsuite>`,
    `</testsuites>`,
    ``,
  ].join("\n");
};

const errorCase = (name: string, message: string): string =>
  `    <testcase classname="${CONFIG_CLASS}" name="${esc(name)}">\n      <error message="${esc(message.split("\n")[0])}" type="neatroots.error">${body(message)}</error>\n    </testcase>`;

/** One testcase per run; a run with findings fails, naming each check, its title and evidence span ids, and copying nothing from the run's inputs or outputs. */
export function formatJUnit(r: { runs: OfflineRun[]; errors: string[] }): string {
  const cases: string[] = [];
  const seen = new Map<string, number>();
  let failures = 0;
  for (const run of r.runs) {
    const base = `${run.root_name ? `${run.root_name} ` : ""}${run.trace_id}`;
    // The same trace id can come from two files, or one file named twice: each testcase keeps its own name.
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const open = `    <testcase classname="${esc(run.file)}" name="${esc(n === 1 ? base : `${base} (${n})`)}"`;
    if (!run.findings.length) {
      cases.push(`${open}/>`);
      continue;
    }
    failures++;
    const lines = run.findings.map((f) => `${f.check_id}: ${f.title}${f.evidence_span_ids.length ? ` (evidence spans: ${f.evidence_span_ids.join(", ")})` : ""}`);
    const ids = run.findings.map((f) => f.check_id).join(", ");
    cases.push(`${open}>\n      <failure message="${esc(ids)}" type="neatroots.finding">${body(lines.join("\n"))}</failure>\n    </testcase>`);
  }
  // A check configuration error is an erroring testcase, so it never reads as a clean result.
  r.errors.forEach((e, i) => cases.push(errorCase(`check configuration error ${i + 1}`, e)));
  return wrap(cases, failures, r.errors.length);
}

/** The report for a run that could not finish (unreadable or invalid input): one erroring testcase. */
export function formatJUnitError(message: string): string {
  return wrap([errorCase(SUITE, message)], 0, 1);
}

/** What a report says about a file that could not be read: its name and where it stopped, never the importer's text, which can quote the file. */
export function describeInputError(file: string, message: string): string {
  const fileLine = /\bline (\d+):/.exec(message)?.[1];
  const at = /\(line (\d+) column (\d+)\)/.exec(message);
  const position = /\bposition (\d+)/.exec(message)?.[1];
  const where = fileLine ? `line ${fileLine}${at ? ` column ${at[2]}` : ""}` : at ? `line ${at[1]} column ${at[2]}` : position ? `position ${position}` : "";
  return `${file}: could not be read as a trace file${where ? ` (${where})` : ""}`;
}
