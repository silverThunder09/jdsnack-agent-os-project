// Tests for codex-app-server-run.mjs against a fake app server (#615).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, appServerArgs, run } from './codex-app-server-run.mjs';
import { isServiceLimit } from './loop-execute.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fake = join(here, 'test-fixtures', 'fake-codex-app-server', 'codex');
const execArgs = ['exec', '--cd', '/work/item', '--sandbox', 'workspace-write', '--model', 'gpt-test',
  '--config', 'model_reasoning_effort="high"', '--add-dir', '/cache/gradle', '구현해라'];

async function runFake(mode, threadLog) {
  const dir = mkdtempSync(join(tmpdir(), 'fake-app-server-'));
  const log = join(dir, 'log.jsonl');
  process.env.FAKE_APP_SERVER_MODE = mode;
  process.env.FAKE_APP_SERVER_LOG = log;
  if (threadLog) process.env.JDSNACK_CODEX_THREAD_LOG = join(dir, 'threads.tsv');
  else delete process.env.JDSNACK_CODEX_THREAD_LOG;
  let output = '';
  let errors = '';
  const out = { write: (text) => { output += text; } };
  const err = { write: (text) => { errors += text; } };
  const options = parseArgs(['--codex', fake, '--name', '[루프] codex/x-T1', '--', ...execArgs]);
  const code = await run(options, { out, err });
  const entries = readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const threads = threadLog ? readFileSync(process.env.JDSNACK_CODEX_THREAD_LOG, 'utf8') : '';
  rmSync(dir, { recursive: true, force: true });
  return { code, output, errors, entries, threads };
}

test('parses the exec arguments the loop passes', () => {
  const options = parseArgs(['--codex', 'codex.exe', '--', ...execArgs]);
  assert.equal(options.cwd, '/work/item');
  assert.equal(options.sandbox, 'workspace-write');
  assert.equal(options.model, 'gpt-test');
  assert.equal(options.prompt, '구현해라');
  assert.deepEqual(appServerArgs(options), ['-c', 'model_reasoning_effort="high"',
    '-c', 'sandbox_workspace_write.writable_roots=["/cache/gradle"]', 'app-server']);
  assert.throws(() => parseArgs(['--codex', 'c', '--', 'exec', '--cd', 'x', '--json', 'p']), /unsupported/);
  assert.throws(() => parseArgs(['--codex', 'c', '--', 'exec', '--cd', 'x']), /prompt/);
});

test('a completed turn exits 0 and starts a saved, named thread', async () => {
  const { code, output, entries, threads } = await runFake('complete', true);
  assert.equal(code, 0);
  assert.match(output, /codex thread thr-1/);
  assert.match(output, /exec git status \(exit 0\)/);
  assert.match(output, /구현 완료/);
  assert.doesNotMatch(output, /not mine/);
  const start = entries.find((entry) => entry.method === 'thread/start');
  assert.deepEqual(start.params, { cwd: '/work/item', model: 'gpt-test', sandbox: 'workspace-write', approvalPolicy: 'never', ephemeral: false });
  assert.equal(entries.find((entry) => entry.method === 'thread/name/set').params.name, '[루프] codex/x-T1');
  assert.equal(entries.find((entry) => entry.method === 'turn/start').params.input[0].text, '구현해라');
  assert.deepEqual(entries[0].argv.slice(-1), ['app-server']);
  assert.equal(threads, 'thr-1\t[루프] codex/x-T1\n');
});

test('a failed turn exits 1 and ends with the limit text the loop looks for', async () => {
  const { code, output, errors } = await runFake('fail', false);
  assert.equal(code, 1);
  const lastLine = output.trim().split('\n').at(-1);
  assert.match(lastLine, /codex turn failed: .*usage limit/);
  assert.equal(isServiceLimit(errors), true);
  assert.equal(isServiceLimit('+ERROR: You have hit your usage limit.\nERROR: unrelated test failed'), false);
  assert.equal(isServiceLimit('[2026-12-21T10:00:00] ERROR: You have hit your usage limit.'), true);
});

test('an approval request is declined instead of waiting', async () => {
  const { code, output, entries } = await runFake('approval', false);
  assert.equal(code, 0);
  assert.match(output, /declined app-server request item\/commandExecution\/requestApproval/);
  assert.deepEqual(entries.find((entry) => entry.id === 99 && !entry.method).result, { decision: 'decline' });
});

test('an app server that cannot start exits 75 so the loop can use exec', async () => {
  assert.equal((await runFake('noinit', false)).code, 75);
  const options = parseArgs(['--codex', join(here, 'no-such-codex'), '--', ...execArgs]);
  assert.equal(await run(options, { out: { write() {} } }), 75);
});
