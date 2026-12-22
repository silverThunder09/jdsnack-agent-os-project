# 루프 피드백 (loop-feedback)

## 목적

리뷰 반려와 필수 CI 실패를 같은 브랜치의 수리 이슈(`리뷰 반려: codex/<branch>`)로 되돌립니다. 얇은 루프 5단계에서 `file-review-rejection.sh`와 `pr-feedback-detector.sh`를 `scripts/loop-feedback.sh` 하나로 합쳤습니다([ADR-047](../adr/adr-047-loop-feedback-connector.md)).

이 스크립트는 코드 수정·커밋·푸시·머지를 하지 않습니다. 이슈·댓글을 남기고 일시적 CI 실패를 한 번 재실행할 뿐이며, 수리는 [루프 워커](loop-worker.md)가 합니다.

## 실행

| 모드 | 하는 일 | 부르는 곳 |
|---|---|---|
| `file --pr N --report FILE --decision D --score S` | 통과하지 못한 리뷰를 반려 이슈로 남깁니다. 수리 3회가 끝났으면 `needs-human`으로 남깁니다. | `codex-branch-review.yml`의 `file_rejection_issue` job |
| `file --ci-event FILE ...` / `file --ci-pass ...` | 필수 CI 실패를 반려 이슈로 남기거나, 통과 기록으로 CI 연속 횟수를 0으로 되돌립니다. | `scan` |
| `detect [--branch codex/...] [--rerun-transient]` | Codex 브랜치 하나를 한 번 확인해 JSON 이벤트를 냅니다. | `scan`, 사람이 직접 |
| `scan [--state FILE]` | 이 저장소의 열린 `codex/*` PR(`needs-human` 라벨 제외)마다 `detect --rerun-transient`를 돌리고, CI 실패면 `file --ci-event`, 필수 CI 통과면 `file --ci-pass`를 부릅니다. | 루프 워커, 기본 5분마다 |

```sh
./scripts/loop-feedback.sh detect --branch codex/service-mvp-t2
GITHUB_REPOSITORY=owner/repo ./scripts/loop-feedback.sh scan --state /tmp/feedback-seen
```

`detect`의 기본값은 현재 Git 브랜치와 `gh repo view`의 저장소입니다. `scan`은 PR마다 결과 JSON 한 줄을 내고, 같은 PR·head·결과(`ci_failed`/`ci_passed`)를 상태 파일에 적어 다시 게시하지 않습니다. `deferred`나 조회 실패는 적지 않아 다음 scan에서 다시 봅니다. GitHub의 기록 marker가 정본이고 상태 파일은 API 호출을 줄이는 용도입니다.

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

[issue-508 Spec](../archive/specs/issue-508/api-spec.md)의 T1 경로입니다. `scan`에서 감지 결과가 `ci_failed`이면 `file --ci-event`를 워커의 개발자 `gh` 로그인으로 실행합니다. 리뷰 반려와 같은 작성자이므로 디스패처가 신뢰하고, 이슈 생성 이벤트가 디스패처를 깨웁니다.

- 대상: 이 저장소의 PR, 열린 같은 저장소 PR, `codex/*` 브랜치, `claude-fallback` 라벨 없음, 이벤트·실행·PR의 head SHA 일치, 실행의 PR 번호 일치입니다. 루프 배정은 신뢰된 작성자가 남긴 워커 상태 댓글(`- PR: <PR URL>`)이 있는 작업 항목의 디스패처 marker가 같은 브랜치를 가리킬 때만 인정합니다. 브랜치 이름·PR 본문·일반 댓글은 근거가 아닙니다.
- 일반 실패(`failure`)가 하나도 없으면 게시하지 않고 `deferred`로 끝납니다. 일시적 실패는 아래 재실행 경로가 먼저 처리합니다.
- 본문 첫 줄에 `<!-- jdsnack-ci-rejection pr=<N> head=<SHA> -->` 기록을 남기고 PR 링크, 전체 head SHA, 실패한 필수 check, 실행 링크, 실패 job·step·명령, 민감값을 지운 핵심 로그 최대 20줄, assertion 보존 지침을 표시합니다. 집계 check(`PR CI Gate`)는 같은 실행의 실패 job을 근거로 연결합니다. 조회하지 못한 항목은 실행 링크와 함께 조회할 수 없다고 적습니다.
- 같은 브랜치의 처리는 호스트의 브랜치 잠금으로 직렬화합니다(리뷰 job과 워커가 같은 PC에서 돕니다). 잠금은 bash noclobber(`O_EXCL`)로 만든 잠금 파일 하나이며 그 내용이 소유 PID입니다. 외부 `mkdir` 종료 코드에 의존하지 않고, 소유 프로세스가 사라졌거나 PID 없이 10분이 지난 잠금만 stale로 보고 제거합니다. 신뢰된 작성자의 열린·닫힌 반려 이슈 본문과 댓글 첫 줄 기록을 페이지 끝까지 읽어 같은 PR·head가 이미 있으면 다시 게시하지 않습니다. 열린 반려 이슈가 있으면 댓글로 갱신합니다. 게시 응답을 잃으면 기록을 다시 읽은 뒤 한 번만 재시도하고, 게시 직전에 PR head를 다시 확인합니다.
- 마지막 `jdsnack-ci-pass` 기록 이후 서로 다른 head의 CI 반려가 `JDSNACK_MAX_CI_REPAIRS`(기본 3)에 도달하면 다음 실패는 새 반려 없이 `jdsnack-ci-stop` 기록을 남깁니다. 열린 반려 이슈에는 `needs-human` 라벨을 붙여 디스패처 배정을 막고, [Needs-human 알림](needs-human-alerts.md)을 한 번 보냅니다. 같은 구간의 후속 이벤트는 기존 기록을 사용합니다.
- 감지 결과의 `ci.required_passed`가 `true`이면 `--ci-pass`가 현재 head를 확인한 뒤 진행 중인 CI 반려 구간이 있을 때만 `jdsnack-ci-pass` 기록을 남겨 연속 횟수를 0으로 되돌립니다. 리뷰 반려와 중복 이벤트는 횟수에 들어가지 않습니다.

## 일시적 실패 재실행과 운영 시간

[issue-508 Spec](../archive/specs/issue-508/api-spec.md#일시적-실패)의 T2 경로입니다. `scan`은 이 저장소의 PR에만 `--rerun-transient`를 넘깁니다. 이 옵션이 없으면 `detect`는 GitHub를 읽기만 합니다.

- 재실행 전에 열린 같은 저장소 PR, 같은 브랜치, `claude-fallback` 라벨 없음, 루프 배정(반려 경로와 같은 워커 상태 댓글·디스패처 marker 근거)을 확인합니다. 대상이 아니면 `rerun.action=skipped`와 사유만 남기고 재실행하지 않습니다.
- 현재 head에 일반 실패가 하나라도 있으면 재실행 없이 바로 `ci_failed`로 넘깁니다. 일반 실패 없이 `ACTION_REQUIRED`가 있으면 `ci_action_required`로 `needs_human`을 반환합니다.
- 일시적 실패만 있으면 check 링크의 Actions run ID별로 run을 읽어 판정합니다. run의 head가 현재 head와 다르면 `superseded`로 끝납니다. 진행 중이면 `pending`으로 다음 scan을 기다립니다. 첫 시도(`run_attempt=1`)가 끝났으면 runner 소유자 `gh` 로그인으로 run을 한 번 재실행하고 `requested`로 끝납니다. 다음 scan에서는 `run_attempt`가 이미 2 이상이므로 다시 요청하지 않습니다.
- 재실행(`run_attempt>=2`)이 끝난 뒤에도 같은 head에서 일시적 실패가 남으면 그 check를 일반 실패(`category=failure`, `rerun_attempt`)로 바꿔 기존 반려 경로에 넘깁니다. 재실행이 통과하면 실패가 없어 반려하지 않습니다.
- run ID가 없거나 run을 읽지 못하면 `ci_run_unverifiable`, 재실행 요청이 거부되면 `ci_rerun_failed`로 `needs_human`을 반환하고 [Needs-human 알림](needs-human-alerts.md)에 실행 링크를 남깁니다.
- 재실행 시도 뒤의 실패에는 첫 시도의 완료 시각(`first_failed_at`)을 붙입니다. 반려 이슈를 만들거나 댓글로 갱신하면 `scan`이 `detect --measure-latency --event <감지 결과> --issue <N>`으로 GitHub가 기록한 실패 완료 시각과 같은 PR·head 반려 기록의 게시 시각 차이를 분 단위(`minutes`, 재실행이면 `minutes_from_first`)로 계산해 결과 JSON의 `latency`에 실행·이슈 링크와 함께 남기고, 워커 로그(`feedback:` 줄)에 기록됩니다. 기록을 찾지 못하면 `unmeasured`로 표시하고 값을 추정하지 않습니다.

## 운영 경계

- `scan`은 워커가 항목 사이에 부르므로, 워커가 긴 항목을 처리하는 동안에는 다음 scan이 그 항목이 끝난 뒤에 돕니다. 그동안 다른 PR의 일시적 실패 재실행과 CI 반려가 늦어질 수 있습니다. 6단계 `loop-run`에서 다시 정합니다.
- 이전에는 `.github/workflows/pr-feedback-detector.yml`이 CI 완료·리뷰·이슈·댓글 이벤트마다 self-hosted runner에서 감지기를 돌렸습니다. CI 실패 경로 말고는 요약만 남겼고, 이벤트마다 실행이 쌓여 5단계에서 없앴습니다.
- `needs-human` 라벨이 붙은 PR은 개발자가 맡은 것이라 `scan`이 건너뜁니다. 라벨을 지우면 다음 scan부터 다시 봅니다.
- `detect`의 needs-human 알림 source 이름은 기존 알림 중복 키를 유지하려고 `pr-feedback-detector` 그대로입니다.
