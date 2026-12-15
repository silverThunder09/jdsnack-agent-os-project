# update-branch 이후 이전 PR 리뷰 재사용

마지막 수정일은 2026-12-16입니다. 병렬로 진행한 PR 중 하나가 먼저 머지되면, 나머지 PR은 최신 `main`을 반영하고 CI를 다시 실행합니다. 이때 PR 자체 변경이 그대로라면 이전 리뷰를 재사용해 Codex 호출과 대기 시간을 줄입니다. [GitHub Issue #471](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/471)

작업 슬롯과 티켓 배정은 [병렬 2단계 Spec](../../archive/specs/2026-12-15-issue-470/requirements.md)을 따릅니다. 이번 변경 범위는 PR 리뷰 워크플로에 한정합니다.

## REQ-01 변경이 없는 브랜치 갱신의 리뷰 재사용

같은 PR의 바로 이전 리뷰가 신뢰된 `PASS` 4/5 이상이고, `main`만 병합한 `update-branch`로 PR 자체 변경이 유지됐음을 확인하면 기존 점수와 판정을 현재 head의 `review` check에 기록합니다. 재사용 경로에서는 configured reviewer를 호출하지 않습니다. 변경 동등성의 판정 기준은 [리뷰 워크플로 계약](api-spec.md)에서 정의합니다.

## REQ-02 재사용 근거를 확인할 수 없을 때 전체 리뷰 실행

PR 브랜치에 직접 추가된 커밋, PR 자체 변경의 차이, 직전 리뷰의 실패·미통과 또는 출처·변경 이력 확인 실패가 있으면 [기존 리뷰 실행 경로](../../operations/review-backend-fallback.md)를 따릅니다. `update-branch`가 충돌로 멈추면 [기존 머지 절차](../../operations/merge-rules.md)에 따라 `needs-human`으로 처리합니다.

## REQ-03 재사용 이력 표시

재사용 시 `review` check 요약과 PR 댓글에 재사용 사실 및 실제 리뷰가 실행된 원래 head를 표시합니다. 표시 계약은 [운영 표시](ui-spec.md)를 따릅니다.

## REQ-04 현재 head에서 필수 게이트 검증

`Validate PR contract`, `PR CI Gate` 및 브랜치 필수 검사는 현재 head에서 통과해야 합니다. Squash auto-merge는 최신 base/head, 현재 실행의 review check, 실제 공고 URL E2E의 기존 실행·생략 조건 및 미해결 변경 요청을 [기존 approval 정책](../../operations/review-backend-fallback.md#점수와-병합)으로 검증한 뒤 진행합니다.

## REQ-05 연속 브랜치 갱신의 리뷰 재사용

`main` 반영이 여러 번 이어지면 직전 결과부터 원래 리뷰까지 신뢰된 기록이 연결되고 각 갱신이 재사용 조건을 충족할 때 계속 재사용합니다. 중간에 전체 리뷰가 실행되면 그 결과가 직전 리뷰가 됩니다.
