# 디스패처 운영 표시

운영자는 [Actions 디스패처](../../../../.github/workflows/autonomous-loop.yml)의 실행 결과와 [작업 이슈의 상태 댓글](../../../operations/loop-worker.md#워커-동작)에서 배정 상태를 확인합니다. 제품 화면은 [분석 화면 정본](../../../../docs/architecture/analysis-ui-spec.md)을 따릅니다.

- 빈 슬롯을 쓸 수 없으면 `no_action` 결과에서 정원 도달, 차단, 경로 겹침·미확인, 승격 진행 중 등 해당 사유를 확인할 수 있습니다. 경로가 겹칠 때는 관련 작업 항목과 경로를 확인할 수 있습니다.
- 정원 도달은 `work_item_active`에 현재 점유 수와 슬롯 수를, 작업 차단은 `work_item_blocked`에 이슈 번호를 표시합니다. `work_item_paths_overlap`에는 이슈 번호, 배정 후보 경로와 실행 중 경로가 표시됩니다. 경로 미확인은 `work_item_paths_unknown`, 승격 예약은 `spec_promotion_in_progress`로 표시합니다.
- 배정 확인이 끝나면 `enqueued` 결과와 Actions 요약에서 작업 종류와 실제 이슈 번호를 확인할 수 있습니다. 확인 시간이 초과되면 `needs_human` 결과와 Actions 요약에 작업 종류, 이슈 번호, `work_item_visibility_unconfirmed` 사유가 표시됩니다.
- Codex 주간 사용률로 정원이 낮아지면 Actions 요약에서 사용률, 기준과 유효 슬롯 수를 확인할 수 있습니다. 댓글 목록 조회가 실패하면 Actions 요약에서 조회 실패와 적용한 슬롯 수를 확인할 수 있습니다. 사용률 표시는 워커의 기존 상태 댓글을 사용합니다.
