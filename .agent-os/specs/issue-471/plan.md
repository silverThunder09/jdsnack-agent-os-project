# 실행 계획

마지막 수정일은 2026-12-16입니다. 각 티켓은 [완료 정의](../../standards/definition-of-done.md)를 따르고 검증 결과를 [추적성](traceability.md)에 기록합니다.

### T1. 전체 리뷰를 마친 PR의 첫 브랜치 갱신에서 리뷰 재사용

- 상태: `ready`
- 의존성은 없습니다.
- paths: [.github/workflows/codex-branch-review.yml, scripts/reuse-branch-review.ps1, scripts/reuse-branch-review-test.ps1, scripts/codex-branch-review-workflow-test.sh, scripts/complete-review-approval.ps1, scripts/complete-review-approval-contract-test.ps1, .agent-os/operations/review-backend-fallback.md, docs/architecture/system-overview.md, .agent-os/specs/issue-471/plan.md, .agent-os/specs/issue-471/traceability.md]
- 신뢰된 직전 전체 리뷰를 확인하고 `main`만 반영한 경우 현재 실행에 이어 붙입니다. 새 head의 check와 PR 댓글에 출처를 표시하고, 현재 head의 필수 게이트를 거치는 기존 승인 경로까지 연결합니다.
- AC-01부터 AC-06까지를 TC-01부터 TC-06까지로 검증합니다. 워크플로 회귀 테스트와 승인 계약 테스트를 실행하고 리뷰 운영 문서와 시스템 흐름을 갱신합니다.

### T2. 연속 브랜치 갱신에서도 원래 리뷰를 추적해 재사용

- 상태: `pending`
- 의존성은 T1입니다.
- paths: [.github/workflows/codex-branch-review.yml, scripts/reuse-branch-review.ps1, scripts/reuse-branch-review-test.ps1, scripts/codex-branch-review-workflow-test.sh, .agent-os/operations/review-backend-fallback.md, .agent-os/specs/issue-471/plan.md, .agent-os/specs/issue-471/traceability.md]
- 연속 갱신에서도 직전 재사용 결과와 원래 전체 리뷰의 연결을 확인한 뒤 현재 head의 check와 PR 댓글에 같은 출처를 표시합니다. 확인할 수 없는 계보는 기존 전체 리뷰로 연결합니다.
- AC-07을 TC-07로 검증하고 T1의 전체 시나리오와 워크플로 회귀 테스트를 재실행합니다.
