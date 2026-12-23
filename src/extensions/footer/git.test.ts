import { watch } from "node:fs";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { EMPTY_GIT, fetchGitStatus, parseGitStatus, watchGitDir } from "./git";

const tempRoots: string[] = [];

const tempRoot = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "pim-footer-git-"));
  tempRoots.push(root);
  return root;
};

const git = (cwd: string, ...args: readonly string[]): void => {
  const proc = Bun.spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    { cwd }
  );
  if (proc.exitCode !== 0) {
    throw new Error(proc.stderr.toString());
  }
};

const tempRepo = async (): Promise<string> => {
  const root = await tempRoot();
  git(root, "init", "-b", "main");
  await Bun.write(join(root, "a.txt"), "a");
  // A file as new as the index makes the next git status rewrite the index.
  const past = new Date(Date.now() - 60_000);
  await utimes(join(root, "a.txt"), past, past);
  git(root, "add", ".");
  git(root, "commit", "-m", "init");
  // Let filesystem events from the setup drain before a watcher attaches.
  await Bun.sleep(300);
  return root;
};

const waitFor = async (condition: () => boolean): Promise<void> => {
  const deadline = Date.now() + 3000;
  while (!condition() && Date.now() < deadline) {
    await Bun.sleep(20);
  }
};

afterAll(async () => {
  await Promise.all(
    tempRoots.map((root) => rm(root, { force: true, recursive: true }))
  );
});

describe("parseGitStatus", () => {
  test("parses clean branch status", () => {
    expect(
      parseGitStatus(
        [
          "# branch.oid 123456",
          "# branch.head main",
          "# branch.upstream origin/main",
          "# branch.ab +0 -0",
        ].join("\n")
      )
    ).toEqual({
      branch: "main",
      dirty: false,
      ahead: 0,
      behind: 0,
    });
  });

  test("parses dirty state and ahead/behind counts", () => {
    expect(
      parseGitStatus(
        [
          "# branch.oid 123456",
          "# branch.head feature/footer",
          "# branch.upstream origin/feature/footer",
          "# branch.ab +12 -3",
          "1 .M N... 100644 100644 100644 abc abc src/file.ts",
          "? scratch.txt",
        ].join("\n")
      )
    ).toEqual({
      branch: "feature/footer",
      dirty: true,
      ahead: 12,
      behind: 3,
    });
  });

  test("labels detached heads explicitly", () => {
    expect(parseGitStatus("# branch.head (detached)\n")).toEqual({
      branch: "detached",
      dirty: false,
      ahead: 0,
      behind: 0,
    });
  });
});

describe("fetchGitStatus", () => {
  test("returns empty git state outside a git repository", async () => {
    const root = await tempRoot();

    expect(await fetchGitStatus(root)).toEqual(EMPTY_GIT);
  });

  test("does not touch the .git directory", async () => {
    const root = await tempRepo();
    const events: (string | null)[] = [];
    const watcher = watch(join(root, ".git"), (_event, filename) => {
      events.push(filename);
    });
    try {
      await Bun.sleep(100);
      expect((await fetchGitStatus(root)).branch).toBe("main");
      await Bun.sleep(500);
      expect(events).toEqual([]);
    } finally {
      watcher.close();
    }
  });
});

describe("watchGitDir", () => {
  test("ignores lock churn from an external git status", async () => {
    const root = await tempRepo();
    let changes = 0;
    const dispose = watchGitDir(root, () => changes++);
    try {
      await Bun.sleep(100);
      git(root, "status");
      await Bun.sleep(700);
      expect(changes).toBe(0);
    } finally {
      dispose();
    }
  });

  test("fires on add, commit, and branch switch", async () => {
    const root = await tempRepo();
    let changes = 0;
    const dispose = watchGitDir(root, () => changes++);
    try {
      await Bun.sleep(100);
      await Bun.write(join(root, "b.txt"), "b");
      for (const args of [
        ["add", "b.txt"],
        ["commit", "-m", "second"],
        ["switch", "-c", "other"],
      ]) {
        const before = changes;
        git(root, ...args);
        await waitFor(() => changes > before);
        expect(changes).toBeGreaterThan(before);
        // Outlast the debounce so a late event isn't credited to the next step.
        await Bun.sleep(400);
      }
    } finally {
      dispose();
    }
  });
});
