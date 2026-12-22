#!/usr/bin/env bash
set -euo pipefail

TITLE_CONTRACT="$(dirname -- "${BASH_SOURCE[0]}")/commit_title.py"
ARCHIVE_LINK_CONTRACT="$(dirname -- "${BASH_SOURCE[0]}")/spec_archive_links.py"

usage() {
  echo "Usage: $0 <PR_NUMBER>" >&2
  echo "       $0 --local --base <git ref> --title <title> --body-file <path>" >&2
}

if [ "${1:-}" = --local ]; then
  shift
  base="" pr_title="" body_file=""
  while [ "$#" -ge 2 ]; do
    case "$1" in
      --base) base="$2" ;;
      --title) pr_title="$2" ;;
      --body-file) body_file="$2" ;;
      *) usage; exit 2 ;;
    esac
    shift 2
  done
  [ "$#" -eq 0 ] && [ -n "$base" ] && [ -n "$body_file" ] || { usage; exit 2; }
  target="local HEAD"
else
  [ "$#" -eq 1 ] || { usage; exit 2; }
  PR_NUMBER="$1"
  if ! [[ "$PR_NUMBER" =~ ^[0-9]+$ ]]; then
    echo "ERROR: PR_NUMBER는 숫자여야 합니다: $PR_NUMBER" >&2
    exit 2
  fi
  command -v gh >/dev/null 2>&1 \
    || { echo "ERROR: GitHub CLI(gh)가 필요합니다." >&2; exit 1; }
  target="#$PR_NUMBER"
fi

gh_pr_view() {
  local label="$1"
  shift
  local output

  if ! output="$(gh pr view "$PR_NUMBER" "$@" 2>&1)"; then
    echo "ERROR: PR #$PR_NUMBER 메타데이터 조회 실패 ($label): $output" >&2
    exit 1
  fi

  printf '%s\n' "$output"
}

gh_api() {
  local label="$1"
  shift
  local output

  if ! output="$(gh api "$@" 2>&1)"; then
    echo "ERROR: PR #$PR_NUMBER API 조회 실패 ($label): $output" >&2
    exit 1
  fi

  printf '%s\n' "$output"
}

PYTHON_BIN=""
if command -v python3 >/dev/null 2>&1 && python3 -c 'import re' >/dev/null 2>&1; then
  PYTHON_BIN="python3"
elif command -v python >/dev/null 2>&1 && python -c 'import re' >/dev/null 2>&1; then
  PYTHON_BIN="python"
else
  echo "ERROR: PR 제목·커밋 summary의 언어 검증에는 실행 가능한 Python이 필요합니다." >&2
  exit 1
fi

if [ "$target" = "local HEAD" ]; then
  pr_body="$(cat -- "$body_file")"
  base_sha="$(git rev-parse --verify --end-of-options "$base^{commit}")"
  # GitHub shows the PR diff from the merge base and the new path of each rename.
  files="$(git diff -z --name-only --find-renames "$base_sha...HEAD" -- | tr '\0' '\n')"
  commits="$(git log -z --encoding=UTF-8 --reverse --no-merges --format=%B "$base_sha..HEAD" -- |
    while IFS= read -r -d '' message; do printf '%s\n' "${message%%$'\n'*}"; done)"
else
  pr_title="$(gh_pr_view "title" --json title --template '{{.title}}')"
  pr_body="$(gh_pr_view "body" --json body --template '{{.body}}')"
  files="$(gh_pr_view "files" --json files --jq '.files[].path')"
  commits="$(gh_api "commit metadata" "repos/{owner}/{repo}/pulls/$PR_NUMBER/commits" --paginate --jq '.[] | select((.parents | length) < 2) | .commit.message | split("\n")[0]')"
fi

errors=()
warnings=()

add_error() {
  errors+=("$1")
}

validate_conventional_title() {
  local error
  if ! error="$("$PYTHON_BIN" -X utf8 "$TITLE_CONTRACT" check -- "$1" "$2" 2>&1)"; then
    add_error "${error:-PR 제목 계약 검사에 실패했습니다.}"
  fi
}

validate_conventional_title "PR 제목" "$pr_title"

while IFS= read -r commit; do
  [ -z "$commit" ] && continue
  validate_conventional_title "커밋 제목" "$commit"
done <<< "$commits"

required_sections=(
  "## 배경 · 문제"
  "## 변경 요약"
  "## 구현한 기능"
  "## 수행한 테스트"
  "## 범위 판단"
  "## 보안 영향"
  "## 연결 문서"
  "## 검증"
  "## 영향 범위"
  "## 리뷰 포인트"
  "## 자체 리뷰 결과"
  "## 실패 시 Issue"
)

for section in "${required_sections[@]}"; do
  if ! grep -Fq -- "$section" <<< "$pr_body"; then
    add_error "PR 본문 필수 섹션이 없습니다: $section"
  fi
done

if grep -Eiq -- '^[[:space:]]*(TBD([[:space:][:punct:]]|$)|[-*][[:space:]]+TBD([[:space:][:punct:]]|$)|[-*][[:space:]]*[^:]+:[[:space:]]*TBD([[:space:][:punct:]]|$))' <<< "$pr_body"; then
  add_error "PR 본문에 미완성 placeholder 값(TBD)이 남아 있습니다."
fi

has_feature=0
has_operations=0
has_product_code=0
has_non_harness_operations=0
has_spec=0
has_spec_index=0
has_spec_queue=0
has_non_spec_feature=0
has_non_promotion_file=0
promotion_link_docs=()
has_backend=0
has_frontend=0
has_api_implementation=0
has_ui_implementation=0
has_api_contract_doc=0
has_ui_contract_doc=0
while IFS= read -r file; do
  case "$file" in
    backend/*)
      has_feature=1
      has_non_spec_feature=1
      has_backend=1
      ;;
    frontend/*)
      has_feature=1
      has_non_spec_feature=1
      has_frontend=1
      ;;
    .agent-os/specs/*)
      has_spec=1
      has_feature=1
      ;;
    docs/architecture/system-overview.md)
      # The system map also documents the automation in operations-only PRs.
      ;;
    docs/architecture/*)
      has_feature=1
      has_non_spec_feature=1
      ;;
    .github/*|.agent-os/operations/*|.agent-os/standards/*|.claude/*|.agents/*|scripts/*|.githooks/*|AGENTS.md|CLAUDE.md|backends.json|Dockerfile|docker-compose*.yml|docker-compose*.yaml|compose*.yml|compose*.yaml)
      has_operations=1
      case "$file" in
        scripts/docs-harness.sh|scripts/check-ai-readiness.py|scripts/*-test.sh|scripts/*-test.ps1|scripts/*_test.py) ;;
        *) has_non_harness_operations=1 ;;
      esac
      ;;
  esac

  case "$file" in
    frontend/src/test/*|frontend/src/*.test.*|frontend/src/*.spec.*) ;;
    backend/src/main/*|frontend/src/*) has_product_code=1 ;;
  esac

  case "$file" in
    .agent-os/standards/index.yml) has_spec_index=1 ;;
    .agent-os/product/spec-queue.json) has_spec_queue=1 ;;
    .agent-os/*.md|docs/*.md|'') ;;
    *.md) promotion_link_docs+=("$file") ;;
    *) has_non_promotion_file=1 ;;
  esac

  case "$file" in
    backend/*/controller/*|backend/*/api/*|backend/*Controller.java|backend/*Controller.kt|backend/*Controller.ts|backend/*Controller.js)
      has_api_implementation=1
      ;;
    frontend/src/components/*|frontend/src/hooks/*|frontend/src/pages/*|frontend/src/routes/*|frontend/src/services/*)
      has_ui_implementation=1
      ;;
    *api-spec.md)
      has_api_contract_doc=1
      ;;
    *ui-spec.md|*test-scenarios.md)
      has_ui_contract_doc=1
      ;;
  esac
done <<< "$files"

scope_exception=0
if grep -Eq -- '예외 적용 여부:[[:space:]]*있음' <<< "$pr_body" \
    && grep -Eq -- '같은 PR에 포함한 이유:[[:space:]]*[^[:space:]]' <<< "$pr_body"; then
  scope_exception=1
fi

if [ "$has_feature" -eq 1 ] && [ "$has_operations" -eq 1 ]; then
  promotion_branch=""
  if [ "$scope_exception" -eq 1 ] && [ "$has_spec" -eq 1 ] && [ "$has_spec_index" -eq 1 ] \
      && [ "$has_spec_queue" -eq 1 ] && [ "$has_non_promotion_file" -eq 0 ]; then
    if [ "$target" = "local HEAD" ]; then
      promotion_branch="$(git branch --show-current)"
    else
      promotion_branch="$(gh_pr_view "head branch" --json headRefName --template '{{.headRefName}}')"
    fi
  fi
  if [[ "$promotion_branch" == automation/spec-* ]]; then
    if [ "${#promotion_link_docs[@]}" -gt 0 ]; then
      if [ "$target" = "local HEAD" ]; then
        "$PYTHON_BIN" -X utf8 "$ARCHIVE_LINK_CONTRACT" local "$base_sha" "$files" "${promotion_link_docs[@]}" \
          || add_error "승격 범위 밖의 Markdown 변경은 보관 링크 경로 갱신만 허용합니다."
      elif ! gh api "repos/{owner}/{repo}/pulls/$PR_NUMBER/files" --paginate --slurp \
          | "$PYTHON_BIN" -X utf8 "$ARCHIVE_LINK_CONTRACT" remote "${promotion_link_docs[@]}"; then
        add_error "승격 범위 밖의 Markdown 변경은 보관 링크 경로 갱신만 허용합니다."
      fi
    fi
    warnings+=("자동 Spec 승격에 필요한 문서·활성 인덱스·큐 변경이 함께 있습니다.")
  elif [ "$has_spec" -eq 1 ] && [ "$has_non_spec_feature" -eq 0 ] \
      && [ "$has_spec_index" -eq 0 ] && [ "$has_spec_queue" -eq 0 ]; then
    # 자동화 기능 Spec의 티켓은 구현(scripts 등)과 같은 PR에서 활성 Spec 문서(plan.md 상태 등)를 갱신한다.
    warnings+=("자동화 Spec 티켓의 구현과 활성 Spec 문서 갱신이 함께 있습니다.")
  elif [ "$scope_exception" -eq 1 ] && [ "$has_product_code" -eq 1 ] && [ "$has_non_harness_operations" -eq 0 ]; then
    warnings+=("기능 코드와 테스트·문서 하네스 변경이 함께 있습니다. PR 본문의 실패 근거와 최소 수정 범위를 확인하세요.")
  else
    add_error "기능 코드와 CI/운영/자동화 변경은 별도 PR로 분리해야 합니다. 예외는 제품 코드 변경으로 실패한 테스트·문서 하네스의 최소 수정에만 적용합니다."
  fi
fi

if [ "$has_backend" -eq 1 ] && [ "$has_frontend" -eq 1 ]; then
  if [ "$scope_exception" -eq 1 ]; then
    warnings+=("backend/** 와 frontend/** 변경이 함께 있지만 PR 본문에 명시된 같은 기능의 예외 사유가 있습니다.")
  else
    add_error "backend/** 와 frontend/** 변경은 기본적으로 별도 PR로 분리해야 합니다. PR 본문에 허용된 예외 사유도 없습니다."
  fi
fi

if [ "$has_api_implementation" -eq 1 ] && [ "$has_api_contract_doc" -eq 0 ]; then
  add_error "API 구현 계약 변경에는 api-spec.md 갱신이 필요합니다."
fi

if [ "$has_ui_implementation" -eq 1 ] && [ "$has_ui_contract_doc" -eq 0 ]; then
  add_error "UI 구현 계약 변경에는 ui-spec.md 또는 test-scenarios.md 갱신이 필요합니다."
fi

echo "PR contract: $target"
echo "- title: $pr_title"
echo "- feature scope: $has_feature"
echo "- operations scope: $has_operations"
echo "- backend scope: $has_backend"
echo "- frontend scope: $has_frontend"
echo "- API contract doc: $has_api_contract_doc"
echo "- UI contract doc: $has_ui_contract_doc"

if [ "${#warnings[@]}" -gt 0 ]; then
  printf '%s\n' "${warnings[@]}" | sed 's/^/- WARNING: /'
fi

if [ "${#errors[@]}" -gt 0 ]; then
  printf '%s\n' "${errors[@]}" | sed 's/^/- ERROR: /' >&2
  exit 1
fi

echo "PR contract passed"
