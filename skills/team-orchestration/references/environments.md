# Shared environments: many projects, many worktrees, one machine

Goal: a new worktree costs a few MB of disk and no new server. Share what is **read-only or a server**; keep separate what a
round **writes**. This is per machine, not per project: several projects run teams at the same time.

| Thing | Share | Keep per worktree |
|---|---|---|
| Package downloads (uv, npm, pnpm, bun, cargo, go, gradle) | the tool's own global cache | nothing |
| `.venv`, `node_modules` | disk blocks, through copy-on-write or the tool's store | the folder itself |
| Postgres, MySQL, Mongo, Redis, RabbitMQ… | one server per machine | database, prefix or vhost |
| Dev server, build output, `.env` | nothing | own port, own folder |

**Never symlink one `.venv` or `node_modules` into several worktrees**: one round's install changes the packages under every
other running round, and an editable Python install points at a single worktree's source.

## Dependencies

After `git worktree add`, before the brief goes out (`<skill>` = this skill's folder):

```sh
<skill>/scripts/prepare-env.sh <main checkout> <worktree>
```

It handles each committed lockfile (`uv.lock`, `package-lock.json`, `pnpm-lock.yaml`, `bun.lock`). For npm it clones
`node_modules` from the main checkout when both files match, otherwise it runs `npm ci`. Keep the main checkout installed.

Measured on macOS/APFS (2026-12-30, one web + Python project):

| Per worktree | `du` shows | Disk really used |
|---|---|---|
| `npm ci` | 293 MB | 304 MB |
| `node_modules` cloned | 306 MB | 8 MB |
| `uv sync`, warm cache | 187 MB | 3 MB |

`du` counts shared blocks in full; compare free space (`df`) before and after instead.

- **Python**: use uv. It clones from its cache on macOS and Linux, and hardlinks on Windows. The cache must be on the same file
  system as the worktrees, else it copies (`UV_CACHE_DIR` moves it). pip, Poetry and conda projects → propose uv to the
  owner, don't migrate unasked.
- **Node**: bun clones on macOS and hardlinks on Linux/Windows. pnpm can go further with `virtualStoreType: global` in
  `pnpm-workspace.yaml` (each `node_modules` holds only symlinks into the store). That is a repo change: ask the owner.
- **npm on Linux**: cloning needs btrfs or XFS with reflink. On ext4 the script falls back to `npm ci` at full cost; there pnpm
  or bun is the real fix.
- **Rust, Go, Gradle, Maven**: Go, Gradle and Maven share their caches by default. Rust `target/` is the big one: use `sccache`, or
  one `CARGO_TARGET_DIR` per project if builds waiting on each other is acceptable.
- **Playwright browsers, model weights, datasets**: one machine cache, read-only for rounds; never inside a worktree.
- **A round that adds or upgrades a package** does it in its own worktree only and commits the lockfile. Others pick it up when they
  rebase, by running the script or the tool's install again.

## Services: one server per machine

1. **Look first**: `docker ps`, native services, the project team file. A shared one is already running → use it, don't start another.
2. None → start only what is needed from [../assets/shared-services.compose.yml](../assets/shared-services.compose.yml)
   (localhost only, memory limits, dev passwords; ports change through `DEV_PG_PORT` and so on). Copy it to
   `~/.config/team-orchestration/` first, so updating the skill does not change a running stack.
3. Record it under `## Shared services` in `workers.md` (address, version, who may restart it). Never write real secrets there.

| Service | Each worktree gets |
|---|---|
| Postgres | database `<project>_<slug>`; make it fast with `CREATE DATABASE … TEMPLATE <project>_base` (migrated once, no open connections) |
| MySQL, MongoDB | database `<project>_<slug>` |
| Redis | key prefix `<project>:<slug>:`; a client without prefixes → its own DB number. Never `FLUSHALL`, only `FLUSHDB` on your own number |
| RabbitMQ | vhost `<project>_<slug>` |
| Kafka, NATS | topic/subject and consumer-group prefix |
| S3/MinIO, Elasticsearch/OpenSearch | bucket or index prefix |
| Temporal | namespace, or task-queue prefix |
| Mail catcher | shared; filter by recipient |

- **Hyphens in a slug become underscores** in database names. Put the connection string in the worktree's own untracked `.env`.
- **Version or extension differs between projects** (Postgres 14 and 16, pgvector) → one server per version, still shared by its worktrees.
- **Testcontainers and per-run containers are the usual RAM leak**: one Postgres per test run and per worktree. Point tests at the
  shared server through an env var and let them create a random database. Seven such idle containers held about 1 GB (2026-12-30).
- **Needs its own server**: rounds that change server config, test upgrades, crash or restart the server, or measure performance.
  One at a time, with `--rm`, named `<project>-<slug>-…`.
- Safety rules for starting and stopping shared services: [testing.md](testing.md#environment).

## Dev servers and heavy work

- A round starts a dev server only when it must look at the UI, on its own port (`PORT=0` or a free port, never the project's default),
  and stops it before reporting. Never leave watchers (`tsc -w`, `vite`, `jest --watch`) running.
- Low parallelism per round (`-n 2`), because other projects are testing too.
- **One heavy job at a time per machine** (full suite, e2e, image build, VM), across projects. Take the lock:

  ```sh
  lock="${TMPDIR:-/tmp}/team-heavy.lock"
  until mkdir "$lock" 2>/dev/null; do sleep 10; done; trap 'rmdir "$lock"' EXIT
  <heavy command>
  ```

  Run it as one script. A lock left by a crash: check that no heavy job is running, then `rmdir` it.
- **Glance at the machine, don't gate on it.** The teammate limit is per project. When opening a batch of rounds, one quick look at free disk and
  memory is enough; no check per round, no counting other projects' teammates. Hold back only when it is really running out
  (under about 10 GB of free disk, or the machine is swapping heavily): clean up first, then go on.

## Cleaning up

Closing a round removes everything it created: worktree, branch, its database/vhost/keys, its containers, its dev server. At session
start, sweep leftovers **of this project only** (its prefix, its worktree root); list what belongs to others for the owner.
Caches: `uv cache prune`, `pnpm store prune`, `docker image prune` only when no install or build is running, with the owner's agreement.
Never `docker system prune --volumes`, and never `down -v` on the shared stack.
