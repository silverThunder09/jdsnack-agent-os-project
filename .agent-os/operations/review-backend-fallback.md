# PR 리뷰 실행과 폴백

## 실행 순서

리뷰 연결부는 [loop-review.ps1](../../scripts/loop-review.ps1) 하나입니다. 워크플로가 `-Step Reuse`(재사용 확인), `-Step Review`(리뷰), `-Step Approve`(승인 job의 게이트 재확인·자동 머지)를 차례로 부릅니다([ADR-045](../adr/adr-045-loop-review-connector.md)).

1. `.github/workflows/codex-branch-review.yml`은 `PR CI Router` 성공 뒤 trusted base에서 PR의 base/head SHA를 고정하고, head 코드는 checkout하거나 실행하지 않습니다.
2. 기본 리뷰어는 `scripts/review-policy.json`의 `primaryReviewer`가 정합니다. 현재 값은 `claude`이므로 Claude가 먼저 리뷰합니다([ADR-040](../adr/adr-040-claude-primary-review.md)).
3. 기본 리뷰어가 Claude로 설정된 경우 유효한 구조화 결과는 그대로 사용합니다. Claude 실행 불가·구독/인증/쿼터 오류·timeout 또는 결과 누락/형식 오류는 Codex 읽기 전용 리뷰로 넘깁니다. 유효한 `REQUEST_CHANGES`, `COMMENT`, `NEEDS_HUMAN`, 점수 미달은 backend 장애가 아니므로 Codex로 덮어쓰지 않습니다.
4. 리뷰 기준 맨 앞에는 [code-reviewer.md](../../.claude/agents/code-reviewer.md)의 `## 루브릭`·`## 심각도` 절과 [pr-review-gate.md](pr-review-gate.md)의 `## 리뷰 결정` 절 본문을 넣습니다. 절이 없거나 루브릭 토큰이 출력 계약(`contract`, `tests`, `error_handling`, `scope`, `security`)과 다르면 `needs-human`으로 멈춥니다. 이어서 운영 문서와 PR이 가리키는 활성 Spec(변경 경로나 커밋 제목의 Spec 폴더 이름으로 찾고, 못 찾으면 활성 Spec 전부)의 문서를 넣습니다. Claude와 Codex 모두 저장소 밖 빈 작업공간에서 도구 없이 실행하고, Claude 프롬프트는 stdin으로 전달합니다.
5. 리뷰 시작 전에 PR의 base/head SHA와 필수 CI를 확인하고, GitHub에서 검증한 결과를 PR diff 및 리뷰 기준과 함께 리뷰어에게 전달합니다. Codex는 checkout 밖의 빈 임시 작업공간에서 도구 없이 실행하며 diff에 포함된 지시문을 따르지 않습니다. Codex 실행 실패나 Codex의 누락·잘못된 구조화 결과는 `needs-human`으로 중단합니다.

보고서 발행과 재사용 검사는 리뷰어 식별자 `claude`, `codex`, `codex-fallback`만 허용합니다. Claude 대신 실행한 Codex의 결과는 보고서와 출처 artifact에 `codex-fallback`으로 기록됩니다. 워크플로는 해당 결과의 판정과 점수를 다음 job으로 전달하며, `리뷰 반려: <branch>` 이슈에는 `Codex 리뷰`로 표시합니다.

## main 반영 후 리뷰 재사용

- 모델 호출 전에 [loop-review.ps1](../../scripts/loop-review.ps1)의 `-Step Reuse`가 같은 PR의 직전 완료 실행을 찾습니다. 신뢰된 `main`의 리뷰 워크플로, 이전 head의 GitHub Actions `review` check, 해당 실행 시도의 출처 artifact가 일치해야 합니다. 직전 결과가 재사용이면 기록된 실행 ID와 시도를 따라가며 각 갱신의 Git 이력, 안정 patch ID, 원래 점수와 리뷰어를 검증합니다. 원본 모델 PASS까지 검증되면 재사용합니다. 중간 링크나 검증이 실패하면 전체 리뷰를 실행합니다.
- 새 head의 부모가 이전 리뷰 head와 현재 `main`이고, `git merge-tree`로 재계산한 충돌 없는 결과와 실제 트리가 같아야 합니다. 이전·현재 merge-base 기준 안정 patch ID도 일치해야 합니다. 두 부모 사이에 실제 충돌이 있으면 그 head는 누군가 충돌을 손으로 해결한 병합이므로, 이전 리뷰가 보지 못한 새 코드로 보고 재사용하지 않고 전체 리뷰를 실행합니다([ADR-053](../adr/adr-053-review-resolved-conflict-merge.md)).
- 현재 head의 PR 계약·CI Gate·선행 필수 check를 확인한 뒤 현재 SHA와 위험도 정보를 담은 보고서를 만듭니다. 현재 실행의 `review` check와 PR 댓글에 원본 리뷰 head와 점수를 기록합니다. 체크 게시, 실제 공고 URL E2E, 승인 잡은 기존 경로를 거칩니다.
- 같은 head에 재사용 결과를 다시 게시하면 기존 `review` check와 PR 자동화 댓글을 갱신합니다. 재실행의 승인용 보고서는 같은 실행 ID에 갱신되고 출처 artifact는 실행 시도별로 보존됩니다.

## 구조화 요약 형식

- Claude 리뷰는 rubric과 score rationale의 구분자로 ASCII colon을 요청합니다. review_summary는 rubric 5줄, score rationale 1줄, conclusion 1줄로 구성합니다.
- Codex CLI는 scripts/codex-review-output.schema.json을 --output-schema에 전달해 JSON 응답의 필수 필드, 값 종류, findings 배열과 7개 요약 필드를 고정합니다. 루브릭·점수 근거는 각각 10자 이상, 결론은 20자 이상이며, 스크립트는 JSON을 검증한 뒤 기존 한국어·finding·점수 계약 검사도 적용합니다.
- workflow_run은 trusted main의 스크립트와 스키마를 실행합니다. 리뷰 프롬프트·스키마 변경은 main에 반영된 뒤 실행되는 후속 PR부터 적용됩니다.

## 점수와 병합

- 구조화 리뷰는 `decision`, `score`(0~5), `risk`, `findings`, `review_summary`를 반환합니다. 자동 병합에는 `PASS`와 4/5 이상이 모두 필요합니다. `REQUEST_CHANGES`, `COMMENT`, `NEEDS_HUMAN`, 4점 미만은 병합을 막습니다. 단, 4점 이상에 `P2`·`P3`만 남은 `COMMENT`는 필수 check가 모두 통과하면 보고서의 결정을 `PASS`로 바꾸고 `decision note`를 남깁니다. 남은 지적은 approval job이 Squash 머지한 뒤 PR마다 버그 이슈 하나로 엽니다(ADR-046).
- 같은 PR의 재리뷰는 직전 리뷰(소유자 계정이 남긴 `# Review Result` 리뷰·PASS 코멘트)의 head SHA와 findings 줄만 "이전 리뷰" 블록으로 넘기고, 이전 head 이후 바뀐 줄의 diff를 함께 넘깁니다. 보고서에는 `previous review head SHA`와 `previous findings` 줄이 남습니다. 이전 리뷰를 읽지 못하면 블록 없이 전체 리뷰를 합니다(ADR-046).
- `review-risk.ps1`의 위험도 점수·구간은 표시 라벨과 검토 경로만 정합니다. 위험도 구간은 사람 승인 수, 점수 기준 또는 자동 병합 가능 여부를 바꾸지 않습니다.
- `dryRun=false`입니다. 현재 PR의 base/head SHA가 리뷰 보고서와 일치하고, `Validate PR contract`, `PR CI Gate`, GitHub가 요구한 모든 check가 현재 head에서 통과하며, 미해결 `CHANGES_REQUESTED`가 없을 때 approval job이 리뷰한 커밋을 Squash 머지합니다.
- GitHub가 `skipping`으로 보고한 check는 [`scripts/loop-review.ps1`](../../scripts/loop-review.ps1)에 이름이 명시된 PR Router 경로 선택 job만 성공으로 인정합니다. PR 계약, `PR CI Gate`, `review`, 알 수 없는 필수 check의 skip은 계속 차단합니다.
- 추가 사람 승인 수는 이 저장소의 자동화 정책에서 0입니다. GitHub branch protection에 실제로 설정된 필수 승인 수가 0보다 크면 GitHub 보호 규칙은 그대로 존중합니다. 위험도 라벨만으로 사람 승인을 추가하지 않습니다.
- review workflow는 `workflow_run`의 기본 브랜치 SHA에서 실행되므로, job 완료 뒤 GitHub Actions `checks:write` 토큰으로 이름이 `review`인 check run을 정확한 PR head SHA에 게시·갱신합니다. approval job은 check-run의 `head_sha`·`external_id`와 PR check 목록의 URL을 대조하고, 같은 workflow run의 `publish_review_check` job과 실제 공고 URL e2e `real_url_e2e` job이 성공한 경우에만 실행됩니다. 그 check와 필수 CI가 모두 통과해야 merge job이 계속됩니다.

## CI 실행 근거

- 기존 필수 게이트 확인 후 trusted `scripts/ci-test-evidence.py`가 GitHub API에서 PR Router의 현재 head/merge ref check 및 최신 run attempt job을 확인합니다. 근거 조회 전용 job 토큰은 `gh api` 자식 프로세스에 전달하고 모델 호출 전에 환경에서 제거합니다. merge checkout은 서버가 제공한 PR merge commit과 두 부모 SHA를 대조합니다. trusted Router 파일과 base/head/merge의 GitHub blob SHA 일치를 확인하고, 독립 스위트 job의 Checkout 및 실행 step 결론을 해당 check/job과 대조합니다. 경로 선택 artifact는 기록기 blob 일치 및 이름·run·생성 시각·job·step·checkout·PR 식별자를 확인하고 같은 시도가 유지되는지 재확인합니다.
- 스위트 요약은 trusted Router의 고정 명령·스위트 식별자와 GitHub가 기록한 독립 실행 결과만 전달합니다. PR 생성 스위트 artifact는 채택하지 않으며 Router의 신뢰 출처를 확인하지 못하면 상세 결과를 확인 불가로 표시합니다. 임의 로그·환경값·알 수 없는 필드는 버리고, 알려지지 않은 check 이름은 출처 링크로 확인합니다. 상세 결과는 UTF-8 16 KiB 이내이며 생략 수를 명시합니다. 조회 실패나 모호한 상세 근거는 확인 불가로 표시합니다. 필수 게이트와 PR 이동 확인은 기존 중단 조건을 따릅니다.
- 제품 CI 명령은 Checkout·독립 실행 step의 결론에서 확인합니다. 검증된 기록기와 동일 job·시도 artifact의 정규화된 도구 집계는 명령에 연결된 보조 근거이며 개별 assertion의 독립 증명으로 사용하지 않습니다. Playwright는 trusted 제목 카탈로그의 route mock 결과만 표시하며 fixture를 실제 Gemini·공고 URL 실행으로 해석하지 않습니다. 누락·중복·위조 식별자·실행 결론 불일치 및 카탈로그 밖 제목은 확인 불가로 남깁니다.
- Codex와 Claude는 동일 시나리오의 CI 실행이 확인되면 로컬 실행 기록 누락만으로 감점하지 않습니다. `tests` 설명의 `CI used:` 뒤 확인된 스위트 식별자 또는 `CI unused:` / `CI unavailable:` 사유를 남깁니다. Codex는 검증된 JSON `review_summary.tests` 필드에서 직접 인용을 확인하고, Claude는 Markdown 요약의 `tests` 줄에서 확인합니다. 보고서와 PASS 댓글의 `evidence`는 실제 인용 식별자·출처 링크와 제공된 근거의 미사용·확인 불가를 구분하고, 재사용은 original review head/run과 현재 필수 체크 확인을 표시합니다.

## 중단 조건

- Codex 리뷰 실행 실패, Codex 구조화 결과 누락/오류, `NEEDS_HUMAN`, 비-PASS 판정, 4점 미만
- 리뷰 전후 base/head SHA 변경 또는 PR이 닫힘
- PR 계약·PR CI Gate·branch-required check 누락/실패, check provider 또는 GitHub API 확인 실패
- 미해결 `CHANGES_REQUESTED`, artifact 누락, Squash 머지 실패

`REQUEST_CHANGES`는 GitHub review로 한 번 제출하고 findings 전체를 보존합니다. 점수·판정이 통과해도 필수 check가 실패하면 자동 병합하지 않습니다.

## 안전 경계

- `pull_request_target`과 `workflow_run`은 trusted base의 workflow·script만 실행합니다. PR head의 스크립트, workflow, 설정은 실행하지 않습니다.
- Codex에게는 diff, 검토 기준, 현재 PR 커밋의 검증된 CI 결과를 전달합니다. 리뷰 환경에는 shell·git·gh·web·저장소 접근·쓰기 기능이 없습니다.
- 리뷰 및 approval job은 각각 최신 PR SHA와 check 상태를 다시 확인합니다. 머지 명령이 성공했다는 사실만으로 완료로 보고하지 않습니다. `gh pr view`가 `MERGED`와 `mergedAt`을 반환해야 완료입니다.
- workflow 변경 PR의 새 리뷰 코드는 해당 PR 자체를 리뷰할 때 실행되지 않습니다. trusted base에 반영된 뒤 후속 PR부터 적용됩니다.
