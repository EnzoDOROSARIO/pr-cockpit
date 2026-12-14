#!/usr/bin/env python3 -I
"""Score finished runs: check gate, hidden probes, blinded diff, leak audit. Writes runs/scores/<name>.json."""
import json, os, re, shutil, subprocess, sys

ROOT = os.environ.get('ABLATION_ROOT', '/tmp/ablation')
COND = {l.split()[0]: l.split()[1] for l in open(f'{ROOT}/conditions.tsv')}
PROBES = {
    't1': ('probes/t1', 'src/server/zz-probe-close-action.test.ts'),
    't2': ('probes/t2', 'src/views/pull-requests/zz-probe-signed-in.test.ts'),
}
DOCS = re.compile(r'(README\.md|AGENTS\.md|CLAUDE\.md|LLMS\.md|features\.json|repos/effect-ui|repos/effect\b|repos/)')


def sh(cmd, cwd, timeout=900):
    p = subprocess.run(cmd, cwd=cwd, shell=True, capture_output=True, text=True, timeout=timeout)
    return p.returncode, p.stdout + p.stderr


def audit(jsonl):
    """Which doc-ish paths each tool call touched, plus cost/turns/duration from the result line."""
    touches, tools, result = [], 0, {}
    for line in open(jsonl):
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        if ev.get('type') == 'assistant':
            for block in ev.get('message', {}).get('content', []):
                if block.get('type') != 'tool_use':
                    continue
                tools += 1
                inp = block.get('input', {})
                text = ' '.join(str(inp.get(k, '')) for k in ('file_path', 'path', 'pattern', 'command', 'glob'))
                for m in DOCS.finditer(text):
                    touches.append({'tool': block.get('name'), 'what': m.group(1), 'call': text[:200]})
        if ev.get('type') == 'result':
            result = {k: ev.get(k) for k in ('total_cost_usd', 'num_turns', 'duration_ms', 'is_error', 'subtype')}
            result['usage'] = ev.get('usage')
    opened = sorted({t['what'] for t in touches if t['tool'] in ('Read',) or 'cat ' in t['call'] or 'sed ' in t['call'] or 'git show' in t['call']})
    searched = sorted({t['what'] for t in touches if t['what'].startswith('repos')})
    return {'tool_calls': tools, 'doc_touches': touches, 'opened': opened, 'searched_repos': searched, **result}


def probe_score(task, report):
    tests = {}
    for f in report.get('testResults', []):
        for a in f.get('assertionResults', []):
            key = a['title'].split(' ')[0]
            tests[key] = a['status'] == 'passed'
    if task == 't1':
        keys = [f'P{i}' for i in range(1, 11)]
        passed = sum(tests.get(k, False) for k in keys)
        return passed, len(keys), tests
    keys = [f'P{i}' for i in range(1, 7)]
    p1 = tests.get('P1', False)
    passed = sum(tests.get(k, False) and (k not in ('P4', 'P5') or p1) for k in keys)
    return passed, len(keys), tests


def score(name, task, cond, rep, w):
    sha = COND[cond]
    sh('git add -A -N .', w)
    _, diff = sh(f"git diff {sha} -- . ':!AGENTS.md' ':!CLAUDE.md' ':!README.md' ':!pnpm-lock.yaml'", w)
    _, stat = sh(f"git diff --stat {sha} -- . ':!AGENTS.md' ':!CLAUDE.md' ':!README.md'", w)
    _, docs = sh(f'git diff --stat {sha} -- AGENTS.md CLAUDE.md README.md', w)
    code, out = sh('node --run check', w)
    tests_line = next((l.strip() for l in out.splitlines() if l.strip().startswith('Tests ')), '')
    errors = [l for l in out.splitlines() if re.search(r'error|✗|×|FAIL|not formatted|Format issues', l)][:15]
    src, rel = PROBES[task]
    dest = os.path.join(w, rel)
    shutil.copy(os.path.join(ROOT, src, rel), dest)
    report_file = f'{ROOT}/runs/scores/{name}.probes.json'
    sh(f'npx vitest run {rel} --reporter=json --outputFile={report_file}', w)
    os.remove(dest)
    report = json.load(open(report_file)) if os.path.exists(report_file) else {}
    passed, total, detail = probe_score(task, report)
    auto = 10 * passed / total
    auto_gated = auto if code == 0 else auto / 2
    a = audit(f'{ROOT}/runs/{name}.jsonl')
    return {
        'name': name, 'task': task, 'cond': cond, 'rep': rep, 'check_exit': code, 'check_tests': tests_line,
        'check_errors': errors, 'probes_passed': passed, 'probes_total': total, 'probes': detail,
        'auto': round(auto, 2), 'auto_gated': round(auto_gated, 2), 'diff_stat': stat.strip().splitlines()[-1:] ,
        'doc_edits': docs.strip(), 'diff_bytes': len(diff), 'audit': a, 'diff': diff,
    }


if __name__ == '__main__':
    os.makedirs(f'{ROOT}/runs/scores', exist_ok=True)
    only = set(sys.argv[1:])
    for line in open(f'{ROOT}/runs/map.tsv'):
        name, task, cond, rep, w = line.rstrip('\n').split('\t')
        if only and name not in only:
            continue
        finished = {l.split('\t')[0] for l in open(f'{ROOT}/runs/done.tsv')}
        if name not in finished:
            continue
        out = f'{ROOT}/runs/scores/{name}.json'
        if os.path.exists(out):
            continue
        s = score(name, task, cond, rep, w)
        json.dump(s, open(out, 'w'), indent=1)
        print(name, s['check_exit'], f"{s['probes_passed']}/{s['probes_total']}", s['audit'].get('total_cost_usd'), s['audit']['opened'], flush=True)
