#!/usr/bin/env python3 -I
"""Apply the pre-registered rule: per-run S, per-task medians, condition scores, prune decisions, leak audit."""
import json, os
from statistics import median

ROOT = os.environ.get('ABLATION_ROOT', '/tmp/ablation')
key = json.load(open(f'{ROOT}/judge/blind-key.json'))
verdicts = {key[f[:-len('.verdict.json')]]: json.load(open(f'{ROOT}/judge/{f}')) for f in os.listdir(f'{ROOT}/judge') if f.endswith('.verdict.json')}
runs = [json.load(open(f'{ROOT}/runs/scores/{f}')) for f in sorted(os.listdir(f'{ROOT}/runs/scores')) if f.endswith('.json') and not f.endswith('.probes.json')]
CRIT = ('correctness', 'architecture', 'tests', 'scope', 'quality')

rows = []
for r in runs:
    v = verdicts.get(r['name'], {})
    judge = sum(v.get(c, 0) for c in CRIT) if 'error' not in v and v else None
    a = r['audit']
    rows.append({
        'name': r['name'], 'task': r['task'], 'cond': r['cond'], 'check': 'pass' if r['check_exit'] == 0 else 'FAIL',
        'probes': f"{r['probes_passed']}/{r['probes_total']}", 'auto': r['auto_gated'], 'judge': judge,
        'S': None if judge is None else round(r['auto_gated'] + judge, 2), 'cost': a.get('total_cost_usd'), 'turns': a.get('num_turns'),
        'min': round((a.get('duration_ms') or 0) / 60000, 1), 'opened': a['opened'], 'repos': a['searched_repos'], 'doc_edits': r['doc_edits'],
        'crit': {c: v.get(c) for c in CRIT}, 'rationale': v.get('rationale', ''),
    })

med = {}
for task in ('t1', 't2'):
    for cond in 'ABC':
        ss = [x['S'] for x in rows if x['task'] == task and x['cond'] == cond and x['S'] is not None]
        med[(task, cond)] = median(ss) if ss else None
score = {c: (med[('t1', c)] + med[('t2', c)]) / 2 for c in 'ABC' if med[('t1', c)] is not None and med[('t2', c)] is not None}

decisions = []
if {'B', 'C'} <= score.keys():
    keep_b = score['B'] >= score['C'] + 2.0
    winner = 'B' if keep_b else 'C'
    decisions.append(f"B vs C: {score['B']:.2f} vs {score['C']:.2f} → {'KEEP' if keep_b else 'DELETE'} B's domain text")
    if 'A' in score:
        keep_a = score['A'] >= score[winner] + 2.0
        decisions.append(f"A vs {winner}: {score['A']:.2f} vs {score[winner]:.2f} → {'KEEP' if keep_a else 'DELETE'} A's vendored-reference text")
    for big, small in (('B', 'C'), ('A', 'B'), ('A', 'C')):
        if big in score and small in score and score[big] <= score[small] - 2.0:
            decisions.append(f'{big} HURTS vs {small}: {score[big]:.2f} vs {score[small]:.2f}')

json.dump({'rows': rows, 'medians': {f'{t}-{c}': m for (t, c), m in med.items()}, 'scores': score, 'decisions': decisions}, open(f'{ROOT}/results.json', 'w'), indent=1)
print(f"{'run':8} {'check':5} {'probes':6} {'auto':>5} {'judge':>5} {'S':>5} {'$':>6} {'turns':>5} {'min':>5}  opened / repos")
for x in sorted(rows, key=lambda x: (x['task'], x['cond'], x['name'])):
    print(f"{x['name']:8} {x['check']:5} {x['probes']:6} {x['auto']:5} {str(x['judge']):>5} {str(x['S']):>5} {x['cost'] or 0:6.2f} {str(x['turns']):>5} {x['min']:5}  {x['opened']} {x['repos']} {x['doc_edits'][:60]}")
print('\nmedians:', {f'{t}-{c}': m for (t, c), m in med.items()})
print('scores:', {c: round(s, 2) for c, s in score.items()})
print('\n'.join(decisions))
