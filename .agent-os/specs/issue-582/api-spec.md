# 자동화 계약

제품 HTTP API·데이터베이스 계약의 변경은 없습니다. 변경 대상은 GitHub Actions job, 실행 결과 및 자동화 소비자 사이의 계약입니다. 상세한 기존 권한·큐 상태·승인 정책은 [루프 워커](../../operations/loop-worker.md), [CI 체크리스트](../../operations/ci-checklist.md), [PR 리뷰 게이트](../../operations/pr-review-gate.md)를 따릅니다.

| 경계 | 변경 후 계약 |
|---|---|
| Autonomous JDSnack Loop | 기존 push(main)·issues·issue_comment·workflow_dispatch와 허용된 작성자 및 댓글 조건 유지. `[self-hosted, jdsnack]`, Windows Git Bash, main checkout 및 5분 제한. `GH_TOKEN`에 Actions 토큰을 사용하며 기존 권한과 concurrency 유지. `PYTHON_BIN`·`GH_BIN`·`JQ_BIN` 및 기타 필요 명령의 실제 실행 가능성 확인. |
| 디스패처 → PC worker | [loop-dispatcher.sh](../../../scripts/loop-dispatcher.sh)와 기존 trusted issue marker·label·구조화 결과 계약 유지. runner에서는 큐 선택과 기록만 실행. |
| PR CI Router → CI job | `detect` job에서 기존 경로 선정 출력 `backend`, `frontend`, `container`, `docs`, `workflow`를 제공하고 PR 계약 검증을 수행. 통합 job의 check 이름은 `Validate PR contract`로 유지. 계약 검증과 경로 선정이 모두 성공해야 job 성공. |
| PR CI Router → gate/review | `PR CI Gate`는 통합 job 및 선택 CI 결과를 집계. 보호 브랜치 check `Validate Agent OS docs`, `Test and build backend`, `Build backend container`, `Test and build frontend`와 실제 보호 설정 및 기존 자체 게이트를 보존. |
| PR CI Router → 근거 수집 | `ci-evidence-detect-{attempt}` artifact의 출처 job 이름과 검증되는 실행 step을 통합 정의에 맞춤. 기존 수집기의 이름 매칭과 schema, trusted blob 및 동일 run/head/attempt 검증에 대한 변경을 함께 적용. 기존 실행 정의의 근거 해석과 확인 불가 처리 유지. [#507 실행 근거 계약](../issue-507/api-spec.md) 참조. |
| main push → 독립 CI | `Backend CI`, `Frontend CI`, `Docs Harness`는 `workflow_dispatch` 유지. `Container Flow`는 기존 main publish 경로 필터 유지, 수동 실행 시 container build/health와 Compose smoke 검사 실행, main push 시 `Publish images to GHCR` job 실행. |
| GHCR publish | 기존 backend/frontend 이미지 이름, `latest` 및 `${{ github.sha }}` 태그, `packages: write` job 권한과 prod compose pull 확인 유지. 이미지 게시의 `needs` 및 조건은 수동 검증 job이 생략되는 main에서 정상 실행되도록 맞춤. |
| workflow_run 소비자 | [Codex Branch Review](../../../.github/workflows/codex-branch-review.yml)의 `PR CI Router` 성공 이벤트와 [PR Feedback Detector](../../../.github/workflows/pr-feedback-detector.yml)의 완료 이벤트 허용 목록·현재 PR 검증을 유지·정합화. main·무관한 ref의 완료 이벤트는 PR 복구로 연결하지 않음. |

실제 브랜치 보호의 strict 상태와 required check 집합을 구현 전후 대조합니다. 보호 설정이나 PR 검증 경로의 동등성이 확인되지 않는 경우 main 중복 검사의 트리거 제거는 기존 운영 절차에 따라 보류합니다.
