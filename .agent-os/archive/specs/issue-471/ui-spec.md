# GitHub 리뷰 표시

PR 작성자는 현재 head의 GitHub `review` check 요약과 같은 PR의 자동화 댓글에서 재사용 결과를 확인합니다.

- 재사용한 두 곳에 `변경 없음, 이전 리뷰(head abc1234) 재사용` 형식으로 표시합니다. `abc1234` 자리에는 실제로 모델 리뷰를 실행한 원본 head의 식별 가능한 SHA를 넣습니다. 연속 갱신에서도 최초 원본을 표시합니다.
- check 요약에서 현재 head와 재사용한 PASS 점수를 확인할 수 있습니다. 같은 head의 재실행에서는 기존 재사용 댓글을 유지하거나 갱신합니다.
- 전체 리뷰와 충돌 시 표시는 [기존 리뷰 실행 규칙](../../../operations/review-backend-fallback.md#중단-조건)과 [워커 운영 문서](../../../operations/loop-worker.md#워커-동작)를 따릅니다.
- 재사용 댓글에는 원본 모델 리뷰 head와 현재 base/head의 전체 SHA, 원본 모델 실행 ID 및 PASS 점수가 함께 표시됩니다. 같은 head의 재사용 게시를 재시도하면 기존 check와 자동화 댓글을 갱신합니다.
- 리뷰 워크플로에서 base 충돌을 감지하면 실행 요약에 `needs-human`과 충돌 사유를 표시하고 현재 head의 `review` check를 실패로 게시합니다.
