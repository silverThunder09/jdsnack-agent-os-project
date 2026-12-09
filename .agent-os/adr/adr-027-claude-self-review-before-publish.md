# 브랜치 게시 전에 Claude가 자체 리뷰한다

```yaml
id: adr-027-claude-self-review-before-publish
status: superseded
superseded_by: adr-033-self-review-without-fix-round
risk: Medium
author: Claude
approved_by: 개발자 (2026-12-09 PR #409 머지)
related_issues: "#409"
```

## Context

Codex 구현은 게시 직후 PR의 Codex 리뷰가 첫 검토였습니다. 반려되면 반려 이슈 → 워커 재수정 → CI 재실행까지 한 바퀴가 더 들었습니다(T1은 3/5 반려 후 한 바퀴를 더 돌았음). 구현자와 다른 모델이 게시 전에 한 번 보면 이 왕복을 줄일 수 있습니다.

## Decision

- 실행기가 티켓·버그·반려 수정 커밋을 게시하기 직전, 개발자 PC에서 Claude CLI를 읽기 전용(`--permission-mode plan`)으로 불러 `base..HEAD` diff를 5점 루브릭으로 리뷰합니다. 모델은 `backends.json`의 `workers.claude.review`를 따릅니다.
- PASS 4점 이상이면 그대로 게시합니다.
- 미달이면 지적사항을 untrusted data로 Codex에 한 번 넘겨 수정하고, 실행기가 커밋한 뒤 다시 리뷰하고 게시합니다. 수정은 1회로 제한합니다.
- Claude CLI가 없거나 실행·형식이 실패하면 "건너뜀"으로 기록하고 게시합니다.
- 병합 판정은 그대로 PR의 Codex 리뷰(`scripts/review-policy.json`의 `primaryReviewer`)가 합니다.

## Alternatives considered

- 기존 `review-backend-fallback.ps1` 재사용: PR 단위라 게시 전 단계에 맞지 않습니다.
- Actions에서 자체 리뷰: 러너 하위 프로세스 실패 문제가 있습니다.
- 수정 반복 무제한: Claude·Codex 사용량이 끝없이 늘 수 있습니다.

## Consequences

- 워커 상태 댓글에 자체 리뷰 결과가 한 줄로 남습니다.
- 자체 리뷰 통과가 PR 리뷰 통과를 보장하지는 않습니다. PR 412는 자체 리뷰를 통과했지만 PR 리뷰에서 여러 번 반려됐습니다.

## Verification

- `scripts/autonomous-spec-loop-test.sh`(통과, 미달 후 수정, 형식 없음), `scripts/loop-worker-test.sh`(상태 댓글)
