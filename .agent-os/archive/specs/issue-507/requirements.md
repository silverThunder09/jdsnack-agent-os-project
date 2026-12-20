# 리뷰어에게 현재 PR의 CI 테스트·E2E 실행 근거 전달

마지막 수정일은 2026-12-19입니다. [GitHub Issue #507](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/507)에서 승격합니다.

로컬 실행이 권한 오류로 막혀도 CI가 동일한 테스트를 통과한 경우 리뷰어가 이를 확인할 수 있어야 합니다. Issue에 기록된 PR #497의 `Workflow CI` 및 #481의 브라우저 시나리오가 대표 사례입니다. 리뷰어는 기존 읽기 전용 실행 환경에서 검증된 요약과 diff를 함께 평가합니다.

## REQ-01 현재 PR의 CI 실행 근거 수집

리뷰 직전에 GitHub API에서 현재 PR의 전체 head SHA에 대응하는 check run과 Actions job, 결론 및 경로 선택에 따른 생략 여부를 확인합니다. 실행·시도·job 링크와 테스트 명령, 확인된 실행 결과를 전달합니다. 과거 head, 다른 PR의 실행, 확인 불가 결과는 현재 실행 근거로 채택할 수 없습니다. [CI 근거 계약](api-spec.md)

## REQ-02 테스트별 구조화 요약

기존 `Workflow CI`의 독립 GitHub job 및 실행 step으로 확인된 스위트와 통과 결과를 시작으로 backend, PostgreSQL migration, frontend, container/Compose smoke, 문서 검증의 실행 명령과 결과를 구조화합니다. 관련 frontend 변경에는 Playwright 브라우저 시나리오별 결과를 수집합니다. 테스트 도구가 제공하는 통과·실패·건너뜀 수와 시나리오 이름을 전달하고, 집계할 수 없는 항목은 확인 불가로 표현합니다. [테스트 요약 계약](api-spec.md#테스트-요약)

## REQ-03 리뷰 판단과 근거 기록

CI에서 실행이 확인된 해당 시나리오는 로컬 실행 기록 누락만으로 감점하지 않습니다. 검증되지 않은 시나리오, 테스트 범위 부족, 실패 및 코드 결함은 기존 루브릭에 따라 평가합니다. Codex와 Claude 프롬프트에 같은 기준을 적용하고 보고서의 `evidence` 줄에 실제로 인용한 CI 근거와 사용 여부를 표시합니다. [리뷰 실행 규칙 정본](../../../operations/review-backend-fallback.md)

## REQ-04 신뢰 경계와 프롬프트 크기

GitHub 메타데이터와 신뢰된 실행 정의로 검증한 구조화 요약만 전달하며 전체 로그, 환경변수, 비밀값 및 사용자 데이터는 제외합니다. 요약은 크기를 제한하고 외부 제공 텍스트를 데이터로 취급합니다. 기존 게이트·점수·리뷰 재사용·승인·자동 병합 정책을 유지합니다. [리뷰 입력 계약](api-spec.md#리뷰-입력과-게이트)

## REQ-05 효과 측정

대표 fixture의 개선 전후 리뷰 프롬프트 크기와 증가량을 구현 PR에 기록합니다. Feature 머지 후 자연 발생한 루프 PR 3건 이상에서 실행 근거 부족만으로 3/5 `NEEDS_HUMAN`이 나온 건수를 측정하고 Issue에 제시된 2026-12-14 사례(4건 중 직접 대상 #497 1건)와 비교해 보고합니다. [운영 검증](test-scenarios.md#운영-검증)

## 범위 결정

현재 [실제 공고 URL E2E](../../../../.github/workflows/codex-branch-review.yml)의 `real_url_e2e`는 모델 리뷰 PASS 뒤 runner의 실환경 설정으로 실행됩니다. Issue에 언급된 #488·#492의 실제 모바일 이미지 OCR 검증을 리뷰 전에 수행하려면 비밀값 사용과 미리 리뷰하지 않은 PR 코드의 실행 경계를 별도로 설계해야 합니다. 해당 순서 변경은 후속 기획 대상으로 남깁니다. 이번 Feature는 사전 CI와 Playwright 근거 전달을 구현하며 `real_url_e2e`와 기존 승인 조건을 유지합니다.
