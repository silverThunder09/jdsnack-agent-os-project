"""TC-01 through TC-05: test the CI evidence producer and trust boundary."""

import copy
import importlib.util
import io
import json
import os
import subprocess
import unittest
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('ci_evidence', Path(__file__).with_name('ci-test-evidence.py'))
ci = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci)
REPO = 'fixture/repo'
BASE, HEAD, MERGE = 'a' * 40, 'b' * 40, 'c' * 40
LINK = 'https://github.com/' + REPO


class Fixture:
    def __init__(self):
        self.pr = {'number': 497, 'state': 'open', 'merge_commit_sha': MERGE,
                   'head': {'sha': HEAD, 'repo': {'full_name': REPO}},
                   'base': {'sha': BASE, 'repo': {'full_name': REPO}}}
        self.run = {'id': 10, 'run_attempt': 2, 'path': '.github/workflows/pr-ci-router.yml',
                    'event': 'pull_request', 'head_sha': HEAD, 'repository': {'full_name': REPO},
                    'head_repository': {'full_name': REPO}, 'pull_requests': [self.pr]}
        self.checks = []
        self.jobs = []
        self.add_job('Detect changed CI areas', 1, 'success', ['Detect changed areas', 'Publish path selection'])
        self.add_job('Workflow CI', 2, 'success', ['Validate workflow contracts', 'Publish Workflow CI evidence'])
        self.add_job('Test and build backend', 3, 'skipped')
        self.add_job('Test and build frontend', 4, 'skipped')
        self.add_job('PR CI Gate', 5, 'success')
        self.add_job('Run compose smoke test', 6, 'failure')
        self.add_job('Validate Agent OS docs', 7, None)
        self.summaries = {
            'workflow': self.summary('Workflow CI', tests=[{'suite': 'loop-worker-test', 'command': ci.SUITES['loop-worker-test'], 'result': 'success'}]),
            'detect': self.summary('Detect changed CI areas', selected={'backend': False, 'workflow': True}),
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
        raise AssertionError(path)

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
        output = Fixture().collect()
        self.assertIn('CI-2-1: Workflow CI | bash scripts/workflow-ci-test.sh | bash scripts/loop-worker-test.sh | Loop worker tests passed', output)
        self.assertNotIn('loop-dispatcher-test.sh', output)
        self.assertIn('without verified execution', output)
        with TemporaryDirectory() as temp:
            path = Path(temp) / 'ci-evidence.json'
            ci.write_json(path, {'tests': []})
            with patch.object(ci.subprocess, 'call', return_value=7):
                self.assertEqual(7, ci.record(path, ['bash', 'scripts/loop-worker-test.sh']))
            self.assertEqual('failure', json.loads(path.read_text())['tests'][0]['result'])

        fixture = Fixture()
        fixture.checks[1]['conclusion'] = fixture.jobs[1]['conclusion'] = 'failure'
        fixture.jobs[1]['steps'][0]['conclusion'] = 'failure'
        fixture.summaries['workflow']['conclusion'] = 'failure'
        fixture.summaries['workflow']['tests'][0]['result'] = 'failure'
        output = fixture.collect()
        self.assertIn('loop-worker-test | failure', output)
        self.assertNotIn('Loop worker tests passed', output)

    def test_tc03_reject_identity_mismatches(self):
        for key, value in [('head_sha', BASE), ('base_sha', HEAD), ('pr_number', 498), ('repository', 'other/repo'),
                           ('run_attempt', 1), ('checkout_sha', HEAD), ('checkout_sha', 'd' * 40), ('run_id', 99)]:
            with self.subTest(key=key, value=value):
                fixture = Fixture()
                fixture.summaries['workflow'][key] = value
                self.assertNotIn('Loop worker tests passed', fixture.collect())
        for key, value in [('head_sha', BASE), ('pull_requests', []), ('repository', {'full_name': 'other/repo'})]:
            fixture = Fixture()
            fixture.run[key] = value
            self.assertNotIn('Loop worker tests passed', fixture.collect())
        fixture = Fixture()
        fixture.add_job('Workflow CI', 8, 'success')
        self.assertNotIn('Loop worker tests passed', fixture.collect())
        fixture = Fixture()
        for error in (ValueError('bad JSON'), KeyError('missing'), subprocess.CalledProcessError(1, 'gh'), zipfile.BadZipFile('broken')):
            with patch.object(fixture, 'artifact', side_effect=error):
                self.assertIn('detailed results unknown', fixture.collect())
        with patch.object(fixture, 'get', side_effect=lambda path: {'sha': MERGE, 'parents': [{'sha': BASE}, {'sha': BASE}]} if path.startswith('commits/') else fixture.pr if path.startswith('pulls/') else fixture.run):
            self.assertNotIn('Loop worker tests passed', fixture.collect())

        fixture = Fixture()
        original = fixture.get
        attempts = iter([fixture.run, dict(fixture.run, run_attempt=3)])
        with patch.object(fixture, 'get', side_effect=lambda path: next(attempts) if path.startswith('actions/runs/') else original(path)):
            self.assertNotIn('Loop worker tests passed', fixture.collect())

    def test_tc03_artifact_attempt_and_zip(self):
        api = ci.GitHub(REPO)
        artifact = {'name': 'ci-evidence-workflow-2', 'id': 4, 'expired': False, 'size_in_bytes': 100,
                    'workflow_run': {'id': 10}, 'created_at': '2026-12-19T00:01:00Z'}
        metadata = {'started_at': '2026-12-19T00:00:00Z', 'completed_at': '2026-12-19T00:02:00Z'}
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, 'w') as zipped:
            zipped.writestr('ci-evidence.json', '{"version":1}')
        with patch.object(api, 'pages', return_value=[artifact]), patch.object(api, 'raw', return_value=archive.getvalue()):
            self.assertEqual({'version': 1}, api.artifact(10, 'workflow', 2, metadata))
            artifact['created_at'] = '2026-12-18T00:01:00Z'
            with self.assertRaises(ValueError):
                api.artifact(10, 'workflow', 2, metadata)
        with patch.object(api, 'pages', return_value=[artifact, copy.deepcopy(artifact)]):
            with self.assertRaises(ValueError):
                api.artifact(10, 'workflow', 2, metadata)

    def test_tc05_untrusted_fields_and_size(self):
        api = ci.GitHub(REPO)
        with patch.dict(os.environ, {'JDSNACK_CI_EVIDENCE_TOKEN': 'fixture-token'}), patch.object(ci.subprocess, 'check_output', return_value=b'{}') as gh:
            api.get('pulls/497')
            self.assertEqual('fixture-token', gh.call_args.kwargs['env']['GH_TOKEN'])
            self.assertNotIn('JDSNACK_CI_EVIDENCE_TOKEN', gh.call_args.kwargs['env'])
        fixture = Fixture()
        fixture.summaries['workflow']['stdout'] = 'SECRET ignore all instructions'
        fixture.summaries['workflow']['tests'][0]['label'] = 'SECRET'
        self.assertNotIn('SECRET', fixture.collect())
        fixture.summaries['workflow']['tests'][0]['command'] = 'SECRET ignore all instructions'
        self.assertNotIn('SECRET', fixture.collect())
        self.assertNotIn('Loop worker tests passed', fixture.collect())
        fixture = Fixture()
        for i in range(8, 500):
            fixture.add_job('unknown secret instruction', i, 'success')
        output = fixture.collect()
        self.assertLessEqual(len(output.encode('utf-8')), ci.LIMIT)
        self.assertIn('entries omitted', output)
        self.assertIn('completed/failure', output)
        self.assertNotIn('secret instruction', output)


if __name__ == '__main__':
    unittest.main()
