# PR 피드백 감지기

## 목적

`codex/*` 브랜치에 새 PR 반려·CI 실패·리뷰 변경요청이 생겼는지 **한 번만 확인**하고, Codex 세션이 처리할 수 있는 JSON 이벤트를 출력합니다.

이 스크립트는 수정·커밋·푸시·머지를 수행하지 않습니다. 감지와 변경 실행을 분리해 중복 실행과 무인 파괴적 변경을 막습니다.

## 실행

```sh
./scripts/pr-feedback-detector.sh --branch codex/service-mvp-t2
```

기본값은 현재 Git 브랜치와 `gh repo view`의 저장소를 사용합니다. 외부 스케줄러나 Codex 호출기가 `actionable` 결과를 받은 경우 출력의 `prompt`를 다음 작업 입력으로 전달합니다.

```sh
set +e
event="$(./scripts/pr-feedback-detector.sh --branch codex/service-mvp-t2)"
code=$?
set -e

if [ "$code" -eq 10 ]; then
  printf '%s\n' "$event"
fi
```

## 감지 대상

- 열린 `리뷰 반려: codex/<branch>` 또는 `리뷰 후속: codex/<branch>` Issue
- PR 리뷰 결정 `CHANGES_REQUESTED`
- PR required check의 `FAILURE`, `CANCELLED`, `TIMED_OUT`, `ACTION_REQUIRED`, `STARTUP_FAILURE`
- PR 추가·삭제 변경량 합계가 기본 1,000줄을 초과한 경우

처리 우선순위는 required CI 실패, 반려 Issue, 리뷰 `CHANGES_REQUESTED`, 변경량 초과 순입니다. CI와 다른 피드백이 함께 있으면 CI 실패를 먼저 Codex에 전달하며, CI가 통과한 뒤 다음 이벤트에서 나머지 피드백을 처리합니다. 같은 사건을 반복 감지하지 않도록 `event_key`에 Issue 갱신 시각 또는 PR head SHA를 포함합니다. 상태 저장·중복 제거는 호출하는 스케줄러가 담당합니다.

CI 실패는 base 브랜치 보호 규칙의 required status check와 일치하는 항목만 감지합니다. 보호 규칙을 읽을 수 없으면 조용히 통과시키지 않고 `needs_human`을 반환합니다. 일시적으로 API를 읽을 수 없는 환경은 `PR_FEEDBACK_REQUIRED_CHECKS=check-a,check-b`로 명시할 수 있습니다. `ERROR` 상태도 실패로 처리합니다.

## 출력과 종료 코드

| 종료 코드 | `status` | 의미 |
|---:|---|---|
| 0 | `no_action` | 처리할 피드백 없음 |
| 10 | `actionable` | 같은 브랜치에서 수정할 피드백 발견 |
| 20 | `needs_human` | `gh` 인증·저장소·GitHub 조회 실패 |
| 2 | 해당 없음 | 인자가 잘못되어 실행하지 못함 |

`actionable` 결과에는 `event_type`, `event_key`, `branch`, `pr`, `issue`, `failed_checks`, `prompt`, `ci`, `rerun`을 포함합니다. `rerun`은 `--rerun-transient`로 판정한 경우에만 `{action, reason?, runs?}`이고 그 밖에는 `null`입니다. 감지 결과가 `diff_over_limit`이면 현재 base 기준으로 브랜치를 재정렬하고 관심사별 PR을 분리해야 합니다.

- `failed_checks[].category`는 `failure`(`FAILURE`·`ERROR`), `transient`(`CANCELLED`·`TIMED_OUT`·`STARTUP_FAILURE`), `action_required`, `review`(모델 리뷰 check, 기본 이름 `review`, `JDSNACK_REVIEW_CHECK_NAMES`로 변경) 중 하나입니다. `completedAt`, `workflowName`, `detailsUrl`도 함께 남깁니다.
- `ci`는 `no_action` 결과에도 들어가며 `{pr_number, head_sha, required_passed}`입니다. `required_passed`는 리뷰 check를 뺀 필수 check가 현재 head에서 모두 `SUCCESS`·`NEUTRAL`·`SKIPPED`일 때만 `true`입니다. 진행 중이거나 보고되지 않은 check가 있으면 `false`입니다.

## 필수 CI 실패 반려

[issue-508 Spec](../archive/specs/issue-508/api-spec.md)의 T1 경로입니다. `workflow_run` 완료 이벤트에서 감지 결과가 `ci_failed`이면 워크플로가 `scripts/file-review-rejection.sh --ci-event`를 runner 소유자 `gh` 로그인으로 실행합니다. 리뷰 반려와 같은 작성자이므로 디스패처가 신뢰하고, 이슈 생성 이벤트가 디스패처를 깨웁니다.

- 대상: 이 저장소에서 실행된 CI, 열린 같은 저장소 PR, `codex/*` 브랜치, `claude-fallback` 라벨 없음, 이벤트·실행·PR의 head SHA 일치, 실행의 PR 번호 일치입니다. 루프 배정은 신뢰된 작성자가 남긴 워커 상태 댓글(`- PR: <PR URL>`)이 있는 작업 항목의 디스패처 marker가 같은 브랜치를 가리킬 때만 인정합니다. 브랜치 이름·PR 본문·일반 댓글은 근거가 아닙니다.
- 일반 실패(`failure`)가 하나도 없으면 게시하지 않고 `deferred`로 끝납니다. 일시적 실패는 아래 재실행 경로가 먼저 처리합니다.
- 본문 첫 줄에 `<!-- jdsnack-ci-rejection pr=<N> head=<SHA> -->` 기록을 남기고 PR 링크, 전체 head SHA, 실패한 필수 check, 실행 링크, 실패 job·step·명령, 민감값을 지운 핵심 로그 최대 20줄, assertion 보존 지침을 표시합니다. 집계 check(`PR CI Gate`)는 같은 실행의 실패 job을 근거로 연결합니다. 조회하지 못한 항목은 실행 링크와 함께 조회할 수 없다고 적습니다.
- 같은 브랜치의 처리는 runner 호스트의 브랜치 잠금으로 직렬화합니다. 잠금은 bash noclobber(`O_EXCL`)로 만든 잠금 파일 하나이며 그 내용이 소유 PID입니다. 외부 `mkdir` 종료 코드에 의존하지 않고, 소유 프로세스가 사라졌거나 PID 없이 10분이 지난 잠금만 stale로 보고 제거합니다. 신뢰된 작성자의 열린·닫힌 반려 이슈 본문과 댓글 첫 줄 기록을 페이지 끝까지 읽어 같은 PR·head가 이미 있으면 다시 게시하지 않습니다. 열린 반려 이슈가 있으면 댓글로 갱신합니다. 게시 응답을 잃으면 기록을 다시 읽은 뒤 한 번만 재시도하고, 게시 직전에 PR head를 다시 확인합니다.
- 마지막 `jdsnack-ci-pass` 기록 이후 서로 다른 head의 CI 반려가 `JDSNACK_MAX_CI_REPAIRS`(기본 3)에 도달하면 다음 실패는 새 반려 없이 `jdsnack-ci-stop` 기록을 남깁니다. 열린 반려 이슈에는 `needs-human` 라벨을 붙여 디스패처 배정을 막고, [Needs-human 알림](needs-human-alerts.md)을 한 번 보냅니다. 같은 구간의 후속 이벤트는 기존 기록을 사용합니다.
- 감지 결과의 `ci.required_passed`가 `true`이면 `--ci-pass`가 현재 head를 확인한 뒤 진행 중인 CI 반려 구간이 있을 때만 `jdsnack-ci-pass` 기록을 남겨 연속 횟수를 0으로 되돌립니다. 리뷰 반려와 중복 이벤트는 횟수에 들어가지 않습니다.

## 일시적 실패 재실행과 운영 시간

[issue-508 Spec](../archive/specs/issue-508/api-spec.md#일시적-실패)의 T2 경로입니다. 워크플로는 이 저장소에서 실행된 `workflow_run` 완료 이벤트에만 `--rerun-transient`를 넘깁니다. 이 옵션이 없으면 감지기는 GitHub를 읽기만 합니다.

- 재실행 전에 열린 같은 저장소 PR, 같은 브랜치, `claude-fallback` 라벨 없음, 루프 배정(반려 경로와 같은 워커 상태 댓글·디스패처 marker 근거)을 확인합니다. 대상이 아니면 `rerun.action=skipped`와 사유만 남기고 재실행하지 않습니다.
- 현재 head에 일반 실패가 하나라도 있으면 재실행 없이 바로 `ci_failed`로 넘깁니다. 일반 실패 없이 `ACTION_REQUIRED`가 있으면 `ci_action_required`로 `needs_human`을 반환합니다.
- 일시적 실패만 있으면 check 링크의 Actions run ID별로 run을 읽어 판정합니다. run의 head가 현재 head와 다르면 `superseded`로 끝납니다. 진행 중이면 `pending`으로 완료 이벤트를 기다립니다. 첫 시도(`run_attempt=1`)가 끝났으면 runner 소유자 `gh` 로그인으로 run을 한 번 재실행하고 `requested`로 끝납니다. 같은 run의 중복 완료 이벤트는 `run_attempt`가 이미 2 이상이므로 다시 요청하지 않습니다.
- 재실행(`run_attempt>=2`)이 끝난 뒤에도 같은 head에서 일시적 실패가 남으면 그 check를 일반 실패(`category=failure`, `rerun_attempt`)로 바꿔 기존 반려 경로에 넘깁니다. 재실행이 통과하면 실패가 없어 반려하지 않습니다.
- run ID가 없거나 run을 읽지 못하면 `ci_run_unverifiable`, 재실행 요청이 거부되면 `ci_rerun_failed`로 `needs_human`을 반환하고 [Needs-human 알림](needs-human-alerts.md)에 실행 링크를 남깁니다.
- 재실행 시도 뒤의 실패에는 첫 시도의 완료 시각(`first_failed_at`)을 붙입니다. 반려 이슈를 만들거나 댓글로 갱신하면 워크플로가 `--measure-latency --event <감지 결과> --issue <N>`으로 GitHub가 기록한 실패 완료 시각과 같은 PR·head 반려 기록의 게시 시각 차이를 분 단위(`minutes`, 재실행이면 `minutes_from_first`)로 계산해 실행 요약의 `CI rejection latency`에 실행·이슈 링크와 함께 남깁니다. 기록을 찾지 못하면 `unmeasured`로 표시하고 값을 추정하지 않습니다.

## 운영 경계

- 감지기는 polling loop를 내장하지 않습니다. `.github/workflows/pr-feedback-detector.yml`의 CI 완료 이벤트는 `PR CI Router`의 `pull_request` 실행 및 `codex/*` head만 허용합니다. 성공·실패 모두 기존 현재 PR/head 검증에 연결합니다. main의 GHCR 게시와 독립 CI·컨테이너 수동 실행은 반려·재실행·연속 실패 초기화를 기동하지 않습니다. 리뷰·반려 Issue·수동 감지기 이벤트 계약도 유지합니다.
- 이벤트 workflow는 감지 결과를 요약만 하고 Codex를 실행하지 않습니다. self-hosted runner 서비스 안에서는 Codex가 띄우는 git·빌드 하위 프로세스가 시작되지 않기 때문입니다(Windows 0xc0000142, 2026-12-09 #401). `리뷰 반려` Issue 수정은 [루프 워커](loop-worker.md)가 담당합니다([PR 자동화 루프](pr-automation-loop.md)).
- Windows self-hosted workflow는 PowerShell에서 `jq.exe`를 찾고 그 경로를 `GITHUB_PATH`에 추가한 뒤 Git Bash를 시작합니다. runner의 Chocolatey 경로가 Git Bash의 기본 `PATH`에 빠져 감지와 자동수리가 중단되지 않도록 합니다.
- 임의 사용자가 로컬 runner에서 코드를 실행하지 못하도록 이슈·댓글·리뷰 이벤트는 `OWNER`, `MEMBER`, `COLLABORATOR` 작성자만 통과합니다.
- 열린 이슈에서 다음 작업을 고르는 일은 [루프 워커](loop-worker.md)의 Actions 디스패처(`scripts/loop-dispatcher.sh`)가 맡습니다. 특정 브랜치 하나만 감지하려면 `--branch codex/<branch>`를 넘깁니다.
- Codex가 push 오류를 설명만 하고 성공 종료할 수 있으므로, runner가 push를 최대 3회 재시도하고 원격 SHA를 검증합니다. 그래도 실패하면 workflow는 성공으로 표시하지 않고 `needs_human`으로 중단합니다. job에는 30분 timeout이 있어 무한 대기를 방지합니다.
- 감지기는 GitHub 상태만 읽습니다. 예외는 `--rerun-transient`의 Actions run 1회 재실행 요청뿐입니다. 코드 수정, 강제 push, PR 생성, 머지는 호출기가 별도 권한으로 수행합니다. 워크플로 토큰은 `actions: read`만 가지며 재실행은 runner 소유자 로그인으로 요청합니다.
- `needs_human`은 자동으로 실패를 숨기지 않고 인증·권한·외부 상태 문제를 사람에게 올립니다. [Needs-human Discord 알림](needs-human-alerts.md)이 설정돼 있으면 발생원·브랜치·사유·링크만 한 번 전송합니다.
- Codex 수정 작업은 기존 PR 규칙의 동일 브랜치·관련 테스트·업무 assertion 보존 규칙을 따릅니다.
- 감지기 계약 테스트는 별도 CI workflow 변경 PR에서 Docs Harness에 연결합니다.
