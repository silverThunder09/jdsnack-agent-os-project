# Codex 한도·인증 오류 시 Claude가 자동으로 이어서 구현한다

```yaml
id: adr-028-claude-fallback-on-codex-limit
status: accepted
risk: High
author: Claude
approved_by: 개발자 (2026-12-09 폴백 규칙 결정, PR #410 머지)
related_issues: "#341, #342, #410"
```

## Context

Codex가 한도·로그인 문제로 멈추면 루프는 `loop:blocked`로 서서 개발자가 올 때까지 진행하지 않았습니다. 2026-12-08 Codex 한도 소진 때는 개발자가 매번 Claude에 리뷰·작은 버그 수정을 수동으로 맡겼습니다(#341, #342). 문서(CLAUDE.md)와 [Worker 모델 배정](../operations/worker-backends.md) 사이에는 폴백 PR 자동 머지 여부가 서로 다르게 적혀 있었습니다.

## Decision

- Codex가 0이 아닌 코드로 끝나고 출력 마지막 60줄이 한도·인증 문구(`usage limit`, `rate limit`, `insufficient_quota`, `429`, `401`, `not logged in` 등)이면, 승인 대기 없이 같은 작업 사본에서 Claude CLI(`workers.claude.implementation-fallback`, `--permission-mode acceptEdits`, 허용 도구 제한)가 같은 프롬프트로 이어서 구현합니다. 다른 실패는 폴백하지 않습니다.
- 폴백 PR에는 본문 `backend: claude-fallback`과 `claude-fallback` 라벨을 붙입니다.
- 폴백 PR이 위험도 `High-risk`이면 리뷰 점수와 관계없이 자동 머지하지 않고 개발자가 직접 머지합니다. 그 외에는 PASS 4점 이상과 필수 게이트 통과 시 자동 머지합니다(`codex-branch-review.yml`의 `queue_squash`).
- Codex 가용성이 확인되면 다음 티켓부터 Codex로 돌아갑니다.

## Alternatives considered

- 한도 시 정지 유지: 개발자 부재 중 루프가 멈춥니다.
- 폴백 PR 전부 사람 머지: 낮은 위험 변경까지 막혀 자동화 이점이 줄어듭니다.
- 폴백 PR도 무조건 자동 머지: 구현자와 리뷰 기준이 달라진 상태의 고위험 변경을 사람 확인 없이 넣게 됩니다.

## Consequences

- 폴백 전환 알림(자동화 목표 흐름 3단계)은 아직 연결되지 않았습니다.
- 백엔드·프론트 구현 페르소나(`.agent-os/standards/personas/`)는 Codex와 Claude 폴백이 같은 프롬프트로 받습니다.

## Verification

- `scripts/autonomous-spec-loop-test.sh`(한도 문구 실패 → Claude 폴백, 일반 실패는 폴백 없음), `scripts/loop-worker-test.sh`(PR 본문·라벨·상태 댓글)
