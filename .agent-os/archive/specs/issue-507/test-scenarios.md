# 테스트 시나리오

GitHub API·artifact 조회를 대역으로 재현합니다. 리뷰 경로는 [리뷰 계약 테스트](../../../../scripts/review-backend-fallback-contract-test.ps1), CI 연결은 [Router 테스트](../../../../scripts/pr-ci-router-test.sh)와 [리뷰 워크플로 테스트](../../../../scripts/codex-branch-review-workflow-test.sh)를 확장합니다. 기존 [Workflow CI](../../../../scripts/workflow-ci-test.sh)에서 회귀를 실행합니다.

| ID | 실행 | 기대 결과 |
|---|---|---|
| TC-01 | 현재 PR check/run/job을 여러 페이지로 반환합니다. 성공, 실패, 진행 중, path filter skip 및 사유 불명 skip을 포함합니다. `workflow=true/false`, 선택 정보 누락 또는 출처 불일치와 미실행 스위트를 재현합니다. 모든 스위트 job이 매칭된 상태에서 Checkout 또는 실행 step의 생략·누락·중복도 각각 재현합니다. | 확인된 각 결론과 출처, 실제 경로 생략 사유가 리뷰 입력에 들어갑니다. 실패·미완료·미확인 skip은 통과로 표시되지 않습니다. 검증된 `workflow=true`에서만 누락 스위트 수를 표시하며 step 검증에 실패한 스위트도 집계합니다. 검증된 성공·실패 스위트는 누락 수에서 제외합니다. `false`는 경로 생략, 선택 미검증은 확인 불가로 표시합니다. |
| TC-02 | #497 유형의 fixture에서 로컬 권한 오류와 현재 head `Workflow CI`와 격리된 loop worker job 및 실행 step의 성공을 구성합니다. aggregate만 성공하고 스위트 job이 없는 경우, 스위트 실패·skip·중복 step, 다른 하위 스위트 미실행도 재현합니다. | `Workflow CI`, 실행 명령, `Loop worker tests passed`, run/job 링크가 양쪽 리뷰 입력에 있고 미실행 스위트의 성공 주장은 없습니다. |
| TC-03 | 이전 SHA, 다른 PR·저장소, 최신 시도보다 오래된 artifact, 위조된 SHA 필드, 중복 이름, 누락·손상·조회 거부, base/head/merge의 Router 또는 경로 기록기 blob 불일치를 각각 구성하고 PR merge ref와 수집 중 head 변경을 재현합니다. | 검증 실패 항목은 실행 근거로 채택되지 않습니다. 유효한 head/base와 실행 코드 연결만 채택합니다. 기존 필수 게이트 실패와 리뷰 대상 이동은 기존 방식으로 중단됩니다. |
| TC-04 | 두 backend의 프롬프트와 결과를 대역으로 검증합니다. Codex JSON의 `review_summary.tests`와 Claude Markdown의 `tests` 줄을 실제 결과 파서에서 보고서 및 PASS 댓글까지 전달합니다. tests 설명이 CI를 인용하거나 미사용하는 경우, 미검증 시나리오가 남은 경우, 이전 리뷰 재사용을 구성합니다. | 동일 실행 확인 원칙이 들어가고 보고서와 PASS 댓글의 `evidence`에 확인된 인용 식별자·출처 링크 또는 미사용·확인 불가가 남습니다. 기존 Markdown 요약을 유지하고 다른 루브릭의 식별자나 검증되지 않은 인용은 채택하지 않습니다. 확인되지 않은 시나리오에는 근거 요구가 유지되며 재사용 결과는 이전 head 근거를 새 head의 실행으로 제시하지 않습니다. |
| TC-05 | 큰 요약, 임의 로그·비밀값·프롬프트 지시문·알 수 없는 필드, 위조된 스위트 성공 artifact 및 필수 게이트 실패를 fixture로 구성합니다. 로컬 하위 스위트 목록과 matrix 실행 명령의 일치도 검증합니다. 기존/변경 전체 프롬프트 바이트 크기를 측정합니다. | 16 KiB 이내 상세 요약, 중요한 결과·출처 및 잘림 표시가 확인됩니다. 임의 텍스트·비밀값이 전달되지 않고 승인/병합·점수 회귀가 통과합니다. 전후 크기와 차이를 PR 검증 기록에 남깁니다. |
| TC-06 | 각 선택 job을 성공·실패·생략·일부 보고서 누락으로 재현합니다(Gradle, migration, Vitest, container health, Compose smoke, docs 및 Workflow CI). | 실제 실행 명령, 스위트명, 결과, 제공되는 집계만 게시됩니다. 없는 집계는 미확인으로 표시하고 원래 job 결론과 기존 게이트 판단을 보존합니다. |
| TC-07 | frontend 변경을 선택해 Playwright JSON 결과에서 통과·실패·skip 시나리오를 수집하고 비frontend 변경, 리포트 누락도 재현합니다. Router 계약에서 `PLAYWRIGHT_JSON_OUTPUT_NAME`과 요약 입력 경로의 일치 및 누락·빈 파일 검사를 확인합니다. 리뷰 시작 시점과 기존 실URL 게이트를 확인합니다. | reporter가 지정한 JSON 파일을 생성하고 요약 step이 그 파일을 정규화합니다. 리포트 누락·빈 파일은 요약 step 실패로 확인되며 리뷰 직전의 현재 head 시나리오 결과가 입력에 포함됩니다. 경로 생략·미확인·실패가 구분되고 fixture 결과가 실URL/Gemini 실행으로 오인되지 않습니다. 기존 `real_url_e2e`와 approval 의존성이 유지됩니다. |
| TC-08 | 보고 양식 및 집계 기준을 대역 리뷰 3건 이상(근거만 누락, 다른 결함 동반, PASS)으로 확인합니다. 머지 후 실제 루프 PR에서도 같은 기준을 적용합니다. | PR·head별 리뷰 판정의 중복 없이 분자·분모 및 링크를 기록하고 기준 사례와 비교합니다. 실제 관찰 부족 시 대기 상태와 확보된 표본 수가 표시됩니다. |

## 운영 검증

TC-06~TC-08은 `python -B scripts/ci-test-evidence-test.py`에서 Gradle XML·Vitest JSON·Playwright JSON 정규화, 선택 job/step 출처, artifact 결손·위조·불일치, 브라우저 제목 카탈로그 및 운영 관찰 입력을 대역 검증합니다. Router 계약 테스트는 보고 step의 실패 격리, 브라우저의 frontend 선택과 gate 완료 의존성 및 기존 실패 조건 유지 여부를 확인합니다. PowerShell 리뷰 계약 테스트는 명령 출처 인용과 도구 보고값·실환경 실행의 구분을 확인합니다.

Issue #507이 제공한 2026-12-14 사례(4건 중 CI 근거 전달로 직접 해결하려는 사례 #497 1건)를 기준으로 삼습니다. Feature 전체가 main에 반영된 뒤 모델 리뷰를 실제 실행한 서로 다른 루프 PR 3건 이상에서 최종 리뷰 원본, head와 run 링크, score/decision, 실행 근거 부족만의 중단 여부를 수집합니다. 이전 리뷰 재사용, 중복 이벤트는 새 표본으로 세지 않습니다. #488·#492처럼 실URL 근거가 아직 사전 CI 범위 밖인 사례와 다른 결함 동반 사례는 별도로 기록합니다. 기준과 관찰 표본의 건수·비율, 차이를 [추적성](traceability.md)의 운영 기록에 보고하며 작은 표본에서는 관측값으로 해석합니다.

운영자는 관찰 일자와 원본 리뷰를 확인하여 PR별 최종 모델 리뷰를 JSON 배열의 `pr_number`, `head_sha`, `run_id`, `run_attempt`, `decision`, `score`, `reused` 및 `reason`에 기록합니다. `reason`은 `evidence_only`(3/5 NEEDS_HUMAN에 실행 근거 부족만 존재), `other_findings`, `real_url_outside_scope`, `pass`, `other` 중 하나입니다. `python3 scripts/ci-test-evidence.py measure <owner/repo> <관찰.json>`으로 종합합니다. 동일 원본 중복 및 재사용을 제외하고 같은 PR의 상충하는 최종 리뷰를 거부하며, 3건 미만에는 `waiting`과 확보 표본을 표시합니다. 분자·분모, 출처, 기준 대비 퍼센트포인트 차이를 확인하여 관찰 날짜와 함께 추적성에 남깁니다.
