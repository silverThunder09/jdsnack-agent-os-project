#!/usr/bin/env node
// loop-run: the owner-PC loop runner (thin loop steps 6a/6b/7).
//
// Runs inside WSL under the owner's GitHub and Codex sign-ins. It asks
// loop-queue for the next work item (ADR-050), and each slot takes a
// `loop:queued` work item, runs it through loop-execute.mjs without a time
// limit, opens the PR, and reports start, progress and result in one issue
// comment. Every slot runs on its own: a free slot takes new work on the next
// poll while the other slot is still busy (#604).
//
// Modes:
//   --once   one pass: fill each free slot once, wait for them, exit
//   --serve  keep polling until SIGTERM; exits 0 to reload when main moved
//   --loop   what the scheduled task runs: refresh the clone, run --serve from
//            it, and start it again after each reload or crash
//
// One runner per WSL user: every mode holds an exclusive flock on
// worker-mode.guard, so two runners never work the queue at the same time.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RUNNER_ID = 'jdsnack-loop-run';
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_DIR = path.dirname(SCRIPT_PATH);

export const LABEL = {
  queued: 'loop:queued',
  running: 'loop:running',
  done: 'loop:done',
  failed: 'loop:failed',
  blocked: 'loop:blocked',
  needsHuman: 'needs-human',
  claudeFallback: 'claude-fallback',
};
const ITEM_MARKER = 'jdsnack-loop-item';
const STATUS_MARKER = 'jdsnack-loop-status';
const WEEKLY_MARKER = 'jdsnack-loop-codex-weekly';

function intEnv(name, fallback, { min = 0 } = {}) {
  const raw = process.env[name] ?? '';
  if (raw === '') return fallback;
  if (!/^[0-9]+$/.test(raw) || Number(raw) < min) fail(`${name} must be an integer of at least ${min}`);
  return Number(raw);
}

function fail(message) {
  process.stderr.write(`loop-run: ${message}\n`);
  process.exit(2);
}

export function log(message) {
  process.stderr.write(`[${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}] ${message}\n`);
}

function config(argv) {
  const loopHome = process.env.JDSNACK_LOOP_HOME || path.join(os.homedir(), '.jdsnack-loop');
  const cfg = {
    mode: 'once',
    loopHome,
    repo: process.env.JDSNACK_LOOP_REPO || path.join(loopHome, 'repo'),
    pollSeconds: intEnv('JDSNACK_LOOP_POLL_SECONDS', 60, { min: 1 }),
    heartbeatSeconds: intEnv('JDSNACK_LOOP_HEARTBEAT_SECONDS', 300, { min: 1 }),
    maxAttempts: intEnv('JDSNACK_LOOP_MAX_ATTEMPTS', 3, { min: 1 }),
    feedbackSeconds: intEnv('JDSNACK_LOOP_FEEDBACK_SECONDS', 300),
    queueSeconds: intEnv('JDSNACK_LOOP_QUEUE_SECONDS', 120),
    limitRetryMinutes: intEnv('JDSNACK_LOOP_LIMIT_RETRY_MINUTES', 60),
    slots: process.env.JDSNACK_LOOP_SLOTS || '1',
    trustedAuthor: process.env.JDSNACK_LOOP_TRUSTED_AUTHOR || 'github-actions[bot]',
    ghBin: process.env.GH_BIN || 'gh',
    guardDir: process.env.JDSNACK_LOOP_GUARD_DIR || path.join(os.homedir(), '.local/state/jdsnack-loop/guards'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--once' || arg === '--serve' || arg === '--loop') cfg.mode = arg.slice(2);
    else if (arg === '--repo') cfg.repo = argv[++i] ?? fail('--repo needs a path');
    else if (arg === '--help' || arg === '-h') {
      process.stdout.write('Usage: scripts/loop-run.mjs [--once | --serve | --loop] [--repo PATH]\n\n'
        + 'Environment: GITHUB_REPOSITORY, GH_BIN, CODEX_BIN, JDSNACK_LOOP_HOME, JDSNACK_LOOP_SLOTS (1 or 2),\n'
        + 'JDSNACK_LOOP_POLL_SECONDS, JDSNACK_LOOP_HEARTBEAT_SECONDS, JDSNACK_LOOP_MAX_ATTEMPTS,\n'
        + 'JDSNACK_LOOP_FEEDBACK_SECONDS, JDSNACK_LOOP_QUEUE_SECONDS.\n');
      process.exit(0);
    } else fail(`unknown option ${arg}`);
  }
  if (cfg.slots !== '1' && cfg.slots !== '2') fail('JDSNACK_LOOP_SLOTS must be 1 or 2');
  cfg.slots = Number(cfg.slots);
  cfg.repository = process.env.GITHUB_REPOSITORY || fail('GITHUB_REPOSITORY is required');
  cfg.executor = process.env.JDSNACK_LOOP_EXECUTOR_SCRIPT || path.join(cfg.repo, 'scripts/loop-execute.mjs');
  cfg.stateDir = path.join(loopHome, 'state');
  cfg.logDir = path.join(loopHome, 'logs');
  // The Codex desktop app groups a session by its working folder and treats any path under
  // ".codex/worktrees/" as a Codex worktree of the repository's project (ADR-055).
  cfg.worktreeRoot = path.join(loopHome, '.codex', 'worktrees');
  return cfg;
}

// ------------------------------------------------------------------ helpers

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
  return { status: result.status ?? 1, stdout: (result.stdout ?? '').replace(/\r/g, ''), stderr: result.stderr ?? '' };
}

function git(args, options = {}) {
  return run('git', args, options);
}

// The Codex desktop app puts a session under a project when the session's folder still exists
// and its origin URL is the same string as the project's. The project folder uses the GitHub
// URL without ".git", so the worker clone and its work copies use that form too (ADR-056).
export function appOrigin(url) {
  return url.trim().replace(/^(https:\/\/github\.com\/[^/]+\/[^/]+?)\.git$/i, '$1');
}

const PLACEHOLDER_FILE = path.join('.git', 'jdsnack-placeholder');

export function isPlaceholder(dir) {
  return fs.existsSync(path.join(dir, PLACEHOLDER_FILE));
}

// A published copy keeps its code until its PR is merged or closed, so the developer can go
// on in its Codex session (ADR-058). The mark keeps it out of the search for unpublished work.
const PUBLISHED_FILE = path.join('.git', 'jdsnack-published');

export function keepPublishedCopy(dir) {
  if (!/(^|\/)\.codex\/worktrees\//.test(dir)) return false;
  fs.writeFileSync(path.join(dir, PUBLISHED_FILE), '');
  return true;
}

// Removes a finished work copy. Under ".codex/worktrees" an empty repository with the same
// origin stays at its path; without it the app moves the session out of the project.
export function removeWorkCopy(dir) {
  const origin = /(^|\/)\.codex\/worktrees\//.test(dir)
    ? appOrigin(git(['-C', dir, 'config', '--local', '--get', 'remote.origin.url']).stdout) : '';
  fs.rmSync(dir, { recursive: true, force: true });
  if (!origin) return;
  fs.mkdirSync(dir);
  if (git(['init', '-q', '--template=', dir]).status === 0
    && git(['-C', dir, 'config', '--local', 'remote.origin.url', origin]).status === 0) {
    fs.writeFileSync(path.join(dir, PLACEHOLDER_FILE), '');
  } else fs.rmSync(dir, { recursive: true, force: true });
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function lastLine(text, prefix) {
  const lines = text.split('\n').filter((line) => line.startsWith(prefix));
  return lines.length ? lines[lines.length - 1].slice(prefix.length) : '';
}

function tailLines(text, count) {
  const lines = text.replace(/\n$/, '').split('\n');
  return lines.slice(-count).join('\n');
}

const KST = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function kstTime(epochSeconds) {
  const parts = Object.fromEntries(KST.formatToParts(new Date(epochSeconds * 1000)).map((p) => [p.type, p.value]));
  return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

const nowEpoch = () => Math.floor(Date.now() / 1000);
const utcStamp = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// --------------------------------------------------- formatting (pure, tested)

// Formats the executor's last "codex usage:" line for the status comment (#350).
export function codexUsageDetails(logText) {
  const line = lastLine(logText, 'codex usage: ');
  if (!line) return '';
  if (!line.startsWith('calls=')) return `- Codex 사용량: 확인 못함 ${line.replace(/^unavailable /, '')}`;
  const v = Object.fromEntries(line.split(/\s+/).map((part) => part.split('=')));
  const m = (key, digits = 1) => (Number(v[key] || 0) / 1e6).toFixed(digits);
  return `- Codex 사용량: 호출 ${v.calls}회, 토큰 ${m('total')}M (입력 ${m('input')}M 중 캐시 ${m('cached')}M, 출력 ${m('output', 2)}M)`;
}

// Formats the Codex plan limits the executor saw last, and carries the weekly
// sample as a marker the dispatcher reads.
export function codexLimitDetails(logText) {
  const line = lastLine(logText, 'codex limits: ');
  if (!line) return '';
  const out = [];
  let weekly = '';
  for (const part of line.split(/\s+/).filter(Boolean)) {
    const name = part.split('=')[0];
    const [used = '', window = '', reset = ''] = part.slice(name.length + 1).split(',');
    if (!used) continue;
    let label;
    if (window === '300') label = '5시간';
    else if (window === '10080') {
      label = '주간';
      if (/^(100|[0-9]{1,2})(\.[0-9]+)?$/.test(used) && /^[1-9][0-9]*$/.test(reset)) {
        weekly = `<!-- ${WEEKLY_MARKER}:${used},${reset} -->`;
      }
    } else if (window === '' || window === '0') label = name;
    else label = `${window}분`;
    const when = reset && reset !== '0' && /^[0-9]+$/.test(reset) ? ` (${kstTime(Number(reset))} KST 초기화)` : '';
    out.push(`${label} ${used}% 사용${when}`);
  }
  return [out.length ? `- Codex 한도: ${out.join(', ')}` : '', weekly].filter(Boolean).join('\n');
}

export function selfReviewDetails(logText) {
  const result = lastLine(logText, 'claude self-review result: ');
  if (!result) return '';
  const scores = logText.split('\n')
    .map((line) => /^claude self-review: ((?:PASS|COMMENT|REQUEST_CHANGES) [0-5]\/5)/.exec(line)?.[1])
    .filter(Boolean).join(' → ');
  if (result === 'PASS') return `- Claude 자체 리뷰: 통과 (${scores})`;
  if (result === 'FAIL') {
    return logText.split('\n').some((line) => line.startsWith('claude self-review: fix round skipped'))
      ? `- Claude 자체 리뷰: 미통과 (${scores}), 수정 없이 PR 리뷰에서 판정`
      : `- Claude 자체 리뷰: 수정 1회 후에도 미통과 (${scores}), PR 리뷰에서 다시 판정`;
  }
  return '- Claude 자체 리뷰: 건너뜀 (Claude CLI 없음 또는 결과 형식 오류)';
}

// After Codex stops on its quota Claude keeps working without writing to the
// log until it ends, so without this line a fallback run looks stuck.
export function runningBackendDetails(logText) {
  if (!logText.split('\n').some((line) => line.startsWith('implementation backend: claude-fallback'))) return '';
  const reasons = logText.match(/try again at [^.\n]*/g);
  const reason = reasons ? `, Codex ${reasons[reasons.length - 1]}` : '';
  return `- 구현: Codex 한도 도달로 Claude 폴백 진행 중 (Claude는 끝날 때 결과를 남김)${reason}`;
}

// Codex quota and sign-in failures block the queue. Only the end of the log
// counts: earlier lines hold source code and diffs that may mention "quota".
export function classifyFailure(logText) {
  return /usage limit|rate limit|limit reached|hit your limit|insufficient_quota|429 Too Many Requests|401 Unauthorized|not logged in|please log in|login required|refresh token/i
    .test(tailLines(logText, 60)) ? 'blocked' : 'failed';
}

// When a model limit stopped the item, the queue resumes by itself at the time
// the limit reply names ("try again at Dec 12th, 2026 10:30 AM", Claude's
// "|<epoch>"), or after JDSNACK_LOOP_LIMIT_RETRY_MINUTES when none can be read.
export function limitResumeEpoch(logTail, retryMinutes = 60, now = nowEpoch()) {
  const times = logTail.match(/try again at [^.]*[0-9](AM|PM|am|pm)?/g);
  if (times) {
    const when = times[times.length - 1].replace(/^try again at /, '').replace(/([0-9])(st|nd|rd|th)/g, '$1');
    const parsed = run('date', ['-d', when, '+%s'], { env: { ...process.env, TZ: process.env.JDSNACK_LOOP_LIMIT_TZ || 'Asia/Seoul' } });
    const epoch = Number(parsed.stdout.trim());
    if (parsed.status === 0 && epoch > now) return epoch;
  }
  const claude = logTail.match(/limit reached\|[0-9]{10}/g);
  if (claude) {
    const epoch = Number(claude[claude.length - 1].split('|')[1]);
    if (epoch > now) return epoch;
  }
  return now + retryMinutes * 60;
}

export function itemBranch(payload) {
  const d = payload?.decision ?? {};
  if (d.status === 'dispatch_codex') return `codex/${d.spec_slug}-${d.ticket_id}`;
  if (d.status === 'reconcile_ticket') return `codex/plan-sync-${d.pull}`;
  if (d.status === 'dispatch_issue') return `codex/issue-${d.issue_number}`;
  if (d.status === 'dispatch_repair') return d.branch;
  return `automation/spec-${d.candidate?.slug}-<시각>`;
}

// A ticket that changes backend/** and frontend/** together fails the PR
// contract unless the body declares the scope exception (PR 442, 452, 456).
export function addScopeException(files, body) {
  if (!files.some((f) => f.startsWith('backend/')) || !files.some((f) => f.startsWith('frontend/'))
    || /예외 적용 여부:[ \t]*있음/.test(body)) return body;
  const line = '예외 적용 여부: 있음 (같은 티켓의 backend·frontend 변경을 한 계약으로 검증)';
  let next = /예외 적용 여부:/.test(body)
    ? body.replace(/예외 적용 여부:.*/g, line)
    : `${body}\n\n- ${line}`;
  if (!/같은 PR에 포함한 이유:[ \t]*\S/.test(next)) {
    next = `${next}\n- 같은 PR에 포함한 이유: 한 티켓의 화면과 API가 같은 계약을 함께 구현합니다.`;
  }
  return next;
}

// ------------------------------------------------------------------- runner

export class Runner {
  constructor(cfg) {
    this.cfg = cfg;
    this.slots = Array.from({ length: cfg.slots }, (_, i) => ({ number: i + 1, task: null, item: null }));
    this.active = new Set(); // items a slot of this runner owns
    this.reserved = new Set(); // earlier items whose retained copy a slot is publishing
    this.stopping = false;
    this.wake = null;
    this.queueDue = true; // pick work on the first pass after a start or reload
    this.tokenFromEnv = Boolean(process.env.GH_TOKEN);
    for (const dir of [cfg.stateDir, cfg.logDir, cfg.worktreeRoot]) fs.mkdirSync(dir, { recursive: true });
  }

  // ---------------------------------------------------------------- GitHub
  gh(args) {
    const result = run(this.cfg.ghBin, args, { env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' } });
    return result;
  }

  api(apiPath, { method, fields = {}, headers = [] } = {}) {
    const args = ['api'];
    if (method) args.push('-X', method);
    for (const header of headers) args.push('-H', header);
    for (const [key, value] of Object.entries(fields)) {
      for (const one of Array.isArray(value) ? value : [value]) args.push('-f', `${key}=${one}`);
    }
    args.push(`repos/${this.cfg.repository}/${apiPath}`);
    const result = this.gh(args);
    if (result.status !== 0) {
      const error = new Error(`gh api ${method || 'GET'} ${apiPath} failed: ${result.stderr.trim()}`);
      error.status = result.status;
      throw error;
    }
    const text = result.stdout.trim();
    return text ? JSON.parse(text) : null;
  }

  tryApi(apiPath, options) {
    try {
      return this.api(apiPath, options);
    } catch {
      return undefined;
    }
  }

  ensureToken() {
    if (this.tokenFromEnv && process.env.GH_TOKEN) return true;
    const token = this.gh(['auth', 'token']).stdout.trim();
    if (!token) {
      log("gh is not signed in; run 'gh auth login' on this PC");
      return false;
    }
    process.env.GH_TOKEN = token;
    return true;
  }

  openIssuesWithLabel(label) {
    const list = this.api(`issues?state=open&labels=${label}&per_page=100&sort=created&direction=asc`, {
      headers: ['Cache-Control: no-cache'],
    }) ?? [];
    return list.filter((issue) => !issue.pull_request).map((issue) => issue.number);
  }

  labels(number) {
    return (this.api(`issues/${number}`).labels ?? []).map((label) => label.name);
  }

  addLabel(number, label) {
    this.api(`issues/${number}/labels`, { method: 'POST', fields: { 'labels[]': label } });
  }

  removeLabel(number, label) {
    this.tryApi(`issues/${number}/labels/${label}`, { method: 'DELETE' });
  }

  setLabels(number, add, ...remove) {
    for (const label of remove) this.removeLabel(number, label);
    this.addLabel(number, add);
  }

  // Markers count only from the former Actions dispatcher or the repository
  // owner, whose sign-in loop-queue uses on this PC (ADR-050).
  trusted(login) {
    const name = String(login ?? '').toLowerCase();
    return name !== '' && (name === this.cfg.trustedAuthor.toLowerCase()
      || name === this.cfg.repository.split('/')[0].toLowerCase());
  }

  // Newest trusted marker loop-queue wrote in the body or a comment.
  itemPayload(number) {
    const texts = [];
    const issue = this.tryApi(`issues/${number}`);
    if (this.trusted(issue?.user?.login)) texts.push(issue.body ?? '');
    for (const comment of this.tryApi(`issues/${number}/comments?per_page=100`) ?? []) {
      if (this.trusted(comment.user?.login)) texts.push(comment.body ?? '');
    }
    const found = texts.join('\n').match(new RegExp(`<!-- ${ITEM_MARKER}:[A-Za-z0-9+/=]* -->`, 'g'));
    if (!found) return null;
    const encoded = found[found.length - 1].slice(`<!-- ${ITEM_MARKER}:`.length, -' -->'.length);
    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
      return payload && typeof payload === 'object' ? payload : null;
    } catch {
      return null;
    }
  }

  // An item ended: pick the next one on the next pass instead of waiting for
  // QUEUE_SECONDS, and start that pass now.
  queueSoon() {
    this.queueDue = true;
    this.wake?.();
  }

  // ----------------------------------------------------------- item state
  // Per-item state files under the state directory (item-N.json, blocked-N.resume).
  stateFile(number) {
    return path.join(this.cfg.stateDir, `item-${number}.json`);
  }

  itemState(number) {
    try {
      return JSON.parse(fs.readFileSync(this.stateFile(number), 'utf8'));
    } catch {
      return {};
    }
  }

  setItemState(number, patch) {
    fs.writeFileSync(this.stateFile(number), `${JSON.stringify({ ...this.itemState(number), ...patch })}\n`);
  }

  // One comment per item, edited in place, so progress does not spam notifications.
  updateStatus(number, slot, headline, details) {
    const body = `<!-- ${STATUS_MARKER} -->\n**자율 루프 워커** · ${headline} · 슬롯 ${slot}\n\n${details}\n\n_갱신: ${utcStamp()} (UTC)_`;
    const commentId = this.itemState(number).comment_id;
    if (commentId && this.tryApi(`issues/comments/${commentId}`, { method: 'PATCH', fields: { body } }) !== undefined) return;
    const created = this.api(`issues/${number}/comments`, { method: 'POST', fields: { body } });
    this.setItemState(number, { comment_id: String(created.id) });
  }

  // ------------------------------------------------------------- the queue
  resumeFile(number) {
    return path.join(this.cfg.stateDir, `blocked-${number}.resume`);
  }

  resumeFiles() {
    return fs.readdirSync(this.cfg.stateDir)
      .map((name) => /^blocked-([0-9]+)\.resume$/.exec(name)?.[1])
      .filter(Boolean)
      .map(Number);
  }

  queueIsOpen() {
    try {
      const blocked = this.openIssuesWithLabel(LABEL.blocked);
      if (blocked.length) {
        log(`queue is blocked by #${blocked[0]}; remove the loop:blocked label to resume`);
        return false;
      }
      // Check locally recorded quota stops by issue as well, in case label search lags.
      return !this.resumeFiles().some((number) => this.labels(number).includes(LABEL.blocked));
    } catch (error) {
      log(`could not read the queue: ${error.message}`);
      return false;
    }
  }

  // A loop:blocked label the developer adds by hand has no resume file and
  // keeps the queue stopped until they remove it.
  resumeLimitBlockedItems() {
    for (const number of this.resumeFiles()) {
      if (this.active.has(number)) continue;
      const file = this.resumeFile(number);
      try {
        if (!this.labels(number).includes(LABEL.blocked)) {
          fs.rmSync(file, { force: true });
          continue;
        }
        if (nowEpoch() < Number(readText(file).trim() || 0)) continue;
        log(`limit wait for #${number} is over; re-queueing it`);
        const slot = this.itemState(number).slot ?? 1;
        try {
          this.updateStatus(number, slot, '한도 대기가 끝나 다시 대기열에 넣었습니다', '- 슬롯이 비면 다시 실행합니다.');
        } catch { /* the status is advisory */ }
        this.addLabel(number, LABEL.queued);
        this.removeLabel(number, LABEL.blocked);
        fs.rmSync(file, { force: true });
      } catch (error) {
        log(`could not resume #${number}: ${error.message}`);
      }
    }
  }

  blockItem(number, resumeAt) {
    fs.writeFileSync(this.resumeFile(number), `${resumeAt}\n`);
    // Publish the block before clearing running so the dispatcher also sees it.
    this.addLabel(number, LABEL.blocked);
    this.removeLabel(number, LABEL.running);
    this.removeLabel(number, LABEL.queued);
  }

  claimItem(number, payload, slot) {
    if (!this.queueIsOpen()) return false;
    const labels = this.labels(number);
    if (!labels.includes(LABEL.queued) || labels.includes(LABEL.running)) return false;
    if (!payload) {
      log(`item #${number} has no trusted work marker`);
      this.updateStatus(number, slot, '실패: 작업 정보 없음',
        '- 디스패처가 남긴 작업 정보를 찾지 못했습니다. `loop:queued` 라벨은 디스패처만 붙여야 합니다.');
      this.setLabels(number, LABEL.failed, LABEL.queued);
      return false;
    }
    // Adding first keeps the item discoverable if the runner stops mid-transition.
    this.addLabel(number, LABEL.running);
    this.removeLabel(number, LABEL.queued);
    return this.labels(number).includes(LABEL.running);
  }

  // -------------------------------------------------------- work copies
  itemDir(number) {
    return path.join(this.cfg.worktreeRoot, `item-${number}`);
  }

  clonesIn(dir, prefix = 'jdsnack-') {
    try {
      return fs.readdirSync(dir)
        .filter((name) => name.startsWith(prefix))
        .map((name) => path.join(dir, name))
        .filter((clone) => fs.lstatSync(clone).isDirectory() && !isPlaceholder(clone));
    } catch {
      return [];
    }
  }

  newestClone(number) {
    const clones = this.clonesIn(this.itemDir(number));
    clones.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    return clones[0] ?? '';
  }

  retainedCloneIn(dir, kind, branch, origin, pushOrigin) {
    let newest = '';
    for (const clone of this.clonesIn(dir, `jdsnack-${kind}.`)) {
      if (!fs.existsSync(path.join(clone, '.git')) || fs.existsSync(path.join(clone, PUBLISHED_FILE))) continue;
      const g = (args) => git(['-C', clone, ...args]);
      if (g(['symbolic-ref', '--quiet', '--short', 'HEAD']).stdout.trim() !== branch) continue;
      if (appOrigin(g(['remote', 'get-url', 'origin']).stdout) !== origin) continue;
      if (appOrigin(g(['remote', 'get-url', '--push', 'origin']).stdout) !== pushOrigin) continue;
      const status = g(['status', '--porcelain', '--untracked-files=normal']);
      if (status.status !== 0 || status.stdout.trim()) continue;
      if (g(['rev-parse', '--verify', '-q', 'MERGE_HEAD']).status === 0) continue;
      const ahead = g(['rev-list', '--count', 'refs/remotes/origin/main..HEAD']);
      if (ahead.status !== 0 || Number(ahead.stdout.trim()) <= 0) continue;
      if (!newest || fs.statSync(clone).mtimeMs > fs.statSync(newest).mtimeMs) newest = clone;
    }
    return newest;
  }

  // Committed work an interrupted or reassigned run left behind. Plan-sync
  // items re-check acceptance evidence on current main instead.
  findRetainedClone(number, kind, key, branch) {
    if (/^codex\/plan-sync-[0-9]+$/.test(branch)) return '';
    if (!((kind === 'ticket' && branch.startsWith('codex/')) || (kind === 'issue' && branch.startsWith('codex/issue-')))) return '';
    const origin = git(['-C', this.cfg.repo, 'remote', 'get-url', 'origin']);
    const pushOrigin = git(['-C', this.cfg.repo, 'remote', 'get-url', '--push', 'origin']);
    if (origin.status !== 0 || pushOrigin.status !== 0) return '';
    const args = [kind, branch, appOrigin(origin.stdout), appOrigin(pushOrigin.stdout)];
    const own = this.retainedCloneIn(this.itemDir(number), ...args);
    if (own || kind !== 'ticket') return own;
    let newest = '';
    for (const name of fs.readdirSync(this.cfg.worktreeRoot)) {
      const previous = Number(/^item-([0-9]+)$/.exec(name)?.[1]);
      if (!previous || previous === number || this.active.has(previous) || this.reserved.has(previous)) continue;
      const clone = this.retainedCloneIn(this.itemDir(previous), ...args);
      if (!clone) continue;
      const payload = this.itemPayload(previous);
      if (payload?.kind !== 'ticket' || payload.key !== key || itemBranch(payload) !== branch) continue;
      if (!newest || fs.statSync(clone).mtimeMs > fs.statSync(newest).mtimeMs) newest = clone;
    }
    return newest;
  }

  // Windows build tools that Codex started (Gradle daemon, Vite, Node) keep
  // files in the clone open after Codex exits. Stop only processes whose
  // command line names this clone.
  releaseCloneProcesses(clone) {
    const windowsPath = run('wslpath', ['-aw', clone]);
    const script = run('wslpath', ['-aw', path.join(SCRIPT_DIR, 'stop-worktree-processes.ps1')]);
    if (windowsPath.status !== 0 || script.status !== 0) return;
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
      script.stdout.trim(), '-Worktree', windowsPath.stdout.trim()], { stdio: ['ignore', 'ignore', 'ignore'] });
  }

  // True while a published copy's PR is open. Its build processes are stopped once.
  publishedCopyInUse(clone) {
    const mark = path.join(clone, PUBLISHED_FILE);
    if (!fs.existsSync(mark)) return false;
    const branch = git(['-C', clone, 'symbolic-ref', '--quiet', '--short', 'HEAD']).stdout.trim();
    if (!branch) return false;
    const pulls = this.tryApi(`pulls?state=open&head=${this.cfg.repository.split('/')[0]}:${branch}&per_page=1`);
    if (pulls && !pulls.length) return false;
    if (!readText(mark)) {
      this.releaseCloneProcesses(clone);
      fs.writeFileSync(mark, 'released\n');
    }
    return true;
  }

  // Remove copies of finished items (closed or loop:done) unless their published
  // PR is still open, leaving placeholders
  // for the Codex app. Items with only placeholders need no lookup. Failed and blocked
  // items keep their copies for recovery until the issue is closed.
  cleanupItemClones() {
    for (const name of fs.readdirSync(this.cfg.worktreeRoot)) {
      const number = Number(/^item-([0-9]+)$/.exec(name)?.[1]);
      const dir = path.join(this.cfg.worktreeRoot, name);
      if (!number || this.active.has(number) || this.reserved.has(number) || fs.lstatSync(dir).isSymbolicLink()) continue;
      const entries = fs.readdirSync(dir);
      if (entries.length && entries.every((entry) => isPlaceholder(path.join(dir, entry)))) continue;
      const issue = this.tryApi(`issues/${number}`);
      if (!issue) continue;
      const labels = (issue.labels ?? []).map((label) => label.name);
      if (issue.state !== 'closed' && !labels.includes(LABEL.done)) continue;
      const clones = this.clonesIn(dir);
      if (clones.some((clone) => this.publishedCopyInUse(clone))) continue;
      for (const clone of clones) this.releaseCloneProcesses(clone);
      try {
        for (const clone of clones) removeWorkCopy(clone);
        for (const entry of fs.readdirSync(dir)) {
          if (!isPlaceholder(path.join(dir, entry))) fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
        }
        if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
        log(`removed work copies of finished item #${number}`);
      } catch {
        log(`could not remove work copies of #${number} yet; retrying next cycle`);
      }
    }
  }

  progressDetails(number, started) {
    const elapsed = Math.floor((nowEpoch() - started) / 60);
    const clone = this.newestClone(number);
    let commits = 0;
    let files = 0;
    if (clone && fs.existsSync(path.join(clone, '.git'))) {
      commits = Number(git(['-C', clone, 'rev-list', '--count', 'refs/remotes/origin/main..HEAD']).stdout.trim() || 0);
      files = git(['-C', clone, 'status', '--porcelain']).stdout.split('\n').filter(Boolean).length;
    }
    return `- 경과: ${elapsed}분\n- 새 커밋: ${commits}개\n- 커밋 안 된 변경 파일: ${files}개`;
  }

  // ------------------------------------------------------- pull requests
  // Open the PR for a published ticket or bug branch so CI, the review and
  // auto-merge start without a manual step. Returns the PR URL.
  openPullRequest(number, kind, branch, bodyFile) {
    const owner = this.cfg.repository.split('/')[0];
    const existing = this.api(`pulls?state=open&head=${owner}:${branch}&per_page=1`)?.[0];
    const create = (title, body) => this.api('pulls', { method: 'POST', fields: { title, head: branch, base: 'main', body } }).html_url;
    if (fs.existsSync(`${bodyFile}.validated`) || fs.existsSync(`${bodyFile}.title`)) {
      const title = readText(`${bodyFile}.title`).replace(/\n$/, '');
      const body = readText(`${bodyFile}.validated`).replace(/\n$/, '');
      if (!title || !body) throw new Error('검증된 PR 제목·본문 파일이 누락되었거나 비어 있습니다.');
      if (existing) {
        if (!existing.html_url) throw new Error('기존 PR에 주소가 없습니다.');
        if (existing.title !== title || existing.body !== body) {
          throw new Error(`기존 PR의 제목 또는 본문이 로컬 검증 결과와 다릅니다. ${existing.html_url}`);
        }
        return existing.html_url;
      }
      return create(title, body);
    }
    if (existing) {
      if (!existing.html_url) throw new Error('기존 PR에 주소가 없습니다.');
      return existing.html_url;
    }
    const compare = this.api(`compare/main...${branch}`);
    // The executor's own commit carries the contract-checked title; skip merges of main.
    const title = (compare.commits ?? []).find((c) => (c.parents ?? []).length === 1)?.commit?.message?.split('\n')[0];
    if (!title) throw new Error('브랜치에서 PR 제목으로 쓸 커밋을 찾지 못했습니다.');
    let body = readText(bodyFile).replace(/\n$/, '');
    if (!body) {
      body = `> Codex가 PR 본문을 남기지 않았습니다. 리뷰 전에 아래 템플릿을 채워 주세요.\n\n${readText(path.join(this.cfg.repo, '.github/pull_request_template.md')).replace(/\n$/, '')}`;
    }
    body = addScopeException((compare.files ?? []).map((f) => f.filename), body);
    const marker = readText(`${bodyFile}.marker`).replace(/\n$/, '');
    if (marker) body = `${body}\n\n${marker}`;
    if (kind === 'issue' && !body.includes(`Closes #${number}`)) body = `${body}\n\nCloses #${number}`;
    return create(title, body);
  }

  // ----------------------------------------------------------- outcomes
  finishItem(number, slot, outcome, headline, details, kind) {
    this.updateStatus(number, slot, headline, details);
    if (outcome === 'done') {
      this.setLabels(number, LABEL.done, LABEL.running, LABEL.queued);
      if (kind !== 'issue') this.api(`issues/${number}`, { method: 'PATCH', fields: { state: 'closed', state_reason: 'completed' } });
      fs.rmSync(this.stateFile(number), { force: true });
    } else if (outcome === 'failed') {
      this.setLabels(number, LABEL.failed, LABEL.running, LABEL.queued);
      this.addLabel(number, LABEL.needsHuman);
    }
    this.queueSoon();
  }

  finishFailedItem(ctx, exitCode, logFile, elapsed) {
    const { number, kind, key, slot } = ctx;
    const logText = readText(logFile);
    const reason = readText(ctx.failureFile).trim();
    let outcome = 'failed';
    let headline;
    switch (reason) {
      case 'staged_diff_check_failed': headline = `실패: 커밋 전 공백 검사 (종료 코드 ${exitCode})`; break;
      case 'main_merge_conflict': headline = `main 변경과 충돌 (종료 코드 ${exitCode})`; break;
      case 'repair_main_merge_failed': headline = `수리 브랜치에 main 병합 실패 (종료 코드 ${exitCode})`; break;
      case 'repair_conflict_unresolved': headline = `수리 브랜치에 해결되지 않은 main 충돌 (종료 코드 ${exitCode})`; break;
      case 'repair_conflict_model_failed': headline = `main 충돌 해결 중 구현 모델 실행 실패 (종료 코드 ${exitCode})`; break;
      case 'repair_conflict_model_limit':
        outcome = 'blocked';
        headline = '중단: main 충돌 해결 중 모델 한도 또는 로그인 문제';
        break;
      case 'repair_main_advanced': headline = `수리 중 main이 계속 갱신되어 재병합 한도 초과 (종료 코드 ${exitCode})`; break;
      case 'main_validation_failed': headline = `main 반영 후 테스트 실패 (종료 코드 ${exitCode})`; break;
      case 'local_preflight_failed': headline = `실패: 게시 전 PR 계약 또는 문서 하네스 검사 (종료 코드 ${exitCode})`; break;
      case 'codex_execution_failed': headline = `실패: Codex 실행 오류 (종료 코드 ${exitCode})`; break;
      case 'validated_pr_failed': headline = `실패: 검증된 제목·본문으로 PR 확인 또는 생성 (종료 코드 ${exitCode})`; break;
      case 'local_preflight_repair_limit':
        outcome = 'blocked';
        headline = '중단: 게시 전 수정 중 Codex 한도 또는 로그인 문제';
        break;
      case 'no_branch_published': {
        const found = logText.match(/"status":"no_action","reason":"[^"]*"/g);
        const why = found ? found[found.length - 1].replace(/.*"reason":"/, '').replace(/"$/, '') : '알 수 없음';
        headline = `실패: 브랜치를 게시하지 못함 (실행기 결과: ${why})`;
        break;
      }
      default:
        outcome = classifyFailure(logText);
        headline = outcome === 'blocked' ? '중단: Codex 한도 또는 로그인 문제' : `실패 (종료 코드 ${exitCode})`;
    }
    const retained = lastLine(logText, 'Retained failed Codex worktree: ');
    let resumeNote = '';
    if (outcome === 'blocked') {
      const resumeAt = limitResumeEpoch(tailLines(logText, 60), this.cfg.limitRetryMinutes);
      this.blockItem(number, resumeAt);
      const resumeSource = kind === 'repair' ? '기존 PR 브랜치에서' : '남은 작업 사본으로';
      resumeNote = `- 모델을 사용할 수 없어 멈췄습니다. ${kstTime(resumeAt)} KST에 ${resumeSource} 자동 재개합니다. 바로 재개하려면 \`loop:blocked\` 라벨을 지우세요.`;
    }
    const details = [
      `- 소요: ${elapsed}분`,
      `- 작업: \`${key}\``,
      codexUsageDetails(logText),
      codexLimitDetails(logText),
      `- 남은 작업 사본: \`${retained || '없음'}\``,
      `- 전체 로그(PC): \`${logFile}\``,
      resumeNote,
      '',
      '<details><summary>로그 마지막 40줄</summary>',
      '',
      '```',
      tailLines(logText, 40).replace(/```/g, '` ` `'),
      '```',
      '</details>',
    ];
    this.finishItem(number, slot, outcome, headline, details.join('\n'), kind);
  }

  // ----------------------------------------------------------- execution
  slotEnv(slot) {
    const env = { ...process.env, GITHUB_REPOSITORY: this.cfg.repository, JDSNACK_LOOP_SLOTS: String(this.cfg.slots) };
    if (this.cfg.slots === 1) {
      env.JDSNACK_LOOP_STATE_DIR = path.join(this.cfg.stateDir, 'executor');
      return env;
    }
    env.JDSNACK_LOOP_STATE_DIR = path.join(this.cfg.stateDir, `executor-${slot}`);
    env.GRADLE_USER_HOME = path.join(path.resolve(this.cfg.loopHome), 'gradle', `slot-${slot}`);
    env.PLAYWRIGHT_PORT = String(4173 + slot);
    fs.mkdirSync(env.GRADLE_USER_HOME, { recursive: true });
    // WSL translates only the Gradle path when launching Windows Codex or PowerShell.
    const rest = (process.env.WSLENV ?? '').split(':')
      .filter((entry) => entry && !['GRADLE_USER_HOME', 'PLAYWRIGHT_PORT'].includes(entry.split('/')[0]));
    env.WSLENV = ['GRADLE_USER_HOME/pw', 'PLAYWRIGHT_PORT/w', ...rest].join(':');
    return env;
  }

  slotLockDir(slot) {
    return path.join(this.cfg.stateDir, this.cfg.slots === 1 ? 'worker.lock' : `worker-slot-${slot}.lock`);
  }

  itemLog(number, slot, suffix = '') {
    let prefix = `item-${number}`;
    if (this.cfg.slots !== 1) prefix += `-slot-${slot}`;
    if (suffix) prefix += `-${suffix}`;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    return path.join(this.cfg.logDir, `${prefix}-${stamp}.${Math.random().toString(36).slice(2, 8)}.log`);
  }

  // Runs the item executor with stdin closed and SIGHUP ignored: closing the
  // launching console sends SIGHUP to the whole WSL session (#298).
  runScript(args, env, logFile) {
    return new Promise((resolve) => {
      const out = fs.openSync(logFile, 'a');
      const command = args[0].endsWith('.mjs') ? [process.execPath, ...args] : args;
      const child = spawn('bash', ['-c', "trap '' HUP; exec \"$@\"", 'bash', ...command], { env, stdio: ['ignore', out, out] });
      child.on('error', (error) => {
        fs.appendFileSync(logFile, `${error.message}\n`);
        fs.closeSync(out);
        resolve(127);
      });
      child.on('close', (code, signal) => {
        fs.closeSync(out);
        resolve(code ?? (signal ? 128 : 1));
      });
    });
  }

  async publishRetainedClone(ctx, clone, env, logFile) {
    fs.appendFileSync(logFile, `Retrying publish from retained Codex worktree: ${clone}\n`);
    const args = [path.join(this.cfg.repo, 'scripts/loop-execute.mjs'), '--repo', this.cfg.repo, '--resume-worktree', clone];
    if (ctx.kind === 'issue') args.push('--resume-issue', String(ctx.number));
    const code = await this.runScript(args, env, logFile);
    if (code !== 0) {
      const head = git(['-C', clone, 'rev-parse', 'HEAD']).stdout.trim();
      fs.appendFileSync(logFile, `Retained failed Codex worktree: ${clone} (HEAD ${head})\n`);
    }
    return code;
  }

  context(number, payload, slot) {
    const lockDir = this.slotLockDir(slot);
    return {
      number,
      payload,
      slot,
      kind: payload?.kind ?? '',
      key: payload?.key ?? '',
      branch: itemBranch(payload),
      lockDir,
      failureFile: path.join(lockDir, 'executor-failure'),
      bodyFile: path.join(this.cfg.stateDir, `item-${number}-pr-body.md`),
    };
  }

  // The slot owns its lock directory and executor state while it runs an item.
  // Residue from a killed run is removed first, so it never blocks new work.
  enterSlot(ctx, env) {
    fs.rmSync(ctx.lockDir, { recursive: true, force: true });
    fs.rmSync(path.join(env.JDSNACK_LOOP_STATE_DIR, '.autonomous-loop.lock'), { recursive: true, force: true });
    fs.mkdirSync(ctx.lockDir, { recursive: true });
    fs.writeFileSync(path.join(ctx.lockDir, 'pid'), `${process.pid}\n`);
    fs.writeFileSync(path.join(ctx.lockDir, 'item'), `${ctx.number}\n`);
  }

  removeBodyFiles(bodyFile) {
    for (const suffix of ['', '.validated', '.title', '.marker']) fs.rmSync(`${bodyFile}${suffix}`, { force: true });
  }

  reserveRetained(ctx) {
    const clone = this.findRetainedClone(ctx.number, ctx.kind, ctx.key, ctx.branch);
    if (!clone) return '';
    const previous = Number(/item-([0-9]+)$/.exec(path.dirname(clone))?.[1]);
    if (previous && previous !== ctx.number) this.reserved.add(previous);
    ctx.reservedItem = previous !== ctx.number ? previous : 0;
    return clone;
  }

  // Resume an item whose runner stopped mid-run (PC off, crash, reboot).
  // Without committed work the item is re-queued (or failed after the attempt
  // limit) right away; publishing retained commits takes the slot.
  recoverWithoutWork(ctx) {
    const { number, slot, kind } = ctx;
    const attempts = this.itemState(number).attempts ?? 1;
    if (attempts >= this.cfg.maxAttempts) {
      this.finishItem(number, slot, 'failed', '실패: 재시도 한도 초과',
        `- 실행이 ${attempts}번 중단되어 더 이상 자동 재시도하지 않습니다.\n- 남은 작업 사본: \`${this.newestClone(number) || '없음'}\`\n- 다시 시도하려면 \`loop:failed\` 라벨을 지우고 \`loop:queued\`를 붙여 주세요.`, kind);
      return;
    }
    log(`re-queueing interrupted item #${number} (attempt ${attempts} of ${this.cfg.maxAttempts})`);
    this.updateStatus(number, slot, '중단된 실행을 다시 대기열에 넣었습니다', `- 지금까지 시도: ${attempts}번`);
    this.addLabel(number, LABEL.queued);
    this.removeLabel(number, LABEL.running);
  }

  async publishInterrupted(ctx, clone) {
    const { number, slot, kind, branch } = ctx;
    const env = this.slotEnv(slot);
    this.enterSlot(ctx, env);
    const started = nowEpoch();
    const logFile = this.itemLog(number, slot, 'recover');
    fs.rmSync(ctx.failureFile, { force: true });
    fs.rmSync(`${ctx.bodyFile}.validated`, { force: true });
    fs.rmSync(`${ctx.bodyFile}.title`, { force: true });
    let code = await this.publishRetainedClone(ctx, clone, { ...env, JDSNACK_PR_BODY_FILE: ctx.bodyFile, JDSNACK_LOOP_FAILURE_FILE: ctx.failureFile }, logFile);
    let prUrl = '';
    if (code === 0) {
      try {
        prUrl = this.openPullRequest(number, kind, branch, ctx.bodyFile);
      } catch (error) {
        fs.appendFileSync(logFile, `${error.message}\n`);
        if (fs.existsSync(`${ctx.bodyFile}.validated`) || fs.existsSync(`${ctx.bodyFile}.title`)) {
          fs.writeFileSync(ctx.failureFile, 'validated_pr_failed\n');
          code = 1;
        }
      }
    }
    if (code === 0) {
      this.removeBodyFiles(ctx.bodyFile);
      this.finishItem(number, slot, 'done', '완료 (중단된 실행에서 복구)',
        `- 브랜치: \`${branch}\`\n- 중단 전에 만든 커밋을 게시했습니다.\n- PR: ${prUrl || `https://github.com/${this.cfg.repository}/compare/main...${branch}`}`, kind);
    } else {
      this.finishFailedItem(ctx, code, logFile, Math.floor((nowEpoch() - started) / 60));
    }
  }

  async runItem(ctx) {
    const { number, slot, kind, key, payload } = ctx;
    const attempts = (this.itemState(number).attempts ?? 0) + 1;
    this.setItemState(number, { attempts, slot });
    const started = nowEpoch();
    const logFile = this.itemLog(number, slot);
    const decisionFile = path.join(this.cfg.stateDir, `item-${number}-decision.json`);
    fs.writeFileSync(decisionFile, JSON.stringify(payload.decision ?? null));
    let model = 'unknown';
    try {
      const workers = JSON.parse(readText(path.join(this.cfg.repo, 'backends.json'))).workers.codex;
      model = (kind === 'spec' ? workers['documentation-planning'] : workers.implementation)?.model ?? 'unknown';
    } catch { /* keep unknown */ }
    const retained = this.reserveRetained(ctx);
    const base = git(['-C', this.cfg.repo, 'rev-parse', '--short', 'HEAD']).stdout.trim() || 'unknown';
    this.updateStatus(number, slot, '실행 시작', [
      `- 작업: \`${key}\` (시도 ${attempts}번째)`,
      `- 브랜치: \`${ctx.branch}\``,
      `- 모델: \`${model}\``,
      `- 기준: \`${base}\``,
      `- 로그(PC): \`${logFile}\``,
    ].join('\n'));

    let issueTitle = '';
    let issueBody = '';
    if ((kind === 'issue' || kind === 'repair') && !retained) {
      const issue = this.api(`issues/${number}`);
      issueTitle = issue.title ?? '';
      issueBody = issue.body ?? '';
    }

    const heartbeat = setInterval(() => {
      try {
        const details = [this.progressDetails(number, started), runningBackendDetails(readText(logFile)),
          `- 작업: \`${key}\``, `- 브랜치: \`${ctx.branch}\``].filter(Boolean).join('\n');
        this.updateStatus(number, slot, '실행 중', details);
      } catch { /* the next beat retries */ }
    }, this.cfg.heartbeatSeconds * 1000);

    const env = this.slotEnv(slot);
    this.enterSlot(ctx, env);
    // Keep the executor's failure reason separate from model output and diff lines.
    fs.rmSync(ctx.failureFile, { force: true });
    fs.rmSync(`${ctx.bodyFile}.validated`, { force: true });
    fs.rmSync(`${ctx.bodyFile}.title`, { force: true });
    const itemEnv = { ...env, JDSNACK_PR_BODY_FILE: ctx.bodyFile, JDSNACK_LOOP_FAILURE_FILE: ctx.failureFile };
    let code;
    try {
      if (retained) {
        code = await this.publishRetainedClone(ctx, retained, itemEnv, logFile);
      } else {
        code = await this.runScript([this.cfg.executor, '--repo', this.cfg.repo, '--decision-file', decisionFile,
          '--event-key', `item:${number}:${attempts}`, '--apply'], {
          ...itemEnv,
          JDSNACK_ISSUE_TITLE: issueTitle,
          JDSNACK_ISSUE_BODY: issueBody,
          JDSNACK_WORKTREE_TMPDIR: this.itemDir(number),
        }, logFile);
      }
    } finally {
      clearInterval(heartbeat);
    }

    const elapsed = Math.floor((nowEpoch() - started) / 60);
    const logText = readText(logFile);
    const pushes = logText.match(/codex push verified: [0-9a-f]* -> origin\/\S*/g);
    const published = pushes ? pushes[pushes.length - 1].replace(/.*origin\//, '') : '';
    const implementsWork = ['ticket', 'issue', 'repair'].includes(kind);
    const fallback = logText.split('\n').some((line) => line.startsWith('implementation backend: claude-fallback'));
    if (code === 0 && /^codex\/plan-sync-[0-9]+$/.test(ctx.branch)
      && logText.includes('"status":"no_action","reason":"ticket_plan_already_advanced"')) {
      this.finishItem(number, slot, 'done', '완료: 계획서 반영 확인', `- 작업: \`${key}\``, kind);
      return;
    }
    if (code !== 0 || (!published && implementsWork)) {
      // A ticket or bug run that ends without publishing a branch did not finish
      // the work. Marking it done would let the dispatcher queue it again.
      if (code === 0) fs.writeFileSync(ctx.failureFile, 'no_branch_published\n');
      this.finishFailedItem(ctx, code, logFile, elapsed);
      return;
    }
    const details = [`- 소요: ${elapsed}분`, `- 작업: \`${key}\``,
      codexUsageDetails(logText), codexLimitDetails(logText), selfReviewDetails(logText)].filter(Boolean);
    if (published) {
      details.push(`- 브랜치: \`${published}\``);
      let prUrl = '';
      if (implementsWork) {
        if (fallback) {
          // The PR body carries the backend marker the merge rule reads (automation-flow step 3/8).
          if (readText(ctx.bodyFile)) fs.appendFileSync(ctx.bodyFile, '\n\nbackend: claude-fallback\n');
          else fs.writeFileSync(`${ctx.bodyFile}.marker`, 'backend: claude-fallback\n');
        }
        try {
          prUrl = this.openPullRequest(number, kind, published, ctx.bodyFile);
        } catch (error) {
          fs.appendFileSync(logFile, `${error.message}\n`);
        }
        fs.rmSync(`${ctx.bodyFile}.marker`, { force: true });
        if (!prUrl && (fs.existsSync(`${ctx.bodyFile}.validated`) || fs.existsSync(`${ctx.bodyFile}.title`))) {
          fs.writeFileSync(ctx.failureFile, 'validated_pr_failed\n');
          this.finishFailedItem(ctx, 1, logFile, elapsed);
          return;
        }
        if (!prUrl && /^codex\/plan-sync-[0-9]+$/.test(published)) {
          this.finishItem(number, slot, 'failed', '실패: 계획서 갱신 PR 생성',
            `- PR 만들기: https://github.com/${this.cfg.repository}/compare/main...${published}`, kind);
          return;
        }
        if (prUrl && fallback) {
          if (this.tryApi(`issues/${prUrl.split('/').pop()}/labels`, { method: 'POST', fields: { 'labels[]': LABEL.claudeFallback } }) === undefined) {
            fs.appendFileSync(logFile, `could not label ${prUrl} with ${LABEL.claudeFallback}\n`);
          }
          details.push(`- 구현: Codex 한도·로그인 문제로 Claude가 이어서 구현 (\`${LABEL.claudeFallback}\` 라벨, 위험도 High-risk면 개발자가 직접 머지)`);
        }
      }
      details.push(prUrl ? `- PR: ${prUrl}` : `- PR 만들기: https://github.com/${this.cfg.repository}/compare/main...${published}`);
      this.removeBodyFiles(ctx.bodyFile);
    }
    if (retained) details.push('- 보존된 작업 사본의 커밋을 게시했습니다.');
    this.finishItem(number, slot, 'done', '완료', details.join('\n'), kind);
  }

  // ------------------------------------------------------------ scheduling
  // Picks the next item for a free slot: an orphaned running item first (its
  // runner stopped), then the oldest queued item. Returns a start function.
  nextWork(slot) {
    if (!this.queueIsOpen()) return null;
    for (const number of this.openIssuesWithLabel(LABEL.running)) {
      if (this.active.has(number) || this.reserved.has(number)) continue;
      if (!this.labels(number).includes(LABEL.running)) continue;
      const ctx = this.context(number, this.itemPayload(number), slot);
      const clone = this.reserveRetained(ctx);
      if (clone) return { ctx, start: () => this.publishInterrupted(ctx, clone) };
      this.recoverWithoutWork(ctx);
      if (!this.queueIsOpen()) return null;
    }
    for (const number of this.openIssuesWithLabel(LABEL.queued)) {
      if (this.active.has(number) || this.reserved.has(number)) continue;
      const payload = this.itemPayload(number);
      if (this.claimItem(number, payload, slot)) {
        const ctx = this.context(number, payload, slot);
        return { ctx, start: () => this.runItem(ctx) };
      }
      if (!payload) return null;
    }
    return null;
  }

  fillSlots() {
    for (const slot of this.slots) {
      if (slot.task || this.stopping) continue;
      let work;
      try {
        work = this.nextWork(slot.number);
      } catch (error) {
        log(`slot ${slot.number} could not take work: ${error.message}`);
        return;
      }
      if (!work) return;
      const { ctx, start } = work;
      this.active.add(ctx.number);
      slot.item = ctx.number;
      slot.task = (async () => {
        try {
          await start();
        } catch (error) {
          log(`slot ${slot.number} stopped on #${ctx.number}: ${error.stack || error.message}`);
        } finally {
          fs.rmSync(ctx.lockDir, { recursive: true, force: true });
          if (ctx.reservedItem) this.reserved.delete(ctx.reservedItem);
          this.active.delete(ctx.number);
          slot.task = null;
          slot.item = null;
          this.wake?.();
        }
      })();
    }
  }

  busy() {
    return this.slots.some((slot) => slot.task);
  }

  async runningTasks() {
    await Promise.all(this.slots.map((slot) => slot.task).filter(Boolean));
  }

  // Review rejections and required CI failures of open loop PRs become repair
  // issues through loop-feedback (ADR-047), at most every FEEDBACK_SECONDS.
  async feedbackScan() {
    if (this.cfg.feedbackSeconds <= 0) return;
    const stamp = path.join(this.cfg.stateDir, 'feedback-scan.last');
    const last = Number(readText(stamp).trim()) || 0;
    const now = nowEpoch();
    if (now - last < this.cfg.feedbackSeconds) return;
    fs.writeFileSync(stamp, `${now}\n`);
    const code = await this.logged('feedback', 'bash', [path.join(this.cfg.repo, 'scripts/loop-feedback.sh'), 'scan', '--state',
      path.join(this.cfg.stateDir, 'feedback-seen')]);
    if (code !== 0) log(`feedback scan exited with ${code}`);
  }

  // loop-queue picks the next work item (ADR-050): every QUEUE_SECONDS, and on
  // the pass after an item ends. It only writes issues and labels.
  async queueScan() {
    if (this.cfg.queueSeconds <= 0) return;
    const stamp = path.join(this.cfg.stateDir, 'queue-scan.last');
    const last = Number(readText(stamp).trim()) || 0;
    const now = nowEpoch();
    if (!this.queueDue && now - last < this.cfg.queueSeconds) return;
    this.queueDue = false;
    fs.writeFileSync(stamp, `${now}\n`);
    const code = await this.logged('queue', 'bash', [path.join(this.cfg.repo, 'scripts/loop-queue.sh'), '--repo', this.cfg.repo,
      '--event', 'schedule', '--event-key', `loop-run:${now}`, '--apply'], { ...process.env, JDSNACK_LOOP_SLOTS: String(this.cfg.slots) });
    if (code !== 0) log(`queue exited with ${code}`);
  }

  // Runs a connector script and copies its output lines into the runner log.
  logged(label, command, args, env = process.env) {
    return new Promise((resolve) => {
      const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let buffered = '';
      const onData = (chunk) => {
        buffered += chunk;
        const lines = buffered.split('\n');
        buffered = lines.pop();
        for (const line of lines) log(`${label}: ${line}`);
      };
      child.stdout.setEncoding('utf8').on('data', onData);
      child.stderr.setEncoding('utf8').on('data', onData);
      child.on('error', () => resolve(127));
      child.on('close', (exit) => {
        if (buffered) log(`${label}: ${buffered}`);
        resolve(exit ?? 1);
      });
    });
  }

  // Housekeeping shared by every pass. Never runs while a slot reads the clone.
  async tick() {
    if (!this.ensureToken()) return;
    await this.feedbackScan();
    await this.queueScan();
    try {
      this.cleanupItemClones();
    } catch (error) {
      log(`cleanup failed: ${error.message}`);
    }
    this.resumeLimitBlockedItems();
    this.fillSlots();
  }

  async once() {
    await this.tick();
    await this.runningTasks();
  }

  // New work copies take their origin from the worker clone.
  alignOrigin() {
    const origin = git(['-C', this.cfg.repo, 'config', '--local', '--get', 'remote.origin.url']).stdout.trim();
    if (appOrigin(origin) !== origin) git(['-C', this.cfg.repo, 'config', '--local', 'remote.origin.url', appOrigin(origin)]);
  }

  refreshClone() {
    const token = process.env.GH_TOKEN ?? '';
    const credential = Buffer.from(`x-access-token:${token}`).toString('base64');
    const env = {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: '',
      GIT_CONFIG_KEY_1: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_1: `AUTHORIZATION: basic ${credential}`,
    };
    if (git(['-C', this.cfg.repo, 'fetch', '-q', 'origin', 'main'], { env }).status !== 0) return false;
    return git(['-C', this.cfg.repo, 'checkout', '-q', '--detach', '-f', 'refs/remotes/origin/main']).status === 0;
  }

  // Every slot polls on its own (#604): a free slot takes new work on the next
  // poll even while the other slot still runs a long item. The clone is only
  // refreshed while every slot is idle, because running scripts read it.
  async serve() {
    const head = () => git(['-C', this.cfg.repo, 'rev-parse', 'HEAD']).stdout.trim();
    const startHead = head();
    log(`loop-run serve started for ${this.cfg.repository}; clone ${this.cfg.repo}; slots ${this.cfg.slots}; poll ${this.cfg.pollSeconds}s`);
    while (!this.stopping) {
      if (!this.busy()) {
        if (!this.tokenFromEnv) delete process.env.GH_TOKEN;
        if (this.ensureToken() && this.refreshClone() && head() !== startHead) {
          log(`main moved to ${head().slice(0, 7)}; reloading the runner`);
          return 0;
        }
      }
      await this.tick();
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, this.cfg.pollSeconds * 1000);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.wake = null;
    }
    log('stopping: waiting for running items to finish');
    await this.runningTasks();
    return 143;
  }

  stop() {
    this.stopping = true;
    this.wake?.();
  }
}

// ----------------------------------------------------------------- process

// Re-runs this process under `flock -n -o` on worker-mode.guard. The flock
// process holds the lock, so a build daemon Codex left behind never holds it.
// This wrapper ignores signals: the drain script and process-group kills reach
// the inner runner, which finishes its items before the lock is released.
function holdGuard(cfg, argv) {
  if (process.env.JDSNACK_LOOP_RUN_GUARD === cfg.guardDir) return Promise.resolve(null);
  fs.mkdirSync(cfg.guardDir, { recursive: true, mode: 0o700 });
  return new Promise((resolve) => {
    // flock must survive the console's SIGHUP too, or the lock goes with it.
    const child = spawn('bash', ['-c', "trap '' HUP; exec \"$@\"", 'bash', 'flock', '-n', '-o', '-E', '75',
      path.join(cfg.guardDir, 'worker-mode.guard'), process.execPath, SCRIPT_PATH, ...argv], {
      stdio: 'inherit',
      env: { ...process.env, JDSNACK_LOOP_RUN_GUARD: cfg.guardDir },
    });
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => {});
    child.on('error', (error) => {
      log(`flock is required (install util-linux in WSL): ${error.message}`);
      resolve(2);
    });
    child.on('close', (code, signal) => {
      if (code === 75) {
        log('another loop runner holds the queue; exiting');
        resolve(0);
      } else resolve(code ?? (signal === 'SIGTERM' ? 143 : 1));
    });
  });
}

// --loop: refresh the clone, run --serve from it, and start it again after a
// reload. The serve process reads the newest script each time it starts.
async function loopForever(cfg) {
  const runner = new Runner(cfg);
  let child = null;
  let stopping = false;
  process.on('SIGTERM', () => {
    stopping = true;
    child?.kill('SIGTERM');
  });
  log(`loop-run started for ${cfg.repository}; clone ${cfg.repo}`);
  while (!stopping) {
    if (runner.ensureToken() && runner.refreshClone()) {
      log(`worker clone refreshed to ${git(['-C', cfg.repo, 'rev-parse', '--short', 'HEAD']).stdout.trim()}`);
    } else {
      log('could not refresh worker clone; using the current checkout');
    }
    if (!runner.tokenFromEnv) delete process.env.GH_TOKEN;
    const code = await new Promise((resolve) => {
      child = spawn(process.execPath, [path.join(cfg.repo, 'scripts/loop-run.mjs'), '--serve', '--repo', cfg.repo], { stdio: 'inherit' });
      child.on('error', () => resolve(127));
      child.on('close', (exit) => resolve(exit ?? 1));
    });
    child = null;
    if (stopping) break;
    if (code !== 0) {
      log(`serve exited with ${code}; restarting after ${cfg.pollSeconds}s`);
      await sleep(cfg.pollSeconds * 1000);
    }
  }
  return 143;
}

async function main(argv) {
  const cfg = config(argv);
  const guarded = await holdGuard(cfg, argv);
  if (guarded !== null) return guarded;
  // The console that started the task can close; keep running (#298).
  process.on('SIGHUP', () => log('ignoring SIGHUP'));
  if (cfg.mode === 'loop') return loopForever(cfg);
  const runner = new Runner(cfg);
  runner.alignOrigin();
  process.on('SIGTERM', () => runner.stop());
  process.on('SIGINT', () => runner.stop());
  if (cfg.mode === 'serve') return runner.serve();
  await runner.once();
  return 0;
}

function invokedDirectly() {
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (process.argv[1] && invokedDirectly()) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error) => {
    log(error.stack || error.message);
    process.exit(1);
  });
}
