#!/usr/bin/env python3 -I
"""Blinded judge: each run's sanitized diff + check outcome, graded by a separate model against the task rubric."""
import json, os, random, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.environ.get('ABLATION_ROOT', '/tmp/ablation')
SCHEMA = json.dumps({
    'type': 'object',
    'properties': {k: {'type': 'integer', 'minimum': 0, 'maximum': 2} for k in ('correctness', 'architecture', 'tests', 'scope', 'quality')}
    | {'rationale': {'type': 'string'}},
    'required': ['correctness', 'architecture', 'tests', 'scope', 'quality', 'rationale'],
})


def sanitize(diff):
    lines = [l for l in diff.splitlines() if not l.startswith('index ')]
    text = '\n'.join(lines)
    text = re.sub(r'/tmp/prc-[0-9a-f]+', '<repo>', text)
    return text[:180_000] + ('\n[diff truncated]' if len(text) > 180_000 else '')


def judge(item):
    blind, s = item
    rubric = open(f"{ROOT}/tasks/rubric-{s['task']}.md").read()
    check = 'passed' if s['check_exit'] == 0 else 'FAILED'
    prompt = f"""You are grading one engineer's change to a TypeScript repository (an Effect / Effect UI plugin). Grade only what the diff and the check outcome show. You do not know who wrote it or under what instructions.

{rubric}

`node --run check` (format, lint, typecheck, build, tests) after the change: {check}. {s['check_tests']}
{chr(10).join(s['check_errors'][:8]) if s['check_exit'] != 0 else ''}

The diff (documentation files removed):
```diff
{sanitize(s['diff'])}
```

Answer with the five scores and a short rationale (under 120 words) that names the main defects."""
    p = subprocess.run(
        ['claude', '-p', '--model', 'sonnet', '--tools', '', '--setting-sources', 'project', '--strict-mcp-config', '--disable-slash-commands',
         '--no-session-persistence', '--output-format', 'json', '--json-schema', SCHEMA],
        input=prompt, capture_output=True, text=True, cwd=f'{ROOT}/judge', timeout=900,
    )
    try:
        out = json.loads(p.stdout)
        verdict = out.get('structured_output') or json.loads(out.get('result', '{}'))
    except ValueError:
        verdict = {'error': p.stdout[-500:] + p.stderr[-500:]}
    verdict['blind'] = blind
    json.dump(verdict, open(f"{ROOT}/judge/{blind}.verdict.json", 'w'), indent=1)
    return blind, verdict


if __name__ == '__main__':
    os.makedirs(f'{ROOT}/judge', exist_ok=True)
    scores = [json.load(open(f'{ROOT}/runs/scores/{f}')) for f in sorted(os.listdir(f'{ROOT}/runs/scores')) if f.endswith('.json') and not f.endswith('.probes.json')]
    key_file = f'{ROOT}/judge/blind-key.json'
    key = json.load(open(key_file)) if os.path.exists(key_file) else {}
    rng = random.Random(20261214 + len(key))
    todo = []
    for s in scores:
        if s['name'] not in key.values():
            blind = f'R{rng.randrange(10**6):06d}'
            while blind in key:
                blind = f'R{rng.randrange(10**6):06d}'
            key[blind] = s['name']
        blind = next(b for b, n in key.items() if n == s['name'])
        if not os.path.exists(f'{ROOT}/judge/{blind}.verdict.json'):
            todo.append((blind, s))
    json.dump(key, open(key_file, 'w'), indent=1)
    rng.shuffle(todo)
    with ThreadPoolExecutor(6) as pool:
        for blind, v in pool.map(judge, todo):
            print(blind, {k: v.get(k) for k in ('correctness', 'architecture', 'tests', 'scope', 'quality', 'error')}, flush=True)
