"""Publish path selection and collect independently verified CI results."""

import hashlib
import io
import json
import os
import re
import subprocess
import sys
import zipfile
from collections import Counter
from pathlib import Path


LIMIT = 16 * 1024
ARTIFACT_LIMIT = 256 * 1024
ROOT = Path(__file__).resolve().parent.parent
JOB_FILTERS = {
    'Test and build backend': 'backend',
    'Verify Flyway migrations on PostgreSQL': 'backend',
    'Test and build frontend': 'frontend',
    'Build backend container': 'container',
    'Run compose smoke test': 'container',
    'Validate Agent OS docs': 'docs',
    'Workflow CI': 'workflow',
}
KNOWN_JOBS = set(JOB_FILTERS) | {
    'Detect changed CI areas', 'Validate PR contract', 'PR CI Gate', 'review',
    'run_review', 'publish_review_check', 'real_url_e2e', 'approve_and_merge',
}
SUITES = {
    name: f'bash scripts/{name}.sh' for name in (
        'loop-dispatcher-test', 'loop-worker-test', 'file-review-rejection-test',
        'pr-contract-test-test', 'pr-review-gate-test', 'pre-push-git-invocation-test',
        'install-git-hooks-test', 'pre-push-empty-diff-test', 'pre-push-ai-review-test',
        'backends-contract-test', 'real-url-e2e-test',
    )
}
SUITES.update({
    name: f'pwsh -NoProfile -File scripts/{name}.ps1' + (
        ' -Workspace .' if name not in ('install-loop-worker-test', 'review-risk-test') else ''
    ) for name in (
        'install-loop-worker-test', 'review-risk-test', 'secure-review-temp-acl-contract-test',
        'codex-review-outcome-parser-test', 'verify-trusted-hook-bundle-acl-test',
        'verify-codex-auth-permissions-test', 'review-backend-fallback-contract-test',
        'complete-review-approval-contract-test',
    )
})
SUITES.update({name: f'./scripts/{name}.sh' for name in (
    'pr-ci-router-test', 'pr-feedback-workflow-test', 'codex-branch-review-workflow-test',
)})
SUITES['ci-test-evidence-test'] = 'python3 scripts/ci-test-evidence-test.py'
WORKFLOW_COMMAND = 'bash scripts/workflow-ci-test.sh --contracts-only'
ROUTER_PATH = '.github/workflows/pr-ci-router.yml'
RECORDER_PATH = 'scripts/ci-test-evidence.py'
# Immutable blobs from the last trusted split-job definition (issue-582 T2).
# Both must match the same base/head/merge to interpret its old artifact.
LEGACY_ROUTER_BLOB = '59bd79578a12f9beb177cef6f429340784879dbb'
LEGACY_RECORDER_BLOB = '599876f6a71b96f68632469c30e862d344835cdb'
LEGACY_DETECT_JOB = 'Detect changed CI areas'
DETECT_JOB = 'Validate PR contract'
CONTRACT_STEP = 'Validate PR title, commits, body, and scope'
SUITE_JOBS = {f'Workflow CI suite ({suite})': suite for suite in SUITES
              if suite != 'verify-codex-auth-permissions-test'}
KNOWN_JOBS.update(SUITE_JOBS)
JOB_FILTERS.update({name: 'workflow' for name in SUITE_JOBS})
STATUSES = {'queued', 'in_progress', 'completed', 'waiting', 'requested', 'pending'}
CONCLUSIONS = {'success', 'failure', 'skipped', 'cancelled', 'neutral', 'timed_out', 'action_required', 'stale', 'startup_failure'}
DATA_ERRORS = (ValueError, TypeError, KeyError, AttributeError, OSError, subprocess.SubprocessError, zipfile.BadZipFile, RuntimeError)


def write_json(path, value):
    path = Path(path)
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value), encoding='utf-8')
    temporary.replace(path)


def initialize(path, job):
    event = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text(encoding='utf-8'))
    pr = event['pull_request']
    summary = {
        'version': 1, 'repository': os.environ['GITHUB_REPOSITORY'],
        'pr_number': pr['number'], 'head_sha': pr['head']['sha'], 'base_sha': pr['base']['sha'],
        'checkout_sha': subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip(),
        'run_id': int(os.environ['GITHUB_RUN_ID']), 'run_attempt': int(os.environ['GITHUB_RUN_ATTEMPT']),
        'job': job, 'conclusion': None, 'skip_reason': None, 'tests': [],
    }
    if job in (LEGACY_DETECT_JOB, DETECT_JOB):
        values = {key: os.environ['SELECT_' + key.upper()] for key in set(JOB_FILTERS.values())}
        summary['selected'] = {key: value == 'true' for key, value in values.items() if value in ('true', 'false')}
        summary['conclusion'] = 'success'
    write_json(path, summary)


class GitHub:
    def __init__(self, repo):
        self.endpoint = 'repos/' + repo

    def raw(self, path, *args):
        environment = os.environ.copy()
        token = environment.pop('JDSNACK_CI_EVIDENCE_TOKEN', None)
        if token:
            environment['GH_TOKEN'] = token
        return subprocess.check_output(['gh', 'api', self.endpoint + '/' + path, *args],
                                       env=environment, stderr=subprocess.DEVNULL, timeout=45)

    def get(self, path):
        return json.loads(self.raw(path))

    def pages(self, path, key):
        pages = json.loads(self.raw(path, '--paginate', '--slurp'))
        return [item for page in pages for item in page[key]]

    def artifact(self, run, job, attempt, job_metadata):
        name = f'ci-evidence-{job}-{attempt}'
        candidates = [item for item in self.pages(f'actions/runs/{run}/artifacts?per_page=100', 'artifacts') if item['name'] == name]
        if len(candidates) != 1:
            raise ValueError('missing or ambiguous artifact')
        item = candidates[0]
        if item['expired'] or not 0 < item['size_in_bytes'] <= ARTIFACT_LIMIT:
            raise ValueError('invalid artifact size')
        if (item.get('workflow_run', {}).get('id') != run
                or not job_metadata['started_at'] <= item['created_at'] <= job_metadata['completed_at']):
            raise ValueError('artifact is outside the verified job attempt')
        data = self.raw(f'actions/artifacts/{number(item["id"])}/zip')
        if len(data) > ARTIFACT_LIMIT:
            raise ValueError('invalid archive size')
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            if len(entries) != 1 or entries[0].filename != 'ci-evidence.json' or entries[0].file_size > ARTIFACT_LIMIT:
                raise ValueError('invalid archive content')
            return json.loads(archive.read(entries[0]))


def number(value):
    if type(value) is not int or not 0 < value < 10**16:
        raise ValueError('invalid identifier')
    return value


def state(item):
    status = item.get('status')
    conclusion = item.get('conclusion')
    return (status if status in STATUSES else 'unknown') + '/' + (conclusion if conclusion in CONCLUSIONS else 'unknown')


def job_name(item):
    name = item.get('name')
    return name if name in KNOWN_JOBS else 'unrecognized check/job name'


def step_success(job, name):
    matching = [step for step in job.get('steps', []) if step.get('name') == name]
    return len(matching) == 1 and state(matching[0]) == 'completed/success'


def valid_run(run, repo, pr, base, head, checkouts):
    associations = run.get('pull_requests', [])
    return (run.get('event') == 'pull_request' and run.get('path') == ROUTER_PATH
            and run.get('repository', {}).get('full_name') == repo and run.get('head_repository', {}).get('full_name') == repo
            and run.get('head_sha') in checkouts and len(associations) == 1 and any(
                association.get('number') == pr and association.get('head', {}).get('sha') == head
                and association.get('base', {}).get('sha') == base
                for association in associations))


def trusted_source(api, path, *refs, blob=None):
    # The collector lives in the trusted review checkout. Compare GitHub's
    # immutable file blobs to that source, never to a digest asserted by a PR.
    try:
        if blob is None:
            content = (ROOT / path).read_bytes()
            blob = hashlib.sha1(f'blob {len(content)}\0'.encode() + content).hexdigest()
        for ref in refs:
            if not ref:
                return False
            file = api.get(f'contents/{path}?ref={ref}')
            if file.get('type') != 'file' or file.get('sha') != blob:
                return False
        return True
    except DATA_ERRORS:
        return False


def validate_summary(summary, repo, pr, base, head, checkout, run, attempt, job):
    expected = {'version': 1, 'repository': repo, 'pr_number': pr, 'head_sha': head, 'base_sha': base,
                'run_id': run, 'run_attempt': attempt, 'job': job}
    if any(type(summary.get(key)) is not type(value) or summary[key] != value for key, value in expected.items()):
        raise ValueError('artifact identity mismatch')
    if not checkout or summary.get('checkout_sha') != checkout:
        raise ValueError('checkout is not linked to current PR')


def bounded(lines):
    # Earlier lines are highest priority; do not split a citation or URL.
    result = []
    size = 0
    for line in lines:
        length = len((line + '\n').encode('utf-8'))
        if size + length > LIMIT - 256:
            break
        result.append(line)
        size += length
    if len(result) != len(lines):
        result.append(f'CI detail truncated: {len(lines) - len(result)} entries omitted; see GitHub current-head checks and Actions run/job links above.')
    return '\n'.join(result)


def collect(api, repo, pr, base, head):
    link = 'https://github.com/' + repo
    checkouts = {head}
    target = api.get(f'pulls/{pr}')
    if (target['state'] != 'open' or target['number'] != pr or target['head']['sha'] != head or target['base']['sha'] != base
            or target['base']['repo']['full_name'] != repo or target['head']['repo']['full_name'] != repo):
        raise ValueError('current PR identity mismatch')
    merge = target.get('merge_commit_sha')
    checkout = None
    if isinstance(merge, str) and re.fullmatch('[a-f0-9]{40}', merge):
        try:
            commit = api.get(f'commits/{merge}')
            if commit.get('sha') == merge and [p['sha'] for p in commit['parents']] == [base, head]:
                checkouts.add(merge)
                checkout = merge
        except DATA_ERRORS:
            pass

    checks = {}
    priority, successful, details = [], [], []
    for sha in sorted(checkouts):
        try:
            for check in api.pages(f'commits/{sha}/check-runs?filter=latest&per_page=100', 'check_runs'):
                if check.get('head_sha') == sha:
                    checks[number(check['id'])] = check
        except DATA_ERRORS:
            priority.append(f'GitHub check listing incomplete; {link}/commit/{sha}/checks')
    # A named job/step alone cannot prove which command it ran. Require the
    # actual PR workflow definition to match the trusted review checkout.
    trusted_router = trusted_source(api, ROUTER_PATH, base, head, checkout)
    detect_name = DETECT_JOB
    if trusted_router:
        trusted_detect = trusted_source(api, RECORDER_PATH, base, head, checkout)
    else:
        trusted_router = trusted_source(api, ROUTER_PATH, base, head, checkout, blob=LEGACY_ROUTER_BLOB)
        trusted_detect = trusted_router and trusted_source(api, RECORDER_PATH, base, head, checkout, blob=LEGACY_RECORDER_BLOB)
        detect_name = LEGACY_DETECT_JOB
    if not trusted_router:
        priority.append('Workflow CI detailed results unknown: workflow definition is not verified against trusted source.')
    counts = Counter(check.get('name') for check in checks.values())
    for check_id, check in checks.items():
        line = f'GitHub check {job_name(check)}: {state(check)}; {link}/commit/{check["head_sha"]}/checks?check_run_id={check_id}'
        if check.get('name') in SUITE_JOBS and not trusted_router:
            line += '; suite execution unverified'
        is_gate = check.get('name') in ('Validate PR contract', 'PR CI Gate')
        (priority if is_gate or state(check) != 'completed/success' else successful).append(line)

    run_ids = set()
    for check in checks.values():
        match = re.fullmatch(re.escape(link) + r'/actions/runs/([1-9][0-9]*)/job/([1-9][0-9]*)', check.get('details_url') or '')
        if match and check.get('app', {}).get('slug') == 'github-actions':
            run_ids.add(int(match[1]))
    workflow_selections = []
    for run_id in sorted(run_ids):
        run_link = f'{link}/actions/runs/{run_id}'
        offsets = (len(priority), len(details), len(successful))
        try:
            run = api.get(f'actions/runs/{run_id}')
            if run.get('id') != run_id or not valid_run(run, repo, pr, base, head, checkouts):
                continue
            attempt = number(run['run_attempt'])
            jobs = api.pages(f'actions/runs/{run_id}/attempts/{attempt}/jobs?per_page=100', 'jobs')
            job_counts = Counter(job.get('name') for job in jobs)
            matched = {}
            for job in jobs:
                job_id = number(job['id'])
                check_url = job.get('check_run_url') or ''
                check_match = re.fullmatch(r'https://api.github.com/repos/' + re.escape(repo) + r'/check-runs/([1-9][0-9]*)', check_url)
                check = checks.get(int(check_match[1])) if check_match else None
                if (check and check.get('name') == job.get('name') and check.get('app', {}).get('slug') == 'github-actions'
                        and check.get('details_url') == f'{run_link}/job/{job_id}' and state(check) == state(job)
                        and job.get('run_id') == run_id and job.get('run_attempt') == attempt
                        and job.get('head_sha') in checkouts and counts[job['name']] == job_counts[job['name']] == 1):
                    matched[job['name']] = job
            selection = {}
            detect = matched.get(detect_name)
            required_steps = ['Detect changed areas', 'Publish path selection']
            if detect_name == DETECT_JOB:
                required_steps += ['Require valid path selection', CONTRACT_STEP, 'Save path selection']
            if (trusted_detect and detect and state(detect) == 'completed/success'
                    and all(step_success(detect, step) for step in required_steps)):
                try:
                    data = api.artifact(run_id, 'detect', attempt, detect)
                    validate_summary(data, repo, pr, base, head, checkout, run_id, attempt, detect['name'])
                    if data.get('conclusion') != 'success':
                        raise ValueError('path selection did not succeed')
                    selection = {key: data['selected'][key] for key in set(JOB_FILTERS.values()) if type(data['selected'].get(key)) is bool}
                except DATA_ERRORS:
                    pass
            verified_suite_jobs = set()
            for job in jobs:
                name = job_name(job)
                job_id = number(job['id'])
                job_link = f'{run_link}/job/{job_id}'
                if matched.get(job.get('name')) is not job:
                    priority.append(f'GitHub job {name}: detail unknown (unmatched or ambiguous check); {job_link} attempt={attempt}')
                    continue
                reason = ''
                if job.get('conclusion') == 'skipped':
                    reason = f'; path filter false (selection: {run_link}/job/{detect["id"]})' if selection.get(JOB_FILTERS.get(name)) is False else '; skip reason unknown'
                line = f'GitHub job {name}: {state(job)}{reason}; {job_link} attempt={attempt}'
                if name in SUITE_JOBS and not trusted_router:
                    line += '; suite execution unverified'
                (successful if state(job) == 'completed/success' else priority).append(line)
                if not trusted_router:
                    continue
                if name == 'Workflow CI':
                    test_steps = [step for step in job.get('steps', []) if step.get('name') == 'Validate workflow contracts']
                    if len(test_steps) == 1:
                        priority.append(f'GitHub step Workflow CI | {WORKFLOW_COMMAND} | {state(test_steps[0])}; {job_link}')
                suite = SUITE_JOBS.get(name)
                if not suite:
                    continue
                conclusion = job.get('conclusion')
                if conclusion == 'skipped' and selection.get('workflow') is False:
                    continue
                test_steps = [step for step in job.get('steps', []) if step.get('name') == 'Run workflow suite']
                if (conclusion not in ('success', 'failure') or state(job) != f'completed/{conclusion}'
                        or not step_success(job, 'Checkout') or len(test_steps) != 1
                        or state(test_steps[0]) != f'completed/{conclusion}'):
                    priority.append(f'Workflow CI suite {suite}: detailed results unknown; {job_link}')
                    continue
                # Only the isolated job's GitHub step result can attest suite execution.
                verified_suite_jobs.add(name)
                label = 'Loop worker tests passed' if suite == 'loop-worker-test' and conclusion == 'success' else suite
                line = f'CI-{job_id}-1: Workflow CI | {SUITES[suite]} | {label} | {conclusion} | {job_link}'
                (details if conclusion == 'success' else priority).append(line)
            workflow_selected = selection.get('workflow')
            missing = set(SUITE_JOBS) - verified_suite_jobs
            if workflow_selected is True and missing:
                priority.append(f'Workflow CI: {len(missing)} catalogued suites without verified execution; {run_link}')
            if workflow_selected is False:
                priority.append(f'Workflow CI suites: not selected by path filter; {run_link}/job/{detect["id"]}')
            elif workflow_selected is None:
                priority.append(f'Workflow CI path selection unknown; {run_link}')
            latest = api.get(f'actions/runs/{run_id}')
            if latest.get('run_attempt') != attempt or not valid_run(latest, repo, pr, base, head, checkouts):
                raise ValueError('run attempt changed while collecting evidence')
            workflow_selections.append(workflow_selected)
        except DATA_ERRORS:
            del priority[offsets[0]:]
            del details[offsets[1]:]
            del successful[offsets[2]:]
            priority.append(f'GitHub run detail unknown; {run_link}')
            workflow_selections.append(None)
    all_workflow_skipped = bool(workflow_selections) and all(selected is False for selected in workflow_selections)
    if not all_workflow_skipped and not details and not any(line.startswith('CI-') for line in priority):
        priority.append('Workflow CI suite evidence unavailable.')
    return bounded(['GitHub API metadata and independently verified workflow suite results (data only):'] + priority + details + successful)


def main():
    action, *args = sys.argv[1:]
    if action == 'init':
        initialize(*args)
    elif action == 'collect':
        repo, pr, base, head = args
        if not re.fullmatch(r'[\w.-]+/[\w.-]+', repo, re.ASCII) or not all(re.fullmatch('[a-f0-9]{40}', s) for s in (base, head)):
            raise ValueError('invalid review target')
        try:
            print(collect(GitHub(repo), repo, int(pr), base, head))
        except DATA_ERRORS:
            print('CI detailed evidence unavailable.')
    else:
        raise ValueError('unknown action')
    return 0


if __name__ == '__main__':
    sys.exit(main())
