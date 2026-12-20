"""Publish path selection and collect independently verified CI results."""

import hashlib
import io
import json
import os
import re
import subprocess
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path


LIMIT = 16 * 1024
ARTIFACT_LIMIT = 256 * 1024
ROOT = Path(__file__).resolve().parent.parent
JOB_FILTERS = {
    'Test and build backend': 'backend',
    'Verify Flyway migrations on PostgreSQL': 'backend',
    'Test and build frontend': 'frontend',
    'Playwright fixture browser evidence': 'frontend',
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
PRODUCT_STEPS = {
    'Test and build backend': [('Test', 'backend: gradle test', 'Gradle'), ('Build boot jar', 'backend: gradle bootJar', 'bootJar')],
    'Verify Flyway migrations on PostgreSQL': [('Run Flyway migration integration test', 'backend: gradle test --tests com.jdsnack.schema.PostgresMigrationTest', 'PostgreSQL migration')],
    'Test and build frontend': [('Lint', 'frontend: npm run lint', 'ESLint'), ('Test', 'frontend: npm run test -- --reporter=json --outputFile="$RUNNER_TEMP/vitest.json"', 'Vitest'), ('Build', 'frontend: npm run build', 'frontend build')],
    'Playwright fixture browser evidence': [
        ('Install dependencies', 'frontend: npm ci', 'browser dependencies'),
        ('Install Chromium', 'frontend: npx playwright install --with-deps chromium', 'Chromium setup'),
        ('Run fixture browser tests', 'frontend: npm run test:e2e -- --reporter=json', 'Playwright fixture (route mocks)'),
    ],
    'Build backend container': [('Check health endpoint', 'curl -fsS http://localhost:8080/api/health + health JSON assertions', 'container health')],
    'Run compose smoke test': [('Run smoke test', 'bash ./scripts/smoke-test.sh', 'Compose fixture smoke')],
    'Validate Agent OS docs': [('Run docs harness', 'bash scripts/docs-harness.sh', 'docs harness')],
}
REPORT_JOBS = {
    'Test and build backend': ('backend', 'gradle', 'Test'),
    'Verify Flyway migrations on PostgreSQL': ('postgres_schema', 'gradle', 'Run Flyway migration integration test'),
    'Test and build frontend': ('frontend', 'vitest', 'Test'),
    'Playwright fixture browser evidence': ('browser_evidence', 'playwright', 'Run fixture browser tests'),
}
REPORT_LIMIT = 32 * 1024 * 1024
COUNT_LIMIT = 1000000
# Exact titles from the trusted browser suite; never relay arbitrary PR report text.
PLAYWRIGHT_CATALOG = (
    ('admin-ai-usage.spec.ts', '관리자는 메뉴로 AI 비용 대시보드에 들어간다'),
    ('admin-ai-usage.spec.ts', 'TC-02 관리자 화면에서 로그아웃하면 공개 홈과 루트 주소로 돌아간다'),
    ('admin-ai-usage.spec.ts', 'TC-10·11·12·14 W10 1280px 기간·검색·키보드·본문 스크롤'),
    ('admin-ai-usage.spec.ts', 'TC-10·11·12·14 W10 390px 기간·검색·키보드·본문 스크롤'),
    ('admin-ai-usage.spec.ts', 'TC-10·11·12·14 W10 375px 기간·검색·키보드·본문 스크롤'),
    ('admin-ai-usage.spec.ts', '일반 사용자는 관리자 메뉴가 없고 주소로 들어오면 권한 없음 안내를 본다'),
    ('admin-ai-usage.spec.ts', '비로그인 상태로 관리자 주소에 들어오면 로그인 안내만 보인다'),
    ('agent-inbox.spec.ts', 'TC-12 데스크톱은 목록과 상세를 함께 보여 주고 목록만 스크롤한다'),
    ('agent-inbox.spec.ts', 'TC-13 탭·검색·정렬·더 보기가 목록 API로 동작한다'),
    ('agent-inbox.spec.ts', 'TC-14 선택 모드에서 여러 건을 골라 분석함으로 옮긴다'),
    ('agent-inbox.spec.ts', 'TC-16 이 공고로 분석하기는 분석 입력으로 넘어간다'),
    ('agent-inbox.spec.ts', 'TC-15 모바일은 목록에서 상세로 넘어가고 연결 관리는 시트로 열린다'),
    ('agent-inbox.spec.ts', 'TC-18 글자 대비 4.5:1 이상, 버튼 터치 영역 44px 이상'),
    ('home-and-shell.spec.ts', 'TC-01·03·11 데스크톱 공개 홈의 토큰, 예시, 서버 한도 및 대비'),
    ('home-and-shell.spec.ts', 'TC-04·11 데스크톱 로그인 포커스 순환, Esc·닫기, OAuth 연결'),
    ('home-and-shell.spec.ts', 'TC-03·04·10 폰에서 본문만 스크롤하고 로그인은 하단 버튼이 있는 전체 화면으로 열린다'),
    ('home-and-shell.spec.ts', 'TC-04 390px 폰에서 OAuth 세션 확인 중과 오류를 전체 화면으로 표시한다'),
    ('home-and-shell.spec.ts', 'TC-02·10 폰 헤더 메뉴와 로그아웃 (USER)'),
    ('home-and-shell.spec.ts', 'TC-02·10 폰 헤더 메뉴와 로그아웃 (ADMIN)'),
    ('home-and-shell.spec.ts', 'TC-01·02 공통 포인트 색이 입력·결과, 선택 상태와 포커스에 반영된다'),
    ('upload-and-jd-preview.spec.ts', '브라우저 탭 제목과 설명에 개발 단계 표기가 없다'),
    ('upload-and-jd-preview.spec.ts', 'PDF 업로드 + JD 붙여넣기 후 JD 적합도 결과를 확인한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-05·10·11 데스크톱 세 단계의 입력 보존, 키보드 포커스와 대비를 확인한다'),
    ('upload-and-jd-preview.spec.ts', 'AC-01 TC-02 브라우저 시간대와 무관하게 서울 자정과 서버 한도를 표시한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-10 모바일 390px에서 W3 본문만 스크롤하고 결과까지 진행한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-10 모바일 375px에서 W3 본문만 스크롤하고 결과까지 진행한다'),
    ('upload-and-jd-preview.spec.ts', '결과·Markdown·인쇄에 누락 키워드를 한 곳에 표시한다 (0건)'),
    ('upload-and-jd-preview.spec.ts', '결과·Markdown·인쇄에 누락 키워드를 한 곳에 표시한다 (1건)'),
    ('upload-and-jd-preview.spec.ts', 'TC-08·TC-13 항목 판정과 경력 경고를 화면·Markdown·인쇄에 표시한다 (이력)'),
    ('upload-and-jd-preview.spec.ts', 'TC-08·TC-13 항목 판정과 경력 경고를 화면·Markdown·인쇄에 표시한다 (현재 결과)'),
    ('upload-and-jd-preview.spec.ts', 'TC-13 경력을 판단할 수 없으면 경고 없이 결과와 인쇄에 상태를 표시한다'),
    ('upload-and-jd-preview.spec.ts', 'AC-02 TC-04 자동·직접 질문 생성과 답변 피드백의 초과 안내를 제자리에서 표시한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-06·10·11 W4 1280px에서 탭만 스크롤하고 키보드로 이동한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-06·10·11 W4 390px에서 탭만 스크롤하고 키보드로 이동한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-06·10·11 W4 375px에서 탭만 스크롤하고 키보드로 이동한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-06 적합도 부분 실패에서 문장 첨삭을 보고 Markdown과 인쇄를 사용한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-07·10·11·13 W5 1280×800 문장 수와 관계없이 패널을 고정한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-07·10·11·13 W5 390×844 문장 수와 관계없이 패널을 고정한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-07·10·11·13 W5 375×667 문장 수와 관계없이 패널을 고정한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-07·13 W5 주소를 직접 열면 API 호출 없이 결과 화면으로 안내한다'),
    ('upload-and-jd-preview.spec.ts', '이전 분석의 상세와 Markdown에 AI 품질 점수를 표시하지 않는다'),
    ('upload-and-jd-preview.spec.ts', '이미지 PDF에서 경고를 표시하고 정상 파일로 교체하면 분석한다'),
    ('upload-and-jd-preview.spec.ts', '본문이 짧은 DOCX에서 경고를 표시하고 텍스트로 바꾸면 분석한다'),
    ('upload-and-jd-preview.spec.ts', '짧은 JD에서는 분석 시작 전 업로드와 매칭 요청을 차단한다'),
    ('upload-and-jd-preview.spec.ts', '분석 후 모의 면접 목적지에서 질문을 생성한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-08~11·13 예상 질문과 모의 면접 1280×800'),
    ('upload-and-jd-preview.spec.ts', 'TC-08~11·13 예상 질문과 모의 면접 390×844'),
    ('upload-and-jd-preview.spec.ts', 'TC-08~11·13 예상 질문과 모의 면접 375×667'),
    ('upload-and-jd-preview.spec.ts', 'TC-05 공고 응답의 개수 지원 여부(true)와 관계없이 분석으로 이어진다'),
    ('upload-and-jd-preview.spec.ts', 'TC-05 공고 응답의 개수 지원 여부(false)와 관계없이 분석으로 이어진다'),
    ('upload-and-jd-preview.spec.ts', 'JD 링크 실패 후 직접 붙여넣기로 복구한다'),
    ('upload-and-jd-preview.spec.ts', 'AC-06 / TC-09 사람인 모바일 공고의 출처를 표시하고 분석으로 이어간다'),
    ('upload-and-jd-preview.spec.ts', 'AC-06 / TC-09 잡코리아 모바일 공고의 출처를 표시하고 분석으로 이어간다'),
    ('upload-and-jd-preview.spec.ts', 'AC-06 / TC-09 잡코리아 앱 공유 공고의 출처를 표시하고 분석으로 이어간다'),
    ('upload-and-jd-preview.spec.ts', 'AC-06 / TC-09 사람인 단축 링크 공고의 출처를 표시하고 분석으로 이어간다'),
    ('upload-and-jd-preview.spec.ts', 'AC-04 / TC-05 잘못된 공유 텍스트를 유지하고 공고 본문 붙여넣기로 복구한다'),
    ('upload-and-jd-preview.spec.ts', 'AC-02 / TC-03 모바일 OCR 초과 뒤 링크와 기존 본문을 유지하고 붙여넣기로 분석한다'),
    ('upload-and-jd-preview.spec.ts', 'TC-05·13 저장된 이전 옵션과 관계없이 세 단계에서 텍스트 이력서를 한 번 제출한다'),
)
PLAYWRIGHT_TITLES = {entry: index for index, entry in enumerate(PLAYWRIGHT_CATALOG)}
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
DATA_ERRORS = (ValueError, TypeError, KeyError, AttributeError, OSError, subprocess.SubprocessError, zipfile.BadZipFile, RuntimeError, ET.ParseError)


def write_json(path, value):
    path = Path(path)
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value), encoding='utf-8')
    temporary.replace(path)


def summary_identity(job):
    event = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text(encoding='utf-8'))
    pr = event['pull_request']
    summary = {
        'version': 1, 'repository': os.environ['GITHUB_REPOSITORY'],
        'pr_number': pr['number'], 'head_sha': pr['head']['sha'], 'base_sha': pr['base']['sha'],
        'checkout_sha': subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip(),
        'run_id': int(os.environ['GITHUB_RUN_ID']), 'run_attempt': int(os.environ['GITHUB_RUN_ATTEMPT']),
        'job': job, 'conclusion': None, 'skip_reason': None, 'tests': [],
    }
    return summary


def initialize(path, job):
    summary = summary_identity(job)
    if job in (LEGACY_DETECT_JOB, DETECT_JOB):
        values = {key: os.environ['SELECT_' + key.upper()] for key in set(JOB_FILTERS.values())}
        summary['selected'] = {key: value == 'true' for key, value in values.items() if value in ('true', 'false')}
        summary['conclusion'] = 'success'
    write_json(path, summary)


def count(value):
    if type(value) is not int or not 0 <= value <= COUNT_LIMIT:
        raise ValueError('invalid report count')
    return value


def report_bytes(path):
    with Path(path).open('rb') as stream:
        data = stream.read(REPORT_LIMIT + 1)
    if len(data) > REPORT_LIMIT:
        raise ValueError('report too large')
    return data


def parse_gradle(path):
    reports = sorted(Path(path).glob('TEST-*.xml'))
    if not reports:
        raise ValueError('missing Gradle report')
    totals = Counter(passed=0, failed=0, skipped=0)
    for report in reports:
        data = report_bytes(report)
        if b'<!DOCTYPE' in data.upper() or b'<!ENTITY' in data.upper():
            raise ValueError('unexpected XML declaration')
        suite = ET.fromstring(data)
        if suite.tag != 'testsuite':
            raise ValueError('invalid Gradle report')
        tests, failures, errors, skipped = (count(int(suite.attrib[key])) for key in ('tests', 'failures', 'errors', 'skipped'))
        totals.update(passed=count(tests - failures - errors - skipped), failed=failures + errors, skipped=skipped)
    return dict(totals)


def parse_vitest(data):
    passed, failed = count(data['numPassedTests']), count(data['numFailedTests'])
    pending, todo = count(data['numPendingTests']), count(data.get('numTodoTests', 0))
    skipped = count(count(data['numTotalTests']) - passed - failed)
    # Vitest's pending and todo counters can overlap for a todo with skip state.
    if not max(pending, todo) <= skipped <= pending + todo:
        raise ValueError('inconsistent Vitest totals')
    return {'passed': passed, 'failed': failed, 'skipped': skipped}


def parse_playwright(data):
    scenarios = []
    totals = Counter(passed=0, failed=0, skipped=0, unknown=0)

    def visit(suite):
        for spec in suite.get('specs', []):
            for test in spec['tests']:
                results = test['results']
                last = results[-1].get('status') if results else None
                status = test['status']
                if status == 'skipped':
                    result = 'skipped'
                elif status == 'unexpected':
                    result = 'failed'
                elif status == 'expected' and last == 'passed':
                    result = 'passed'
                else:
                    result = 'unknown'
                totals[result] += 1
                key = (spec['file'], spec['title'])
                if key in PLAYWRIGHT_TITLES and test.get('projectName') == 'chromium':
                    scenarios.append({'id': PLAYWRIGHT_TITLES[key], 'result': result})
        for child in suite.get('suites', []):
            visit(child)

    for suite in data['suites']:
        visit(suite)
    if not sum(totals.values()):
        raise ValueError('empty Playwright report')
    return {'counts': dict(totals), 'scenarios': scenarios}


def publish_report(path, job, fmt, source):
    if REPORT_JOBS[job][1] != fmt:
        raise ValueError('unexpected report format')
    if fmt == 'gradle':
        report = {'counts': parse_gradle(source)}
    else:
        data = json.loads(report_bytes(source))
        report = {'counts': parse_vitest(data)} if fmt == 'vitest' else parse_playwright(data)
    summary = summary_identity(job)
    summary['tests'] = [report]
    write_json(path, summary)


def measure(repo, records):
    """TC-08: summarize operator-classified final model reviews, one per PR."""
    if not re.fullmatch(r'[\w.-]+/[\w.-]+', repo, re.ASCII):
        raise ValueError('invalid repository')
    observations = {}
    for record in records:
        if type(record['reused']) is not bool:
            raise ValueError('invalid reuse flag')
        if record['reused']:
            continue
        pr = number(record['pr_number'])
        head, decision, score, reason = (record[key] for key in ('head_sha', 'decision', 'score', 'reason'))
        run, attempt = number(record['run_id']), number(record['run_attempt'])
        if (not re.fullmatch('[a-f0-9]{40}', head) or decision not in ('PASS', 'COMMENT', 'REQUEST_CHANGES', 'NEEDS_HUMAN')
                or type(score) is not int or not 0 <= score <= 5
                or reason not in ('evidence_only', 'other_findings', 'real_url_outside_scope', 'pass', 'other')):
            raise ValueError('invalid observation')
        if reason == 'evidence_only' and (decision != 'NEEDS_HUMAN' or score != 3):
            raise ValueError('evidence-only classification requires 3/5 NEEDS_HUMAN')
        row = {'pr': f'https://github.com/{repo}/pull/{pr}', 'head_sha': head,
               'run': f'https://github.com/{repo}/actions/runs/{run}/attempts/{attempt}',
               'decision': decision, 'score': score, 'reason': reason}
        if pr in observations and observations[pr] != row:
            raise ValueError('provide one final model review per PR')
        observations[pr] = row
    total = len(observations)
    reasons = Counter(row['reason'] for row in observations.values())
    blocked = reasons['evidence_only']
    return {'baseline': {'blocked': 1, 'total': 4}, 'observed': {'blocked': blocked, 'total': total},
            'status': 'observed' if total >= 3 else 'waiting', 'reasons': dict(reasons),
            'difference_percentage_points': round(100 * blocked / total - 25, 2) if total >= 3 else None,
            'reviews': list(observations.values())}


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


def step_result(job, name):
    matching = [step for step in job.get('steps', []) if step.get('name') == name]
    if len(matching) == 1 and matching[0].get('status') == 'completed':
        result = matching[0].get('conclusion')
        if result in ('success', 'failure', 'skipped', 'cancelled'):
            return result
    return 'unknown'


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


def validated_report(summary, fmt, result):
    if len(summary['tests']) != 1:
        raise ValueError('missing or ambiguous report')
    report = summary['tests'][0]
    keys = ('passed', 'failed', 'skipped', 'unknown') if fmt == 'playwright' else ('passed', 'failed', 'skipped')
    counts = {key: count(report['counts'][key]) for key in keys}
    if not sum(counts.values()) or (result == 'success' and counts['failed']):
        raise ValueError('report does not agree with execution')
    scenarios = {}
    if fmt == 'playwright':
        for scenario in report['scenarios']:
            index = count(scenario['id'])
            value = scenario['result']
            if index >= len(PLAYWRIGHT_CATALOG) or index in scenarios or value not in keys:
                raise ValueError('invalid or duplicate scenario')
            scenarios[index] = value
        if any(list(scenarios.values()).count(key) > counts[key] for key in keys):
            raise ValueError('inconsistent scenario counts')
    return counts, scenarios


def product_evidence(api, repo, pr, base, head, checkout, run_id, attempt, job, trusted_recorder, job_link):
    name = job['name']
    priority, details = [], []
    completed = (job.get('status') == 'completed' and job.get('conclusion') in ('success', 'failure', 'cancelled')
                 and step_success(job, 'Checkout'))
    report_job = REPORT_JOBS.get(name)
    for index, (step, command, suite) in enumerate(PRODUCT_STEPS[name], 1):
        result = step_result(job, step) if completed else 'unknown'
        if result == 'failure' and job.get('conclusion') == 'success' and name != 'Playwright fixture browser evidence':
            result = 'unknown'
        counts_text = 'counts unknown'
        if result in ('success', 'failure'):
            if report_job and step == report_job[2] and trusted_recorder and step_success(job, 'Save test report summary') and step_success(job, 'Publish test report summary'):
                try:
                    summary = api.artifact(run_id, report_job[0], attempt, job)
                    validate_summary(summary, repo, pr, base, head, checkout, run_id, attempt, name)
                    counts, scenarios = validated_report(summary, report_job[1], result)
                    counts_text = 'tool-reported ' + ', '.join(f'{key}={value}' for key, value in counts.items())
                    if report_job[1] == 'playwright':
                        missing = sum(counts.values()) - len(scenarios)
                        counts_text += f'; {missing} scenario names/results unknown' if missing else ''
                        absent = len(PLAYWRIGHT_CATALOG) - len(scenarios)
                        counts_text += f'; {absent} catalogued scenarios not reported' if absent else ''
                        for scenario, value in sorted(scenarios.items()):
                            file, title = PLAYWRIGHT_CATALOG[scenario]
                            line = f'Playwright fixture report (CI-{job["id"]}-{index}) | {file} | {title} | {value} (tool-reported)'
                            (details if value == 'passed' else priority).append(line)
                except DATA_ERRORS:
                    pass
            line = f'CI-{job["id"]}-{index}: {name} | {command} | {suite} | {result} | {counts_text} | {job_link}'
        else:
            line = f'{name} | {command} | {suite} | {result} | {counts_text}; {job_link}'
        # The parent citation must survive before its report rows are shown.
        (details if result == 'success' and not priority else priority).insert(0, line)
    return priority, details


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
        priority.append('Selected CI command and report details unknown: workflow definition is unverified.')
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
    workflow_evidence_available = False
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
                if name in PRODUCT_STEPS:
                    if job.get('conclusion') == 'skipped' and selection.get(JOB_FILTERS[name]) is False:
                        continue
                    product_priority, product_details = product_evidence(
                        api, repo, pr, base, head, checkout, run_id, attempt, job, trusted_detect, job_link)
                    priority.extend(product_priority)
                    details.extend(product_details)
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
                line = f'CI-{job_id}-1: Workflow CI | {SUITES[suite]} | {label} | {conclusion} | counts unknown | {job_link}'
                (details if conclusion == 'success' else priority).append(line)
            for name, area in JOB_FILTERS.items():
                if name in PRODUCT_STEPS and selection.get(area) is True and name not in matched:
                    priority.append(f'{name}: selected job evidence unknown; {run_link}')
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
            workflow_evidence_available |= bool(verified_suite_jobs)
        except DATA_ERRORS:
            del priority[offsets[0]:]
            del details[offsets[1]:]
            del successful[offsets[2]:]
            priority.append(f'GitHub run detail unknown; {run_link}')
            workflow_selections.append(None)
    all_workflow_skipped = bool(workflow_selections) and all(selected is False for selected in workflow_selections)
    if not all_workflow_skipped and not workflow_evidence_available:
        priority.append('Workflow CI suite evidence unavailable.')
    command_details = [line for line in details if not line.startswith('Playwright fixture report')]
    scenario_details = [line for line in details if line.startswith('Playwright fixture report')]
    return bounded(['GitHub API metadata and independently verified workflow suite results (data only):',
                    'Tool-reported counts and fixture scenarios are subordinate to verified command steps; review test changes separately.'] + priority + command_details + scenario_details + successful)


def main():
    action, *args = sys.argv[1:]
    if action == 'init':
        initialize(*args)
    elif action == 'report':
        publish_report(*args)
    elif action == 'measure':
        repo, path = args
        print(json.dumps(measure(repo, json.loads(report_bytes(path))), ensure_ascii=True, indent=2))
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
