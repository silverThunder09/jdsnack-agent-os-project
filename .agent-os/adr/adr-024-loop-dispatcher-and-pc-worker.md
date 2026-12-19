# 자율 루프를 Actions 디스패처와 개발자 PC 상시 워커로 분리

```yaml
id: adr-024-loop-dispatcher-and-pc-worker
status: accepted
risk: Medium
author: Claude
approved_by: 개발자 (2026-12-03 Issue #283)
related_issues: "#283, #286, #297, #298"
```

## Context

자율 루프는 Actions job 하나가 다음 작업 선택부터 Codex 구현, 브랜치 게시까지 처리했습니다(self-hosted Windows 러너 + WSL). 한 시간 가까이 걸리는 AI 작업을 짧은 Actions job 안에서 돌리자 다음 문제가 반복됐습니다([#283](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/283)).

- 러너 서비스 계정에서 Codex 인증·PATH 탐색 실패
- `timeout-minutes: 45`로 큰 티켓이 중간에 끊김
- job이 끝나기 전에는 진행 상황이 보이지 않음
- concurrency 대기 슬롯이 1개라 대기 중인 루프 이벤트가 취소되어 사라짐
- 루프 상태가 러너 디스크에만 있어 재설치 시 유실

## Decision

- **Actions(디스패처)**: Windows `[self-hosted, jdsnack]`, 5분 timeout ([ADR-039](adr-039-ci-hosted-runner-minutes.md)에서 실행 위치를 변경). 다음 작업만 정해 GitHub 이슈를 `loop:queued` 작업 항목으로 만들고 끝납니다. 상태의 정본은 GitHub 이슈와 라벨입니다.
- **개발자 PC 워커**: Windows 작업 스케줄러가 로그온 시 시작하는 상시 프로세스입니다. 대기 항목 하나를 `loop:running`으로 가져가 개발자 계정의 Codex로 실행하고, 진행 상황은 이슈 상태 댓글 하나를 주기적으로 갱신합니다. 시간 제한이 없고, 시작·주기마다 origin/main으로 자기 사본을 갱신합니다.
- **리뷰·머지**: Actions가 맡습니다(`codex-branch-review.yml`).

운영 절차는 [루프 워커](../operations/loop-worker.md)와 [자동화 목표 흐름](../operations/automation-flow.md)이 정본입니다.

## Alternatives considered

- Actions 단일 job 유지 + timeout 연장: 진행 가시성·이벤트 유실·인증 문제는 그대로입니다.
- 클라우드 러너에서 Codex 실행: 개발자 계정 Codex 인증과 사용량을 그대로 쓰기 어렵습니다.

## Consequences

- 개발자 PC가 꺼져 있으면 구현이 멈춥니다. 디스패처는 `loop:blocked` 항목이 열려 있으면 새 작업을 배정하지 않으므로, 정지·재개는 워크플로 활성화와 `loop:blocked` 라벨로 합니다.
- 실패한 `[Loop]` 이슈를 닫으면 워커가 해당 작업 사본을 지우므로, 결과물을 재사용하려면 이슈를 연 채로 다시 `loop:queued`로 돌립니다.
- self-hosted Actions 러너(서비스) 안에서는 Codex 하위 프로세스(git·python·gradle)가 `0xc0000142`로 죽기 때문에, 명령을 실행하는 Codex 작업은 모두 워커가 맡습니다([ADR-026](adr-026-review-repair-on-pc-worker.md)).

## Verification

- PR [#286](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/286) 이후 워커 실운영(2026-12-05 첫 티켓 게시 성공), `scripts/loop-dispatcher-test.sh`, `scripts/loop-worker-test.sh`
