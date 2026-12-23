#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTRACT_SCRIPT="$ROOT_DIR/scripts/pr-contract-test.sh"

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

gh() {
  if [ "${GH_FIXTURE_MODE:-}" = "metadata_error" ]; then
    echo "fake metadata failure" >&2
    return 1
  fi

  case "$*" in
    *"--json title --template"*)
      printf '%s\n' "$GH_FIXTURE_TITLE"
      ;;
    *"--json body --template"*)
      printf '%s\n' "$GH_FIXTURE_BODY"
      ;;
    *"--json files --jq"*)
      printf '%s\n' "$GH_FIXTURE_FILES"
      ;;
    *"--json headRefName --template"*)
      printf '%s\n' "$GH_FIXTURE_BRANCH"
      ;;
    *"repos/{owner}/{repo}/pulls/999/files --paginate --slurp")
      printf '%s\n' "$GH_FIXTURE_FILE_DETAILS"
      ;;
    *"repos/{owner}/{repo}/pulls/"*"/commits --paginate --jq"*)
      case "$*" in
        *"select((.parents | length) < 2)"*)
          printf '%s\n' "$GH_FIXTURE_API_COMMITS"
          ;;
        *)
          echo "PR commit query must exclude Git-generated merge commits: $*" >&2
          return 2
          ;;
      esac
      ;;
    *)
      echo "unexpected fake gh call: $*" >&2
      return 2
      ;;
  esac
}

export -f gh

set_common_fixture() {
  GH_FIXTURE_MODE=""
  GH_FIXTURE_TITLE="feat(harness): 계약 검사 실행 테스트"
  GH_FIXTURE_COMMITS="feat(harness): 계약 검사 실행 테스트"
  GH_FIXTURE_API_COMMITS="$GH_FIXTURE_COMMITS"
  GH_FIXTURE_FILES="docs/harness.md"
  GH_FIXTURE_BRANCH="codex/harness"
  GH_FIXTURE_BODY="$(cat <<'BODY'
## 배경 · 문제

계약 게이트의 동작을 실행 기반으로 검증합니다.

## 변경 요약

제목·본문·범위 검사를 수행합니다.

## 구현한 기능

계약 검사 실행 기능을 추가합니다.

## 수행한 테스트

정상·실패·경계 테스트를 실행합니다.

## 범위 판단

하네스 테스트 범위입니다.

## 보안 영향

민감정보를 다루지 않습니다.

## 연결 문서

관련 운영 문서입니다.

## 검증

실행 기반 테스트입니다.

## 리뷰 포인트

오탐과 누락을 확인합니다.

## 영향 범위

PR 계약 검사 스크립트입니다.

## 자체 리뷰 결과

계약 테스트로 검증합니다.

## 실패 시 Issue

없음.
BODY
)"
}

declare_scope_exception() {
  local scope=$'## 범위 판단\n\n- 예외 적용 여부: 있음\n- 같은 PR에 포함한 이유: '
  scope+="$1"
  GH_FIXTURE_BODY="${GH_FIXTURE_BODY/"## 범위 판단"/$scope}"
}

run_case() {
  local name="$1"
  local expected_status="$2"
  local expected_text="$3"
  local output
  local actual_status

  set_common_fixture
  case "$name" in
    valid)
      ;;
    merge_commit)
      GH_FIXTURE_COMMITS=$'feat(harness): 계약 검사 실행 테스트\nMerge remote-tracking branch origin/main into codex/harness'
      GH_FIXTURE_API_COMMITS="feat(harness): 계약 검사 실행 테스트"
      ;;
    prose_tbd)
      GH_FIXTURE_BODY="$GH_FIXTURE_BODY

- 설명: TBD라는 용어를 설명합니다."
      ;;
    placeholder_tbd)
      GH_FIXTURE_BODY="$GH_FIXTURE_BODY

- 검증 결과: TBD (추가 예정)"
      ;;
    placeholder_bullet)
      GH_FIXTURE_BODY="$GH_FIXTURE_BODY

  - TBD"
      ;;
    technical_summary)
      GH_FIXTURE_TITLE="fix(api): HTTP 500"
      GH_FIXTURE_COMMITS="fix(api): HTTP 500"
      ;;
    english_summary)
      GH_FIXTURE_TITLE="fix(ci): recover Windows automation runtime"
      GH_FIXTURE_COMMITS="fix(ci): recover Windows automation runtime"
      ;;
    missing_scope)
      GH_FIXTURE_TITLE="fix: 범위 없는 커밋 제목"
      GH_FIXTURE_COMMITS="fix: 범위 없는 커밋 제목"
      ;;
    mixed_operations)
      GH_FIXTURE_FILES=$'backend/src/main/java/example/ExampleController.java\n.github/workflows/example.yml'
      ;;
    mixed_compose_operations)
      GH_FIXTURE_FILES=$'backend/src/main/java/example/ExampleController.java\ncompose.prod.yaml'
      declare_scope_exception '같은 PR에 배포 설정도 적용합니다.'
      ;;
    mixed_harness)
      GH_FIXTURE_FILES=$'backend/src/main/java/example/ExampleService.java\n.agent-os/specs/example/traceability.md\nscripts/docs-harness.sh\nscripts/example-test.sh'
      declare_scope_exception '서비스의 변경된 결과를 참조하는 문서 하네스 검사가 실패해 기존 검사에 새 결과를 추가했습니다.'
      ;;
    test_only_mixed_harness)
      GH_FIXTURE_FILES=$'frontend/src/App.test.tsx\n.agent-os/specs/example/traceability.md\nscripts/docs-harness.sh'
      declare_scope_exception '테스트와 하네스를 함께 갱신합니다.'
      ;;
    mixed_harness_and_workflow)
      GH_FIXTURE_FILES=$'backend/src/main/java/example/ExampleService.java\nscripts/docs-harness.sh\n.github/workflows/example.yml'
      declare_scope_exception '문서 하네스 수정과 CI 설정을 함께 반영합니다.'
      ;;
    automation_spec_ticket)
      GH_FIXTURE_FILES=$'scripts/loop-worker.sh\nscripts/loop-worker-test.sh\n.agent-os/specs/example/plan.md\n.agent-os/specs/example/traceability.md\n.agent-os/operations/loop-worker.md'
      ;;
    automation_spec_ticket_with_backend)
      GH_FIXTURE_FILES=$'scripts/loop-worker.sh\n.agent-os/specs/example/plan.md\nbackend/src/main/java/example/ExampleService.java'
      ;;
    operations_system_map)
      GH_FIXTURE_FILES=$'scripts/loop-worker.sh\n.agent-os/operations/loop-worker.md\ndocs/architecture/system-overview.md'
      ;;
    promotion|promotion_with_script|manual_spec_and_index)
      GH_FIXTURE_FILES=$'.agent-os/specs/example/requirements.md\n.agent-os/standards/index.yml\n.agent-os/product/spec-queue.json'
      declare_scope_exception '활성 문서와 인덱스 및 실행 큐를 함께 등록합니다.'
      if [ "$name" != manual_spec_and_index ]; then
        GH_FIXTURE_BRANCH="automation/spec-example-20261216120000"
      fi
      if [ "$name" = promotion_with_script ]; then
        GH_FIXTURE_FILES+=$'\nscripts/docs-harness.sh'
      fi
      ;;
    mixed_backend_frontend)
      GH_FIXTURE_FILES=$'backend/src/main/java/example/ExampleController.java\nfrontend/src/components/Example.tsx\nspecs/api-spec.md\nspecs/ui-spec.md'
      ;;
    api_contract_missing)
      GH_FIXTURE_FILES="backend/src/main/java/example/ExampleController.java"
      ;;
    ui_contract_missing)
      GH_FIXTURE_FILES="frontend/src/components/Example.tsx"
      ;;
    contracts_with_exception)
      GH_FIXTURE_FILES=$'backend/src/main/java/example/ExampleController.java\nfrontend/src/components/Example.tsx\nspecs/api-spec.md\nspecs/ui-spec.md'
      GH_FIXTURE_BODY="$GH_FIXTURE_BODY

- 예외 적용 여부: 있음
- 같은 PR에 포함한 이유: 같은 기능의 API와 UI 계약을 함께 검증합니다."
      ;;
    ui_test_scenario_contract)
      GH_FIXTURE_FILES=$'frontend/src/components/Example.tsx\nspecs/test-scenarios.md'
      ;;
    missing_required_section)
      if [ -z "${GH_FIXTURE_MISSING_SECTION:-}" ]; then
        fail "누락할 필수 PR 섹션이 지정되지 않았습니다."
      fi
      GH_FIXTURE_BODY="${GH_FIXTURE_BODY//$GH_FIXTURE_MISSING_SECTION/}"
      ;;
    metadata_error)
      GH_FIXTURE_MODE="metadata_error"
      ;;
    *)
      fail "알 수 없는 fixture: $name"
      ;;
  esac

  if [ "$name" != "merge_commit" ]; then
    GH_FIXTURE_API_COMMITS="$GH_FIXTURE_COMMITS"
  fi

  export GH_FIXTURE_MODE GH_FIXTURE_TITLE GH_FIXTURE_COMMITS GH_FIXTURE_API_COMMITS GH_FIXTURE_FILES GH_FIXTURE_BODY GH_FIXTURE_BRANCH
  set +e
  output="$(bash "$CONTRACT_SCRIPT" 999 2>&1)"
  actual_status=$?
  set -e

  if [ "$actual_status" -ne "$expected_status" ]; then
    printf '%s\n' "$output" >&2
    fail "$name 종료 코드가 다릅니다: expected=$expected_status actual=$actual_status"
  fi

  if ! grep -Fq -- "$expected_text" <<< "$output"; then
    printf '%s\n' "$output" >&2
    fail "$name 출력에 기대한 문구가 없습니다: $expected_text"
  fi
}

run_case valid 0 "PR contract passed"
run_case merge_commit 0 "PR contract passed"
run_case prose_tbd 0 "PR contract passed"
run_case placeholder_tbd 1 "미완성 placeholder 값"
run_case placeholder_bullet 1 "미완성 placeholder 값"
run_case technical_summary 0 "PR contract passed"
run_case english_summary 1 "한국어 문장 또는 고정된 기술 식별자"
run_case missing_scope 1 "Conventional Commits 형식"
run_case mixed_operations 1 "기능 코드와 CI/운영/자동화 변경은 별도 PR"
run_case mixed_compose_operations 1 "기능 코드와 CI/운영/자동화 변경은 별도 PR"
run_case mixed_harness 0 "PR contract passed"
run_case test_only_mixed_harness 1 "기능 코드와 CI/운영/자동화 변경은 별도 PR"
run_case mixed_harness_and_workflow 1 "기능 코드와 CI/운영/자동화 변경은 별도 PR"
run_case operations_system_map 0 "PR contract passed"
run_case automation_spec_ticket 0 "자동화 Spec 티켓의 구현과 활성 Spec 문서 갱신"
run_case automation_spec_ticket_with_backend 1 "기능 코드와 CI/운영/자동화 변경은 별도 PR"
run_case promotion 0 "PR contract passed"
run_case promotion_with_script 1 "기능 코드와 CI/운영/자동화 변경은 별도 PR"
run_case manual_spec_and_index 1 "기능 코드와 CI/운영/자동화 변경은 별도 PR"
run_case mixed_backend_frontend 1 "backend/** 와 frontend/** 변경은 기본적으로 별도 PR"
run_case api_contract_missing 1 "API 구현 계약 변경에는 api-spec.md"
run_case ui_contract_missing 1 "UI 구현 계약 변경에는 ui-spec.md 또는 test-scenarios.md"
run_case contracts_with_exception 0 "PR contract passed"
run_case ui_test_scenario_contract 0 "PR contract passed"

for required_section in \
  "## 배경 · 문제" \
  "## 변경 요약" \
  "## 구현한 기능" \
  "## 수행한 테스트" \
  "## 범위 판단" \
  "## 보안 영향" \
  "## 연결 문서" \
  "## 검증" \
  "## 영향 범위" \
  "## 리뷰 포인트" \
  "## 자체 리뷰 결과" \
  "## 실패 시 Issue"; do
  GH_FIXTURE_MISSING_SECTION="$required_section"
  export GH_FIXTURE_MISSING_SECTION
  run_case missing_required_section 1 "PR 본문 필수 섹션이 없습니다: $required_section"
done

unset GH_FIXTURE_MISSING_SECTION
run_case metadata_error 1 "PR #999 메타데이터 조회 실패"

repo="$(mktemp -d)"
trap 'rm -rf "$repo"' EXIT
git -C "$repo" init -q -b main
git -C "$repo" -c user.name=test -c user.email=test@example.com commit -qm 'fixture base' --allow-empty
git -C "$repo" switch -qc ticket
mkdir -p "$repo/.agent-os/specs/issue-470" "$repo/.agent-os/standards" "$repo/scripts"
touch "$repo/.agent-os/specs/issue-470/traceability.md" "$repo/.agent-os/standards/index.yml" "$repo/scripts/loop-worker.sh"
git -C "$repo" add -A
set_common_fixture
# 활성 인덱스까지 바꾸면 자동화 Spec 티켓 허용 범위를 벗어나 두 모드 모두 거부해야 한다.
GH_FIXTURE_FILES=$'.agent-os/specs/issue-470/traceability.md\n.agent-os/standards/index.yml\nscripts/loop-worker.sh'
git -C "$repo" -c user.name=test -c user.email=test@example.com commit -qm "$GH_FIXTURE_COMMITS"
git -C "$repo" switch -q main
git -C "$repo" -c user.name=test -c user.email=test@example.com commit -qm 'main advanced' --allow-empty
git -C "$repo" switch -q ticket
git -C "$repo" -c user.name=test -c user.email=test@example.com merge -q --no-ff main -m 'Generated merge title'
export GH_FIXTURE_MODE GH_FIXTURE_TITLE GH_FIXTURE_API_COMMITS GH_FIXTURE_FILES GH_FIXTURE_BODY

local_contract() {
  (cd "$repo" && bash "$CONTRACT_SCRIPT" --local --base main --title "$GH_FIXTURE_TITLE" --body-file body.md)
}

printf '%s\n' "$GH_FIXTURE_BODY" > "$repo/body.md"
assert_mixed_spec_rejected() {
  local local_output ci_output local_code=0 ci_code=0
  local_output="$(local_contract 2>&1)" || local_code=$?
  ci_output="$(bash "$CONTRACT_SCRIPT" 999 2>&1)" || ci_code=$?
  [ "$local_code" -eq 1 ] && [ "$ci_code" -eq 1 ] || fail 'mixed Spec and scripts must fail in both modes'
  grep -Fxq -- '- ERROR: 기능 코드와 CI/운영/자동화 변경은 별도 PR로 분리해야 합니다. 예외는 제품 코드 변경으로 실패한 테스트·문서 하네스의 최소 수정에만 적용합니다.' <<< "$local_output" || fail "$local_output"
  diff -u <(grep '^- ERROR:' <<< "$ci_output") <(grep '^- ERROR:' <<< "$local_output")
}
assert_mixed_spec_rejected
declare_scope_exception '운영 기능과 Spec의 검증 기준을 함께 갱신합니다.'
printf '%s\n' "$GH_FIXTURE_BODY" > "$repo/body.md"
assert_mixed_spec_rejected

# Keep the Spec change with a product implementation and its minimal harness fix.
git -C "$repo" rm -q scripts/loop-worker.sh .agent-os/standards/index.yml
mkdir -p "$repo/backend/src/main/java/example" "$repo/scripts"
touch "$repo/backend/src/main/java/example/ExampleService.java" "$repo/scripts/docs-harness.sh"
git -C "$repo" add backend scripts
harness_title='fix(harness): 제품 코드 변경에 맞춰 문서 검사 수정'
git -C "$repo" -c user.name=test -c user.email=test@example.com commit -qm "$harness_title"
GH_FIXTURE_API_COMMITS+=$'\n'"$harness_title"
GH_FIXTURE_FILES=$'.agent-os/specs/issue-470/traceability.md\nbackend/src/main/java/example/ExampleService.java\nscripts/docs-harness.sh'
GH_FIXTURE_BODY="${GH_FIXTURE_BODY/운영 기능과 Spec의 검증 기준을 함께 갱신합니다./서비스 변경으로 실패한 문서 하네스의 결과 검사를 맞춥니다.}"
printf '%s\n' "$GH_FIXTURE_BODY" > "$repo/body.md"
bash "$CONTRACT_SCRIPT" 999 | grep -Fx 'PR contract passed'
# Local mode must not try to read GitHub metadata.
GH_FIXTURE_MODE=metadata_error local_contract | grep -Fx 'PR contract passed'

git -C "$repo" -c user.name=test -c user.email=test@example.com commit -qm 'bad fixture title' --allow-empty
if local_output="$(local_contract 2>&1)"; then fail 'invalid local commit title passed'; fi
grep -Fq '커밋 제목이 Conventional Commits 형식이 아닙니다: bad fixture title' <<< "$local_output" || fail "$local_output"

# Use a real archive move and a divergent main so the local check must read the merge-base blob.
set_common_fixture
declare_scope_exception 'Spec 승격과 보관 링크 갱신을 함께 검증합니다.'
promotion_branch='automation/spec-next-20261216120000'
source_plan='.agent-os/specs/completed/plan.md'
archived_plan='.agent-os/archive/specs/completed/plan.md'
old_link="[완료한 Spec]($source_plan)"
new_link="[완료한 Spec]($archived_plan)"
git -C "$repo" switch -q main
mkdir -p "$repo/$(dirname "$source_plan")" "$repo/.agent-os/standards" "$repo/.agent-os/product"
printf '# 완료한 Spec\n' > "$repo/$source_plan"
printf '%s\n' "$old_link" > "$repo/README.md"
git -C "$repo" add -- "$source_plan" README.md
git -C "$repo" -c user.name=test -c user.email=test@example.com commit -qm 'fixture before archive'
git -C "$repo" switch -qc "$promotion_branch"
mkdir -p "$repo/$(dirname "$archived_plan")" "$repo/.agent-os/specs/next"
git -C "$repo" mv -- "$source_plan" "$archived_plan"
touch "$repo/.agent-os/specs/next/plan.md" "$repo/.agent-os/standards/index.yml" "$repo/.agent-os/product/spec-queue.json"
printf '%s\n' "$new_link" > "$repo/README.md"
git -C "$repo" add -- .agent-os README.md
git -C "$repo" -c user.name=test -c user.email=test@example.com commit -qm "$GH_FIXTURE_COMMITS"
git -C "$repo" switch -q main
printf '\nmain에서만 바꾼 설명입니다.\n' >> "$repo/README.md"
git -C "$repo" -c user.name=test -c user.email=test@example.com commit -qam 'fixture main advanced'
git -C "$repo" switch -q "$promotion_branch"
printf '%s\n' "$GH_FIXTURE_BODY" > "$repo/body.md"
GH_FIXTURE_MODE=metadata_error local_contract | grep -Fx 'PR contract passed'

printf '\n링크와 무관한 본문 변경입니다.\n' >> "$repo/README.md"
git -C "$repo" -c user.name=test -c user.email=test@example.com commit -qam 'test(harness): 보관 링크 외 본문 변경'
local_code=0
local_output="$(GH_FIXTURE_MODE=metadata_error local_contract 2>&1)" || local_code=$?
archive_error='승격 범위 밖의 Markdown 변경은 보관 링크 경로 갱신만 허용합니다.'
[ "$local_code" -eq 1 ] && grep -Fq -- "$archive_error" <<< "$local_output" || fail "$local_output"

# GitHub can report an archive move as two separate file records.
export GH_FIXTURE_BRANCH="$promotion_branch"
export GH_FIXTURE_FILES="$source_plan"$'\n'"$archived_plan"$'\n.agent-os/specs/next/plan.md\n.agent-os/standards/index.yml\n.agent-os/product/spec-queue.json\nREADME.md'
GH_FIXTURE_FILE_DETAILS="$(cat <<JSON
[[
  {"filename":"$source_plan","status":"removed"},
  {"filename":"$archived_plan","status":"added"},
  {"filename":"README.md","status":"modified","additions":1,"deletions":1,
   "patch":"@@ -1 +1 @@\n-$old_link\n+$new_link"}
]]
JSON
)"
export GH_FIXTURE_FILE_DETAILS
bash "$CONTRACT_SCRIPT" 999 | grep -Fx 'PR contract passed'

GH_FIXTURE_FILE_DETAILS="${GH_FIXTURE_FILE_DETAILS/\"removed\"/\"modified\"}"
remote_code=0
remote_output="$(bash "$CONTRACT_SCRIPT" 999 2>&1)" || remote_code=$?
[ "$remote_code" -eq 1 ] && grep -Fq -- "$archive_error" <<< "$remote_output" || fail "$remote_output"

echo "PR contract execution tests passed"
