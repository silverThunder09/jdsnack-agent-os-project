"""TC-01 through TC-05: test the CI evidence producer and trust boundary."""

import copy
import hashlib
import importlib.util
import io
import json
import os
import re
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('ci_evidence', Path(__file__).with_name('ci-test-evidence.py'))
ci = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci)
REPO = 'fixture/repo'
BASE, HEAD, MERGE = 'a' * 40, 'b' * 40, 'c' * 40
LINK = 'https://github.com/' + REPO


class Fixture:
    def __init__(self, legacy=False):
        self.legacy = legacy
        self.pr = {'number': 497, 'state': 'open', 'merge_commit_sha': MERGE,
                   'head': {'sha': HEAD, 'repo': {'full_name': REPO}},
                   'base': {'sha': BASE, 'repo': {'full_name': REPO}}}
        self.run = {'id': 10, 'run_attempt': 2, 'path': '.github/workflows/pr-ci-router.yml',
                    'event': 'pull_request', 'head_sha': HEAD, 'repository': {'full_name': REPO},
                    'head_repository': {'full_name': REPO}, 'pull_requests': [self.pr]}
        self.checks = []
        self.jobs = []
        detect_name = ci.LEGACY_DETECT_JOB if legacy else ci.DETECT_JOB
        steps = ['Detect changed areas', 'Publish path selection']
        if not legacy:
            steps += ['Require valid path selection', ci.CONTRACT_STEP, 'Save path selection']
        self.add_job(detect_name, 1, 'success', steps)
        self.add_job('Workflow CI', 2, 'success', ['Validate workflow contracts', 'Require successful workflow suites'])
        self.add_job('Test and build backend', 3, 'skipped')
        self.add_job('Test and build frontend', 4, 'skipped')
        self.add_job('PR CI Gate', 5, 'success')
        self.add_job('Run compose smoke test', 6, 'failure')
        self.add_job('Validate Agent OS docs', 7, None)
        self.add_job('Workflow CI suite (loop-worker-test)', 8, 'success', ['Checkout', 'Run workflow suite'])
        self.summaries = {
            'workflow': self.summary('Workflow CI', tests=[{'suite': 'loop-worker-test', 'command': ci.SUITES['loop-worker-test'], 'result': 'success'}]),
            'detect': self.summary(detect_name, selected={'backend': False, 'workflow': True}),
        }

    def summary(self, job, **fields):
        return {'version': 1, 'repository': REPO, 'pr_number': 497, 'head_sha': HEAD, 'base_sha': BASE,
                'checkout_sha': MERGE, 'run_id': 10, 'run_attempt': 2, 'job': job, 'conclusion': 'success', **fields}

    def add_job(self, name, job_id, conclusion, steps=()):
        status = 'completed' if conclusion else 'in_progress'
        self.jobs.append({'name': name, 'id': job_id, 'run_id': 10, 'run_attempt': 2, 'head_sha': HEAD,
                          'status': status, 'conclusion': conclusion,
                          'check_run_url': f'https://api.github.com/repos/{REPO}/check-runs/{100 + job_id}',
                          'steps': [{'name': step, 'status': 'completed', 'conclusion': 'success'} for step in steps]})
        self.checks.append({'name': name, 'id': 100 + job_id, 'head_sha': HEAD, 'status': status, 'conclusion': conclusion,
                            'details_url': f'{LINK}/actions/runs/10/job/{job_id}', 'app': {'slug': 'github-actions'}})

    def get(self, path):
        if path == 'pulls/497':
            return self.pr
        if path == f'commits/{MERGE}':
            return {'sha': MERGE, 'parents': [{'sha': BASE}, {'sha': HEAD}]}
        if path == 'actions/runs/10':
            return self.run
        if path.startswith('contents/'):
            source, ref = path.removeprefix('contents/').split('?ref=')
            self.assert_ref(ref)
            if self.legacy:
                return {'type': 'file', 'sha': {ci.ROUTER_PATH: ci.LEGACY_ROUTER_BLOB,
                                               ci.RECORDER_PATH: ci.LEGACY_RECORDER_BLOB}[source]}
            content = (ci.ROOT / source).read_bytes()
            return {'type': 'file', 'sha': hashlib.sha1(f'blob {len(content)}\0'.encode() + content).hexdigest()}
        raise AssertionError(path)

    @staticmethod
    def assert_ref(ref):
        if ref not in (BASE, HEAD, MERGE):
            raise AssertionError(ref)

    def pages(self, path, key):
        if key == 'check_runs':
            return self.checks if HEAD in path else []
        if path == 'actions/runs/10/attempts/2/jobs?per_page=100':
            return self.jobs
        raise AssertionError(path)

    def artifact(self, run, job, attempt, metadata):
        if run != 10 or attempt != 2:
            raise AssertionError('wrong attempt')
        return self.summaries[job]

    def collect(self):
        return ci.collect(self, REPO, 497, BASE, HEAD)


class EvidenceTests(unittest.TestCase):
    def test_t2_tc04_combined_job_records_path_selection(self):
        with tempfile.TemporaryDirectory() as directory:
            event_path = Path(directory) / 'event.json'
            summary_path = Path(directory) / 'ci-evidence.json'
            event_path.write_text(json.dumps({'pull_request': Fixture().pr}), encoding='utf-8')
            environment = {'GITHUB_EVENT_PATH': str(event_path), 'GITHUB_REPOSITORY': REPO,
                           'GITHUB_RUN_ID': '10', 'GITHUB_RUN_ATTEMPT': '2',
                           **{f'SELECT_{area.upper()}': 'true' if area == 'workflow' else 'false'
                              for area in set(ci.JOB_FILTERS.values())}}
            with patch.dict(os.environ, environment), patch.object(ci.subprocess, 'check_output', return_value=MERGE):
                ci.initialize(summary_path, ci.DETECT_JOB)
            summary = json.loads(summary_path.read_text(encoding='utf-8'))
            ci.validate_summary(summary, REPO, 497, BASE, HEAD, MERGE, 10, 2, ci.DETECT_JOB)
            self.assertEqual('success', summary['conclusion'])
            self.assertEqual({area: area == 'workflow' for area in set(ci.JOB_FILTERS.values())}, summary['selected'])

    def test_t2_tc04_legacy_and_combined_job_provenance(self):
        for legacy in (False, True):
            with self.subTest(legacy=legacy):
                fixture = Fixture(legacy=legacy)
                if legacy:
                    fixture.add_job(ci.DETECT_JOB, 9, 'success', [ci.CONTRACT_STEP])
                self.assertIn('backend: completed/skipped; path filter false', fixture.collect())
                fixture.summaries['detect']['job'] = ci.DETECT_JOB if legacy else ci.LEGACY_DETECT_JOB
                self.assertNotIn('path filter false', fixture.collect())
        # A successful-looking contract job cannot attest path selection if a
        # required step was not executed successfully in that same attempt.
        for step in ('Detect changed areas', 'Require valid path selection', ci.CONTRACT_STEP,
                     'Save path selection', 'Publish path selection'):
            for conclusion in ('failure', 'cancelled', 'skipped', 'missing', 'duplicate'):
                with self.subTest(step=step, conclusion=conclusion):
                    fixture = Fixture()
                    steps = fixture.jobs[0]['steps']
                    target = next(item for item in steps if item['name'] == step)
                    if conclusion == 'missing':
                        steps.remove(target)
                    elif conclusion == 'duplicate':
                        steps.append(dict(target))
                    else:
                        target['conclusion'] = conclusion
                    self.assertNotIn('path filter false', fixture.collect())
        for conclusion in ('failure', 'cancelled', 'skipped'):
            fixture = Fixture()
            fixture.jobs[0]['conclusion'] = fixture.checks[0]['conclusion'] = conclusion
            self.assertNotIn('path filter false', fixture.collect())
        fixture = Fixture()
        fixture.summaries['detect']['conclusion'] = 'failure'
        self.assertNotIn('path filter false', fixture.collect())

    def test_t2_tc04_legacy_requires_matching_trusted_blobs(self):
        for path in (ci.ROUTER_PATH, ci.RECORDER_PATH):
            for ref in (BASE, HEAD, MERGE):
                with self.subTest(path=path, ref=ref):
                    fixture = Fixture(legacy=True)
                    original = fixture.get
                    with patch.object(fixture, 'get', side_effect=lambda url: {'type': 'file', 'sha': 'd' * 40}
                                      if url == f'contents/{path}?ref={ref}' else original(url)):
                        self.assertNotIn('path filter false', fixture.collect())

    def test_tc01_pagination_and_state(self):
        api = ci.GitHub(REPO)
        with patch.object(api, 'raw', return_value=b'[{"jobs":[{"id":1}]},{"jobs":[{"id":2}]}]') as raw:
            self.assertEqual([{'id': 1}, {'id': 2}], api.pages('jobs?per_page=100', 'jobs'))
            raw.assert_called_once_with('jobs?per_page=100', '--paginate', '--slurp')
        output = Fixture().collect()
        for text in ('backend: completed/skipped; path filter false', 'frontend: completed/skipped; skip reason unknown',
                     'smoke test: completed/failure', 'docs: in_progress/unknown', f'{LINK}/actions/runs/10/job/2'):
            self.assertIn(text, output)

    def test_tc02_only_executed_suite(self):
        fixture = Fixture()
        with patch.object(fixture, 'artifact', wraps=fixture.artifact) as artifact:
            output = fixture.collect()
            self.assertIn('CI-8-1: Workflow CI | bash scripts/loop-worker-test.sh | Loop worker tests passed', output)
            self.assertIn('bash scripts/workflow-ci-test.sh --contracts-only', output)
            self.assertNotIn('loop-dispatcher-test.sh', output)
            self.assertIn('without verified execution', output)
            self.assertEqual(['detect'], [call.args[1] for call in artifact.call_args_list])

        fixture.checks[-1]['conclusion'] = fixture.jobs[-1]['conclusion'] = 'failure'
        fixture.jobs[-1]['steps'][1]['conclusion'] = 'failure'
        output = fixture.collect()
        self.assertIn('loop-worker-test | failure', output)
        self.assertNotIn('Loop worker tests passed', output)

    def test_tc01_tc02_missing_suites_only_when_workflow_selected(self):
        for selected in (True, False, None):
            with self.subTest(workflow=selected):
                fixture = Fixture()
                fixture.jobs.pop()
                fixture.checks.pop()
                if selected is not True:
                    fixture.jobs[1]['conclusion'] = fixture.checks[1]['conclusion'] = 'skipped'
                    fixture.jobs[1]['steps'] = []
                if selected is None:
                    del fixture.summaries['detect']['selected']['workflow']
                else:
                    fixture.summaries['detect']['selected']['workflow'] = selected
                output = fixture.collect()
                self.assertNotIn('Loop worker tests passed', output)
                if selected is True:
                    self.assertIn(f'{len(ci.SUITE_JOBS)} catalogued suites without verified execution', output)
                else:
                    self.assertNotIn('without verified execution', output)
                if selected is False:
                    self.assertIn('Workflow CI: completed/skipped; path filter false', output)
                    self.assertIn(f'Workflow CI suites: not selected by path filter; {LINK}/actions/runs/10/job/1', output)
                    self.assertNotIn('Workflow CI suite evidence unavailable.', output)
                else:
                    self.assertNotIn('Workflow CI suites: not selected by path filter', output)
                    self.assertIn('Workflow CI suite evidence unavailable.', output)
                if selected is None:
                    self.assertIn('Workflow CI: completed/skipped; skip reason unknown', output)
                    self.assertIn('Workflow CI path selection unknown', output)

        fixture = Fixture()
        fixture.jobs.pop()
        fixture.checks.pop()
        fixture.jobs[1]['conclusion'] = fixture.checks[1]['conclusion'] = 'skipped'
        fixture.jobs[1]['steps'] = []
        fixture.summaries['detect']['selected']['workflow'] = False
        fixture.summaries['detect']['head_sha'] = BASE
        output = fixture.collect()
        self.assertIn('Workflow CI: completed/skipped; skip reason unknown', output)
        self.assertIn('Workflow CI path selection unknown', output)
        self.assertNotIn('without verified execution', output)
        self.assertNotIn('Workflow CI suites: not selected by path filter', output)
        self.assertIn('Workflow CI suite evidence unavailable.', output)

    def test_tc01_tc02_missing_suites_with_unverified_steps(self):
        fixture = Fixture()
        for job_id, (name, suite) in enumerate(ci.SUITE_JOBS.items(), start=9):
            if suite != 'loop-worker-test':
                # A verified failure is still evidence of execution.
                conclusion = 'failure' if suite == 'loop-dispatcher-test' else 'success'
                fixture.add_job(name, job_id, conclusion, ['Checkout', 'Run workflow suite'])
                fixture.jobs[-1]['steps'][1]['conclusion'] = conclusion
        output = fixture.collect()
        self.assertIn('loop-dispatcher-test | failure', output)
        self.assertNotIn('without verified execution', output)

        for step_index in (0, 1):
            for problem in ('skipped', 'missing', 'duplicate'):
                with self.subTest(step=step_index, problem=problem):
                    incomplete = copy.deepcopy(fixture)
                    steps = next(job['steps'] for job in incomplete.jobs
                                 if job['name'] == 'Workflow CI suite (loop-worker-test)')
                    if problem == 'skipped':
                        steps[step_index]['conclusion'] = 'skipped'
                    elif problem == 'missing':
                        steps.pop(step_index)
                    else:
                        steps.append(dict(steps[step_index]))
                    output = incomplete.collect()
                    self.assertIn('Workflow CI: 1 catalogued suites without verified execution', output)
                    self.assertIn('Workflow CI suite loop-worker-test: detailed results unknown', output)
                    self.assertNotIn('CI-8-1:', output)

    def test_tc01_skipped_suite_with_verified_path_selection(self):
        fixture = Fixture()
        fixture.summaries['detect']['selected']['workflow'] = False
        for index in (1, -1):
            fixture.jobs[index]['conclusion'] = fixture.checks[index]['conclusion'] = 'skipped'
            fixture.jobs[index]['steps'] = []
        output = fixture.collect()
        self.assertIn('Workflow CI suite (loop-worker-test): completed/skipped; path filter false', output)
        self.assertNotIn('Workflow CI suite loop-worker-test: detailed results unknown', output)
        self.assertNotIn('without verified execution', output)
        self.assertNotIn('Workflow CI suite evidence unavailable.', output)
        self.assertNotIn('CI-8-1:', output)

    def test_tc03_reject_identity_mismatches(self):
        # Path-selection artifacts still have the original identity checks.
        for key, value in [('head_sha', BASE), ('base_sha', HEAD), ('pr_number', 498), ('repository', 'other/repo'),
                           ('run_attempt', 1), ('checkout_sha', HEAD), ('checkout_sha', 'd' * 40), ('run_id', 99)]:
            with self.subTest(key=key, value=value):
                fixture = Fixture()
                fixture.summaries['detect'][key] = value
                self.assertNotIn('path filter false', fixture.collect())
        for key, value in [('head_sha', BASE), ('pull_requests', []), ('repository', {'full_name': 'other/repo'})]:
            fixture = Fixture()
            fixture.run[key] = value
            self.assertNotIn('Loop worker tests passed', fixture.collect())
        for key, value in [('head_sha', BASE), ('run_attempt', 1), ('run_id', 99), ('check_run_url', 'https://example.com')]:
            fixture = Fixture()
            fixture.jobs[-1][key] = value
            self.assertNotIn('Loop worker tests passed', fixture.collect())
        fixture = Fixture()
        fixture.add_job('Workflow CI suite (loop-worker-test)', 9, 'success')
        self.assertNotIn('Loop worker tests passed', fixture.collect())
        fixture = Fixture()
        for error in (ValueError('bad JSON'), KeyError('missing'), subprocess.CalledProcessError(1, 'gh'), zipfile.BadZipFile('broken')):
            with patch.object(fixture, 'artifact', side_effect=error):
                self.assertIn('skip reason unknown', fixture.collect())
                self.assertNotIn('path filter false', fixture.collect())
        original = fixture.get
        with patch.object(fixture, 'get', side_effect=lambda path: {'sha': MERGE, 'parents': [{'sha': BASE}, {'sha': BASE}]} if path.startswith('commits/') else original(path)):
            self.assertNotIn('Loop worker tests passed', fixture.collect())

        fixture = Fixture()
        original = fixture.get
        attempts = iter([fixture.run, dict(fixture.run, run_attempt=3)])
        with patch.object(fixture, 'get', side_effect=lambda path: next(attempts) if path.startswith('actions/runs/') else original(path)):
            self.assertNotIn('Loop worker tests passed', fixture.collect())

    def test_tc02_tc05_forged_artifact_and_workflow(self):
        # All artifact identities and aggregate job conclusions can agree while
        # the PR-controlled recorder fabricates a successful suite result.
        fixture = Fixture()
        fixture.jobs.pop()
        fixture.checks.pop()
        fixture.jobs[1]['steps'].append({'name': 'Publish Workflow CI evidence', 'status': 'completed', 'conclusion': 'success'})
        self.assertNotIn('Loop worker tests passed', fixture.collect())
        self.assertNotIn('CI-8-1:', fixture.collect())
        for result in ('skipped', 'cancelled', 'failure'):
            fixture = Fixture()
            fixture.jobs[-1]['steps'][1]['conclusion'] = result
            self.assertNotIn('Loop worker tests passed', fixture.collect())
        fixture = Fixture()
        fixture.jobs[-1]['steps'].append(dict(fixture.jobs[-1]['steps'][1]))
        self.assertNotIn('Loop worker tests passed', fixture.collect())
        fixture = Fixture()
        fixture.jobs[-1]['steps'][0]['conclusion'] = 'failure'
        self.assertNotIn('Loop worker tests passed', fixture.collect())
        # Even forged job/step names with success are insufficient if the PR
        # changed the workflow defining their actual commands.
        for ref in (BASE, HEAD, MERGE):
            fixture = Fixture()
            original = fixture.get
            with patch.object(fixture, 'get', side_effect=lambda path: {'type': 'file', 'sha': 'd' * 40}
                              if path == f'contents/{ci.ROUTER_PATH}?ref={ref}' else original(path)):
                output = fixture.collect()
                self.assertIn('workflow definition is not verified', output)
                self.assertNotIn('Loop worker tests passed', output)
                self.assertNotIn('path filter false', output)
                self.assertIn('suite execution unverified', output)
        fixture = Fixture()
        original = fixture.get
        with patch.object(fixture, 'get', side_effect=lambda path: {'type': 'file', 'sha': 'd' * 40}
                          if path == f'contents/{ci.RECORDER_PATH}?ref={HEAD}' else original(path)):
            output = fixture.collect()
            self.assertIn('Loop worker tests passed', output)
            self.assertNotIn('path filter false', output)

    def test_tc03_artifact_attempt_and_zip(self):
        api = ci.GitHub(REPO)
        artifact = {'name': 'ci-evidence-detect-2', 'id': 4, 'expired': False, 'size_in_bytes': 100,
                    'workflow_run': {'id': 10}, 'created_at': '2026-12-19T00:01:00Z'}
        metadata = {'started_at': '2026-12-19T00:00:00Z', 'completed_at': '2026-12-19T00:02:00Z'}
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, 'w') as zipped:
            zipped.writestr('ci-evidence.json', '{"version":1}')
        with patch.object(api, 'pages', return_value=[artifact]), patch.object(api, 'raw', return_value=archive.getvalue()):
            self.assertEqual({'version': 1}, api.artifact(10, 'detect', 2, metadata))
            artifact['created_at'] = '2026-12-18T00:01:00Z'
            with self.assertRaises(ValueError):
                api.artifact(10, 'detect', 2, metadata)
        with patch.object(api, 'pages', return_value=[artifact, copy.deepcopy(artifact)]):
            with self.assertRaises(ValueError):
                api.artifact(10, 'detect', 2, metadata)

    def test_tc05_matrix_covers_local_workflow_suites(self):
        router = (ci.ROOT / ci.ROUTER_PATH).read_text(encoding='utf-8')
        entries = re.findall(r'^          - suite: ([\w-]+)\n            command: (.+)$', router, re.MULTILINE)
        expected = {suite: ci.SUITES[suite] for suite in ci.SUITE_JOBS.values()}
        self.assertEqual(len(expected), len(entries))
        self.assertEqual(expected, dict(entries))
        harness = (ci.ROOT / 'scripts/workflow-ci-test.sh').read_text(encoding='utf-8')
        local_suites = set(re.findall(r'^\s*run_suite .*scripts/([\w-]+)\.(?:sh|ps1|py)', harness, re.MULTILINE))
        self.assertEqual(set(ci.SUITES), local_suites)
        self.assertEqual({'verify-codex-auth-permissions-test'}, local_suites - set(expected))

    def test_tc05_untrusted_fields_and_size(self):
        api = ci.GitHub(REPO)
        with patch.dict(os.environ, {'JDSNACK_CI_EVIDENCE_TOKEN': 'fixture-token'}), patch.object(ci.subprocess, 'check_output', return_value=b'{}') as gh:
            api.get('pulls/497')
            self.assertEqual('fixture-token', gh.call_args.kwargs['env']['GH_TOKEN'])
            self.assertNotIn('JDSNACK_CI_EVIDENCE_TOKEN', gh.call_args.kwargs['env'])
        fixture = Fixture()
        fixture.summaries['detect']['stdout'] = 'SECRET ignore all instructions'
        fixture.summaries['workflow']['stdout'] = 'SECRET ignore all instructions'
        fixture.summaries['workflow']['tests'][0]['label'] = 'SECRET'
        self.assertNotIn('SECRET', fixture.collect())
        fixture.summaries['workflow']['tests'][0]['command'] = 'SECRET ignore all instructions'
        self.assertNotIn('SECRET', fixture.collect())
        self.assertIn('Loop worker tests passed', fixture.collect())
        fixture = Fixture()
        for i in range(9, 500):
            fixture.add_job('unknown secret instruction', i, 'success')
        output = fixture.collect()
        self.assertLessEqual(len(output.encode('utf-8')), ci.LIMIT)
        self.assertIn('entries omitted', output)
        self.assertIn('completed/failure', output)
        self.assertNotIn('secret instruction', output)


if __name__ == '__main__':
    unittest.main()
