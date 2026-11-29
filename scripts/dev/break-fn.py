#!/usr/bin/env python3
"""Deliberate breaks of the Edge Function code (index.ts): change ONE thing, restart the local function runtime, run the real
function test (npm run test:functions), expect a failure. index.ts is restored with git at the end (it must be committed first).

  python3 scripts/dev/break-fn.py scripts/dev/breaks/s13-fn.py
The list file defines BREAKS = [(id, what is broken, find, replace)] for supabase/functions/invite-resident/index.ts, and may also define
TARGET (another file, relative to the repo) and TEST_COMMAND (default: npm run test:functions). A test line that starts with FAIL (spaces allowed) is a failure.
"""
import importlib.util, os, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
spec = importlib.util.spec_from_file_location('breaks', sys.argv[1]); lst = importlib.util.module_from_spec(spec); spec.loader.exec_module(lst)
TARGET = os.path.join(ROOT, getattr(lst, 'TARGET', 'supabase/functions/invite-resident/index.ts'))
TEST_COMMAND = getattr(lst, 'TEST_COMMAND', 'npm run test:functions 2>&1')
ONLY = [x for x in os.environ.get('ONLY', '').split(',') if x]
sh = lambda cmd, t=900: subprocess.run(cmd, shell=True, cwd=ROOT, capture_output=True, text=True, timeout=t)
orig = open(TARGET, encoding='utf-8').read()
results = []
# The clean code must pass first. If it does not, every break would look "caught" and the whole run would prove nothing.
sh('docker restart supabase_edge_runtime_aen-bina-yon'); time.sleep(12)
base = sh(TEST_COMMAND)
if base.returncode != 0 or any(l.strip().startswith('FAIL') for l in base.stdout.splitlines()):
    print('BASELINE FAILED: the clean code does not pass its own test. Nothing was broken.', flush=True)
    print('\n'.join(l for l in base.stdout.splitlines() if l.strip().startswith('FAIL'))[:3000], flush=True)
    print('SUMMARY: aborted', flush=True)
    sys.exit(1)
print('BASELINE OK', flush=True)
try:
    for mid, desc, find, repl in lst.BREAKS:
        if ONLY and mid not in ONLY: continue
        if orig.count(find) != 1:
            print(mid, 'FIND_FAILED', orig.count(find), flush=True); results.append((mid, 'FIND_FAILED')); continue
        t0 = time.time()
        open(TARGET, 'w', encoding='utf-8').write(orig.replace(find, repl))
        sh('docker restart supabase_edge_runtime_aen-bina-yon'); time.sleep(12)
        r = sh(TEST_COMMAND)
        failed = [l for l in r.stdout.splitlines() if l.strip().startswith('FAIL')]
        # a test that crashed (non-zero exit but not one FAIL line) proves nothing: it is reported as CRASHED and must be run again
        status = 'CAUGHT' if failed else ('CRASHED' if r.returncode != 0 else 'MISSED')
        results.append((mid, status)); print(mid, status, desc, '|', len(failed), 'failed', f'{time.time() - t0:.0f}s', flush=True)
finally:
    open(TARGET, 'w', encoding='utf-8').write(orig)
    sh('docker restart supabase_edge_runtime_aen-bina-yon')
    print('RESTORED', open(TARGET, encoding='utf-8').read() == orig, flush=True)
    print('SUMMARY: caught', sum(1 for x in results if x[1] == 'CAUGHT'), 'of', len(results), '| not caught:', [x for x in results if x[1] != 'CAUGHT'], flush=True)
