# 자동화 계약

제품 HTTP API·데이터베이스 계약의 변경은 없습니다. 변경 대상은 GitHub Actions job, 실행 결과 및 자동화 소비자 사이의 계약입니다. 상세한 기존 권한·큐 상태·승인 정책은 [루프 워커](../../../operations/loop-worker.md), [CI 체크리스트](../../../operations/ci-checklist.md), [PR 리뷰 게이트](../../../operations/pr-review-gate.md)를 따릅니다.

| 경계 | 변경 후 계약 |
|---|---|
| Autonomous JDSnack Loop | 기존 push(main)·issues·issue_comment·workflow_dispatch와 허용된 작성자 및 댓글 조건 유지. `[self-hosted, jdsnack]`, Windows Git Bash, main checkout 및 5분 제한. `GH_TOKEN`에 Actions 토큰을 사용하며 기존 권한과 concurrency 유지. `PYTHON_BIN`·`GH_BIN`·`JQ_BIN` 및 기타 필요 명령의 실제 실행 가능성 확인. |
| 디스패처 → PC worker | `loop-dispatcher.sh`(#631 이후 `loop-queue.sh`)와 기존 trusted issue marker·label·구조화 결과 계약 유지. runner에서는 큐 선택과 기록만 실행. |
| PR CI Router → CI job | `detect` job에서 한 번 checkout하고 기존 경로 선정 출력 `backend`, `frontend`, `container`, `docs`, `workflow`를 제공한 뒤 PR 계약 검증을 수행. check 이름은 `Validate PR contract`. 경로 출력은 모두 `true` 또는 `false`여야 하며 필수 step 실패 시 job 실패. |
| PR CI Router → gate/review | `PR CI Gate`는 항상 통합 job 및 선택 CI 결과를 집계. 통합 job은 `success`, 선택된 CI는 `success`, 미선택 CI는 `skipped`를 요구하며 출력 누락도 실패. 보호 브랜치 check `Validate Agent OS docs`, `Test and build backend`, `Build backend container`, `Test and build frontend`와 실제 보호 설정 및 기존 자체 게이트를 보존. |
| PR CI Router → 근거 수집 | `ci-evidence-detect-{attempt}` artifact의 `job`은 `Validate PR contract`. 동일 run/head/attempt와 현재 trusted Router·기록기 blob, 경로 감지·출력 검증·계약 검증·기록·게시 step의 성공을 확인. 이전 분리 정의는 고정된 기존 Router·기록기 blob 쌍이 base/head/merge 각각 일치할 때 `Detect changed CI areas`의 기존 step과 artifact를 검증. 다른 출처/혼합 정의는 확인 불가로 표시. #507 실행 근거 계약(Spec #507 api-spec.md) 참조. |
| main push → 독립 CI | `Backend CI`, `Frontend CI`, `Docs Harness`는 `workflow_dispatch` 유지. `Container Flow`는 기존 main publish 경로 필터 유지, 수동 실행 시 container build/health와 Compose smoke 검사 실행, main push 시 `Publish images to GHCR` job 실행. |
| GHCR publish | 기존 backend/frontend 이미지 이름, `latest` 및 `${{ github.sha }}` 태그, `packages: write` job 권한과 prod compose pull 확인 유지. `publish-images`는 기존 publish 대상 main push 조건에서 `needs` 없이 독립 실행하고 `backend-container`, `compose-smoke`는 수동 실행 조건에서만 실행. |
| workflow_run 소비자 | [Codex Branch Review](../../../../.github/workflows/codex-branch-review.yml)의 `PR CI Router` 성공 이벤트 유지. 필수 CI 실패 감지는 얇은 루프 5단계(#624, ADR-047)에서 `PR Feedback Detector` workflow를 없애고 루프 워커의 `scripts/loop-feedback.sh scan`으로 옮겼다. scan은 이 저장소의 `codex/*` head PR만 훑고 현재 PR/head 검증을 유지하므로, main 게시 및 독립 수동 검증 결과는 PR 반려·재실행·연속 실패 초기화를 기동하지 않음. |

실제 브랜치 보호의 strict 상태와 required check 집합을 구현 전후 대조합니다. 보호 설정이나 PR 검증 경로의 동등성이 확인되지 않는 경우 main 중복 검사의 트리거 제거는 기존 운영 절차에 따라 보류합니다.
