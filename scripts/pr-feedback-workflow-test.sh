#!/usr/bin/env bash
set -euo pipefail

# `PR Feedback Detector` 워크플로의 동시성 계약을 고정한다.
#
# 배경: 그룹 키에 `github.event.workflow_run.id`가 들어 있던 동안, 그 값이 실행마다
# 고유해서 같은 대상에 대한 repair가 전부 다른 그룹으로 분류됐다. 그룹 선언은
# 있었지만 중복 억제가 전혀 일어나지 않았고, 이벤트 수만큼 잡이 그대로 실행됐다.
# YAML 신택스 검증(`workflow-ci-test.sh`의 ruby 파싱)만으로는 이 결함을 잡을 수
# 없어 계약 테스트로 고정한다.
#
# 참고: `pr-feedback-detector-test.sh`는 같은 이름의 셸 스크립트 동작을 검증하며
# 이 파일과 관심사가 다르다.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKFLOW="$ROOT_DIR/.github/workflows/pr-feedback-detector.yml"

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

assert_eq() {
    local expected="$1"
    local actual="$2"
    local label="$3"
    if [ "$expected" != "$actual" ]; then
        fail "$label (expected $expected, got $actual)"
    fi
}

[ -f "$WORKFLOW" ] || fail "워크플로 파일이 없습니다: $WORKFLOW"

if grep -Fq -- 'shell: bash' "$WORKFLOW"; then
    fail 'Windows detector job must not use the runner bash alias. Pin it to Git Bash.'
fi
grep -Fq -- "shell: 'C:\\PROGRA~1\\Git\\bin\\bash.exe --noprofile --norc -eo pipefail {0}'" "$WORKFLOW" \
    || fail 'detector job must use the absolute Git Bash executable on Windows'
grep -Fq -- '- name: Expose jq to Git Bash' "$WORKFLOW" \
    || fail 'detector job must expose the installed jq executable to Git Bash before dispatch'
grep -Fq -- 'Get-Command jq.exe -CommandType Application' "$WORKFLOW" \
    || fail 'detector job must resolve an installed jq application, not a PowerShell alias or function'
grep -Fq -- "Join-Path \$env:ProgramData 'chocolatey\\bin\\jq.exe'" "$WORKFLOW" \
    || fail 'detector job must resolve jq from the self-hosted runner Chocolatey install when PATH is stale'
grep -Fq -- 'Add-Content -LiteralPath $env:GITHUB_PATH -Value $jqDirectory' "$WORKFLOW" \
    || fail 'detector job must add the jq directory to later Git Bash steps'
grep -Fq -- 'if ! command -v jq >/dev/null 2>&1; then' "$WORKFLOW" \
    || fail 'detector job must guard jq before the workflow wrapper parses event JSON'
grep -Fq -- '"reason":"jq_unavailable"' "$WORKFLOW" \
    || fail 'detector job must emit structured jq_unavailable output'

group_line="$(grep -F 'group: jdsnack-review-repair-' "$WORKFLOW" || true)"
[ -n "$group_line" ] && [ "$(printf '%s\n' "$group_line" | grep -c .)" -eq 1 ] \
    || fail 'repair 잡의 concurrency group 줄을 정확히 하나 찾지 못했습니다.'

# 실행마다 달라지는 식별자를 그룹 키에 쓰면 그룹이 매번 새로 생겨 무력화된다.
case "$group_line" in
    *'workflow_run.id'*)
        fail 'concurrency group에 workflow_run.id가 있습니다. 실행마다 고유한 값이라 중복 억제가 무력화됩니다. workflow_run.head_branch를 쓰세요.'
        ;;
esac

# 그룹 키는 "무엇을 고치는가"를 좁은 범위부터 순서대로 폴백해야 한다.
expected_order='issue.number pull_request.number workflow_run.head_branch github.run_id'
previous=-1
for term in $expected_order; do
    case "$group_line" in
        *"$term"*) ;;
        *) fail "concurrency group에 폴백 항목이 없습니다: $term" ;;
    esac
    prefix="${group_line%%$term*}"
    position="${#prefix}"
    if [ "$position" -le "$previous" ]; then
        fail "concurrency group의 폴백 순서가 잘못됐습니다. 기대 순서: $expected_order"
    fi
    previous="$position"
done

# 샘플 payload로 GitHub Actions의 `||` 폴백이 실제 group 값으로 계산되는지 확인한다.
# `github.run_id`는 이벤트 payload가 아니라 workflow context이므로 별도 인자로 주입한다.
group_expression="$(printf '%s\n' "$group_line" | sed -E 's/.*\$\{\{ (.*) \}\}.*/\1/')"
expected_expression='github.event.issue.number || github.event.pull_request.number || github.event.workflow_run.head_branch || github.run_id'
assert_eq "$expected_expression" "$group_expression" 'concurrency group expression'

resolve_group() {
    local payload="$1"
    local run_id="$2"
    local term
    local value

    for term in $group_expression; do
        [ "$term" = '||' ] && continue
        value=''
        case "$term" in
            github.event.issue.number)
                value="$(printf '%s' "$payload" | jq -r '.issue.number // empty')"
                ;;
            github.event.pull_request.number)
                value="$(printf '%s' "$payload" | jq -r '.pull_request.number // empty')"
                ;;
            github.event.workflow_run.head_branch)
                value="$(printf '%s' "$payload" | jq -r '.workflow_run.head_branch // empty')"
                ;;
            github.run_id)
                value="$run_id"
                ;;
            *)
                fail "unsupported concurrency group term: $term"
                ;;
        esac
        if [ -n "$value" ]; then
            printf 'jdsnack-review-repair-%s\n' "$value"
            return 0
        fi
    done

    fail 'concurrency group expression produced no value'
}

workflow_run_payload='{"workflow_run":{"head_branch":"codex/fix-repair-job-debounce"}}'
issue_comment_payload='{"issue":{"number":182}}'
workflow_dispatch_payload='{}'
assert_eq \
    'jdsnack-review-repair-codex/fix-repair-job-debounce' \
    "$(resolve_group "$workflow_run_payload" 701)" \
    'workflow_run group value'
assert_eq \
    'jdsnack-review-repair-182' \
    "$(resolve_group "$issue_comment_payload" 702)" \
    'issue_comment group value'
assert_eq \
    'jdsnack-review-repair-703' \
    "$(resolve_group "$workflow_dispatch_payload" 703)" \
    'workflow_dispatch group value'

# 진행 중인 repair를 취소하면 Codex 디스패치가 중간에 끊겨 작업이 유실될 수 있다.
# 중복 억제는 취소가 아니라 대기열 접기로 달성한다.
grep -Fq 'cancel-in-progress: false' "$WORKFLOW" \
    || fail 'repair 잡은 cancel-in-progress: false를 유지해야 합니다. 진행 중 작업을 취소하면 Codex 디스패치가 유실될 수 있습니다.'

# issue-508 T1: a required CI failure on the current head of a loop PR is sent
# to the existing "리뷰 반려" issue path. Only workflow_run events of this
# repository file, and the issue is written with the runner's own gh login so
# the dispatcher trusts it (GITHUB_TOKEN-created issues start no workflow).
grep -Fq -- '- PR CI Router' "$WORKFLOW" || fail 'detector must keep listening to PR CI Router completions'
# issue-582 TC-06: only Router PR completions reach repair, including both
# success and failure. Independent main publish/manual checks cannot wake it.
ruby -ryaml -e '
  workflow = YAML.load_file(ARGV.fetch(0))
  triggers = workflow.fetch("on") { workflow.fetch(true) }
  abort "Only Router completions may trigger CI feedback" unless triggers.fetch("workflow_run") == { "workflows" => ["PR CI Router"], "types" => ["completed"] }
  gate = workflow.dig("jobs", "repair", "if").gsub(/\s+/, " ").strip
  expected = "( github.event_name != \x27workflow_run\x27 || ( github.event.workflow_run.name == \x27PR CI Router\x27 && github.event.workflow_run.event == \x27pull_request\x27 && startsWith(github.event.workflow_run.head_branch, \x27codex/\x27) ) )"
  abort "Feedback must only accept Router PR runs of Codex branches, regardless of conclusion" unless gate.end_with?(" && #{expected}") && !gate.include?("workflow_run.conclusion")
  # Evaluate the three predicates as bound in the workflow against completed
  # run payloads; success and failure must both reach the existing detector.
  name, event = gate.scan(/github\.event\.workflow_run\.(?:name|event) == \x27([^\x27]+)\x27/).flatten
  prefix = gate.match(/startsWith\(github\.event\.workflow_run\.head_branch, \x27([^\x27]+)\x27\)/)[1]
  [
    ["PR CI Router", "pull_request", "codex/example", "success", true],
    ["PR CI Router", "pull_request", "codex/example", "failure", true],
    ["PR CI Router", "pull_request", "main", "failure", false],
    ["PR CI Router", "pull_request", "feature/example", "failure", false],
    ["PR CI Router", "workflow_dispatch", "codex/example", "failure", false],
    ["Container Flow", "push", "main", "failure", false],
    ["Container Flow", "workflow_dispatch", "codex/example", "failure", false],
    ["Backend CI", "workflow_dispatch", "main", "failure", false],
    ["Frontend CI", "workflow_dispatch", "main", "success", false],
    ["Docs Harness", "workflow_dispatch", "main", "failure", false]
  ].each do |workflow_name, source_event, branch, conclusion, accepted|
    selected = triggers.dig("workflow_run", "workflows").include?(workflow_name) &&
      workflow_name == name && source_event == event && branch.start_with?(prefix)
    abort "Unexpected feedback selection: #{workflow_name}/#{source_event}/#{branch}/#{conclusion}" unless selected == accepted
  end
' "$WORKFLOW"
grep -Fq -- 'if [ "$GITHUB_EVENT_NAME" != "workflow_run" ] || [ "$detector_code" = 20 ]; then' "$WORKFLOW" \
    || fail 'CI rejection must run only for completed CI runs and never after needs_human'
grep -Fq -- '.workflow_run.head_repository.full_name' "$WORKFLOW" \
    || fail 'CI rejection must read the run head repository'
grep -Fq -- 'if [ "$run_head_repo" != "$GITHUB_REPOSITORY" ]; then' "$WORKFLOW" \
    || fail 'fork CI runs must never file a rejection'
grep -Fq -- 'if [ "$detector_code" = 10 ] && [ "$event_type" = "ci_failed" ]; then' "$WORKFLOW" \
    || fail 'only ci_failed detector results file a CI rejection'
grep -Fq -- 'env -u GH_TOKEN -u GITHUB_TOKEN bash scripts/file-review-rejection.sh' "$WORKFLOW" \
    || fail 'CI rejection must use the runner gh login, like the review rejection'
grep -Fq -- '--ci-event "$ci_event_file" --run-head-sha "$run_head_sha"' "$WORKFLOW" \
    || fail 'CI rejection must pass the run head SHA for the current-head check'
grep -Fq -- '--run-head-repo "$run_head_repo" --run-pr-numbers "$run_pr_numbers"' "$WORKFLOW" \
    || fail 'CI rejection must pass the run repository and PR numbers'
grep -Fq -- '--ci-pass --pr' "$WORKFLOW" || fail 'a required CI pass must reset the CI rejection streak'
grep -Fq -- ".ci.required_passed // false" "$WORKFLOW" || fail 'reset must depend on the detector CI summary'
if grep -Eq -- 'issues: write' "$WORKFLOW"; then
    fail 'the detector token must stay read-only for issues; filing uses the runner login'
fi

# issue-508 T2 (TC-05, TC-06): transient-only failures of this repository's run
# are rerun once through the detector, and the latency from failure to the
# rejection record is written to the run summary with the run and issue links.
grep -Fq -- 'detector_args+=(--rerun-transient)' "$WORKFLOW" \
    || fail 'workflow_run events must let the detector rerun transient-only CI failures'
grep -Fq -- '= "$GITHUB_REPOSITORY" ]; then' "$WORKFLOW" \
    || fail 'transient rerun must be limited to runs of this repository'
grep -Fq -- 'bash scripts/pr-feedback-detector.sh "${detector_args[@]}"' "$WORKFLOW" \
    || fail 'detector must receive the rerun option through detector_args'
grep -Fq -- '  actions: read' "$WORKFLOW" || fail 'detector token must read Actions run attempts'
if grep -Eq -- 'actions: write' "$WORKFLOW"; then
    fail 'the detector token must not rerun workflows; the rerun uses the runner login'
fi
grep -Fq -- '--measure-latency --event "$ci_event_file" --issue "$ci_issue"' "$WORKFLOW" \
    || fail 'a filed CI rejection must record the failure-to-rejection latency'
grep -Fq -- '### CI rejection latency' "$WORKFLOW" || fail 'latency must be written to the run summary'
grep -Fq -- '.rerun.action // empty' "$WORKFLOW" || fail 'the rerun decision must be visible in the run summary'

printf 'PR feedback detector workflow contract passed\n'
