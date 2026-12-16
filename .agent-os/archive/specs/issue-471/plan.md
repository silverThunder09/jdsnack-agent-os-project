# 실행 계획

- 구현 상태: `completed`

마지막 수정일은 2026-12-16입니다. 각 티켓은 [완료 정의](../../../standards/definition-of-done.md)를 적용하고 검증 결과를 [추적성](traceability.md)에 남깁니다.

### T1. main을 한 번 반영한 PR에서 PASS 재사용

- 상태: `completed`
- 의존성은 없습니다.
- paths: [.github/workflows/codex-branch-review.yml, scripts/reuse-pr-review.ps1, scripts/reuse-pr-review-test.ps1, scripts/codex-branch-review-workflow-test.sh, scripts/complete-review-approval-contract-test.ps1, .agent-os/operations/review-backend-fallback.md, docs/architecture/system-overview.md, .agent-os/specs/issue-471/acceptance-criteria.md, .agent-os/specs/issue-471/api-spec.md, .agent-os/specs/issue-471/ui-spec.md, .agent-os/specs/issue-471/test-scenarios.md, .agent-os/specs/issue-471/plan.md, .agent-os/specs/issue-471/traceability.md]
- 이전 실제 PASS 조회, PR 변경 비교, 현재 head의 보고서·check 발행과 PR 댓글을 연결합니다. 전체 리뷰로 돌아가는 경우와 현재 head의 승인 게이트까지 검증합니다. 재사용으로 생성된 직전 결과는 T2 전까지 전체 리뷰로 처리합니다.
- AC-01, AC-02, AC-03, AC-04, AC-05를 TC-01, TC-02, TC-03, TC-04, TC-05로 확인합니다. [리뷰 실행 정본](../../../operations/review-backend-fallback.md)과 [시스템 흐름도](../../../../docs/architecture/system-overview.md)에 재사용 경로를 반영합니다.
- 결과: 직전 모델 PASS의 출처와 변경 동일성을 검증해 현재 head에 게시합니다. PowerShell 회귀·백엔드 전체 테스트·프론트 린트가 통과했고 프론트 테스트 149개는 전체 실행과 실패 사례 재실행에서 확인했습니다. Bash 회귀는 로컬 실행 권한 오류로 중단됐습니다.

### T2. 연속 갱신에서 원본 리뷰를 추적하고 게시 재시도를 처리하기

- 상태: `completed`
- 의존성은 T1입니다.
- paths: [.github/workflows/codex-branch-review.yml, scripts/reuse-pr-review.ps1, scripts/reuse-pr-review-test.ps1, scripts/codex-branch-review-workflow-test.sh, .agent-os/operations/review-backend-fallback.md, docs/architecture/system-overview.md, .agent-os/specs/issue-471/acceptance-criteria.md, .agent-os/specs/issue-471/api-spec.md, .agent-os/specs/issue-471/ui-spec.md, .agent-os/specs/issue-471/test-scenarios.md, .agent-os/specs/issue-471/plan.md, .agent-os/specs/issue-471/traceability.md]
- 이전 재사용 결과가 원본 리뷰까지 검증되면 연속 갱신에도 적용합니다. 재실행에서 check와 댓글의 기존 게시를 확인합니다.
- AC-06을 TC-06으로 확인하고 T1 회귀를 재검증합니다.
- 결과: 시도별 출처를 따라 원본 모델 PASS를 검증하고 현재 head의 check와 댓글을 재시도 시 갱신합니다. TC-01~TC-06, 승인 계약, 백엔드 전체 테스트와 프론트 린트가 통과했고 프론트 149개 중 143개는 첫 실행, 시간 초과 6개는 단독 재실행에서 통과했습니다. Bash 회귀는 Windows의 signal pipe 권한 오류로 실행이 중단됐습니다.
