# GitHub CI와 리뷰 입력 연동 계약

## 출처와 현재 head

- [현재 검증 함수](../../../../scripts/review-backend-fallback.ps1)의 `Get-VerifiedReviewCiEvidence`를 확장합니다. GitHub API의 열린 PR 번호·저장소·base/head SHA, 현재 head의 check run ID·이름·상태·결론·URL, 연결된 Actions workflow/run ID·시도 번호·job ID·step 상태를 대조합니다. 필요한 페이지를 모두 조회합니다.
- 동일 head의 재실행에서는 최신 시도의 결과를 사용합니다. 같은 이름의 check나 job이 복수이고 출처를 확정할 수 없으면 상세 근거를 확인 불가로 처리합니다. PR merge ref에서 실행한 CI는 GitHub가 기록한 해당 PR의 head/base 연결과 실제 checkout SHA를 함께 확인해 구별합니다. artifact 자체에 적힌 SHA만으로 연결을 인정할 수 없습니다.
- 조회 전후 열린 PR과 base/head를 재확인하고 이동한 대상의 리뷰는 중단합니다. 기존 필수 게이트 검증과 별개로 상세 근거를 수집하며 상세 조회 실패는 해당 결과의 확인 불가로 처리합니다. 필수 게이트 검증 실패의 처리는 [기존 규칙](../../../operations/review-backend-fallback.md#중단-조건)을 따릅니다.

## 테스트 요약

PR CI Router의 Workflow CI 하위 스위트는 각각 독립된 GitHub-hosted matrix job에서 고정 명령을 직접 실행합니다. `Workflow CI`는 정적 계약 검사(`bash scripts/workflow-ci-test.sh --contracts-only`) 및 모든 선택 스위트 성공을 요구하며 기존 PR CI Gate의 의존성을 유지합니다. 로컬에서 인자 없이 실행하면 기존 전체 계약 검증과 하위 스위트가 실행됩니다. 리뷰 수집기는 trusted checkout의 Router 파일과 현재 base/head/검증된 merge commit의 GitHub 파일 blob SHA가 일치하며, 동일 run·최신 시도의 check/job 및 Checkout·Run workflow suite step의 결론이 확인된 경우에만 스위트 실행 결과를 정규화합니다. PR이 생성한 테스트 artifact는 실행 증거로 채택할 수 없습니다. 도입 PR 또는 Router 변경 PR에서는 상세 근거를 확인 불가로 표시하며 실제 GitHub check/job 상태는 계속 전달합니다.

경로 선택은 `ci-evidence-detect-{attempt}` JSON artifact에 게시합니다. Router와 경로 기록기 모두 trusted checkout 및 base/head/merge의 blob SHA가 일치할 때만 해당 artifact를 검증합니다. 검증된 `workflow=true`인 run에서만 실행 근거가 누락된 Workflow CI 하위 스위트 수를 집계합니다. 누락 수는 전체 스위트 목록에서 Checkout 성공과 단일 `Run workflow suite` step의 완료 결론(`success` 또는 `failure`)이 job 결론과 일치하여 실행 근거가 확인된 스위트를 제외한 수입니다. 매칭된 job이 있어도 필수 step의 생략·누락·중복 등으로 실행 근거를 확인할 수 없으면 누락 수에 포함합니다. `workflow=false`이면 출처 링크와 함께 경로 생략을 표시하고, 경로 선택을 검증할 수 없으면 확인 불가로 표시합니다.

선택된 제품 CI job은 Checkout 성공과 trusted Router에 정의된 단일 실행 step의 GitHub 결론으로 명령과 스위트 결과를 확인합니다. Gradle test, bootJar, PostgreSQL migration, frontend lint·Vitest·build, 컨테이너 health, Compose fixture smoke, docs harness 및 Playwright fixture 명령을 고정 목록에서 정규화합니다. job 전체 성공으로 개별 step의 성공을 추정하지 않습니다. 선택된 job/step 누락과 생략, 미완료 및 실패를 구별합니다.

`ci-evidence-{backend|postgres_schema|frontend|browser_evidence}-{attempt}` artifact는 동일 job에서 `Save test report summary` 및 `Publish test report summary` step을 거쳐 게시됩니다. Gradle XML, Vitest JSON, Playwright JSON의 집계만 정규화하며 원본 리포트는 업로드하지 않습니다. 기록기 blob, artifact 생성 시각·이름·실행 시도·체크아웃·PR 식별자와 해당 명령 실행을 검증한 뒤 도구 보고값(`tool-reported`)으로 표시합니다. raw report는 파일당 32 MiB, artifact는 256 KiB 제한을 적용합니다. `tests`에는 `counts`의 정수 `passed`, `failed`, `skipped`와 Playwright의 `unknown`, `scenarios`의 고정 카탈로그 ID 및 결과만 게시합니다. 선언된 명령·스위트·결론은 GitHub step과 trusted Router에서 구성합니다. 제품 PR의 테스트가 생성한 리포트는 개별 assertion의 독립 증명이 아니므로 명령 식별자와 출처를 통해 연결하고 diff에서 테스트 범위를 별도 평가합니다. 누락·잘못된 집계·중복 시나리오·성공 step과 실패 집계의 불일치는 집계 확인 불가로 표시합니다.

Playwright는 trusted 수집기의 파일·시나리오 제목 카탈로그와 일치하는 Chromium 결과만 표시합니다. 새 제목은 카탈로그에 반영될 때까지 이름 확인 불가로 집계하고 카탈로그 중 보고되지 않은 항목 수도 표시합니다. 실패·skip·flaky/판정 불가를 구별하며 임의 제목, 오류 본문, stdout/stderr, 첨부 파일은 전달하지 않습니다. 시나리오 행은 검증된 명령의 `CI-<job>-<index>`를 출처로 참조합니다.

| 필드 | 의미 |
|---|---|
| `version` | 요약 형식 버전(초기 1) |
| `repository`, `pr_number`, `head_sha`, `base_sha`, `checkout_sha` | 저장소와 리뷰 대상, 실제 실행 코드 식별자 |
| `run_id`, `run_attempt`, `job` | GitHub 실행·시도·job 식별자 |
| `conclusion`, `skip_reason` | 실제 결론과 확인 가능한 생략 사유(미확인 시 null) |
| `tests[]` | 실행 명령·스위트/시나리오 식별자·결과, 가능한 경우 `passed`, `failed`, `skipped` 정수 집계 |

결과 상태는 `success`, `failure`, `skipped`, `cancelled`, `unknown`으로 구분합니다. 실행 중인 job은 완료되지 않은 상태로 표시합니다. 집계는 Gradle/Vitest/Playwright 등 실제 구조화 리포트에서 얻고, Workflow CI 셸 스위트는 GitHub가 기록한 독립 job과 실행 step의 결론을 사용합니다. 명령 또는 결과를 확인할 수 없으면 null 또는 `unknown`을 사용합니다. GitHub job 성공 자체로 모든 시나리오가 실행됐다고 추정하지 않습니다. 경로 생략은 [PR CI Router](../../../../.github/workflows/pr-ci-router.yml)의 실제 선택 결과를 근거로 표시합니다.

Playwright는 기존 [브라우저 테스트](../../../../frontend/e2e)를 비밀값 없는 GitHub-hosted PR CI 경로에서 실행합니다. `Playwright fixture browser evidence` job은 frontend 경로가 선택됐을 때 `npm ci`, `npx playwright install --with-deps chromium`, `npm run test:e2e -- --reporter=json`을 실행합니다. JSON reporter는 `PLAYWRIGHT_JSON_OUTPUT_NAME`으로 지정한 `${{ runner.temp }}/playwright.json`에 결과를 기록합니다. `Save test report summary`는 `$RUNNER_TEMP/playwright.json`이 존재하고 비어 있지 않은지 확인한 뒤 같은 파일을 정규화하며, 누락·빈 파일이면 해당 step을 실패 처리합니다. PR CI Gate의 의존성에 포함해 리뷰 전 완료를 기다리며 job의 `continue-on-error: true`와 기존 gate 실패 조건으로 필수 check 정책을 유지합니다. 실패·생략도 리뷰 입력에 표시합니다. 실환경 `real_url_e2e`는 [기존 실행 순서](../../../operations/review-backend-fallback.md#점수와-병합)를 따릅니다.

## 리뷰 입력과 게이트

- 두 리뷰 backend의 `VERIFIED GITHUB CI EVIDENCE` 블록에 동일한 정규화 결과를 전달합니다. GitHub에서 확인한 메타데이터와 신뢰된 실행 정의에 연결된 개별 스위트 결과를 전달하며, PR이 테스트를 변경하거나 assertion을 약화했는지는 diff로 별도 검토합니다. artifact는 허용 필드·타입·길이만 파싱하고 절대 명령으로 실행하거나 PR 코드의 지시를 리뷰어 지시로 전달하지 않습니다. 요약의 임의 본문, 환경값, stdout/stderr 및 비밀이 포함될 수 있는 값은 전달하지 않습니다.
- 상세 요약은 정규화 후 UTF-8 최대 16 KiB로 제한합니다. 게이트 정보·실패/생략·변경 관련 스위트와 job 링크를 우선 보존하고 생략한 항목 수와 출처를 표시합니다. 조회·파싱·잘림으로 확인하지 못한 범위에는 실행 완료를 주장할 수 없습니다. 대표 fixture의 전체 프롬프트 UTF-8 바이트 수 전후 및 차이를 측정합니다.
- 루브릭의 tests 설명에는 사용한 현재 head의 job·스위트 식별자 또는 미사용 사유를 남깁니다. Codex JSON의 `review_summary.tests` 필드 또는 Claude Markdown의 `tests` 줄에서 인용된 식별자를 읽어 검증된 CI 근거와 대조합니다. 보고서와 PASS 댓글의 기존 `evidence` 줄에서 확인된 식별자·출처 링크와 미사용·확인 불가를 구분합니다. [기존 구조화 요약](../../../operations/review-backend-fallback.md#구조화-요약-형식)의 Markdown 표시를 유지합니다. 모델 리뷰 재사용 시 이전 head 근거를 현재 head의 실행으로 표시하지 않습니다.
- 리뷰 대상 SHA, PASS 4/5 이상, 필수 check, PR 계약, review check, 실제 URL E2E, 승인 및 자동 병합은 [기존 점수와 병합 정책](../../../operations/review-backend-fallback.md#점수와-병합)을 따릅니다. 제품 REST API와 DB 계약 변경은 없습니다.
