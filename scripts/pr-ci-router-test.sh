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

# issue-582 AC-05/AC-06, TC-05/TC-06: the previous main verification
# paths are covered by the PR Router, and the independent checks remain manual.
ruby -ryaml -e '
  directory = ARGV.fetch(0)
  load_workflow = ->(name) { YAML.load_file(File.join(directory, name)) }
  triggers = ->(workflow) { workflow.fetch("on") { workflow.fetch(true) } }
  router = load_workflow.call("pr-ci-router.yml")
  abort "Router must cover every PR" unless triggers.call(router) == { "pull_request" => nil }
  jobs = router.fetch("jobs")
  filter_step = jobs.dig("detect", "steps").find { |step| step["id"] == "filter" }
  filters = YAML.safe_load(filter_step.dig("with", "filters"))
  previous_paths = {
    "backend" => %w[backend/**],
    "frontend" => %w[frontend/**],
    "docs" => %w[.agent-os/** .github/ISSUE_TEMPLATE/** docs/** evals/** scripts/** AGENTS.md README.md backends.json backend/README.md frontend/README.md],
    "container" => %w[backend/** frontend/** compose.local.yaml compose.prod.yaml scripts/smoke-test.sh]
  }
  previous_paths.each do |area, paths|
    abort "PR Router lost main verification paths for #{area}" unless (paths - filters.fetch(area)).empty?
  end
  { "backend" => ["backend-ci.yml", "backend-ci", "Test and build backend", ["gradle test", "gradle bootJar"]],
    "frontend" => ["frontend-ci.yml", "frontend-ci", "Test and build frontend", ["npm ci", "npm run lint", "npm run test", "npm run build"]],
    "docs" => ["docs-harness.yml", "docs-harness", "Validate Agent OS docs", ["bash scripts/docs-harness.sh"]] }.each do |area, (file, id, name, commands)|
    workflow = load_workflow.call(file)
    abort "#{file} must be manual only" unless triggers.call(workflow) == { "workflow_dispatch" => nil }
    manual = workflow.fetch("jobs").fetch(id)
    pr = jobs.fetch(area)
    abort "Required check renamed" unless manual["name"] == name && pr["name"] == name
    abort "Manual suite must run without conditions or dependencies" if manual.key?("if") || manual.key?("needs")
    abort "Manual commands changed" unless (commands - manual.fetch("steps").filter_map { |step| step["run"] }).empty?
    abort "PR job no longer selected" unless pr["if"] == "${{ needs.detect.outputs.#{area} == \x27true\x27 }}"
    pr_commands = pr.fetch("steps").filter_map { |step| step["run"] }
    abort "PR job lost verification commands" unless commands.all? { |command| pr_commands.any? { |run| run == command || run.start_with?(command + " --") } }
  end
  container = load_workflow.call("container.yml")
  abort "Container publish trigger changed" unless triggers.call(container) == {
    "push" => { "branches" => ["main"], "paths" => previous_paths.fetch("container") }, "workflow_dispatch" => nil
  }
  container_jobs = container.fetch("jobs")
  abort "Unexpected container jobs" unless container_jobs.keys.sort == %w[backend-container compose-smoke publish-images].sort
  ["backend-container", "compose-smoke"].each do |id|
    job = container_jobs.fetch(id)
    pr = jobs.fetch(id.tr("-", "_"))
    abort "Verification must be manual only" unless job["if"] == "github.event_name == \x27workflow_dispatch\x27" && !job.key?("needs")
    abort "PR container verification changed" unless pr["if"] == "${{ needs.detect.outputs.container == \x27true\x27 }}" && pr["name"] == job["name"]
  end
  health = container_jobs.dig("backend-container", "steps").find { |step| step["name"] == "Check health endpoint" }
  smoke = container_jobs.dig("compose-smoke", "steps").find { |step| step["name"] == "Run smoke test" }
  abort "Manual health/smoke missing" unless health.fetch("run").include?("http://localhost:8080/api/health") && smoke["run"] == "bash ./scripts/smoke-test.sh"
  publish = container_jobs.fetch("publish-images")
  abort "Publish must be independent and main push only" unless !publish.key?("needs") && publish["if"] == "github.event_name == \x27push\x27 && github.ref == \x27refs/heads/main\x27"
  abort "Publish permissions changed" unless publish["permissions"] == { "contents" => "read", "packages" => "write" }
  %w[backend frontend].each do |app|
    step = publish.fetch("steps").find { |item| item["name"] == "Build and push #{app} image" }
    image = "ghcr.io/silverthunder09/jdsnack-#{app}"
    abort "Missing image tags" unless step.dig("with", "push") == true && step.dig("with", "tags").lines.map(&:strip) == ["#{image}:latest", "#{image}:${{ github.sha }}"]
  end
  pull = publish.fetch("steps").last
  abort "Published SHA pull verification missing" unless pull["run"] == "docker compose -f compose.prod.yaml pull" && pull.dig("env", "JDSNACK_IMAGE_TAG") == "${{ github.sha }}"
' "$ROOT_DIR/.github/workflows"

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
assert_contains "$ROUTER" "- 'scripts/loop-review*.ps1'"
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
assert_contains "$ROUTER" "if: \${{ always() && needs.detect.result == 'success' && needs.detect.outputs.workflow == 'true' }}"
assert_contains "$ROUTER" 'name: Require successful workflow suites'
assert_contains "$ROUTER" "if: \${{ needs.workflow_suites.result != 'success' }}"
assert_not_contains "$ROUTER" 'ci-evidence-workflow-'
ruby -ryaml -ropen3 -e '
  jobs = YAML.load_file(ARGV.fetch(0)).fetch("jobs")
  # issue-582 AC-03/TC-03: run the actual gate command against path/result fixtures.
  detect = jobs.fetch("detect")
  abort "Path selection and contract must share one job" unless detect["name"] == "Validate PR contract" &&
    !jobs.key?("pr_contract") && detect.fetch("steps").count { |step| step["uses"] == "actions/checkout@v4" } == 1
  steps = detect.fetch("steps")
  names = steps.map { |step| step.fetch("name") }
  required = ["Detect changed areas", "Require valid path selection", "Validate PR title, commits, body, and scope"]
  abort "Required steps must run before publishing evidence" unless names[1, 3] == required &&
    required.all? { |name| step = steps.find { |item| item["name"] == name }; !step["continue-on-error"] && !step.key?("if") }
  abort "Evidence must identify the combined job" unless steps.find { |step| step["name"] == "Save path selection" }.fetch("run").end_with?("\x27Validate PR contract\x27")
  selection = { "BACKEND" => %w[backend postgres_schema], "FRONTEND" => %w[frontend],
    "CONTAINER" => %w[backend_container compose_smoke], "DOCS" => %w[docs], "WORKFLOW" => %w[workflow] }
  results = { "backend" => "BACKEND_RESULT", "postgres_schema" => "POSTGRES_RESULT", "frontend" => "FRONTEND_RESULT",
    "backend_container" => "BACKEND_CONTAINER_RESULT", "compose_smoke" => "COMPOSE_RESULT", "docs" => "DOCS_RESULT", "workflow" => "WORKFLOW_RESULT" }
  gate = jobs.fetch("gate")
  abort "Gate must always aggregate every selected job" unless gate["name"] == "PR CI Gate" && gate["if"] == "always()" &&
    gate.fetch("needs").sort == (["detect", "browser_evidence"] + results.keys).sort
  gate_step = gate.fetch("steps").first
  env = gate_step.fetch("env")
  abort "Gate must require combined job success" unless env["DETECT_RESULT"] == "${{ needs.detect.result }}"
  selection.each_key do |area|
    abort "Wrong gate path binding" unless env["#{area}_SELECTED"] == "${{ needs.detect.outputs.#{area.downcase} }}" &&
      detect.fetch("outputs")[area.downcase] == "${{ steps.filter.outputs.#{area.downcase} }}"
  end
  results.each do |job, key|
    abort "Wrong gate result binding" unless env[key] == "${{ needs.#{job}.result }}" && jobs.fetch(job).fetch("needs").include?("detect")
  end
  command = gate_step.fetch("run")
  check = ->(values, expected) do
    _, error, status = Open3.capture3(values, "bash", "-c", command)
    abort "Gate result mismatch: #{values} #{error}" unless status.success? == expected
  end
  # All combinations preserve normal path skips and selected-job successes.
  ["true", "false"].repeated_permutation(selection.size) do |flags|
    values = { "DETECT_RESULT" => "success" }
    selection.zip(flags).each do |(area, selected_jobs), selected|
      values["#{area}_SELECTED"] = selected
      selected_jobs.each { |job| values[results.fetch(job)] = selected == "true" ? "success" : "skipped" }
    end
    check.call(values, true)
  end
  selected = { "DETECT_RESULT" => "success" }
  selection.each_key { |area| selected["#{area}_SELECTED"] = "true" }
  results.each_value { |key| selected[key] = "success" }
  (["DETECT_RESULT"] + results.values).each do |key|
    ["failure", "cancelled", "skipped", ""].each { |result| check.call(selected.merge(key => result), false) }
  end
  selection.each_key do |area|
    ["", "unexpected", "false"].each { |flag| check.call(selected.merge("#{area}_SELECTED" => flag), false) }
  end
  skipped = { "DETECT_RESULT" => "success" }
  selection.each_key { |area| skipped["#{area}_SELECTED"] = "false" }
  results.each_value { |key| skipped[key] = "skipped" }
  results.each_value do |key|
    ["failure", "cancelled", "success", ""].each { |result| check.call(skipped.merge(key => result), false) }
  end
  path_step = steps.find { |step| step["name"] == "Require valid path selection" }
  abort "Path validation must read the filter outputs" unless path_step.fetch("env") == selection.keys.to_h { |area|
    ["SELECT_#{area}", "${{ steps.filter.outputs.#{area.downcase} }}"]
  }
  path_env = selection.keys.to_h { |area| ["SELECT_#{area}", "false"] }
  _, _, status = Open3.capture3(path_env, "bash", "-c", path_step.fetch("run"))
  abort "Valid path selection must succeed" unless status.success?
  path_env.each_key do |key|
    ["", "unexpected"].each do |flag|
      _, _, status = Open3.capture3(path_env.merge(key => flag), "bash", "-c", path_step.fetch("run"))
      abort "Invalid path selection must fail" if status.success?
    end
  end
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
assert_contains "$ROUTER" "command: pwsh -NoProfile -File scripts/loop-review-review-test.ps1 -Workspace ."
assert_contains "$ROUTER" "- 'scripts/workflow-ci-test.sh'"
assert_not_contains "$ROUTER" 'uses: ./.github/workflows/'

# TC-06/TC-07: report uploads cannot change the original product checks.
# The optional fixture browser job must finish before PR CI Gate, without
# adding a required result or running on the trusted review host.
ruby -ryaml -e '
  jobs = YAML.load_file(ARGV.fetch(0)).fetch("jobs")
  browser = jobs.fetch("browser_evidence")
  abort "Browser evidence must be selected for frontend changes" unless browser["if"] == "${{ needs.detect.outputs.frontend == '\''true'\'' }}"
  abort "Browser job must be optional on hosted runner" unless browser["runs-on"] == "ubuntu-24.04" && browser["continue-on-error"] == true
  gate = jobs.fetch("gate")
  abort "Gate must wait for browser evidence without requiring success" unless gate.fetch("needs").include?("browser_evidence") &&
    !gate.fetch("steps").first.values_at("if", "env", "run").to_s.include?("browser_evidence")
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
grep -Fq 'needs: [detect, backend, postgres_schema,' "$ROUTER" || {
    printf 'PR CI Gate must depend on postgres_schema in %s\n' "$ROUTER" >&2
    exit 1
}

test -x "$ROOT_DIR/scripts/docs-harness.sh"

printf 'PR CI router contract passed\n'
