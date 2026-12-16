import fs from "node:fs";
import path from "node:path";

// Where this copy of neatroots came from: a prebuilt bundle (~/.neatroots/app), a source checkout
// (install.sh --from-source or a git clone), or neither (a dev run of some other layout).

export function cliPath(): string {
  return fs.realpathSync(process.argv[1] ?? ".");
}

/** The prebuilt bundle root: app/neatroots/dist/cli.js → app. */
export function bundleDir(): string | undefined {
  const dir = path.resolve(path.dirname(cliPath()), "..", "..");
  return fs.existsSync(path.join(dir, ".neatroots-bundle")) && fs.existsSync(path.join(dir, "install.sh")) ? dir : undefined;
}

/** Normalize a tag or commit from `.neatroots-bundle`, ignoring blank or placeholder values. */
function buildPart(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed !== "unknown" ? trimmed : null;
}

/** Build identity from `.neatroots-bundle`: tag and commit when both exist, so RC-to-final and same-tag rebuilds both differ. */
export function bundleBuild(dir: string | undefined): string | null {
  if (!dir) return null;
  try {
    const info = JSON.parse(fs.readFileSync(path.join(dir, ".neatroots-bundle"), "utf8"));
    if (!info || typeof info !== "object") return null;
    const tag = buildPart(info.tag);
    const commit = buildPart(info.commit);
    if (tag && commit) return tag === commit ? tag : `${tag}@${commit}`;
    // Older bundles only recorded the commit; tag-only metadata falls back to the tag.
    return tag ?? commit;
  } catch {
    // Missing or unreadable metadata must not prevent starting or updating neatroots.
  }
  return null;
}

/** The source checkout root: packages/neatroots/dist/cli.js → repo. */
export function sourceDir(): string | undefined {
  const dir = path.resolve(path.dirname(cliPath()), "..", "..", "..");
  return fs.existsSync(path.join(dir, "install.sh")) && fs.existsSync(path.join(dir, "pnpm-workspace.yaml")) ? dir : undefined;
}

export interface InstallInfo {
  mode: "bundle" | "source" | "other";
  root: string | null;
  /** Folders to pip / npm install the steering hooks from. */
  steer_python: string | null;
  steer_ts: string | null;
  /** The runnable examples (examples/README.md lists them). */
  examples: string | null;
}

export function installInfo(): InstallInfo {
  const b = bundleDir();
  if (b) return { mode: "bundle", root: b, steer_python: path.join(b, "steer", "python", "neatroots-steer"), steer_ts: path.join(b, "steer", "ts"), examples: path.join(b, "examples") };
  const s = sourceDir();
  if (s) return { mode: "source", root: s, steer_python: path.join(s, "python", "neatroots-steer"), steer_ts: path.join(s, "packages", "steer-ts"), examples: path.join(s, "examples") };
  return { mode: "other", root: null, steer_python: null, steer_ts: null, examples: null };
}
