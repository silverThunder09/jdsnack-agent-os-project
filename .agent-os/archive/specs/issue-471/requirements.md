# update-branch 후 이전 PR 리뷰 재사용

마지막 수정일은 2026-12-16입니다. 병렬 PR 중 하나가 먼저 병합되면 다른 PR은 최신 `main`을 반영하고 새 head에서 CI를 통과해야 합니다. 이때 PR 자체 변경이 그대로라면 이미 통과한 모델 리뷰를 재사용해 리뷰 시간과 토큰을 줄입니다. [GitHub Issue #471](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/471)

이번 범위는 PR 리뷰 흐름입니다. 병렬 작업 배정은 [ADR-037](../../../adr/adr-037-parallel-feature-dispatch.md)을 따릅니다. Merge queue 도입은 별도 범위입니다.

## REQ-01 main만 반영한 PR의 PASS 재사용

같은 PR의 직전 리뷰가 `PASS` 4/5 이상이고 `update-branch`로 base만 갱신됐으며 이전과 현재의 PR 자체 변경이 같다면 모델을 다시 실행하지 않습니다. 변경 동일성은 각각의 merge-base 기준 diff를 비교해 확인합니다. 이전 판정과 점수를 사용해 현재 head에 `review` check를 게시합니다.

## REQ-02 전체 리뷰가 필요한 변경

PR 브랜치에 직접 추가된 커밋이 있거나, PR 자체 변경이 달라졌거나, 직전 결과가 재사용 조건을 충족하지 않으면 기존 전체 리뷰를 실행합니다. 이전 결과의 출처나 Git 이력을 검증할 수 없는 경우에도 같은 경로를 사용합니다.

## REQ-03 재사용 근거 표시

운영자는 현재 head의 `review` check 요약과 같은 PR의 자동화 댓글에서 재사용 여부와 실제 모델 리뷰가 실행된 원본 head를 확인할 수 있어야 합니다. [운영자 표시 계약](ui-spec.md)

## REQ-04 현재 head의 필수 게이트와 충돌 처리

현재 head의 CI, PR 계약, 리뷰 이후 검증과 병합 승인 절차는 [리뷰 실행 정본](../../../operations/review-backend-fallback.md)을 따릅니다. Base를 반영하다 실제 충돌이 발생하면 기존 `needs-human` 경로에서 멈춥니다.

## REQ-05 연속 갱신과 재실행

같은 PR에서 base만 여러 차례 반영해도 매번 재사용 조건을 검증합니다. 재사용 결과를 다시 사용할 때 원본 리뷰 head를 유지합니다. 동일 head의 실행을 다시 시도해도 같은 결과가 중복 게시되지 않아야 합니다.
