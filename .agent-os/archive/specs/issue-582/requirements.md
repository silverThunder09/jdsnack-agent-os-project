# GitHub-hosted 러너 과금 분 절감

마지막 수정일은 2026-12-20입니다. [GitHub Issue #582](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/582)에서 승격합니다.

비공개 저장소 운영에 대비해 PR 검증과 자동 구현·리뷰·병합 흐름을 유지하면서 GitHub-hosted Actions의 과금 분을 줄입니다. Issue에서 제시한 2026-12-12~18 기준 추정치는 job별 실행 시간을 1분 단위로 올림한 주 약 1,330분입니다. 짧은 job의 반복 실행 및 PR 검증과 main push 검증의 중복을 줄여 주 약 800분 이하를 목표로 합니다. 실제 청구액은 별도이며 추정의 근거와 오차를 기록합니다.

## REQ-01 디스패처의 Windows self-hosted 실행

Autonomous JDSnack Loop(`autonomous-loop.yml`, #631에서 PC loop-queue로 대체 예정)의 디스패처를 기존 개발자 Windows 러너(`jdsnack-windows-jeg`, `[self-hosted, jdsnack]`)에서 실행합니다. Git Bash 및 Python, GitHub CLI, jq 등의 실제 접근성과 큐 작성 동작을 확인합니다. trusted main checkout, 기존 Actions 토큰 권한, 허용된 이벤트·작성자 조건, 5분 timeout, concurrency 및 작업 항목 신뢰 경계를 유지합니다. Codex 실행은 [PC 루프 워커](../../../operations/loop-worker.md)가 맡습니다.

## REQ-02 디스패처 대기와 운영 대응

실제 self-hosted 디스패처가 다음 작업을 큐에 넣은 성공 기록과 이벤트부터 job 시작까지의 대기 시간을 확보합니다. 리뷰·실제 URL E2E와 같은 러너를 공유하므로 유휴 상태와 경쟁 상태에서 대기 및 실행 시간, 다음 작업 지연을 구분해 관찰합니다. 루프가 눈에 띄게 지연되면 경량 job 전용 러너 인스턴스와 별도 라벨 등록·검증·복구 절차를 기존 운영 문서에 추가합니다. PC의 실제 추가 등록은 개발자가 수행합니다.

## REQ-03 PR CI Router의 짧은 job 통합

경로 감지와 PR 계약 검증을 한 job에 연결해 반복 checkout과 job 과금 올림을 줄입니다. 경로 감지 출력, 계약 검증, 선택 CI 및 결과 집계가 유지되어야 합니다. `PR CI Router` workflow 이름, `Validate PR contract` 및 `PR CI Gate` 자체 게이트와 main 보호 브랜치 필수 check 4개의 이름을 보존합니다. 선택된 CI의 실패나 취소, 계약 검증 실패가 리뷰 또는 승인으로 이어지지 않아야 합니다. [CI 운영 정본](../../../operations/ci-checklist.md)과 [승인 규칙](../../../operations/pr-review-gate.md)을 따릅니다.

## REQ-04 리뷰 근거와 실패 복구 보존

통합 job의 경로 선택 artifact 및 출처 계약을 기존 리뷰 근거 수집기와 일치시킵니다. 이전 실행 정의를 사용한 PR도 현재 head와 신뢰된 실행 정의에 따른 검증을 유지합니다. `PR CI Router`의 성공 이벤트는 기존 리뷰 흐름으로, 필수 CI 실패는 기존 반려 감지·재시도 흐름으로 연결합니다. 상세 규칙은 리뷰 근거 Spec #507(requirements.md), [리뷰 실행 정책](../../../operations/review-backend-fallback.md), PR 피드백 감지 운영 문서(얇은 루프 5단계 #624 이후 `.agent-os/operations/loop-feedback.md`)를 참조합니다.

## REQ-05 main push 중복 CI 제거

main의 strict PR 보호와 머지 전 CI 적용 범위를 확인한 뒤 Backend CI, Frontend CI, Docs Harness의 자동 main push 검사를 종료합니다. Container Flow는 기존 publish 대상 변경에 대해 GHCR 이미지 빌드·게시 및 게시 이미지 pull 검증을 유지하며, 중복 container health·Compose smoke 검사는 수동 실행 경로로 옮깁니다. 모든 기존 독립 CI 검사는 `workflow_dispatch`로 실행 가능합니다. PR Router의 기능 검사와 보호 브랜치 조건을 유지하고 피드백 감지기가 main publish 또는 수동 main 검사 결과를 PR 반려로 처리하지 않도록 합니다. [브랜치 보호 운영](../../../operations/branch-protection-provisioning.md) 및 [컨테이너 운영](../../../operations/container-workflow.md)을 따릅니다.

## REQ-06 절감 근거와 운영 결정 기록

디스패처 이동, Router job 통합, main 중복 검사 제거를 반영한 운영 결정을 구현 PR과 함께 ADR 및 [결정 색인](../../../product/decisions.md)에 기록합니다. 각 티켓은 [Workflow CI](../../../../scripts/workflow-ci-test.sh)의 새 계약과 기존 검증을 통과해야 합니다. 주간 job 횟수와 실행 시간의 올림 기준을 일치시킨 절감 추정치를 PR에 남기고 목표 대비 차이를 보고합니다. 실제 관측 및 추정은 [테스트 시나리오](test-scenarios.md)에 따릅니다.

## 범위

변경 대상은 Actions 실행 환경과 CI 중복, 관련 자동화 계약 및 운영 문서입니다. 제품 API/UI 개발, 전체 GitHub-hosted job의 self-hosted 이동, 리뷰 정책·보호 브랜치 완화 및 실제 추가 러너 등록은 이번 Feature 범위 밖입니다.
