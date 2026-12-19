# 운영 화면 및 증거 표시 계약

JDSnack 제품 화면 변경은 없습니다. 운영자는 기존 GitHub Actions 실행 화면과 구현 PR 검증 기록을 사용합니다.

| 위치 | 표시 항목 |
|---|---|
| Autonomous Loop 실행 상세 | 실제 runner 이름, run/job 결과, 큐에 기록한 작업 항목 링크, 기존 `needs_human` 또는 `no_action` 결과 |
| PR Checks | 통합된 `Validate PR contract`, `PR CI Gate`, 기존 네 필수 check와 선택 검증의 정상 skip/실패/성공 |
| 리뷰 보고서 | [#507 근거 표시 계약](../issue-507/ui-spec.md)에 따라 확인된 통합 job의 출처와 경로 선택, 실제 실행·미확인 상태 표시 |
| main Actions 및 수동 실행 | publish 대상 main run에는 GHCR publish 결과, 수동 실행 화면에서는 기존 독립 CI·container 검사를 선택해 실행 및 결과 확인 |
| 구현 PR 검증 기록 | 디스패처 run·작업 항목, 이벤트 시각·job 시작·종료·대기와 실행 시간, 경쟁 상태, Router 전후 job 수, main publish/수동 run 링크, 과금 분 기준·항목별 절감·합계 및 목표 대비 차이 |

실행 환경·권한 문제나 관측 표본 부족으로 확인하지 못한 결과는 해당 사유와 함께 표시하며 후속 운영 기록에 연결합니다.
