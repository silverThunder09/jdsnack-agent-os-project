# ADR-047 리뷰 반려·CI 실패 피드백을 loop-feedback 하나로 합치기

- 상태: `accepted`
- 결정일: 2026-12-21
- 근거: [Issue #624](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/624), [ADR-045](adr-045-loop-review-connector.md), [ADR-026](adr-026-review-repair-on-pc-worker.md)

## 맥락

리뷰 반려와 필수 CI 실패를 같은 브랜치의 수리 이슈로 되돌리는 일이 `file-review-rejection.sh`, `pr-feedback-detector.sh`와 `pr-feedback-detector.yml`에 나뉘어 있었습니다. 이 워크플로는 CI 완료·리뷰·이슈·댓글 이벤트마다 self-hosted runner에서 돌았지만 일을 하는 경로는 CI 완료 이벤트 하나였고, 나머지는 요약만 남겼습니다. 얇은 루프 구조 5단계로 피드백 연결부를 하나로 모읍니다.

## 결정

- 피드백 연결부는 `scripts/loop-feedback.sh` 하나입니다. `file`은 리뷰 반려·CI 반려·CI 통과 기록을, `detect`는 브랜치 하나의 확인과 일시적 실패 재실행을, `scan`은 열린 루프 PR 전체 확인을 맡습니다. 기존 동작, 기록 marker, 브랜치 잠금, 수리 한도는 그대로입니다.
- 한 프로세스는 한 모드만 실행합니다. `scan`은 `detect`·`file`을 새 프로세스로 불러 errexit와 잠금 소유 PID가 섞이지 않게 합니다.
- 루프 워커가 항목을 집기 전에 `scan`을 `JDSNACK_LOOP_FEEDBACK_SECONDS`(기본 300초)마다 부릅니다. 같은 PR·head·결과는 상태 파일에 적어 다시 게시하지 않고, `deferred`나 조회 실패는 다음 scan에서 다시 봅니다.
- `pr-feedback-detector.yml`은 없앱니다. 리뷰 반려는 지금처럼 리뷰 워크플로의 `file_rejection_issue` job이 `loop-feedback.sh file`로 바로 남깁니다.
- `needs-human` 라벨이 붙은 PR은 `scan`이 건너뜁니다.

## 결과

- 피드백 경로가 파일 하나에 모였고, CI 완료·댓글마다 깨어나던 self-hosted 실행이 없어졌습니다.
- 줄 수는 거의 그대로입니다(두 스크립트 1,273줄 → 1,380줄, scan 약 90줄 추가). 설계안의 300줄 안팎 추정은 검사를 줄이는 것을 전제로 했지만, 잠금·중복 방지·수리 한도는 예전 사고를 막는 장치라 남겼습니다.
- 워커가 긴 항목을 처리하는 동안에는 scan이 그 뒤로 밀려, 다른 PR의 CI 반려와 일시적 실패 재실행이 늦어질 수 있습니다. 6단계 `loop-run`에서 항목 실행과 scan을 따로 돌릴지 정합니다.
- 실제 동작 확인(일부러 실패시킨 시험 PR 1건)은 루프를 다시 돌린 뒤에 합니다.
