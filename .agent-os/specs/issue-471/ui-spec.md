# PR 리뷰 운영 표시

운영자는 GitHub PR의 `review` check 요약과 자동 리뷰 댓글에서 재사용 여부를 확인합니다. 제품 화면은 [분석 UI 정본](../../../docs/architecture/analysis-ui-spec.md)을 따릅니다.

- 재사용 시 두 위치에 예를 들어 “변경 없음, 이전 리뷰(head `abc1234`) 재사용”을 표시합니다. `abc1234`는 실제 reviewer가 검토한 커밋의 단축 SHA입니다. check는 현재 head에 연결되며, 연속 갱신에서도 재사용 안내의 head는 원래 리뷰를 가리킵니다.
- 같은 PR과 현재 head 조합으로 재실행하면 기존 재사용 안내 댓글을 유지하거나 갱신합니다. 전체 리뷰와 갱신 충돌은 [기존 리뷰 보고 흐름](../../operations/review-backend-fallback.md)과 [머지 운영](../../operations/merge-rules.md)을 따릅니다.
