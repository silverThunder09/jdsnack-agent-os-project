# 수용 기준

| ID | 완료 조건 |
|---|---|
| AC-01 | 디스패처가 `[self-hosted, jdsnack]` 및 Windows Git Bash 환경에서 trusted main의 스크립트를 실행합니다. Python·gh·jq와 필요한 셸 유틸리티가 정상 동작하며 현재 권한·trusted marker, 5분 timeout, 동일 concurrency 그룹 및 실행 중 취소 금지 조건을 유지합니다. 허용되지 않은 Issue·댓글 작성자는 job을 시작하지 않고 Codex는 호출하지 않습니다. |
| AC-02 | 변경된 디스패처가 실제 Windows 러너에서 다음 작업 항목을 `loop:queued`로 기록한 실행 링크와 해당 작업 이슈를 1건 이상 확보합니다. 이벤트→job 시작 대기와 job 실행 시간을 PR에 기록하고 경쟁 상태를 평가합니다. 대기로 루프 진행이 눈에 띄게 지연되는 경우 별도 라벨의 경량 러너 등록 및 운영 절차가 문서화됩니다. |
| AC-03 | PR CI Router의 `detect`·`pr_contract` 역할이 하나의 job으로 실행되어 동일 경로 조건의 PR에서 실행 job 수가 기존보다 줄어듭니다. 기존 4개 필수 check 이름과 `Validate PR contract`, `PR CI Gate`, workflow 이름이 유지되고 경로 감지·계약 검증의 누락·실패·취소 또는 선택 CI 실패 시 게이트가 성공하지 않습니다. 정상적인 경로 선택에 따른 생략은 기존 방식으로 처리됩니다. |
| AC-04 | 경로 선택 출력과 동일 run·attempt의 artifact/job/step을 신뢰된 정의로 검증하는 리뷰 근거 계약이 통합 job에 맞게 작동합니다. 이전 정의의 PR, 새 정의의 PR 및 잘못된 출처의 fixture를 처리하며 실패·미실행·확인 불가 결과를 실행 성공 근거로 채택하지 않습니다. 기존 리뷰·승인·재사용 계약과 CI 실패 반려·재시도 회귀가 통과합니다. |
| AC-05 | main push에서 Backend CI, Frontend CI, Docs Harness가 자동 실행되지 않으며 Container Flow의 중복 build/health 및 Compose smoke job도 실행되지 않습니다. 작업 범위별 PR 사전 검증과 실제 strict 보호 설정이 확인되고, 기존 publish 대상의 main push에서 `Publish images to GHCR`이 성공한 PR의 검사 이후 독립적으로 실행되어 두 이미지의 `latest`와 merge SHA 태그 게시 및 prod compose pull 검증을 완료합니다. |
| AC-06 | 세 독립 CI workflow 및 Container Flow의 검증 job은 `workflow_dispatch`로 실행 가능합니다. 수동 검증은 이미지 publish를 실행하지 않습니다. PR CI Router 완료 이벤트가 기존 리뷰·복구로 연결되고, main push의 publish 또는 수동 main 검사는 PR 반려 이슈를 만들지 않습니다. |
| AC-07 | 각 변경 티켓에서 `scripts/workflow-ci-test.sh`와 대응 계약 테스트가 통과합니다. 최초 구현 PR에서 ADR과 결정 색인을 추가하고 이후 구현 PR에서 해당 ADR을 변경 결과와 맞춥니다. 각 PR에서 영향받은 운영 정본을 갱신하고 실행 근거를 추적성에 연결합니다. |
| AC-08 | PR에 변경 전 주 약 1,330분의 기준, 각 절감 항목의 건수·분 단위 계산, 변경 후 추정치 및 주 약 800분 이하 목표 대비 차이를 기록합니다. 실제 측정값이 부족하거나 절감 목표에 차이가 남으면 관측 범위와 차이의 원인을 명시합니다. |

실제 main의 실행 정의가 필요한 운영 확인은 변경 머지 후 확인하고, 구현 PR의 검증 기록과 [추적성](traceability.md)에 실행 링크를 보완합니다. 정적 검사만으로 실제 Actions 실행을 완료 처리하지 않습니다.
