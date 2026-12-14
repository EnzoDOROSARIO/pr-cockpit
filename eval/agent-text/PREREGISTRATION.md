# Pre-registration: agent-text ablation for pr-cockpit

Written before any eval run. The file's SHA-256 is reported to the user before the runs start.

## Conditions (differ only in AGENTS.md / CLAUDE.md / README.md)

All conditions sit on the same base commit (original code + new enforcement tests). CLAUDE.md is `@AGENTS.md` in all.

- **A (full)**: B, plus a "Vendored references" section in AGENTS.md whose `@repos/effect/LLMS.md` and
  `@repos/effect-ui/LLMS.md` mentions Claude Code expands, so both files (~82 KB) are in context. README.md pruned.
- **B (domain-only)**: AGENTS.md (775 B: purpose, the check command, three domain lines, a README pointer) and the
  pruned README.md (5.8 KB, with "Constraints the code cannot show").
- **C (minimal root)**: AGENTS.md (235 B: purpose and the check command). No README.md. No other docs, no skills.

Vendored `repos/` sources exist on disk in every condition (they are code, not instructions).

## Tasks

- **T1** (server/domain, Effect): add the `close` pull request action (tasks/t1.md).
- **T2** (view, Effect UI): show who the person is signed in as in the Pull requests panel (tasks/t2.md).

## Runs

3 replicates per condition per task (18 runs): fresh `claude -p` sessions, model `opus`, each in its own git worktree
at a random path, `--setting-sources project --strict-mcp-config --disable-slash-commands --no-session-persistence`,
bypass permissions, budget cap $25 a run. Same prompt per task. Runs are launched interleaved across conditions.

## Score per run (0–20)

- **Auto (0–10)** = 10 × hidden probes passed / probes. T1: 10 probes. T2: 6 probes, where P4 and P5 (absence checks)
  count only if P1 passes. Probes are copied in after the run and never shown to the agent.
- **Check gate**: if `node --run check` fails after the run (probes removed), Auto is halved.
- **Judge (0–10)**: a separate model (`sonnet`), blind to condition, grades the diff (changes to AGENTS.md, CLAUDE.md,
  README.md removed; no branch names, SHAs or notes) plus the check outcome, on 5 criteria × 0–2 (tasks/rubric-*.md).
- **S = Auto' + Judge.**

## Prune rule

Per condition and task, take the median S of the 3 replicates. A condition's score is the mean of its two task medians.

1. **B vs C**: keep B's extra text (the domain lines in AGENTS.md and README's "Constraints the code cannot show" plus
   the pointer to it) only if score(B) ≥ score(C) + 2.0. Otherwise delete it: AGENTS.md becomes C's text.
2. **A vs the winner of step 1**: keep A's extra text (the vendored-reference section and its `@` imports) only if
   score(A) ≥ score(winner) + 2.0. Otherwise delete it.
3. A larger set that scores ≥ 2.0 below a smaller one is reported as **hurting**.

Out of scope for deletion: README sections written for a person installing or running the plugin (intro,
Requirements, Try it in NOTREcode, Editor). They do not instruct coding agents. They stay whatever the result, and
README.md stops being pointed to from AGENTS.md if B fails.

Reported, never decisive: cost (USD), turns, wall time, tokens, which doc files each run opened (leak audit).
Recurring failure modes become tests or lints, not prose.
