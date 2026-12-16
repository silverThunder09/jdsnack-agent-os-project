# 실행 계획

- 구현 상태: `active`

마지막 수정일은 2026-12-16입니다. [완료 정의](../../standards/definition-of-done.md)를 적용하고 검증 결과는 [추적성](traceability.md)에 남깁니다.

### T1. 현재 head의 일반 CI 실패를 반려 이슈로 전달

- 상태: `ready`
- 의존성은 없습니다.
- paths: [.github/workflows/pr-feedback-detector.yml, scripts/pr-feedback-detector.sh, scripts/pr-feedback-detector-test.sh, scripts/pr-feedback-workflow-test.sh, scripts/file-review-rejection.sh, scripts/file-review-rejection-test.sh, scripts/loop-dispatcher-test.sh, scripts/loop-worker-test.sh, .agent-os/operations/pr-feedback-detector.md, docs/architecture/system-overview.md, .agent-os/specs/issue-508/acceptance-criteria.md, .agent-os/specs/issue-508/plan.md, .agent-os/specs/issue-508/traceability.md]
- 필수 CI 실패 감지부터 신뢰된 반려 이슈 게시, 기존 디스패처와 워커의 동일 브랜치 수정 배정까지 연결합니다. 실패 근거, 중복 방지와 연속 실패 상한을 함께 적용합니다. 일시적 실패만 있는 경우는 T2까지 자동 게시를 보류합니다.
- AC-01~AC-04를 TC-01~TC-04로 확인하고 기존 모델 리뷰 반려와 워커 배정 회귀를 검증합니다.

### T2. 일시적 실패 재실행과 운영 시간 확인

- 상태: `pending`
- 의존성은 T1입니다.
- paths: [.github/workflows/pr-feedback-detector.yml, scripts/pr-feedback-detector.sh, scripts/pr-feedback-detector-test.sh, scripts/pr-feedback-workflow-test.sh, .agent-os/operations/pr-feedback-detector.md, docs/architecture/system-overview.md, .agent-os/specs/issue-508/acceptance-criteria.md, .agent-os/specs/issue-508/plan.md, .agent-os/specs/issue-508/traceability.md]
- 일시적인 실패는 1회 재실행하고 결과에 따라 종료하거나 기존 반려 경로로 넘깁니다. 실제 PR에서 실패와 반려 사이 시간을 기록할 수 있도록 GitHub의 실행·이슈 링크를 남깁니다.
- AC-05와 AC-06의 시간 계산을 TC-05와 TC-06으로 확인하고 T1 회귀를 실행합니다. 실제 운영 지연은 머지 후 첫 대상 실패가 발생하면 추적성에 기록합니다.
