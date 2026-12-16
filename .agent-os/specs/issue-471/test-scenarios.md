# 테스트 시나리오

[리뷰 워크플로 회귀](../../../scripts/codex-branch-review-workflow-test.sh)에 로컬 Git 이력과 GitHub 응답 대역을 연결합니다. 이전 기록의 선택, 모델 호출 횟수, check의 head·판정·점수, PR 댓글과 병합 큐 호출 여부를 단언합니다. 필수 게이트는 [승인 계약 테스트](../../../scripts/complete-review-approval-contract-test.ps1), 충돌 경로는 [워커 회귀](../../../scripts/loop-worker-test.sh)로도 검증합니다.

T1의 재사용과 전체 리뷰 분기는 [PowerShell 기능 테스트](../../../scripts/reuse-pr-review-test.ps1)에서 워크플로의 실행 단계와 임시 Git 저장소로 검증합니다. Bash 워크플로 회귀도 이 테스트를 호출합니다.

| ID | 실행 | 기대 결과 |
|---|---|---|
| TC-01 | PR 변경을 포함한 head에 같은 PR의 신뢰된 4/5 또는 5/5 PASS를 둡니다. 별도 파일을 바꾼 `main`을 충돌 없이 병합하고 새 head의 CI를 통과시킵니다. | 두 merge-base 기준 안정 patch ID가 같습니다. 모델 실행은 0회이며 새 head의 현재 실행으로 `review` 성공 check와 기존 점수를 기록합니다. |
| TC-02 | PR 자체 diff 변경, patch ID가 같아도 PR 브랜치에 직접 추가한 빈 커밋, 유효한 이전 기록 없음, 다른 PR의 기록, 불완전한 Git 이력, 갱신 병합에서 자체 변경을 넣은 경우를 비교합니다. 가장 최근에 실패·`NEEDS_HUMAN`·`COMMENT`·`REQUEST_CHANGES`·`PASS` 3/5가 있고 그 앞에 PASS가 있는 경우도 각각 실행합니다. | 모든 경우 전체 리뷰를 실행합니다. 이전 실행에서 얻은 PASS를 현재 head에 재사용으로 게시하지 않습니다. |
| TC-03 | 새 head에서 PASS를 재사용하고 check 요약과 같은 PR의 자동화 댓글을 확인합니다. 일반 리뷰 경로의 기존 표시도 확인합니다. | 두 곳 모두 변경 없음과 재사용을 표시하며 원본 head를 가리킵니다. 일반 리뷰는 기존 결과를 표시합니다. |
| TC-04 | 이전 head의 게이트가 통과한 뒤 새 head의 PR 계약·PR CI Gate·필수 check 또는 해당 E2E를 각각 실패·누락 상태로 둡니다. 승인 직전 SHA 변경과 미해결 변경요청도 별도로 재현합니다. | 현재 head의 선행 필수 check에 실패하거나 이를 확인할 수 없으면 재사용 PASS를 게시하지 않습니다. 모든 현재 조건이 통과하고 SHA가 일치하는 경우에만 기존 승인 절차에서 큐 등록을 검토합니다. |
| TC-05 | PR과 base에서 같은 줄을 수정해 base 반영 충돌을 재현합니다. `bash scripts/codex-branch-review-workflow-test.sh`와 충돌 회귀를 실행합니다. | 기존 `needs-human` 처리로 중단하고 재사용 PASS와 병합 큐 요청을 생성하지 않습니다. 리뷰 워크플로와 워커 충돌 회귀가 통과합니다. |
| TC-06 | PASS 이후 충돌 없는 base 갱신을 연속 두 번 적용하고 마지막 head의 실행을 재시도합니다. 별도로 두 갱신 사이에 PR 직접 커밋을 넣거나 이전 재사용 결과에서 원본과의 연결을 제거합니다. | 정상 이력의 두 갱신은 모델 호출 없이 각각의 head로 check를 게시하고 최초 리뷰 head를 표시합니다. 재실행은 마지막 head의 check와 재사용 댓글을 중복 생성하지 않습니다. 직접 커밋이나 연결 누락은 전체 리뷰로 전환합니다. |
