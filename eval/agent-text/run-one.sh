#!/bin/bash
# usage: run-one.sh <task> <cond> <rep>
set -u
task=$1; cond=$2; rep=$3
sha=$(awk -v c="$cond" '$1==c{print $2}' /tmp/ablation/conditions.tsv)
id=$(openssl rand -hex 4); W=/tmp/prc-$id
git -C /Users/enzodorosario/oss/pr-cockpit worktree add -q --detach "$W" "$sha"
(cd "$W" && pnpm install --offline --frozen-lockfile >/dev/null 2>&1)
name="$task-$cond-$rep"
printf '%s\t%s\t%s\t%s\t%s\n' "$name" "$task" "$cond" "$rep" "$W" >> /tmp/ablation/runs/map.tsv
start=$(date +%s)
cd "$W" && claude -p "$(cat /tmp/ablation/tasks/$task.md)" --model opus \
  --setting-sources project --strict-mcp-config --disable-slash-commands --no-session-persistence \
  --permission-mode bypassPermissions --output-format stream-json --verbose --max-budget-usd 25 \
  > "/tmp/ablation/runs/$name.jsonl" 2> "/tmp/ablation/runs/$name.stderr"
code=$?
end=$(date +%s)
printf '%s\t%s\t%s\n' "$name" "$code" "$((end-start))" >> /tmp/ablation/runs/done.tsv
