import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { registerServiceCommands, systemdExecArg, systemdQuoted } from "../src/cli/service.js";
import { cloudApiBase } from "../src/ingest/importers/neatlogs-cloud.js";
import { bundleBuild } from "../src/util/install.js";
import { trimSlash } from "../src/util/url.js";
import { VERSION } from "../src/version.js";
import { makeRoots, tmpHome, type TestRoots } from "./helpers.js";

// From CodeQL's first scan of the repository.
describe("URL and service-unit helpers", () => {
  it("trims trailing slashes, in linear time on a long run of them", () => {
    expect(trimSlash("http://localhost:4100/")).toBe("http://localhost:4100");
    expect(trimSlash("http://localhost:4100///")).toBe("http://localhost:4100");
    expect(trimSlash("http://localhost:4100")).toBe("http://localhost:4100");
    expect(trimSlash("/")).toBe("");
    // `/\/+$/` backtracks over every slash from every start position: about 14 s on this input.
    const long = `${"/".repeat(200_000)}x`;
    const t0 = performance.now();
    expect(trimSlash(long)).toBe(long);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("derives the Neatlogs API host only for neatlogs.com and its subdomains", () => {
    expect(cloudApiBase("https://ingest.neatlogs.com")).toBe("https://app.neatlogs.com/api/v1/public");
    expect(cloudApiBase("https://ingest.eu.neatlogs.com")).toBe("https://app.eu.neatlogs.com/api/v1/public");
    expect(cloudApiBase("https://ingest.evilneatlogs.com")).toBe("https://ingest.evilneatlogs.com/api/v1/public");
  });

  it("quotes values for a systemd unit: backslashes, quotes and % specifiers", () => {
    expect(systemdQuoted("/usr/bin/node")).toBe('"/usr/bin/node"');
    expect(systemdQuoted('NEATROOTS_HOME=/home/a "b" \\c 100%')).toBe('"NEATROOTS_HOME=/home/a \\"b\\" \\\\c 100%%"');
    // systemd expands $NAME in ExecStart= but not in Environment=, so only exec arguments double it.
    expect(systemdExecArg("/opt/${NAME}/cli.js")).toBe('"/opt/$${NAME}/cli.js"');
    expect(systemdQuoted("NAME=${NAME}")).toBe('"NAME=${NAME}"');
  });
});

describe("update's build comparison (#597)", () => {
  it("combines tag and commit in bundleBuild and falls back cleanly", () => {
    const dir = tmpHome();
    try {
      const write = (content: string) => fs.writeFileSync(path.join(dir, ".neatroots-bundle"), content);
      expect(bundleBuild(undefined)).toBeNull();
      expect(bundleBuild(dir)).toBeNull();

      write(JSON.stringify({ tag: "v0.2.9-rc.1", commit: "abc1234" }));
      expect(bundleBuild(dir)).toBe("v0.2.9-rc.1@abc1234");

      write(JSON.stringify({ tag: "abc1234", commit: "abc1234" }));
      expect(bundleBuild(dir)).toBe("abc1234");

      write(JSON.stringify({ tag: "v0.2.9", commit: "unknown" }));
      expect(bundleBuild(dir)).toBe("v0.2.9");

      write(JSON.stringify({ commit: "abc1234" }));
      expect(bundleBuild(dir)).toBe("abc1234");

      write(JSON.stringify({ tag: "  ", commit: "unknown" }));
      expect(bundleBuild(dir)).toBeNull();

      write("null");
      expect(bundleBuild(dir)).toBeNull();

      write("{bad json");
      expect(bundleBuild(dir)).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  const rc = `v${VERSION}-rc.1`;
  const rel = `v${VERSION}`;

  it.each([
    {
      name: "warns for an RC-to-final update at the same version and commit",
      before: { tag: rc, commit: "abc1234" },
      after: { tag: rel, commit: "abc1234" },
      fromBuild: `${rc}@abc1234`,
      toBuild: `${rel}@abc1234`,
      warn: true,
    },
    {
      name: "warns for a rebuild under the same tag with a different commit",
      before: { tag: rel, commit: "abc1234" },
      after: { tag: rel, commit: "def5678" },
      fromBuild: `${rel}@abc1234`,
      toBuild: `${rel}@def5678`,
      warn: true,
    },
    {
      name: "stays quiet when reinstalling the running build",
      before: { tag: rc, commit: "abc1234" },
      after: { tag: rc, commit: "abc1234" },
      fromBuild: `${rc}@abc1234`,
      toBuild: `${rc}@abc1234`,
      warn: false,
    },
  ])("$name", async ({ before, after, fromBuild, toBuild, warn }) => {
    const dir = tmpHome();
    const argv = process.argv;
    let server: TestRoots | undefined;
    try {
      const bundle = path.join(dir, "app");
      const cli = path.join(bundle, "neatroots", "dist", "cli.js");
      fs.mkdirSync(path.dirname(cli), { recursive: true });
      fs.writeFileSync(cli, `console.log(${JSON.stringify(VERSION)});\n`);
      fs.writeFileSync(path.join(bundle, ".neatroots-bundle"), JSON.stringify(before));
      fs.writeFileSync(path.join(dir, "next.json"), JSON.stringify(after));
      // Exercise the actual update action with an installer that only replaces bundle metadata.
      fs.writeFileSync(path.join(bundle, "install.sh"), 'cp "$NEATROOTS_INSTALL_DIR/next.json" "$NEATROOTS_INSTALL_DIR/app/.neatroots-bundle"\n');
      process.argv = [process.execPath, cli];
      vi.spyOn(os, "homedir").mockReturnValue(dir); // Keep the developer's service out of the test.
      vi.stubEnv("NEATROOTS_HOME", path.join(dir, "home"));
      server = await makeRoots({ serve: true, noEngine: true });
      vi.stubEnv("NEATROOTS_PORT", String(server.roots.config.port));
      const output = vi.spyOn(console, "log").mockImplementation(() => {});
      const program = new Command();
      registerServiceCommands(program);
      await program.parseAsync(["update"], { from: "user" });

      const message = output.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(message.includes("Restart it to use")).toBe(warn);
      if (warn) {
        expect(message).toContain(`${VERSION} (${fromBuild})`);
        expect(message).toContain(`${VERSION} (${toBuild})`);
      }
      // Updating files on disk must not change the running server's reported identity.
      const status = await fetch(`${server.url}/api/status`).then((r) => r.json());
      expect(status).toMatchObject({ version: VERSION, build: fromBuild });
    } finally {
      await server?.close();
      process.argv = argv;
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
