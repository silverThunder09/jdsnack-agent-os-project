# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | api-spec.md | T1 |
| REQ-01 | AC-03 | TC-03 | api-spec.md | T1 |
| REQ-03 | AC-04 | TC-04 | ui-spec.md | T1 |
| REQ-04 | AC-05 | TC-05 | api-spec.md | T1 |
| REQ-02 | AC-06 | TC-06 | api-spec.md | T2 |
| REQ-02 | AC-07 | TC-07 | api-spec.md | T2 |
| REQ-05 | AC-08 | TC-08 | ui-spec.md | T2 |

## 검증 기록

- T1 구현 완료. `python scripts/ci-test-evidence-test.py`는 TC-01~TC-03, TC-05의 출처·실패·경계 fixture 5개 통과(종료 코드 0).
- `powershell -NoProfile -File scripts/review-backend-fallback-contract-test.ps1 -Workspace <저장소>`와 `powershell -NoProfile -File scripts/reuse-pr-review-test.ps1 -Workspace <저장소>`는 TC-03~TC-05의 기존 필수 게이트, 동일 CI 실행 판단, 인용·미사용 및 재사용 계약 통과(종료 코드 0).
- `powershell -NoProfile -File scripts/complete-review-approval-contract-test.ps1 -Workspace <저장소>`, `powershell -NoProfile -File scripts/codex-review-outcome-parser-test.ps1 -Workspace <저장소>` 통과(종료 코드 0). YAML 두 파일 Ruby 파싱 통과.
- `bash scripts/pr-ci-router-test.sh`는 Git Bash의 `couldn't create signal pipe, Win32 error 5`와 WSL의 `E_ACCESSDENIED`로 실행 전 차단되었습니다. `bash scripts/workflow-ci-test.sh`, `bash scripts/docs-harness.sh`도 Git Bash 실행 권한 오류(종료 코드 -1073741502)로 차단되었습니다. `python -B scripts/check-ai-readiness.py` 및 `python -B scripts/autonomous_spec_loop.py validate`는 통과했습니다. 전체 셸 검증 및 실제 Actions 실행 링크는 PR 게시 후 확인해야 합니다.
- #497 타입 fixture(같은 diff·검토 기준·모델 설정, 현재 head·base 및 Workflow CI 성공 스위트 1개)의 전체 프롬프트 UTF-8 크기. Codex 3,053 → 6,117바이트(+3,064), Claude 3,170 → 6,234바이트(+3,064). 상세 근거 2,512바이트이며 16 KiB 제한 fixture 통과.
- T2 구현 및 검증 기록은 아래에 남깁니다.
- 리뷰 반려 Issue #580 수정. TC-04에서 Codex JSON의 `review_summary.tests` 및 Claude Markdown 요약을 실제 파서로 처리하여 보고서와 PASS 댓글의 `evidence` 줄에 검증된 스위트 식별자·출처 링크가 기록되는지 확인했습니다. 미사용·확인 불가 및 위조 식별자 거부 회귀를 포함한 `powershell -NoProfile -File scripts/review-backend-fallback-contract-test.ps1` 통과(종료 코드 0).
- Issue #580 문서 검증은 `python -B scripts/check-ai-readiness.py`와 PowerShell에서 활성 Spec 필수 문서·REQ/AC/TC ID 일치·추적성 행 형식 확인을 통과했습니다. `bash scripts/docs-harness.sh --specs-only`는 Git Bash의 Win32 error 5(종료 코드 -1073741502)로 실행 전 차단되어 CI 확인이 필요합니다.

- 리뷰 반려 Issue #581 수정. TC-02/TC-03/TC-05에서 PR 작성 성공 artifact만 있는 경우, 실행 step 실패·skip·중복, 이전 시도·다른 head/job, trusted Router blob 불일치 및 경로 기록기 변조를 검증했습니다. `python -B scripts/ci-test-evidence-test.py` 7개 통과(종료 코드 0). Workflow CI는 Ubuntu에서 기존 하위 스위트 22개를 격리 job으로 실행하고 집계 check가 전체 성공을 요구합니다. Windows 전용 cygpath 조건 스위트는 기존 로컬 실행 경로에 남습니다.
- Issue #581 검증. PowerShell 리뷰·승인·재사용 계약 테스트, Ruby 전체 workflow YAML 파싱 및 Router matrix/gate 구조 검사, `python -B scripts/check-ai-readiness.py`, `python -B scripts/autonomous_spec_loop.py validate` 통과(종료 코드 0). `bash scripts/pr-ci-router-test.sh`와 `bash scripts/workflow-ci-test.sh --contracts-only`는 Git Bash Win32 error 5로 실행 전 차단(종료 코드 1), `bash scripts/docs-harness.sh --specs-only`도 같은 권한 오류로 실행 전 차단(종료 코드 -1073741502). 실제 matrix 실행과 셸 검증은 게시 후 CI 확인이 필요합니다.
- 새 스위트 근거는 trusted Router가 main에 반영된 뒤 동일한 실행 정의를 사용하는 PR에서 확인할 수 있습니다. 도입 PR 및 Router 변경 PR의 상세 결과는 확인 불가로 표시합니다. 동일 #497 타입 fixture와 고정 diff·검토 기준·모델 설정으로 #581 수정 전후 전체 프롬프트 크기를 다시 측정했습니다. Codex 6,074 → 6,477바이트(+403), Claude 6,185 → 6,588바이트(+403), 상세 근거 2,512 → 2,812바이트(+300)이며 16 KiB 제한 fixture도 통과했습니다.

- 리뷰 반려 Issue #585 수정. TC-01/TC-02에서 검증된 `workflow=true`의 누락 스위트 집계, `false`의 경로 생략, 경로 선택 누락·출처 불일치의 확인 불가를 검증했습니다. `python -B scripts/ci-test-evidence-test.py` 9개 통과(종료 코드 0). 기존 스위트 실행 및 출처 검증 회귀를 포함합니다.
- Issue #585 문서 검증. `python -B scripts/check-ai-readiness.py` 및 Python으로 동일한 활성 Spec 문서 존재·REQ/AC/TC ID 일치·추적성 행 형식 검사 통과(종료 코드 0). `bash scripts/docs-harness.sh --specs-only`는 Git Bash Win32 error 5(종료 코드 1)로 실행 전 차단되었으며 권한 상승 요청도 실패했습니다. 게시 후 CI에서 셸 하네스 실행 확인이 필요합니다.
- 리뷰 반려 Issue #586 수정. TC-01/TC-02에서 모든 스위트 job이 매칭되어도 Checkout·실행 step이 생략·누락·중복된 스위트는 누락 수에 포함하고, 실행이 검증된 성공·실패 스위트는 제외하는지 확인했습니다. 신규 fixture는 수정 전 6개 조건에서 실패했고 수정 후 `python -B scripts/ci-test-evidence-test.py` 10개 테스트가 통과했습니다(종료 코드 0).
- Issue #586 문서 검증. `python -B scripts/check-ai-readiness.py` 및 Python으로 활성 Spec 필수 문서·REQ/AC/TC ID 일치·추적성 행 형식 검사를 통과했습니다(종료 코드 0).

- T2 구현 완료. `python -B scripts/ci-test-evidence-test.py` 16개 통과(종료 코드 0). TC-06~TC-08의 Gradle XML·Vitest JSON·Playwright JSON 정규화, 명령 실행 step·동일 시도 검증, 보고 누락·불일치·임의 제목 차단, 58개 카탈로그 시나리오 및 운영 집계 중복 제외/대기와 T1 회귀를 확인했습니다.
- `powershell -NoProfile -File scripts/review-backend-fallback-contract-test.ps1 -Workspace .`, `powershell -NoProfile -File scripts/complete-review-approval-contract-test.ps1 -Workspace .`, `powershell -NoProfile -File scripts/reuse-pr-review-test.ps1 -Workspace .` 통과(종료 코드 0). Router 계약 셸의 두 Ruby YAML 검사 블록을 Python/shlex로 직접 실행하고 전체 workflow YAML 파싱을 통과했습니다. `bash scripts/pr-ci-router-test.sh`, `bash scripts/workflow-ci-test.sh`, `bash scripts/docs-harness.sh --specs-only`는 Git Bash Win32 error 5(종료 코드 1 또는 -1073741502)로 실행 전 차단 및 권한 상승 요청 실패했습니다.
- `python -B scripts/check-ai-readiness.py`, `python -B scripts/autonomous_spec_loop.py validate`, `git diff --check` 통과(종료 코드 0). Python으로 PR 템플릿 전체 제목·추적성 ID 연결·T2 및 전체 계획 상태를 대조해 통과했습니다.
- 같은 PR·head·diff·검토 기준·모델 설정과 제품 CI 전체 선택, Playwright 카탈로그 58개(56 통과·2 생략), Workflow 스위트 1개 fixture의 전체 프롬프트 UTF-8 크기. Codex 7,244 → 20,092바이트(+12,848), Claude 7,355 → 20,203바이트(+12,848). 상세 근거 3,586 → 16,190바이트로 16 KiB 이내이며 브라우저 58개 행과 생략 수를 유지했습니다.
- `cd frontend; npm ci --cache ../.jdsnack-t2-npm-cache --no-audit --no-fund --loglevel=error --fetch-retries=0`, `npm run lint --silent`, `npm run build --silent` 통과(종료 코드 0). `npm run test -- --reporter=json --outputFile=../.jdsnack-t2-npm-cache/vitest.json`은 기본 forks 워커 실행 실패(종료 코드 1). `npm run test -- --pool=threads --maxWorkers=2 --reporter=json --outputFile=../.jdsnack-t2-npm-cache/vitest-threads.json`은 162개 중 147 통과·15 실패(종료 코드 1). 실패는 기존 App.test.tsx 12건 및 AdminAiUsage.test.tsx 3건이며 이번 티켓은 제품 소스를 변경하지 않았습니다. 해당 JSON을 정규화하여 147/15/0 집계를 확인했습니다.
- `npm run test:e2e -- --reporter=json`은 `spawn EPERM`으로 중단(종료 코드 1), 권한 상승 요청 실패. `npm run test:e2e -- --list --reporter=json`은 4개 파일의 58개 Chromium 시나리오 목록 생성 성공(종료 코드 0), 실제 JSON에서 trusted 카탈로그와 58개 모두 일치함을 확인했습니다. 목록 확인은 브라우저 실행 검증과 구별합니다.
- `cd backend; .\gradlew.bat test --quiet`는 기존 Gradle 캐시 잠금 파일 권한 오류(종료 코드 1), 권한 상승 요청 실패. 기존 배포본과 임시 Gradle 홈·읽기 전용 의존성 캐시로 `gradle.bat test --quiet --offline` 재시도했으나 Spring Boot 3.5.7 플러그인 해석 실패(종료 코드 1). 임시 홈의 `gradle.bat --stop`으로 데몬 1개 종료(종료 코드 0). 임시 캐시 삭제 승인이 실패하여 두 폴더를 gitignore 대상 `frontend/node_modules` 아래로 이동했습니다.
- Router/기록기 신뢰 경계는 기본 브랜치에 반영된 뒤 동일 정의를 사용하는 PR에서 상세 근거를 제공하도록 유지합니다. 실제 hosted CI, 전체 셸 검증과 운영 관찰은 게시·머지 후 확인이 필요합니다.

- 리뷰 반려 Issue #592 수정. AC-07/TC-07의 reporter 출력 환경변수를 `PLAYWRIGHT_JSON_OUTPUT_NAME`으로 교정하고 요약 step의 파일 존재·비어 있지 않음 검사를 추가했습니다. Router Ruby 계약은 수정 전 출력 경로 불일치로 실패(종료 코드 1), 수정 후 두 검사 블록 모두 통과(종료 코드 0). `python -B scripts/ci-test-evidence-test.py` 16개 통과(종료 코드 0).
- 실제 Playwright에서 `npm run test:e2e -- --list --reporter=json home-and-shell.spec.ts:46`을 같은 출력 환경변수로 실행하여 2,464바이트 JSON 파일 생성과 수집기의 카탈로그 ID 13, skipped 1개 정규화를 확인했습니다(종료 코드 0). 단일 브라우저 실행은 `spawn EPERM`(종료 코드 1)으로 차단되고 권한 상승 요청도 실패했습니다. 목록 결과는 실제 브라우저 통과 근거와 구별합니다. Git Bash Router·Spec 문서 하네스도 Win32 error 5와 권한 상승 요청 실패로 실행하지 못했습니다. 실제 hosted CI에서의 브라우저 실행 확인이 필요합니다.
- `python -B scripts/check-ai-readiness.py`, 활성 Spec 필수 문서·추적성 ID/행 형식의 Python 검사, `git diff --check`는 통과했습니다(종료 코드 0). 임시 npm 캐시는 삭제 권한 요청 실패로 `frontend/node_modules/.issue-592-npm-cache`에 이동하고 gitignore 적용을 확인했습니다.

## 운영 검증 기록

- 기준은 Issue #507의 2026-12-14 사례 4건 중 #497 1건입니다.
- 머지 후 관찰 PR 0건, 실제 비교 결과 미측정입니다. [운영 검증 시나리오](test-scenarios.md#운영-검증)에 따라 3건 이상 확보한 후 PR·head·run 링크와 건수/비율을 기록합니다.
- TC-08 대역 관찰은 PR 3건(근거만 부족 1건, 다른 결함 동반 1건, PASS 1건) 및 중복·재사용 입력으로 1/3, 기준 대비 +8.33%p, 링크와 `observed` 상태를 확인했습니다. 3건 미만은 `waiting`으로 표시하며 실제 운영 수치와 구별합니다.
