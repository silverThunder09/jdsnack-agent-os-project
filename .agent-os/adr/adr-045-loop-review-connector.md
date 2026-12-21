# ADR-045 PR 리뷰 스크립트를 loop-review 하나로 합치기

- 상태: `accepted`
- 결정일: 2026-12-21
- 근거: [Issue #621](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/621), [ADR-041](adr-041-review-rules-from-documents.md)

## 맥락

리뷰 워크플로는 `reuse-pr-review.ps1`, `review-backend-fallback.ps1`, `complete-review-approval.ps1`을 차례로 불렀고, 세 스크립트가 `pr-check-policy.ps1`과 `review-risk.ps1`을 다시 불렀습니다. 리뷰 한 건을 따라가려면 파일 다섯 개를 오가야 했습니다. 얇은 루프 구조 4단계로 리뷰 연결부를 하나로 모읍니다.

## 결정

- 리뷰 연결부는 `scripts/loop-review.ps1` 하나입니다. `-Step Reuse`는 main만 바뀐 PR의 이전 리뷰를 재사용하고, `-Step Review`는 Claude 리뷰(안 되면 Codex 대행)를 돌려 결과를 남기며, `-Step Approve`는 리뷰한 head의 게이트를 다시 확인하고 Squash auto-merge를 큐에 넣습니다.
- 워크플로 job과 필수 리뷰 check 이름은 그대로입니다. 리뷰 job과 승인 job이 다른 단계를 부르므로 리뷰와 승인의 권한 분리는 유지됩니다. 계약 테스트는 파일 안의 Review 부분에 승인·머지 명령이 없는지 계속 검사합니다.
- 경로 선택 check의 skip 허용 목록(`Test-SuccessfulConditionalPrCheckSkip`)은 이 파일 안에 둡니다.
- `review-risk.ps1`은 pre-push 훅 묶음과 `pr-review-gate.sh`도 쓰는 독립 계산기라 따로 둡니다. 훅 묶음을 정리할 때 함께 정합니다.
- 리팩터(4a)와 리뷰 규칙 변경(#589·#588, 4b)은 PR을 나눕니다.

## 결과

- 리뷰 흐름이 파일 하나(위험도 계산기 제외)에 모였고, 테스트 파일도 `loop-review-review-test.ps1`, `loop-review-approve-test.ps1`, `loop-review-reuse-test.ps1`로 이름을 맞췄습니다.
- 줄 수는 거의 그대로입니다(약 2,870줄에서 약 2,950줄). 설계안의 500~700줄 추정은 재확인 검사를 빼는 것을 전제로 했지만, 리뷰 job과 승인 job 사이의 head·check 재확인은 머지 직전 변경을 막는 장치라 남겼습니다. 더 줄이는 것은 실제 운영에서 겹치는 검사를 확인한 뒤 따로 다룹니다.
