# 실행 계획

- 구현 상태: `completed`

마지막 수정일은 2026-12-20입니다. [완료 정의](../../../standards/definition-of-done.md)를 적용하며 검증 결과는 [추적성](traceability.md)에 남깁니다. 단일 Feature 안에서 다음 수직 티켓을 순서대로 구현합니다.

### T1. Workflow CI 실행 근거를 현재 head 리뷰에 전달

- 상태: `completed`
- 결과: Workflow CI 독립 스위트 job·경로 선택 artifact 수집, trusted 실행 정의와 현재 PR 및 최신 시도 출처 검증, 두 리뷰어의 근거 인용과 재사용 보고서를 구현했습니다. Python fixture 및 PowerShell 리뷰·승인·재사용 회귀, YAML 파싱을 통과했고 전체 셸 검증은 로컬 실행 권한 오류로 CI 확인이 필요합니다.
- 의존성은 없습니다.
- paths: [.github/workflows/pr-ci-router.yml, .github/workflows/codex-branch-review.yml, scripts/workflow-ci-test.sh, scripts/ci-test-evidence.py, scripts/ci-test-evidence-test.py, scripts/review-backend-fallback.ps1, scripts/review-backend-fallback-contract-test.ps1, scripts/reuse-pr-review.ps1, scripts/reuse-pr-review-test.ps1, scripts/pr-ci-router-test.sh, scripts/codex-branch-review-workflow-test.sh, scripts/README.md, .agent-os/operations/ci-checklist.md, .agent-os/operations/review-backend-fallback.md, docs/architecture/system-overview.md, .agent-os/specs/issue-507/requirements.md, .agent-os/specs/issue-507/api-spec.md, .agent-os/specs/issue-507/test-scenarios.md, .agent-os/specs/issue-507/acceptance-criteria.md, .agent-os/specs/issue-507/plan.md, .agent-os/specs/issue-507/traceability.md]
- Workflow CI의 각 하위 스위트를 격리 실행하고 GitHub job/step 결과를 구조화해 현재 PR의 check·job 검증 및 동일 시도 artifact 조회를 연결합니다. 두 backend의 루브릭과 입력, 보고서 `evidence` 줄까지 연결하여 #497 유형의 사례를 해결합니다. 출처 검증, 요약 크기 제한, 미검증 표시, 기존 리뷰 재사용 및 게이트 회귀를 함께 검증합니다.
- AC-01~AC-05를 TC-01~TC-05로 확인하고 프롬프트 전후 크기를 PR에 기록합니다. 신규 수집·검증 스크립트 변경도 Router의 Workflow CI 선택 범위에 포함합니다. 리뷰 코드의 trusted main 반영 이후 적용되는 기존 실행 경계를 따릅니다.

### T2. 선택 CI job과 브라우저 시나리오 근거 확대 및 효과 측정 준비

- 상태: `completed`
- 결과: 선택된 CI 명령·스위트와 도구 집계, 리뷰 전 Playwright fixture 시나리오 근거 및 운영 비교 집계를 구현했습니다. Python fixture 16개, PowerShell 리뷰·승인·재사용 계약, Router Ruby 검증과 브라우저 목록 58개 매칭을 통과했습니다. 실제 브라우저·전체 셸/제품 테스트의 로컬 실행 제약 및 머지 후 관찰 대기는 추적성에 기록합니다.
- 의존성은 T1입니다.
- paths: [.github/workflows/pr-ci-router.yml, scripts/ci-test-evidence.py, scripts/ci-test-evidence-test.py, scripts/review-backend-fallback.ps1, scripts/review-backend-fallback-contract-test.ps1, scripts/pr-ci-router-test.sh, scripts/workflow-ci-test.sh, scripts/codex-branch-review-workflow-test.sh, .agent-os/operations/ci-checklist.md, .agent-os/operations/review-backend-fallback.md, docs/architecture/system-overview.md, .agent-os/specs/issue-507/acceptance-criteria.md, .agent-os/specs/issue-507/plan.md, .agent-os/specs/issue-507/traceability.md]
- 선택된 backend·frontend·migration·container·docs 검증 요약과 frontend 관련 Playwright 실행 결과를 T1의 공통 계약으로 연결합니다. fixture 실행과 기존 후행 실URL 실행을 구별하고 실패·생략·집계 누락과 해당 시나리오의 실제 결과를 확인합니다.
- AC-06~AC-08을 TC-06~TC-08로 확인하고 T1 회귀를 실행합니다. 집계 방법의 검증은 fixture로 완료하고 실제 효과는 Feature 머지 후 운영 검증 기록에 표본 3건 이상을 확보하여 보고합니다.
