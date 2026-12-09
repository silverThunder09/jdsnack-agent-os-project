# 게시 전 자체 리뷰가 미달이어도 수정 없이 게시한다

```yaml
id: adr-033-self-review-without-fix-round
status: accepted
risk: Light
author: Claude
approved_by: 개발자 (2026-12-10 결정)
supersedes: adr-027-claude-self-review-before-publish
related_issues: "#419, #430"
```

## Context

[ADR-027](adr-027-claude-self-review-before-publish.md)은 게시 전 Claude 자체 리뷰가 미달이면 지적을 Codex에 한 번 넘겨 고친 뒤 게시하게 했습니다. 실제 운영에서는 이 수정이 PR의 Codex 리뷰와 같은 일을 두 번 하면서 Codex 실행만 하나 더 썼습니다. #419 버그는 구현과 자체 리뷰 수정에 Codex 36회 호출·2.4M 토큰을 썼고, 5시간 한도의 22%p를 썼습니다. 수정 전후 자체 리뷰 점수는 3/5로 같았고, PR 리뷰도 3/5로 반려했습니다.

## Decision

- 실행기는 게시 직전 Claude 자체 리뷰를 그대로 실행하고 결과를 상태 댓글에 남깁니다.
- 미달이어도 Codex 수정 없이 게시합니다. 수정은 PR 리뷰가 반려했을 때 반려 이슈로 한 번만 합니다.
- `JDSNACK_SELF_REVIEW_FIX=1`이면 ADR-027처럼 게시 전 수정 1회를 다시 켭니다.
- 그 밖의 ADR-027 결정(읽기 전용 실행, 모델, CLI 없으면 건너뜀, 병합 판정은 PR 리뷰)은 유지합니다.

## Alternatives considered

- 자체 리뷰 자체를 끄기: Claude 사용량만 들고 Codex 토큰은 그대로라 효과가 같지만, 상태 댓글에서 미리 위험 신호를 볼 수 없게 됩니다.
- 수정 단계를 유지: 항목마다 Codex 실행이 하나 더 들어 한도 소진이 빨라집니다.

## Consequences

- 항목당 Codex 실행이 최대 한 번 줄어듭니다.
- 자체 리뷰가 미리 잡을 수 있던 문제가 PR 리뷰 반려로 넘어가 반려 한 바퀴가 늘 수 있습니다.

## Verification

- `scripts/autonomous-spec-loop-test.sh`(기본값은 미달이어도 수정 없이 게시, `JDSNACK_SELF_REVIEW_FIX=1`이면 수정 1회), `scripts/loop-worker-test.sh`(상태 댓글 문구)
