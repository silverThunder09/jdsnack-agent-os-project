# 리뷰 반려 수정은 반려 이슈를 거쳐 PC 워커가 같은 브랜치에서 한다

```yaml
id: adr-026-review-repair-on-pc-worker
status: accepted
risk: Medium
author: Claude
approved_by: 개발자 (2026-12-09 PR #402 머지)
related_issues: "#400, #401, #402"
```

## Context

PR #400(T1)이 Codex 리뷰 3/5로 반려됐을 때, 반려 수정 워크플로(`pr-feedback-detector.yml`)는 Actions 러너 안에서 Codex를 실행하다 하위 프로세스가 모두 `0xc0000142`로 죽어 수정 없이 끝났습니다. 또 리뷰 미통과가 아무 작업 항목도 남기지 않아 재수정 고리가 끊겨 있었습니다.

## Decision

- 리뷰가 PASS 4점 미만이거나 `REQUEST_CHANGES`·`COMMENT`이면 `codex-branch-review.yml`이 리뷰 원문으로 `리뷰 반려: <branch>` 이슈를 만듭니다.
- 디스패처는 신뢰된 작성자의 반려 이슈를 버그보다 먼저 `repair` 항목으로 큐에 넣습니다.
- 워커가 같은 브랜치에 main을 합친 뒤 Codex로 수정하고, 실행기가 커밋해 fast-forward 푸시하고 반려 이슈를 닫습니다. 푸시가 CI와 리뷰를 다시 돌립니다.
- 같은 브랜치에서 닫힌 반려 이슈가 3개가 되면 다음 반려 이슈는 `needs-human`으로 만들고 루프가 건드리지 않습니다.
- `pr-feedback-detector.yml`은 감지만 하고 Codex를 실행하지 않습니다.

## Alternatives considered

- Actions 러너에서 계속 Codex 수정 실행: 러너 서비스 환경의 하위 프로세스 실패로 동작하지 않습니다.
- 반려 시 사람에게만 알림: 자동화 목표 흐름 9단계(재수정 고리)를 만족하지 못합니다.

## Consequences

- 2026-12-09 #401 반영 → 재리뷰 PASS 5/5 → PR #400 자동 머지로 고리가 처음 동작했습니다.
- 반려 수정 시도 횟수에 상한이 있어 같은 지적이 반복되면 개발자 판단으로 넘어갑니다(예: PR #412).

## Verification

- `scripts/file-review-rejection-test.sh`, `scripts/loop-dispatcher-test.sh` 2b, `scripts/loop-worker-test.sh` 2b, `scripts/autonomous-spec-loop-test.sh`(repair 실행)
