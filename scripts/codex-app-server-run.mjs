#!/usr/bin/env node
// Runs one Codex turn through `codex app-server` instead of `codex exec`.
// A thread started this way is saved like a Codex Desktop chat, so loop work
// shows in the desktop app's history (#615). With --shared-port the turn runs on
// the app server the desktop app also uses, so the developer can write in the
// session while it runs (ADR-058). When that server cannot be used, this process
// starts its own over stdio. It takes the same arguments the
// loop passes to `codex exec`, prints progress to stdout, and exits:
//   0  the turn completed
//   1  the turn failed or was interrupted (the error text is the last output)
//   75 the app server could not be started; the caller may retry with exec
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TRANSPORT_UNAVAILABLE = 75;
// After the developer stops a turn in the app, wait this long for their next message.
const INTERRUPT_WAIT_MS = 10 * 60 * 1000;

function usage(message) {
  if (message) process.stderr.write(`codex-app-server-run: ${message}\n`);
  process.stderr.write('Usage: codex-app-server-run.mjs --codex BIN [--name NAME] [--shared-port PORT] -- exec --cd DIR '
    + '[--sandbox MODE] [--model MODEL] [--config KEY=VALUE]... [--add-dir DIR]... PROMPT\n');
  process.exit(2);
}

export function parseArgs(argv) {
  const options = { codex: '', name: '', sharedPort: 0, cwd: '', sandbox: '', model: '', configs: [], addDirs: [], prompt: '' };
  let i = 0;
  for (; i < argv.length && argv[i] !== '--'; i += 1) {
    if (argv[i] === '--codex') options.codex = argv[++i] ?? '';
    else if (argv[i] === '--name') options.name = argv[++i] ?? '';
    else if (argv[i] === '--shared-port') {
      options.sharedPort = Number(argv[++i]);
      if (!Number.isInteger(options.sharedPort) || options.sharedPort < 1 || options.sharedPort > 65535) throw new Error('--shared-port needs a port');
    } else throw new Error(`unknown option ${argv[i]}`);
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

// One shared server serves every slot, so what the stdio server gets as process
// arguments and environment goes into the thread's own configuration.
export function threadConfig(options, env = process.env) {
  const config = {};
  for (const entry of options.configs) {
    const split = entry.indexOf('=');
    const value = entry.slice(split + 1);
    try { config[entry.slice(0, split)] = JSON.parse(value); } catch { config[entry.slice(0, split)] = value; }
  }
  if (options.addDirs.length > 0) config['sandbox_workspace_write.writable_roots'] = options.addDirs;
  for (const name of ['GRADLE_USER_HOME', 'PLAYWRIGHT_PORT']) {
    if (env[name]) config[`shell_environment_policy.set.${name}`] = env[name];
  }
  return config;
}

// Starts the shared server when it is not running yet. The script returns once
// the server answers, and the server outlives this process.
function startSharedServer(port) {
  const script = fileURLToPath(new URL('codex-shared-server.ps1', import.meta.url));
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Port', String(port)],
      { stdio: 'ignore', windowsHide: true, timeout: 60000 });
    child.on('error', () => resolve(false));
    child.on('exit', (code) => resolve(code === 0));
  });
}

function openSocket(port) {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    const timer = setTimeout(() => { socket.close(); resolve(null); }, 10000);
    socket.onopen = () => { clearTimeout(timer); resolve(socket); };
    socket.onerror = () => { clearTimeout(timer); resolve(null); };
  });
}

// Both transports: send one JSON message, receive messages, learn why it ended, close.
function socketTransport(socket) {
  let closed;
  const transport = {
    shared: true,
    exited: new Promise((resolve) => { closed = resolve; }),
    send: (message) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); },
    listen: (onLine) => { socket.onmessage = (event) => onLine(String(event.data)); },
    close: () => socket.close(),
  };
  socket.onclose = () => closed('shared server connection closed');
  return transport;
}

function childTransport(child) {
  let buffer = '';
  return {
    shared: false,
    exited: new Promise((resolve) => {
      child.on('error', (error) => resolve(error.message));
      child.on('exit', (code, signal) => resolve(code ?? signal));
    }),
    send: (message) => { if (!child.stdin.destroyed) child.stdin.write(`${JSON.stringify(message)}\n`); },
    listen: (onLine) => {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buffer += chunk;
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) if (line.trim()) onLine(line.trim());
      });
    },
    close: () => { child.stdin.end(); if (!child.killed) child.kill(); },
  };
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

export async function run(options, {
  spawnImpl = spawn, connect = openSocket, startShared = startSharedServer, interruptWaitMs = INTERRUPT_WAIT_MS,
  out = process.stdout, err = process.stderr,
} = {}) {
  const print = (text) => { if (text) out.write(`${text}\n`); };
  if (options.sharedPort) {
    const socket = await connect(options.sharedPort)
      ?? (await startShared(options.sharedPort) ? await connect(options.sharedPort) : null);
    if (socket) {
      const code = await runTurn(options, socketTransport(socket), { print, err, interruptWaitMs });
      if (code !== TRANSPORT_UNAVAILABLE) return code;
    }
    print('shared Codex server unavailable; this session stays locked in the app until the turn ends');
  }
  let child;
  try {
    child = spawnImpl(options.codex, appServerArgs(options), { stdio: ['pipe', 'pipe', 'inherit'] });
  } catch (error) {
    print(`codex app-server unavailable: ${error.message}`);
    return TRANSPORT_UNAVAILABLE;
  }
  return runTurn(options, childTransport(child), { print, err, interruptWaitMs });
}

async function runTurn(options, transport, { print, err, interruptWaitMs }) {
  let nextId = 0;
  let threadId = '';
  let turnId = '';
  let settle;
  let interruptTimer;
  const finished = new Promise((resolve) => { settle = resolve; });
  const pending = new Map();
  let lastError = '';

  const request = (method, params) => new Promise((resolve) => {
    nextId += 1;
    pending.set(nextId, resolve);
    transport.send({ method, id: nextId, params });
  });

  const onMessage = (message) => {
    if (message.id !== undefined && !message.method) {
      const resolve = pending.get(message.id);
      pending.delete(message.id);
      if (resolve) resolve(message);
      return;
    }
    const params = message.params ?? {};
    if (message.method && message.id !== undefined) {
      // On the shared server, requests of other threads belong to the app.
      if (transport.shared && params.threadId !== threadId) return;
      // approvalPolicy is "never", so a request here is unexpected: decline it
      // instead of waiting for a person who is not there.
      print(`declined app-server request ${message.method}`);
      transport.send({ id: message.id, result: { decision: 'decline' } });
      return;
    }
    if (transport.shared ? params.threadId !== threadId : threadId && params.threadId && params.threadId !== threadId) return;
    if (message.method === 'turn/started') {
      clearTimeout(interruptTimer);
      turnId = params.turn?.id ?? turnId;
    } else if (message.method === 'item/completed') print(describeItem(params.item));
    else if (message.method === 'error') {
      lastError = errorText(params.error) || lastError;
      print(`error: ${lastError}${params.willRetry ? ' (retrying)' : ''}`);
    } else if (message.method === 'turn/completed') {
      const status = params.turn?.status ?? 'unknown';
      const turnError = errorText(params.turn?.error);
      if (turnError) lastError = turnError;
      if (transport.shared && status === 'interrupted') {
        // Stopped in the app: the developer usually writes what to do instead.
        print('codex turn stopped in the app; waiting for the next message');
        clearTimeout(interruptTimer);
        interruptTimer = setTimeout(() => settle({ status, error: lastError }), interruptWaitMs);
      } else settle({ status, error: lastError });
    }
  };

  transport.listen((line) => {
    let message;
    try { message = JSON.parse(line); } catch { print(line); return; }
    onMessage(message);
  });
  transport.exited.then((reason) => {
    clearTimeout(interruptTimer);
    for (const resolve of pending.values()) resolve({ error: { message: 'app-server exited' } });
    pending.clear();
    settle({ status: 'exited', error: lastError || `app-server exited (${reason})` });
  });
  // The shared server keeps running after this process, so stop the turn there first.
  const abort = (code) => {
    if (transport.shared && turnId) transport.send({ method: 'turn/interrupt', id: (nextId += 1), params: { threadId, turnId } });
    transport.close();
    setTimeout(() => process.exit(code), transport.shared ? 500 : 0);
  };
  const onTerm = () => abort(143);
  const onInt = () => abort(130);
  process.once('SIGTERM', onTerm);
  process.once('SIGINT', onInt);
  const end = (code) => {
    process.off('SIGTERM', onTerm);
    process.off('SIGINT', onInt);
    transport.close();
    return code;
  };

  const init = await request('initialize', {
    clientInfo: { name: 'jdsnack_loop', title: 'JDSnack loop worker', version: '1.0.0' },
    ...(transport.shared ? { capabilities: { experimentalApi: true } } : {}),
  });
  if (init.error) {
    print(`codex app-server unavailable: ${errorText(init.error)}`);
    return end(TRANSPORT_UNAVAILABLE);
  }
  transport.send({ method: 'initialized', params: {} });

  const started = await request('thread/start', {
    cwd: options.cwd,
    model: options.model || null,
    sandbox: options.sandbox || null,
    approvalPolicy: 'never',
    ephemeral: false,
    ...(transport.shared ? { config: threadConfig(options) } : {}),
  });
  threadId = started.result?.thread?.id ?? '';
  if (!threadId) {
    print(`codex app-server unavailable: ${errorText(started.error) || 'thread/start returned no thread'}`);
    return end(TRANSPORT_UNAVAILABLE);
  }
  print(`codex thread ${threadId}${transport.shared ? ' (shared with the app)' : ''}`);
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
    return end(1);
  }
  turnId ||= turn.result?.turn?.id ?? '';
  const result = await finished;
  end();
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
