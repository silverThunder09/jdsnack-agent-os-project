#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROUTER="$ROOT_DIR/.github/workflows/pr-ci-router.yml"

assert_contains() {
    local file="$1"
    local expected="$2"
    grep -Fq -- "$expected" "$file" || {
        printf 'Missing expected text in %s: %s\n' "$file" "$expected" >&2
        exit 1
    }
}

assert_not_contains() {
    local file="$1"
    local unexpected="$2"
    if grep -Fq -- "$unexpected" "$file"; then
        printf 'Unexpected text in %s: %s\n' "$file" "$unexpected" >&2
        exit 1
    fi
}

for workflow in backend-ci.yml frontend-ci.yml container.yml docs-harness.yml; do
    file="$ROOT_DIR/.github/workflows/$workflow"
    assert_not_contains "$file" '  pull_request:'
done

assert_contains "$ROUTER" 'name: PR CI Router'
assert_contains "$ROUTER" "- 'backend/**'"
assert_contains "$ROUTER" "- 'frontend/**'"
assert_contains "$ROUTER" "- 'compose.yaml'"
assert_contains "$ROUTER" "- 'backend/Dockerfile'"
assert_contains "$ROUTER" "- 'frontend/Dockerfile'"
assert_contains "$ROUTER" "- '.agent-os/**'"
assert_contains "$ROUTER" "- '.github/pull_request_template.md'"
assert_contains "$ROUTER" "- '.github/workflows/**'"
assert_contains "$ROUTER" "- 'scripts/codex-branch-review-workflow-test.sh'"
assert_contains "$ROUTER" "- 'scripts/review-backend-fallback.ps1'"
assert_contains "$ROUTER" 'name: PR CI Gate'
assert_contains "$ROUTER" 'name: Test and build backend'
assert_contains "$ROUTER" 'name: Test and build frontend'
assert_contains "$ROUTER" 'name: Build backend container'
assert_contains "$ROUTER" 'name: Run compose smoke test'
assert_contains "$ROUTER" 'name: Validate Agent OS docs'
assert_contains "$ROUTER" 'name: Workflow CI'
assert_contains "$ROUTER" 'run: bash scripts/docs-harness.sh'
# TC-02/TC-05: only a dedicated, directly executed GitHub suite job can
# attest a suite result; the aggregate check must still fail on suite failure.
assert_contains "$ROUTER" 'run: bash scripts/workflow-ci-test.sh --contracts-only'
assert_contains "$ROUTER" 'needs: [detect, workflow_suites]'
assert_contains "$ROUTER" "if: \${{ always() && needs.detect.outputs.workflow == 'true' }}"
assert_contains "$ROUTER" 'name: Require successful workflow suites'
assert_contains "$ROUTER" "if: \${{ needs.workflow_suites.result != 'success' }}"
assert_not_contains "$ROUTER" 'ci-evidence-workflow-'
ruby -ryaml -e '
  jobs = YAML.load_file(ARGV.fetch(0)).fetch("jobs")
  suites = jobs.fetch("workflow_suites")
  abort "Suites must run on isolated hosted runners" unless suites["runs-on"] == "ubuntu-latest"
  abort "Matrix must preserve all suite results" unless suites.dig("strategy", "fail-fast") == false
  steps = suites.fetch("steps")
  abort "Suite execution must be a direct GitHub step" unless steps.size == 2 &&
    steps[0]["uses"] == "actions/checkout@v4" && steps[1] == {
      "name" => "Run workflow suite", "run" => "${{ matrix.command }}"
    }
  aggregate = jobs.fetch("workflow")
  abort "Workflow CI must require successful suites" unless aggregate.fetch("steps").last["run"] == "exit 1" &&
    aggregate.fetch("needs").include?("workflow_suites") && jobs.fetch("gate").fetch("needs").include?("workflow")
' "$ROUTER"
assert_contains "$ROUTER" 'ci-evidence-detect-${{ github.run_attempt }}'
assert_contains "$ROUTER" "- 'scripts/ci-test-evidence*.py'"
assert_contains "$ROUTER" "- 'scripts/review-backend-fallback-contract-test.ps1'"
assert_contains "$ROUTER" "- 'scripts/workflow-ci-test.sh'"
assert_not_contains "$ROUTER" 'uses: ./.github/workflows/'

# TC-06/TC-07: report uploads cannot change the original product checks.
# The optional fixture browser job must finish before PR CI Gate, without
# adding a required result or running on the trusted review host.
ruby -ryaml -e '
  jobs = YAML.load_file(ARGV.fetch(0)).fetch("jobs")
  browser = jobs.fetch("browser_evidence")
  abort "Browser evidence must be selected for frontend changes" unless browser["if"] == "${{ needs.detect.outputs.frontend == '\''true'\'' }}"
  abort "Browser job must be optional on hosted runner" unless browser["runs-on"] == "ubuntu-latest" && browser["continue-on-error"] == true
  gate = jobs.fetch("gate")
  abort "Gate must wait for browser evidence without requiring success" unless gate.fetch("needs").include?("browser_evidence") &&
    !gate.fetch("steps").first.fetch("if").include?("browser_evidence")
  # AC-07 / TC-07: the JSON reporter must write to the file consumed by the summary step.
  run = browser.fetch("steps").find { |step| step["name"] == "Run fixture browser tests" }
  save = browser.fetch("steps").find { |step| step["name"] == "Save test report summary" }
  abort "Playwright JSON reporter output path must match summary input" unless
    run.fetch("env") == { "PLAYWRIGHT_JSON_OUTPUT_NAME" => "${{ runner.temp }}/playwright.json" } &&
    save.fetch("run").include?(%q[playwright "$RUNNER_TEMP/playwright.json"])
  abort "Missing Playwright report must fail the summary step" unless
    save.fetch("run").lines.first.strip == %q[test -s "$RUNNER_TEMP/playwright.json"]
  %w[backend postgres_schema frontend browser_evidence].each do |job|
    steps = jobs.fetch(job).fetch("steps")
    save, publish = steps.last(2)
    abort "Missing normalized report in #{job}" unless save["name"] == "Save test report summary" &&
      save["run"].include?("scripts/ci-test-evidence.py report") && publish["name"] == "Publish test report summary" &&
      [save, publish].all? { |step| step["continue-on-error"] == true && step["if"] == "${{ !cancelled() }}" } &&
      publish.dig("with", "name") == "ci-evidence-#{job}-${{ github.run_attempt }}" &&
      publish.dig("with", "path") == "${{ runner.temp }}/ci-evidence.json"
  end
' "$ROUTER"
assert_contains "$ROUTER" 'run: npm run test:e2e -- --reporter=json'
assert_contains "$ROUTER" 'run: npx playwright install --with-deps chromium'

container_filter="$(sed -n '/^            container:/,/^            docs:/p' "$ROUTER")"
case "$container_filter" in
    *"- 'backend/**'"*) ;;
    *)
        printf 'Container runtime gate must include backend source changes\n' >&2
        exit 1
        ;;
esac
case "$container_filter" in
    *"- 'frontend/**'"*) ;;
    *)
        printf 'Container runtime gate must include frontend source changes\n' >&2
        exit 1
        ;;
esac

# Flyway migration을 실제 PostgreSQL 프로파일로 검증하는 잡(Issue #175).
# H2만 쓰는 게이트로는 PostgreSQL 연결·마이그레이션 동작을 확인할 수 없어 추가된 잡이며,
# 집계 게이트에 연결돼 있지 않으면 실패해도 머지를 막지 못한다.
assert_contains "$ROUTER" 'name: Verify Flyway migrations on PostgreSQL'
assert_contains "$ROUTER" 'image: postgres:16'
assert_contains "$ROUTER" 'com.jdsnack.schema.PostgresMigrationTest'
assert_contains "$ROUTER" 'needs.postgres_schema.result'
grep -Fq 'needs: [detect, pr_contract, backend, postgres_schema,' "$ROUTER" || {
    printf 'PR CI Gate must depend on postgres_schema in %s\n' "$ROUTER" >&2
    exit 1
}

test -x "$ROOT_DIR/scripts/docs-harness.sh"

printf 'PR CI router contract passed\n'
