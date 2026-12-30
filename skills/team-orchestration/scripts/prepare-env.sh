#!/usr/bin/env bash
# Install a worktree's dependencies while sharing disk blocks with the machine's caches.
# Usage: prepare-env.sh <source-checkout> [worktree=.]
set -euo pipefail

src=$(cd "${1:?usage: prepare-env.sh <source-checkout> [worktree]}" && pwd -P)
wt=$(cd "${2:-.}" && pwd -P)
if [ "$src" = "$wt" ]; then echo "source and worktree are the same folder" >&2; exit 2; fi

# Copy-on-write only: a hardlink or symlink would let one worktree edit another's packages.
clone() {
  if [ "$(uname)" = Darwin ]; then cp -cR "$1" "$2"; else cp -R --reflink=always "$1" "$2"; fi
}

node_npm() {
  local from=$src/$1 to=$wt/$1
  # The hidden lockfile is written at the end of an install: older than the lock means a stale source.
  if [ ! -e "$to/node_modules" ] && [ -f "$from/node_modules/.package-lock.json" ] &&
    [ ! "$from/package-lock.json" -nt "$from/node_modules/.package-lock.json" ] &&
    cmp -s "$from/package-lock.json" "$to/package-lock.json" &&
    cmp -s "$from/package.json" "$to/package.json" &&
    ! grep -q '"workspaces"' "$to/package.json"; then
    if clone "$from/node_modules" "$to/node_modules" 2>/dev/null; then
      rm -rf "$to/node_modules/.cache" "$to/node_modules/.vite"
      echo "$1: node_modules cloned (copy-on-write)"
      return
    fi
    rm -rf "$to/node_modules"
  fi
  (cd "$to" && npm ci --prefer-offline --no-audit --no-fund)
  echo "$1: npm ci"
}

git -C "$wt" ls-files -- 'uv.lock' '**/uv.lock' 'package-lock.json' '**/package-lock.json' \
  'pnpm-lock.yaml' '**/pnpm-lock.yaml' 'bun.lock' '**/bun.lock' |
  while IFS= read -r lock; do
    dir=$(dirname "$lock")
    case $(basename "$lock") in
      uv.lock) (cd "$wt/$dir" && uv sync --locked) ;;
      package-lock.json) node_npm "$dir" ;;
      pnpm-lock.yaml) (cd "$wt/$dir" && pnpm install --frozen-lockfile --prefer-offline) ;;
      bun.lock) (cd "$wt/$dir" && bun install --frozen-lockfile) ;;
    esac </dev/null
  done
