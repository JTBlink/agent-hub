#!/bin/sh
# Use each checkout's own Git context during cleanup.
git_env=$(git rev-parse --local-env-vars) || exit 1
unset $git_env
exec node scripts/release/cleanup-release-worktree.mjs --post-commit
