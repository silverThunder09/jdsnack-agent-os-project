#!/usr/bin/env node
// Runs one Codex turn through `codex app-server` (stdio) instead of `codex exec`.
// A thread started this way is saved like a Codex Desktop chat, so loop work
// shows in the desktop app's history (#615). It takes the same arguments the
// loop passes to `codex exec`, prints progress to stdout, and exits:
//   0  the turn completed
//   1  the turn failed or was interrupted (the error text is the last output)
//   75 the app server could not be started; the caller may retry with exec
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TRANSPORT_UNAVAILABLE = 75;

function usage(message) {
  if (message) process.stderr.write(`codex-app-server-run: ${message}\n`);
  process.stderr.write('Usage: codex-app-server-run.mjs --codex BIN [--name NAME] -- exec --cd DIR '
    + '[--sandbox MODE] [--model MODEL] [--config KEY=VALUE]... [--add-dir DIR]... PROMPT\n');
  process.exit(2);
}

export function parseArgs(argv) {
  const options = { codex: '', name: '', cwd: '', sandbox: '', model: '', configs: [], addDirs: [], prompt: '' };
  let i = 0;
  for (; i < argv.length && argv[i] !== '--'; i += 1) {
    if (argv[i] === '--codex') options.codex = argv[++i] ?? '';
    else if (argv[i] === '--name') options.name = argv[++i] ?? '';
    else throw new Error(`unknown option ${argv[i]}`);
  }
  const exec = argv.slice(i + 1);
  if (exec[0] !== 'exec') throw new Error('expected exec arguments after --');
  const positional = [];
  for (let j = 1; j < exec.length; j += 1) {
    const arg = exec[j];
    const value = () => {
      if (j + 1 >= exec.length) throw new Error(`${arg} needs a value`);
      j += 1;
      return exec[j];
    };
    if (arg === '--cd') options.cwd = value();
    else if (arg === '--sandbox') options.sandbox = value();
    else if (arg === '--model') options.model = value();
    else if (arg === '--config') options.configs.push(value());
    else if (arg === '--add-dir') options.addDirs.push(value());
    else if (arg.startsWith('--')) throw new Error(`unsupported exec option ${arg}`);
    else positional.push(arg);
  }
  if (!options.codex) throw new Error('--codex is required');
  if (!options.cwd) throw new Error('--cd is required');
  if (positional.length !== 1) throw new Error('exactly one prompt is required');
  options.prompt = positional[0];
  return options;
}

// `codex app-server -c` takes the same KEY=VALUE overrides as `codex exec --config`;
// extra writable folders are the workspace-write sandbox's writable_roots.
export function appServerArgs(options) {
  const args = [];
  for (const config of options.configs) args.push('-c', config);
  if (options.addDirs.length > 0) {
    args.push('-c', `sandbox_workspace_write.writable_roots=${JSON.stringify(options.addDirs)}`);
  }
  args.push('app-server');
  return args;
}

function describeItem(item) {
  switch (item?.type) {
    case 'agentMessage':
      return item.text ? `codex\n${item.text}` : '';
    case 'commandExecution': {
      const command = Array.isArray(item.command) ? item.command.join(' ') : item.command;
      const code = item.exitCode ?? item.exit_code;
      return `exec ${command ?? ''}${code === undefined || code === null ? '' : ` (exit ${code})`}`;
    }
    case 'fileChange': {
      const paths = (item.changes ?? []).map((change) => change.path).filter(Boolean);
      return paths.length > 0 ? `file change ${paths.join(', ')}` : 'file change';
    }
    case 'mcpToolCall':
      return `tool ${item.server ?? ''}/${item.tool ?? ''}`;
    default:
      return '';
  }
}

function errorText(error) {
  if (!error) return '';
  if (typeof error === 'string') return error;
  return [error.message, error.additionalDetails, error.codexErrorInfo && JSON.stringify(error.codexErrorInfo)]
    .filter(Boolean).join(' ');
}

export async function run(options, { spawnImpl = spawn, out = process.stdout, err = process.stderr } = {}) {
  const print = (text) => { if (text) out.write(`${text}\n`); };
  let child;
  try {
    child = spawnImpl(options.codex, appServerArgs(options), { stdio: ['pipe', 'pipe', 'inherit'] });
  } catch (error) {
    print(`codex app-server unavailable: ${error.message}`);
    return TRANSPORT_UNAVAILABLE;
  }

  let buffer = '';
  let nextId = 0;
  let threadId = '';
  let settle;
  const finished = new Promise((resolve) => { settle = resolve; });
  const pending = new Map();
  let lastError = '';

  const write = (message) => {
    if (!child.stdin.destroyed) child.stdin.write(`${JSON.stringify(message)}\n`);
  };
  const request = (method, params) => new Promise((resolve) => {
    nextId += 1;
    pending.set(nextId, resolve);
    write({ method, id: nextId, params });
  });

  const onMessage = (message) => {
    if (message.id !== undefined && !message.method) {
      const resolve = pending.get(message.id);
      pending.delete(message.id);
      if (resolve) resolve(message);
      return;
    }
    if (message.method && message.id !== undefined) {
      // approvalPolicy is "never", so a request here is unexpected: decline it
      // instead of waiting for a person who is not there.
      print(`declined app-server request ${message.method}`);
      write({ id: message.id, result: { decision: 'decline' } });
      return;
    }
    const params = message.params ?? {};
    if (threadId && params.threadId && params.threadId !== threadId) return;
    if (message.method === 'item/completed') print(describeItem(params.item));
    else if (message.method === 'error') {
      lastError = errorText(params.error) || lastError;
      print(`error: ${lastError}${params.willRetry ? ' (retrying)' : ''}`);
    } else if (message.method === 'turn/completed') {
      const status = params.turn?.status ?? 'unknown';
      const turnError = errorText(params.turn?.error);
      if (turnError) lastError = turnError;
      settle({ status, error: lastError });
    }
  };

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) {
        try { onMessage(JSON.parse(line)); } catch { print(line); }
      }
      newline = buffer.indexOf('\n');
    }
  });
  const exited = new Promise((resolve) => {
    child.on('error', (error) => resolve({ spawnError: error }));
    child.on('exit', (code, signal) => resolve({ code, signal }));
  });
  exited.then((result) => {
    for (const resolve of pending.values()) resolve({ error: { message: 'app-server exited' } });
    pending.clear();
    settle({ status: 'exited', error: lastError || `app-server exited (${result.spawnError?.message ?? result.code ?? result.signal})` });
  });
  const stop = () => { if (!child.killed) child.kill(); };
  process.once('SIGTERM', () => { stop(); process.exit(143); });
  process.once('SIGINT', () => { stop(); process.exit(130); });

  const init = await request('initialize', {
    clientInfo: { name: 'jdsnack_loop', title: 'JDSnack loop worker', version: '1.0.0' },
  });
  if (init.error) {
    print(`codex app-server unavailable: ${errorText(init.error)}`);
    stop();
    return TRANSPORT_UNAVAILABLE;
  }
  write({ method: 'initialized', params: {} });

  const started = await request('thread/start', {
    cwd: options.cwd,
    model: options.model || null,
    sandbox: options.sandbox || null,
    approvalPolicy: 'never',
    ephemeral: false,
  });
  threadId = started.result?.thread?.id ?? '';
  if (!threadId) {
    print(`codex app-server unavailable: ${errorText(started.error) || 'thread/start returned no thread'}`);
    stop();
    return TRANSPORT_UNAVAILABLE;
  }
  print(`codex thread ${threadId}`);
  if (process.env.JDSNACK_CODEX_THREAD_LOG) {
    try {
      appendFileSync(process.env.JDSNACK_CODEX_THREAD_LOG, `${threadId}\t${options.name}\n`);
    } catch (error) {
      print(`codex thread log not written: ${error.message}`);
    }
  }
  if (options.name) {
    const named = await request('thread/name/set', { threadId, name: options.name });
    if (named.error) print(`codex thread name not set: ${errorText(named.error)}`);
  }

  const turn = await request('turn/start', { threadId, input: [{ type: 'text', text: options.prompt }] });
  if (turn.error) {
    print(`error: ${errorText(turn.error)}`);
    err.write(`codex service error: ${errorText(turn.error)}\n`);
    stop();
    return 1;
  }
  const result = await finished;
  child.stdin.end();
  stop();
  if (result.status === 'completed') return 0;
  if (result.error) err.write(`codex service error: ${result.error}\n`);
  print(`codex turn ${result.status}${result.error ? `: ${result.error}` : ''}`);
  return 1;
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    usage(error.message);
  }
  run(options).then((code) => process.exit(code), (error) => {
    process.stdout.write(`codex app-server run failed: ${error.stack ?? error}\n`);
    process.exit(1);
  });
}
