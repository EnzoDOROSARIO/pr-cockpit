# Agent-text ablation: scorecard (2026-12-14)

Pre-registration: `PREREGISTRATION.md` (SHA-256 `804eec4f…`, written before any run). 18 fresh `claude -p` runs
(Opus), 3 per condition per task, each in its own worktree. Probes are hidden tests copied in after the run. The judge is
Sonnet grading blinded diffs. S = probes (0–10, halved if `node --run check` fails) + judge (0–10).

| Condition                                    | Auto-loaded context | T1 median S | T2 median S | Score | T1 $ | T2 $ |
| -------------------------------------------- | ------------------- | ----------- | ----------- | ----- | ---- | ---- |
| A: B + vendored refs (`@` imports LLMS.md ×2) | ~83 KB              | 18          | 17          | 17.5  | 1.20 | 1.93 |
| B: domain lines + pruned README              | 0.8 KB (+5.8 KB)    | 17          | 20          | 18.5  | 0.99 | 1.64 |
| C: minimal root                              | 0.2 KB              | 17          | 19          | 18.0  | 0.97 | 1.71 |

All 18 runs passed `node --run check` and every hidden probe (T1 10/10, T2 6/6), so only the judge separates them.

Decisions (rule: keep the larger set only if it beats the smaller by ≥ 2.0):

- B vs C: 18.5 vs 18.0, so B's domain text is **deleted**.
- A vs C: 17.5 vs 18.0, so the vendored-reference section and its `@` imports are **deleted**. A also cost about 20% more.
- No set scored ≥ 2.0 below a smaller one, so nothing measurably hurt; the extra text bought nothing either.

Leak audit (tool calls in the transcripts):

- No run read deleted docs through git history.
- The auto-imported LLMS.md files were never opened. One A run grepped `repos/effect-ui/LLMS.md` on disk. 4 of 6 C runs
  searched `repos/` without any pointer to it.
- A and B runs all opened README.md (they were told to). C runs re-read AGENTS.md, already in context.

Recurring failure modes, the same in every condition, turned into code:

- The in-memory forge and the GitHub strategy disagreed on check order (flagged in 7 of 9 T1 runs, inconsistently by
  the judge). Now `src/server/forge/forge-strategy-parity.test.ts`: every action in every pull request state, both forges,
  same outcome. A new action does not typecheck until it declares its GitHub answer. It found a real divergence
  (closed + forbidden merge), now fixed in the in-memory forge.
- Import order (4 T2 runs) was left alone: oxfmt's `sortImports` would reorder 171 files.

Rerun: create a working dir, set `ABLATION_ROOT`, build the condition commits from `texts/`, then
`run-one.sh <task> <cond> <rep>`, `score.py`, `judge.py`, `aggregate.py`.
