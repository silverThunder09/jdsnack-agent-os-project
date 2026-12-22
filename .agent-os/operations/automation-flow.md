# 자동화 목표 흐름과 정비 계획

## 목적

개발자가 정한 **자동화 목표 흐름**의 정본입니다. 역할 문서(`AGENTS.md`, `CLAUDE.md`, [Worker 모델 배정](worker-backends.md), [루프 워커](loop-worker.md), [PR 자동화 루프](pr-automation-loop.md))는 이 흐름에 맞춰 정비합니다. 아래 "현재 상태" 열은 2026-12-09 `main`(`0b33aab`) 기준 조사 결과이며, 각 정비 단계가 머지될 때 같은 PR에서 갱신합니다.

모델명과 effort는 이 문서에 적지 않습니다. 정본은 루트 `backends.json`입니다.

## 목표 흐름

1. **Spec 기획**: 개발자 또는 Claude(`doc-planner`)가 Spec 문서를 작성하거나, `codex-auto` Feature 이슈를 Codex가 자동 승격합니다. Spec PR이 main에 머지되면 구현이 시작됩니다.
2. **구현**: 개발자 PC 루프 워커가 Codex(`workers.codex.implementation`)로 준비된 티켓 하나를 구현합니다. 실행기가 티켓 변경 범위로 백엔드·프론트 구현 페르소나를 골라 프롬프트에 "먼저 읽을 파일" 한 줄로 지정합니다.
3. **한도 폴백**: Codex 인증·쿼터 오류로 멈추면 승인 대기 없이 Claude(`workers.claude.implementation-fallback`)가 같은 티켓을 이어서 구현하고, 전환 사실을 Discord로 알립니다. PR 본문에 `backend: claude-fallback`을 표시합니다.
4. **자체 리뷰**: 브랜치 게시 전에 Claude(`workers.claude.review`)가 diff를 5점 루브릭으로 검토합니다. 리뷰 결과를 기록하고 게시 전 검사를 진행합니다. 자체 리뷰 미달 시 수정은 PR 리뷰 반려 때 진행합니다(#419).
5. **PR 생성**: 실행기는 티켓·버그의 로컬 PR 계약과 해당 문서 하네스를 통과한 뒤 브랜치를 게시합니다. 워커는 검사한 제목과 본문으로 PR을 생성합니다.
6. **CI**: `PR CI Router`와 필수 check가 실행됩니다.
7. **PR 리뷰**: CI 통과 후 기본 리뷰어인 Claude가 읽기 전용으로 리뷰합니다(`scripts/review-policy.json`의 `primaryReviewer`). Claude를 쓸 수 없으면 Codex가 대신 리뷰합니다.
8. **머지**: PASS 4점 이상과 모든 필수 게이트가 통과하면 리뷰한 커밋을 Squash 머지합니다. 단, Claude 폴백 PR이 위험도 `High-risk` 구간이면 자동 머지하지 않고 개발자가 직접 머지합니다.
9. **반려와 보고**: 4점 미만·`REQUEST_CHANGES`·`COMMENT`이면(4점 이상에 `P2`·`P3`만 남은 `COMMENT`는 `PASS`로 처리하고 남은 지적은 버그 이슈로 넘깁니다, ADR-046) `리뷰 반려: codex/<branch>` 이슈를 만들어 구현 backend가 같은 브랜치를 수정하고 다시 리뷰합니다. 같은 PR에서 3회 리뷰 시도 후에도 통과하지 못하거나 사람 판단이 필요하면 `needs-human` 이슈를 남기고 Discord로 알립니다.

## 현재 상태와 차이

| 단계 | 현재 상태 (근거) | 정비 단계 |
|---|---|---|
| 1 Spec 기획 | Codex 자동 승격만 자동화되어 있음(`scripts/loop-execute.mjs` Spec 승격). Claude `doc-planner`는 수동 호출용 | 유지 |
| 2 구현 페르소나 | 6단계 적용: 역할 문서 [백엔드](../standards/personas/backend-implementer.md)·[프론트](../standards/personas/frontend-implementer.md)를 두고, 실행기가 티켓 절(`plan.md`의 `### T<n>.`)·버그 이슈 글·반려 브랜치의 변경 경로로 골라 프롬프트 첫 줄에 "먼저 역할 문서 X를 읽어라"를 넣습니다. 둘 다 해당하거나 판단할 수 없으면 둘 다 넣습니다. Claude 폴백도 같은 프롬프트를 받습니다 | 6 (완료) |
| 3 한도 폴백 | 5단계 적용: 실행기가 Codex 한도·인증 오류를 감지하면 승인 없이 Claude CLI가 같은 작업 사본에서 이어서 구현합니다. 워커가 PR 본문에 `backend: claude-fallback`, PR에 `claude-fallback` 라벨을 붙입니다. 알림은 3단계 | 5 (완료), 3 |
| 4 자체 리뷰 | 실행기가 Claude CLI(`workers.claude.review`, 읽기 전용 `--permission-mode plan`)로 `base..HEAD` diff를 5점 척도로 리뷰합니다. 결과는 워커 상태 댓글에 남고 병합 판정은 PR 리뷰를 따릅니다. `JDSNACK_SELF_REVIEW_FIX=1`이면 지적을 Codex에 한 번 넘겨 수정 커밋을 만들고 다시 리뷰합니다. Claude CLI나 결과가 없으면 게시 전 검사로 진행합니다. | 4 (완료) |
| 5 PR 생성 | 워커가 게시 후 PR을 엽니다. 티켓·버그는 게시 전에 계약과 해당 문서 하네스를 검사하고 실패 시 Codex에 최대 두 번 수정을 요청합니다. | 1 (완료), #537 |
| 6~8 CI·리뷰·머지 | 목표와 같음. `codex/*` 브랜치만 대상. 5단계 적용: `queue_squash`가 `claude-fallback` 라벨 + `risk band: High-risk`인 PR은 자동 머지하지 않고 안내 댓글을 남깁니다. 실행기·워커 스크립트 변경도 `Workflow CI`(루프 테스트)를 돌립니다 | 5 (완료) |
| 9 반려·보고 | 2단계 적용: 리뷰 미통과 시 `codex-branch-review.yml`이 `리뷰 반려: <branch>` 이슈를 만들고(리뷰 원문 포함), PC의 loop-queue가 이를 `repair` 항목으로 큐에 넣어 워커가 같은 브랜치를 고쳐 다시 푸시합니다. 닫힌 반려 이슈가 3개면 다음 이슈는 `needs-human`으로 만들어 루프가 멈춥니다. 알림은 아직 없음: Discord 알림은 macOS Keychain에서만 webhook을 읽어 Windows에서 동작하지 않고, 리뷰 워크플로는 알림을 호출하지 않음 | 2 (완료), 3 |

## 정비 순서

각 단계는 PR 하나로 진행하고, 실제 이슈 한 건 또는 개발자 PC 실행으로 확인한 뒤 다음 단계로 넘어갑니다. 하네스 정비 PR은 Claude가 `claude/` 브랜치로 만들고 개발자가 머지합니다.

| 단계 | 내용 |
|---|---|
| 0 | 이 문서 작성, 폴백 PR 머지 규칙 모순 정리 |
| 1 | 워커가 게시 후 PR 자동 생성 |
| 2 | 리뷰 반려 시 `리뷰 반려` 이슈 생성 → 재수정 → 3회 실패 시 `needs-human` 이슈 |
| 3 | Discord webhook을 Windows·Actions에서 읽도록 변경, 리뷰·머지·폴백 단계 알림 연결 |
| 4 | 게시 전 Claude 자체 리뷰 |
| 5 | 한도 시 Claude 자동 폴백, 폴백 PR의 `High-risk` 머지 제외 |
| 6 | 백엔드·프론트 구현 페르소나와 실행기 라우팅 |
| 7 | 티켓 머지 후 `plan.md` 상태 미갱신, 실행 중 main 진행 시 게시 실패. 적용: 티켓 구현 프롬프트가 같은 PR에서 `plan.md`의 해당 티켓을 `completed`, 다음 티켓을 `ready`로 바꾸게 하고, loop-queue는 머지된 티켓 PR이 있으면 다시 배정하지 않고 경고합니다. main 진행 시 게시는 #354·#358에서 해결 |
