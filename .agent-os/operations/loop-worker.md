# 자율 루프 워커 (PC loop-run: 작업 고르기 + 실행)

자율 루프의 작업 고르기와 실행은 개발자 PC 한 곳에서 돕니다. 설계 배경은 [#283](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/283)과 얇은 루프 7단계([ADR-050](../adr/adr-050-loop-queue-on-pc.md))를 따릅니다.

| 부분 | 실행 위치 | 하는 일 |
|---|---|---|
| 작업 고르기 | 개발자 PC의 loop-run이 `JDSNACK_LOOP_QUEUE_SECONDS`(기본 120초, 0이면 끔)마다, 그리고 항목이 끝난 직후 [loop-queue.sh](../../scripts/loop-queue.sh)를 실행 | 현재 저장소와 이슈 상태로 다음 작업을 정해 작업 항목으로 표시하고 끝납니다. Codex를 호출하지 않습니다. |
| 워커 | 개발자 PC, Windows 작업 스케줄러 → WSL의 Linux Node.js ([loop-run.mjs](../../scripts/loop-run.mjs)) | 빈 슬롯마다 `loop:queued` 항목 하나를 가져가 개발자 계정의 `gh`·Codex 로그인으로 [loop-execute.mjs](../../scripts/loop-execute.mjs) `--decision-file`을 실행합니다. 슬롯은 따로 돌아 한 슬롯이 일하는 중에도 다른 슬롯이 새 항목을 집습니다. 기본 용량은 1슬롯입니다. |
| 리뷰·머지 | 기존 Actions | 변경 없음 ([PR 자동화 루프](pr-automation-loop.md)) |

## 작업 항목

- 작업 항목은 GitHub 이슈입니다. 버그(`dispatch_issue`)는 원래 이슈를, 티켓(`dispatch_codex`)과 Spec 승격(`promote_spec`)은 loop-queue가 만든 `[Loop] ...` 이슈를 씁니다.
- 실행할 결정은 `<!-- jdsnack-loop-item:<base64 JSON> -->` 표식에만 있습니다. 표식은 저장소 소유자(PC의 loop-queue가 쓰는 `gh` 로그인)와 예전 Actions 디스패처(`github-actions[bot]`)가 쓴 것만 믿습니다. 워커는 다른 작성자의 표식을 무시하고 해당 항목을 `loop:failed`로 둡니다.
- 상태 라벨: `loop:queued` → `loop:running` → `loop:done` / `loop:failed` / `loop:blocked`. 실패에는 `needs-human`도 붙습니다(한도 중단은 자동 재개라 붙지 않음).
- loop-queue는 열린 `loop:queued`·`loop:running` 이슈를 번호 기준으로 합쳐 슬롯 정원을 적용합니다. 열린 `loop:blocked`는 신규 배정을 중단합니다. 정원은 loop-run의 `JDSNACK_LOOP_SLOTS`(설치 스크립트 `-Slots`, 기본 1)를 그대로 씁니다.

## loop-queue 운영 확인

- loop-queue 출력은 `worker.log`에 `queue:` 접두어로 남습니다. 큐 판단 JSON(`enqueued`, `no_action`, `needs_human`)과 사유를 여기서 봅니다. 종료 코드가 0이 아니면 `queue exited with N` 줄이 함께 남습니다.
- 결정 엔진의 상태(받아들인 Feature 이슈 후보)는 실행마다 임시 파일(`JDSNACK_LOOP_ENGINE_STATE`)에 두고 끝나면 지웁니다. 오래 사는 워커 clone에는 한 실행의 판단이 다음 실행으로 남지 않습니다. 예전 Actions checkout과 같은 동작입니다.
- 수동 확인은 WSL에서 `source <LoopHome>/worker.env && bash "$JDSNACK_LOOP_REPO/scripts/loop-queue.sh" --repo "$JDSNACK_LOOP_REPO"`입니다. `--apply` 없이 실행하면 판단만 출력하고 아무것도 바꾸지 않습니다.

## loop-queue 결정 순서

1. `loop:running` 항목의 워커 상태 댓글이 30분 넘게 갱신되지 않았으면 `needs-human` 라벨과 안내 댓글을 한 번 남깁니다. 재할당은 하지 않습니다.
2. 2슬롯 설정이면 저장소 소유자의 워커 상태 댓글에서 가장 최근의 유효한 주간 사용률을 확인합니다. 기준(`JDSNACK_LOOP_CODEX_WEEKLY_THRESHOLD`, 기본 80)을 초과하면 유효 정원을 1로 낮춥니다. 정원이 찼거나 차단 이슈가 열려 있으면 `no_action`을 기록합니다.
3. 신뢰된 반려 이슈를 우선 확인하고, 그다음 `codex-auto`가 붙은 열린 `[Bug]` 중 완료·실패 라벨과 게시 브랜치가 없는 가장 오래된 이슈를 확인합니다. 두 종류 모두 단독으로 배정합니다.
4. `codex-auto`가 붙은 열린 `[Feature]` 이슈를 후보로 넣고 [결정 엔진](../../scripts/autonomous_spec_loop.py)으로 활성 Spec별 준비 티켓이나 승격을 고릅니다. 두 번째 항목은 배정 표식의 변경 경로를 확인해 겹치지 않을 때 배정합니다. 열린 Spec 작업 항목이나 열린 `automation/spec-*` PR이 승격 자리를 예약합니다.

승격을 시도할 때 열린 Spec 작업 항목과 열린 승격 PR이 없으면 남은 `automation/spec-*` 브랜치를 고아로 기록합니다. 같은 slug의 고아가 있어도 실행기는 새 UTC 시각 접미사를 붙여 승격합니다.

- 가장 최근 닫힌 같은 저장소·같은 head 브랜치의 PR이 머지되지 않은 채 닫힌 지 24시간 이상이고 브랜치가 PR의 head 커밋을 여전히 가리킬 때 `--apply`에서 GitHub ref를 삭제합니다. 연결 PR이 없거나, 최근 PR이 머지됐거나, 브랜치가 이동한 경우에는 브랜치를 보존합니다.
- 결과 JSON의 `orphaned_spec_branches`에는 `branch`, `pull`(닫힌 PR 번호 또는 `null`), `cleanup`(`retained`, `eligible`, `deleted`, `lookup_failed`, `delete_failed`)을 기록합니다. 정리 실패 후에도 승격을 계속 판단합니다. 고정 브랜치명을 쓰는 `codex/*` 티켓은 기존에 게시된 작업을 보호하기 위해 같은 브랜치의 재배정을 차단합니다.

이벤트 내용이 아니라 매번 현재 상태로 다시 판단하므로, 한 번 건너뛴 실행이 있어도 할 일이 사라지지 않습니다. 이슈 라벨이나 main이 바뀐 뒤에는 늦어도 다음 주기(기본 120초)에 반영됩니다.

티켓과 Spec 승격은 생성 직전에 같은 키의 열린 작업 이슈나 완료 이슈가 있는지 확인합니다. 버그와 반려 수리는 신뢰된 배정 댓글에서 같은 키를 찾으면 이슈를 직접 조회합니다. 열린 이슈에 작업 상태 라벨과 `needs-human`이 모두 없으면 기존 댓글을 재사용해 `loop:queued`를 복구합니다. 이슈가 닫혔거나 해당 라벨이 이미 있으면 `no_action`입니다. 새 배정과 복구 후에는 이슈 목록과 필요한 경우 댓글 목록에서 반영을 확인하고, 정원이 남으면 상태를 다시 읽어 다음 배정을 판단합니다. 조회 시간이 초과되면 작업 종류와 이슈 번호가 포함된 `needs_human`을 반환합니다.

## 머지된 티켓의 완료 기록 복구

- loop-queue는 첫 미완료 티켓이 `ready` 또는 `in-progress`로 남아 있으면 티켓 브랜치 조회보다 먼저 GitHub에서 머지된 PR을 확인합니다. 모든 티켓은 완료이고 Feature 상태만 남았으면 마지막 티켓 PR을 확인합니다. 근거로 삼는 PR은 이 저장소의 정확한 `codex/<spec-slug>-<ticket>` 브랜치에서 이 저장소의 `main`에 머지된 PR입니다.
- 중간 티켓은 추적성 표의 해당 티켓에 연결된 AC가 모두 체크되어야 합니다. 마지막 티켓과 Feature 완료는 `acceptance-criteria.md`의 모든 AC가 체크되어야 합니다. `plan.md`의 `- 남은 완료 조건:` 항목은 자동 완료를 막습니다. 미완료 AC 또는 확인할 수 없는 증거가 있으면 출력에 Spec·티켓·머지 PR·사유를 남기고 `needs_human`(종료 코드 20)을 반환합니다. #481의 브라우저 검증처럼 대기 중인 조건을 완료한 뒤 수용 기준과 남은 조건을 갱신하면 다음 실행에서 재평가합니다.
- 완료 조건이 확인되면 일반 티켓 슬롯에 계획서 갱신 작업을 배정합니다. 워커는 최신 `main`에서 머지 커밋의 포함 여부와 수용 기준을 재확인하고, `plan.md`에서 티켓을 완료 처리합니다. 의존성이 충족된 첫 후속 티켓을 준비 상태로 바꾸거나, 마지막 티켓이면 Feature 구현 상태를 완료로 바꿉니다.
- 갱신 PR은 `codex/plan-sync-<원본 PR 번호>`에서 표준 CI·리뷰·머지 게이트를 거칩니다. 같은 키 또는 열린 갱신 PR은 중복 배정하지 않습니다. 갱신 PR이 머지되면 중간 티켓은 다음 준비 티켓으로 진행하고, 완료된 Feature는 기존 승격 절차가 적격 후보를 선택할 때 보관합니다. 설계 근거는 [ADR-038](../adr/adr-038-reconcile-merged-spec-tickets.md)에 있습니다.

## loop-run 실행기 (#627, ADR-048)

- 예약 작업은 `loop-run.mjs --loop`를 실행합니다. `--loop`는 워커 clone을 `origin/main`으로 갱신하고 그 clone의 `loop-run.mjs --serve`를 띄웁니다. `--serve`는 `JDSNACK_LOOP_POLL_SECONDS`(기본 60초)마다 feedback scan·loop-queue(간격이 지났거나 항목이 막 끝났을 때)·작업 사본 정리·한도 재개를 하고 빈 슬롯을 채웁니다. 수동 확인은 `--once`(빈 슬롯을 한 번 채우고 끝날 때까지 기다림)입니다.
- 슬롯은 한 프로세스 안에서 따로 돕니다. 슬롯 1이 긴 티켓을 도는 중에 들어온 항목도 슬롯 2가 다음 주기에 집습니다(#604). 중단된 `loop:running` 항목은 남은 커밋이 있으면 빈 슬롯이 게시하고, 없으면 곧바로 다시 대기열에 넣습니다.
- 워커 clone은 모든 슬롯이 쉴 때만 갱신합니다. 갱신으로 HEAD가 바뀌면 `--serve`가 종료하고 `--loop`가 새 코드로 다시 띄웁니다.
- WSL 사용자당 실행기는 하나입니다. `~/.local/state/jdsnack-loop/guards/worker-mode.guard`를 배타 잠금하므로 두 번째 실행기는 바로 끝납니다.
- 상태 댓글, 라벨, `state/item-N.json`·`blocked-N.resume`, 슬롯 잠금 폴더(`worker.lock`·`worker-slot-N.lock`)와 로그 이름은 아래 "워커 동작"을 따릅니다.
- 재설치 배수는 `loop-run.mjs`에 SIGTERM을 보냅니다. 실행기는 새 작업을 집지 않고 실행 중 항목을 끝낸 뒤 종료하며, 설치 스크립트는 그때까지 기다립니다.
- 각 항목은 [loop-execute.mjs](../../scripts/loop-execute.mjs)의 독립 Node 프로세스에서 구현과 게시를 함께 처리합니다. [ADR-049](../adr/adr-049-loop-execute-node-publish.md)
- Linux Node.js는 설치 스크립트가 [install-loop-node.sh](../../scripts/install-loop-node.sh)로 `~/.local/share/jdsnack-loop/node-v24.19.0`에 받습니다(공식 SHASUMS256 확인). WSL에 `curl`·`tar`·`xz`·`sha256sum`이 필요합니다.
- 예전 bash 워커·실행기·게시기와 Actions 디스패처는 7단계에서 지웠습니다. 되돌리려면 그 PR을 revert하고 설치 스크립트를 다시 실행합니다. [ADR-050](../adr/adr-050-loop-queue-on-pc.md)

## 워커 동작

- 시작할 때와 60초마다 워커 clone을 `origin/main`으로 갱신합니다. 상시 폴러 자체를 새 코드로 교체할 때는 아래 재설치 절차를 사용합니다.
- 티켓·버그 항목에서 Codex는 커밋하지 않고 변경을 작업 사본에 남깁니다(Windows Codex 샌드박스는 `.git`에 쓸 수 없음). 실행기는 스테이징한 변경을 `git diff --cached --check`로 검증하고, 티켓은 `feat(<spec>): <티켓> 구현`으로 커밋해 게시합니다.
- 티켓·버그 게시 전에 최신 `origin/main`을 가져옵니다. `main`이 앞서면 작업 브랜치에 합치고 공백 검사와 변경 경로에 따른 백엔드 `gradlew test`, 프론트 `npm ci`와 `npm run test`를 다시 실행합니다. `powershell.exe`와 `wslpath`를 사용할 수 있는 WSL에서는 Windows의 `gradlew.bat`와 `npm`을 씁니다. 검증 중 `main`이 전진하면 최대 세 번까지 반영과 검증을 반복합니다.
- 최신 기준에서 `pr-contract-test.sh --local`로 PR 제목·본문과 Git의 변경 경로·커밋 제목을 검증합니다. 문서 하네스 대상 변경에는 `docs-harness.sh --worker`도 실행합니다. 추적성 표 밖에 있는 요구사항 ID를 포함한 문서 오류와 테스트 실패는 게시를 막습니다. 단 다른 하네스 검증이 모두 통과하고 WSL의 Windows 프로필 테스트가 #418 오류를 보고한 경우에는 경고를 남깁니다.
- 계약 또는 문서 하네스가 실패하면 검사 메시지와 함께 Codex에 최대 두 번 수정을 요청합니다. Codex는 작업 사본과 PR 본문에 수정 내용을 남기고, 제목을 바꿔야 할 때는 `.jdsnack-commit-title`에 새 제목을 씁니다. 실행기는 제목을 바꿀 때 게시 전 커밋의 변경을 한 커밋으로 모아 새 제목으로 기록합니다. 재검사도 실패하면 사본과 원인을 보존합니다. 통과하면 최종 본문의 `수행한 테스트`에 검사 결과와 횟수를 기록하고, 검증한 브랜치를 create-only로 게시해 원격 SHA를 확인합니다.
- 버그는 `fix(<scope>): <이슈 제목 요약> (#<번호>)`으로 커밋합니다. 변경 경로에 따라 `backend`, `frontend`, `loop`(`scripts/`), `ci`(`.github/`)를 쓰고, 해당 범위가 없거나 여러 개면 `repo`를 씁니다. 이슈 제목에서 `[Bug]`를 제거한 뒤 계약에 맞지 않거나 완성된 제목이 200자를 넘으면 요약에 `버그 수정`을 씁니다. PR 계약과 같은 제목 검증을 통과해야 커밋하며, 제목 생성에 실패하면 `bug_commit_title_unavailable` 사유로 작업 사본을 보존하고 `needs-human`으로 멈춥니다.
- 항목마다 이슈 댓글 하나를 만들어 시작 → 5분마다 진행(경과 시간, 새 커밋 수, 변경 파일 수) → 종료를 같은 댓글에 덮어씁니다. 세 상태 줄에 해당 실행의 슬롯 번호를 표시합니다.
- 티켓·버그 항목이 종료 코드 0으로 끝나도 게시된 브랜치가 없으면(실행기가 `no_action`을 낸 경우 등) 완료로 보지 않고 `loop:failed` + `needs-human`으로 남깁니다. 상태 댓글 첫 줄에 실행기 결과 사유를 적습니다. 완료로 닫으면 loop-queue가 같은 티켓을 계속 새로 배정하기 때문입니다.
- 슬롯의 파일 잠금을 얻은 워커만 그 슬롯의 잔여 워커·실행기 잠금을 지웁니다. 이슈별 파일 잠금을 획득한 뒤 현재 `loop:running`인 항목만 복구합니다. 살아 있는 슬롯과 그 실행기는 파일 잠금을 유지합니다. 남은 작업 사본의 재게시(`--resume-worktree`)는 슬롯 잠금 안에서만 실행되므로 실행기 잠금(`.autonomous-loop.lock`)을 새로 잡지 않습니다.
- 성공하면 `loop:done`으로 갱신하고 `[Loop]` 이슈를 닫습니다. 티켓·버그는 로컬에서 검증한 제목과 본문으로 `main` 대상 PR을 엽니다. Codex가 만든 `.jdsnack-pr-body.md`는 커밋 전에 작업 사본에서 꺼내 보관하고, 버그 본문에는 검사 전에 `Closes #<번호>`를 넣습니다. 상태 댓글에 PR 링크를 남기고, 다음 주기를 기다리지 않고 loop-queue를 바로 다시 실행합니다.
- 같은 브랜치의 열린 PR은 로컬에서 검증한 제목과 본문이 모두 일치할 때 재사용합니다. 최초 실행과 중단 후 복구에서 불일치하거나 검증된 내용으로 PR을 확인·생성하지 못하면 `loop:failed`와 `needs-human`을 붙입니다. 기존 PR과 로컬 검증 파일을 보존하고 상태 댓글의 로그에 실패 사유를 남깁니다. 로컬 검증 파일이 없는 반려 수정 등은 기존 PR 링크를 사용합니다.
- 리뷰 반려 수리에서는 충돌 난 병합을 작업 사본에 남기고 모델에 충돌 경로와 리뷰 지적을 함께 전달합니다. Git이 남긴 수정본이나 바이너리를 그대로 유지할 때 모델은 `.jdsnack-repair-keep.json`에 유지할 충돌 경로를 JSON 배열로 기록합니다. 실행기는 목록을 확인해 스테이징 전에 제거하고, 편집이나 유지 결정이 없는 충돌 경로와 남은 충돌 표식을 검사합니다. 실행기는 병합 커밋을 만든 뒤 변경 경로에 해당하는 백엔드·프론트 테스트를 통과하면 같은 PR 브랜치에 일반 푸시합니다. 게시 전 `main`이 전진하면 최대 세 번 더 합치고 검증합니다. 충돌을 해결한 결과는 전체 리뷰를 받습니다. [ADR-062](../adr/adr-062-repair-main-merge-conflicts.md)
- 충돌 해결 중 Codex 재시도와 Claude 폴백이 한도·로그인 문제로 끝나면 `loop:blocked`를 기록합니다. 일반 수리와 같은 기준으로 재개 시각을 정하고, 대기 후 기존 PR 브랜치에서 수리를 다시 실행합니다.
- 실패하면 `loop:failed`와 `needs-human`을 붙이고 종료 코드, 보존한 작업 사본과 로그 마지막 40줄을 남깁니다. 커밋 전 공백 검사, 수리 중 충돌 해결·모델 실행·재병합 한도, `main` 반영 후 테스트와 게시 전 계약·하네스 검사 실패 사유는 상태 댓글 첫 줄에 표시합니다. 수리 중 충돌 해결이 실패하면 미완료 병합을 작업 사본에 보존합니다. 티켓·버그 최초 게시에서 충돌하면 병합을 중단합니다.
- Codex 실행 방식(#615, [ADR-042](../adr/adr-042-codex-app-server-transport.md)): Windows 워커는 `codex exec` 대신 [codex-app-server-run.mjs](../../scripts/codex-app-server-run.mjs)를 Windows `node.exe`(`JDSNACK_NODE_BIN`으로 바꿀 수 있음)로 실행해 `codex app-server` 턴을 돌립니다. 이렇게 만든 대화는 Codex 데스크톱 앱 최근 목록에 `[루프] <브랜치>` 이름으로 남습니다. app-server가 시작되지 않으면(종료 코드 75) 그 턴만 exec로 다시 실행합니다. 되돌리려면 `worker.env`에 `export JDSNACK_CODEX_TRANSPORT=exec`를 넣습니다.
- 앱에서 도는 세션에 말 걸기(#679, [ADR-058](../adr/adr-058-shared-codex-app-server.md)): 루프는 `ws://127.0.0.1:47631`의 Codex 서버에서 턴을 돌리고, 없으면 [codex-shared-server.ps1](../../scripts/codex-shared-server.ps1)로 띄웁니다. 앱을 "Codex (Loop)" 바로가기로 열면 같은 서버에 붙어, 도는 `[루프]` 세션에 메시지를 보낼 수 있습니다.
  - 바로가기 만들기(한 번): Windows에서 `powershell -ExecutionPolicy Bypass -File <LoopHome>\repo\scripts\codex-shared-server.ps1 -InstallShortcut`
  - 앱에서 턴을 멈추면 루프는 10분 동안 다음 메시지를 기다립니다. 없으면 항목을 실패로 처리합니다.
  - 루프는 턴이 끝난 시점의 파일을 커밋합니다. 그 뒤 앱에서 고친 내용은 PR에 자동으로 올라가지 않습니다.
  - 서버에 연결할 수 없으면 루프가 자기 app-server로 실행합니다. 끄려면 `worker.env`에 `export JDSNACK_CODEX_SHARED_PORT=0`을 넣습니다. 서버 로그는 `%TEMP%\codex-shared-server.err`입니다.
- Codex 샌드박스([ADR-051](../adr/adr-051-loop-codex-mxc-sandbox.md)): Windows `codex.exe`는 `windows.sandbox="mxc"`로 실행합니다. 옛 unelevated 샌드박스에서는 node 자식 프로세스가 `spawn EPERM`으로 막혀 Playwright를 돌릴 수 없었습니다. 바꾸려면 `worker.env`에 `export JDSNACK_CODEX_WINDOWS_SANDBOX=elevated`(빈 값이면 `config.toml`)를 넣습니다.
- Codex 사용량(#350): 실행기는 구현·버그·반려 수정 Codex 실행이 끝나면(실패해도) 그 실행의 Codex 세션 기록(`%USERPROFILE%\.codex\sessions`, `JDSNACK_CODEX_SESSIONS_DIR`·`CODEX_HOME`으로 바꿀 수 있음)에서 작업 사본 경로가 같은 세션만 골라 `codex usage: calls=… input=… cached=… output=… total=…` 한 줄을 로그에 남깁니다. 워커는 이 줄을 상태 댓글에 "Codex 사용량: 호출 N회, 토큰 xM (입력 중 캐시, 출력)"으로 옮깁니다. 호출 수는 세션의 서로 다른 누적 토큰 값 개수입니다. 기록을 못 찾으면 "확인 못함"과 사유를 남기고 실행은 그대로 진행합니다. 티켓 간 비교에는 [#503 측정 기록](codex-command-wait-measurement.md)의 표본과 기준값을 사용합니다.
- Codex 한도: 같은 세션 기록의 마지막 `rate_limits`(플랜 전체 기준)에서 5시간·주간 창의 사용 비율과 초기화 시각을 `codex limits: primary=사용%,창(분),초기화epoch secondary=…`로 남기고, 워커는 상태 댓글에 "Codex 한도: 5시간 N% 사용 (MM-DD HH:MM KST 초기화), 주간 N% 사용 (…)"으로 옮깁니다. 10080분 주간 창에 초기화 Unix 시각이 있으면 같은 댓글에 `<!-- jdsnack-loop-codex-weekly:사용률,초기화epoch -->` 표식을 추가합니다. loop-queue는 저장소 소유자 계정이 작성한 댓글의 표식만 사용합니다.
- 에이전트 규칙(#617, ADR-043): Codex·Claude에게 주는 규칙(명령 대기, 테스트 범위, PR 본문·커밋 형식, 작업별 절차)의 정본은 [루프 에이전트 작업 규칙](loop-agent-guide.md)입니다. 프롬프트는 읽을 절 이름과 실행마다 달라지는 값만 담고, 가이드가 없는 예전 브랜치에는 실행기 사본을 붙입니다.
- 테스트 범위(#350): 구현은 관련 테스트만 돌리고 전체 검증은 마지막에 한 번, 반려·자체 리뷰 수정은 고친 파일의 검증만 돌립니다. 게시 전 실행기의 재검증과 PR CI가 전체를 다시 확인합니다(#427 수정에서 스크립트·문서만 고치는데 전체 테스트와 반복 진행 확인으로 58회·4.8M 토큰을 쓴 뒤 바꿈). 세부는 가이드의 테스트 범위 절입니다.
- 명령 대기(#503): 실행 세션이 반환되면 한 번에 120~300초를 기다리고 실행 중일 때만 같은 세션을 다시 기다립니다. 세부는 가이드의 명령 대기 절입니다.
- Claude 자체 리뷰([자동화 목표 흐름](automation-flow.md) 4단계): 티켓·버그·반려 수정 커밋을 게시하기 직전에 실행기가 Claude CLI로 읽기 전용 리뷰를 합니다. CLI는 `CLAUDE_BIN` → PATH의 `claude`/`claude.exe` → `%USERPROFILE%\.local\bin\claude.exe` → Claude 데스크톱 앱의 `claude-code\<버전>\claude.exe` 순으로 찾습니다. 결과와 관계없이 게시하고, 미통과여도 Codex 수정은 하지 않습니다(PR 리뷰 반려 때 한 번 수정, `JDSNACK_SELF_REVIEW_FIX=1`이면 예전처럼 게시 전 수정 1회). 상태 댓글에 "Claude 자체 리뷰: 통과/미통과/건너뜀"과 점수가 남습니다. `JDSNACK_CLAUDE_SELF_REVIEW=0`이면 끕니다. 시간 제한은 `JDSNACK_CLAUDE_REVIEW_TIMEOUT`(기본 1200초).
- Codex·Claude 한도·로그인 오류(로그 마지막 60줄 기준, 소스·diff 속 단어는 무시): `loop:blocked`. 워커는 한도 응답의 재시도 시각(Codex `try again at …`, Claude `|<epoch>`, 읽지 못하면 60분 뒤)을 `state/blocked-<번호>.resume`에 적고 그 시각이 지나면 `loop:queued`로 되돌려 남은 작업 사본으로 이어갑니다. 그동안 워커와 loop-queue는 새 항목을 진행하지 않습니다. 개발자가 직접 붙인 `loop:blocked`는 재개 파일이 없어 라벨을 지울 때까지 멈춰 있습니다. 이 상태는 [Worker 모델 배정](worker-backends.md)의 outage 판정 근거입니다.
- loop-queue는 같은 티켓 키의 열린 작업 항목이나 완료 항목이 있으면 `ticket_work_item_already_exists`를 반환합니다. 실패한 티켓을 다시 돌리려면 그 이슈에서 `loop:failed`·`needs-human`을 지우고 `loop:queued`를 붙이거나, 이슈를 닫아 loop-queue가 새 항목을 만들게 합니다.
- 재배정된 티켓·버그에는 같은 작업의 깨끗한 사본에 남은 커밋을 재사용합니다. 새 티켓 이슈로 배정되어도 이전 이슈의 신뢰된 표식과 티켓 키·브랜치가 일치하면 그 사본을 찾습니다. 워커가 중간에 멈춘 항목도 다음 주기에 같은 방식으로 복구합니다. 보존 커밋은 최신 `main` 기준으로 재검증한 뒤 게시합니다. 이 재검증의 프론트 테스트는 PC 부하로 느린 UI 테스트가 Vitest 기본 5초를 넘기지 않도록 테스트당 30초(`JDSNACK_FRONTEND_TEST_TIMEOUT_MS`)를 줍니다. PR CI는 기본 제한 시간으로 다시 돌립니다. 중단된 항목에 복구할 커밋이 없으면 다시 대기열에 넣으며, 실행이 세 번 중단되면 `loop:failed`로 기록합니다.
- 작업 사본 정리: 매 주기 시작 시 `[Loop]` 이슈가 닫혔거나 `loop:done`인 항목의 `.codex\worktrees\item-<번호>` 사본을 지우고, 같은 경로에 원격 주소만 가진 빈 저장소를 남깁니다(ADR-056, Codex 앱이 세션을 프로젝트 밑에 계속 보여 주는 데 필요). 게시한 사본은 그 브랜치의 PR이 열려 있는 동안 코드를 남겨 Codex 세션을 이어 쓸 수 있게 하고, PR이 머지되거나 닫히면 정리합니다(ADR-058). 삭제 전에 Windows 프로세스의 명령줄에서 해당 사본 또는 그 하위 경로를 가리키는 절대 경로 인수를 찾아 종료합니다. 예를 들어 `item-12`를 정리할 때 `item-120`의 프로세스와 파일은 유지합니다. 실패·차단 항목의 사본은 복구용으로 이슈가 닫힐 때까지 남깁니다. 티켓 브랜치는 사본 안에만 있으므로 사본과 함께 사라지고, 원격 브랜치는 GitHub 저장소 설정 "Automatically delete head branches"로 머지 시 삭제합니다.
- 로그는 `%LOCALAPPDATA%\jdsnack-loop\logs\`에 남습니다. 주기 로그는 `worker.log`이며 항목 로그는 단일 모드에서 `item-<번호>-*.log`, 병렬 모드에서 `item-<번호>-slot-N-*.log`입니다.

## 설치·중지·재개 (개발자 PC, 한 번)

WSL에 `git`, `jq`, `python3`, `base64`, `flock`(util-linux)과 Node.js를 받기 위한 `curl`, `tar`, `xz`, `sha256sum`이 필요합니다. Windows에는 로그인한 `gh`와 Codex, 재검증에 필요한 Java 17·Node.js·npm을 준비합니다.

```powershell
# 저장소 루트에서
powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1
# Codex 경로를 직접 지정할 때
powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1 -CodexPath "C:\...\codex.exe"
# 중지·제거
powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1 -Uninstall
```

- 작업은 `conhost.exe --headless`로 창 없이 실행되고, 워커는 `SIGHUP`을 무시하므로 터미널 창을 닫아도 꺼지지 않습니다. 작업 등록 방식이 바뀌면 설치 스크립트를 다시 실행합니다(기존 clone 재사용).
- 설치 스크립트는 `%LOCALAPPDATA%\jdsnack-loop\repo`에 워커 전용 clone을 만들고, 로그온 시 시작·실패 시 1분 후 재시작·5분마다 꺼져 있으면 다시 시작(절전·WSL 종료로 워커가 끝난 경우, 실행 중이면 건너뜀)·시간 제한 없음으로 `JDSnack Loop Worker` 작업을 등록합니다. 토큰은 저장하지 않고 매 주기 `gh auth token`으로 읽습니다.
- 재설치하면 기존 예약 작업의 트리거를 비활성화하고, 기본 WSL 배포판에서 설치 경로와 관계없이 기존 JDSnack 폴러를 일시 정지합니다. 배수 대상은 실행 스크립트에 `JDSNACK_LOOP_HOME`과 `JDSNACK_LOOP_REPO` 설정 선언이 있는 워커와 부트스트랩·러너 사본입니다. 진행 중인 JDSnack `--once` 주기가 결과와 상태 댓글 기록을 마치면 폴러를 종료합니다. 배수 후 예약 작업 상태를 다시 조회해 여전히 `Running`이면 중지한 뒤 새 작업을 등록합니다. 작업이 이미 `Ready` 상태이거나 배수 중 또는 상태 조회 직후 종료된 경우에도 등록을 진행합니다. 그 외 정리 오류가 발생하면 등록을 중단합니다.
- 배수, 예약 작업 상태 재조회 또는 중지에 실패하면 설치 전 활성화돼 있던 예약 작업을 다시 활성화하고 최초 오류를 보고합니다. 자동 복구에도 실패하면 경고에 나온 `Enable-ScheduledTask -TaskName 'JDSnack Loop Worker' -TaskPath '\'`를 PowerShell에서 실행해 기존 작업의 예약 실행을 복구할 수 있습니다.
- 실패 항목 재시도: 이슈에서 `loop:failed`(와 `needs-human`)를 지우고 `loop:queued`를 붙입니다. 버그와 반려 수리 이슈도 같은 절차로 기존 배정 표식을 재사용합니다.
- 중단 해제: `loop:blocked` 라벨을 지웁니다.

### 루프 멈춤 알림

`JDSnack Loop Watchdog` 예약 작업이 5분마다 [loop-watchdog.ps1](../../scripts/loop-watchdog.ps1)로 `state\queue-scan.last`를 확인합니다. 10분 넘게 갱신되지 않은 상태가 두 번 연속이면 한 번 알리고, 다시 돌면 한 번 더 알립니다([ADR-060](../adr/adr-060-loop-stop-watchdog.md)).

```powershell
# 감시만 등록할 때 (워커 설치 스크립트도 함께 등록함)
powershell -ExecutionPolicy Bypass -File <LoopHome>\repo\scripts\loop-watchdog.ps1 -LoopHome <LoopHome> -Install
# Slack webhook 등록(입력한 주소는 화면에 보이지 않음)과 시험 알림
powershell -ExecutionPolicy Bypass -File <LoopHome>\repo\scripts\loop-watchdog.ps1 -LoopHome <LoopHome> -SetWebhook
powershell -ExecutionPolicy Bypass -File <LoopHome>\repo\scripts\loop-watchdog.ps1 -LoopHome <LoopHome> -TestAlert
```

- webhook을 등록하지 않으면 Windows 알림만 표시합니다. 주소는 `<LoopHome>\watchdog-webhook.txt`에 그 Windows 사용자만 풀 수 있게 암호화해 저장합니다.
- WSL이 응답하지 않으면 `wsl --shutdown` 뒤 워커 작업을 다시 시작합니다. WSL의 다른 작업과 Docker 컨테이너도 꺼집니다. 멈춤 한 번에 한 번만 시도하고, 약 15분 뒤에도 돌아오지 않으면 다시 알립니다. WSL이 응답하면 끄지 않고 `worker.log` 확인을 안내합니다.
- 일부러 멈출 때는 `JDSnack Loop Worker` 예약 작업을 비활성화합니다. 그동안에는 알리지 않습니다. `JDSNACK_LOOP_QUEUE_SECONDS`를 0이나 600 이상으로 두면 기록이 늦어져 잘못 알리므로 감시도 `-Uninstall`로 끕니다.
- 멈춤·복구와 전송 실패는 `logs\watchdog.log`에 남습니다. PC가 꺼져 있거나 절전 중이면 알리지 못합니다.

### 슬롯 설정

- 기본값과 `-Slots 1`은 기존 경로인 `state/worker.lock`과 `state/executor`로 한 항목을 처리합니다.
- 2슬롯 적용 전에 실행 중인 항목이 없는지 이슈의 `loop:running`과 `worker.log`에서 확인합니다. Windows에서 4174·4175가 비어 있는지, Codex 로그인과 병렬 검증에 필요한 메모리·디스크 여유를 확인합니다.
- 저장소 루트에서 `powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1 -Slots 2`를 실행해 다시 등록합니다. 설치기는 `worker.env`에 `JDSNACK_LOOP_SLOTS=2`를 기록하고 WSL 워커가 시작할 때 읽습니다. 수동 `--once`에서는 같은 환경 변수를 직접 지정합니다. 1슬롯으로 되돌릴 때는 같은 절차에서 `-Slots 1`을 사용합니다.
- loop-queue도 같은 `JDSNACK_LOOP_SLOTS`로 정원을 정하므로 다른 곳에서 맞출 값은 없습니다. 예전 Actions 저장소 변수 `JDSNACK_LOOP_SLOTS`·`JDSNACK_LOOP_CODEX_WEEKLY_THRESHOLD`는 더 읽지 않습니다. 배정은 `worker.log`의 `queue:` 줄과 워커 상태 댓글에서 확인합니다.
- 주간 기준을 바꿀 때는 `worker.env`에 `export JDSNACK_LOOP_CODEX_WEEKLY_THRESHOLD=<0~100>`을 넣습니다. 기본값 80에서 주간 사용률이 80%를 초과하면 신규 배정 정원이 1로 내려갑니다. 이미 대기·실행 중인 항목은 그대로 진행합니다. 유효한 주간 기록이 없으면 설정된 슬롯 수를 사용합니다.
- 병렬 슬롯 N은 `state/worker-slot-N.lock`, `state/executor-N`, `gradle/slot-N`을 사용합니다. Playwright 포트는 슬롯 1이 4174, 슬롯 2가 4175입니다. 실행과 게시 전 재검증에는 같은 환경을 전달하며 WSL은 `WSLENV`로 Windows에 Gradle 경로와 포트를 전달합니다. 작업 사본은 설치 폴더의 `.codex/worktrees/item-<번호>/`에 있습니다. Codex 데스크톱 앱은 이 경로 모양을 보고 루프 세션을 저장소 프로젝트 밑에 묶으므로 이름을 바꾸지 않습니다([ADR-055](../adr/adr-055-loop-worktrees-under-codex-path.md)).
- `--once`는 빈 슬롯마다 새 항목을 최대 하나 배정하고 자신이 시작한 실행이 끝나면 종료합니다. `loop:blocked`가 열려 있으면 두 슬롯의 신규 배정을 모두 멈춥니다. 기존 실행은 끝까지 진행합니다. 자동 재시도 시간이 되면 대기열로 돌려보내며, 수동으로 차단을 해제하려면 해당 항목의 `loop:blocked`를 제거합니다.
- 예약 작업과 같은 기본 WSL 배포판·사용자로 띄운 수동 워커는 `~/.local/state/jdsnack-loop/guards`의 모드·슬롯·큐·이슈 잠금을 공유합니다. `-LoopHome`이 달라도 슬롯 수가 유지됩니다. 워커는 이슈 잠금을 잡은 뒤 라벨을 다시 확인하고, 실행이나 복구가 끝날 때까지 같은 잠금을 유지합니다.
- 중단 뒤 다음 주기는 파일 잠금이 풀린 슬롯의 잔여 상태와 해당 슬롯의 실행기 잠금을 회수합니다. `.guard` 파일 자체는 잠금의 기준으로 남겨 둡니다. 이슈 잠금이 남아 있는 항목은 실행·복구·정리에서 건너뜁니다. 복구 결과와 배정 번호는 각 이슈의 기존 상태 댓글에서 확인합니다.

### #535 재설치 및 중복 처리 회귀

| 요구사항 | 수용 기준 | 테스트 시나리오 |
|---|---|---|
| REQ-535-01 기존 워커 교체와 작업 보존 | AC-535-01 기존 JDSnack 폴러와 예약 작업이 끝난 뒤 새 작업을 등록하고, 예전 경로의 작업 사본과 다른 프로젝트의 동명 프로세스를 보존합니다. 예약 작업이 이미 `Ready`이거나 배수 중 자체 종료돼도 새 작업을 등록합니다. 정리 오류로 등록을 중단하면 이전 활성 상태를 복구하고, 복구 실패 시 수동 명령을 안내합니다. | TC-535-01 [설치 대역](../../scripts/install-loop-worker-test.ps1)으로 홈 변경, 실행 중인 작업의 중지 순서, `Ready` 상태와 자체 종료 후 등록을 확인합니다. 배수·중지 오류 시 등록 중단과 활성 상태 복구, 기존 작업이 없거나 이미 비활성인 경우의 상태 보존, 복구 실패 시 수동 명령과 최초 오류를 확인합니다. [loop-run 회귀](../../scripts/loop-run-test.sh)에서 재설치 배수가 실행 중 항목을 끝낸 뒤 실행기를 종료하는지 확인합니다(예전 bash 워커 회귀는 7단계에서 삭제). |
| REQ-535-02 설치 경로 공통 슬롯 제한 | AC-535-02 슬롯이 차면 다른 홈의 워커가 다음 항목을 실행하지 않습니다. | TC-535-02 두 슬롯을 점유한 뒤 다른 홈에서 실행해 대기 항목과 실행 기록을 확인합니다. |
| REQ-535-03 항목별 단일 실행 | AC-535-03 두 슬롯이 같은 대기 목록을 받으면 실행기를 한 번 호출합니다. | TC-535-03 두 슬롯에 같은 대기 목록을 반환하고, 실행 중 다른 홈에서 복구를 시도한 뒤 실행 기록과 최종 라벨을 확인합니다. |
| REQ-535-04 제거 절차 호환 | AC-535-04 기존 작업 중지·등록 해제·폴러 종료 순서를 유지합니다. | TC-535-04 설치 대역에서 `-Uninstall` 호출 순서를 확인합니다. |

## 범위 밖

- 워커는 항목을 집기 전에 [루프 피드백](loop-feedback.md) `scan`을 `JDSNACK_LOOP_FEEDBACK_SECONDS`(기본 300초, 0이면 끔)마다 한 번 돌려 열린 루프 PR의 필수 CI 실패를 반려 이슈로 남기고 일시적 실패를 한 번 재실행합니다. 상태 파일은 `state/feedback-seen`, 결과는 워커 로그의 `feedback:` 줄입니다. 리뷰 `CHANGES_REQUESTED`와 변경량 초과는 감지만 하고 자동 수정하지 않습니다.
