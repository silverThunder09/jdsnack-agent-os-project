# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | ui-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | ui-spec.md | T1 |
| REQ-03 | AC-03 | TC-03 | ui-spec.md, api-spec.md | T1 |
| REQ-03 | AC-04 | TC-04 | ui-spec.md | T1 |
| REQ-04 | AC-05 | TC-05 | ui-spec.md, api-spec.md | T2 |
| REQ-04 | AC-13 | TC-13 | ui-spec.md | T2 |
| REQ-05 | AC-06 | TC-06 | ui-spec.md, api-spec.md | T3 |
| REQ-06 | AC-07 | TC-07 | ui-spec.md | T4 |
| REQ-06 | AC-13 | TC-13 | ui-spec.md | T4 |
| REQ-07 | AC-08 | TC-08 | ui-spec.md, api-spec.md | T5 |
| REQ-07 | AC-13 | TC-13 | ui-spec.md, api-spec.md | T5 |
| REQ-08 | AC-09 | TC-09 | ui-spec.md, api-spec.md | T5 |
| REQ-08 | AC-13 | TC-13 | ui-spec.md, api-spec.md | T5 |
| REQ-09 | AC-10 | TC-10 | ui-spec.md | T1~T6 |
| REQ-09 | AC-11 | TC-11 | ui-spec.md | T1~T6 |
| REQ-10 | AC-12 | TC-12 | ui-spec.md | T1, T6 |
| REQ-11 | AC-14 | TC-14 | api-spec.md, ui-spec.md | T6 |

티켓 PR이 머지되면 티켓별 검증 결과(실행 경로와 결과)를 이 문서에 추가합니다.

## T1 검증 기록

| 범위 | 실행 경로와 결과 |
|---|---|
| TC-01·02·03·04 | `AppShell.test.tsx`, `App.test.tsx`, `AuthGate.test.tsx`에서 헤더 권한과 결과 미생성 안내, W8 한도 20·30·누락, W9 상태·닫기·포커스 복귀 및 로그아웃을 검증했습니다. |
| TC-12 | `AnalysisHistoryView.test.tsx`와 `AdminAiUsage.test.tsx`에서 기존 기록과 관리자 동작의 회귀를 검증했습니다. |
| Vitest | 전체 103건 중 98건이 통과했습니다. 최초 실패한 5건은 동일한 테스트만 재실행해 모두 통과했습니다. |
| 백엔드 회귀 | Gradle 9.4.1의 `test --quiet`가 종료 코드 0으로 완료됐습니다. 340건이 통과했고 PostgreSQL URL이 필요한 기존 마이그레이션 1건은 환경 조건에 따라 제외됐습니다. |
| TC-01~04·10·11 및 TC-12 브라우저 회귀 | `home-and-shell.spec.ts`, `admin-ai-usage.spec.ts`, `upload-and-jd-preview.spec.ts`를 포함한 Playwright 28건을 수집했습니다. Windows에서 워커 시작이 `spawn EPERM`으로 실패해 브라우저 결과를 얻지 못했습니다. |
| 빌드·런타임 | 프론트 ESLint와 프로덕션 빌드가 통과했습니다. Docker Desktop 파이프 접근이 거부되어 Compose 기동과 컨테이너 상태를 확인하지 못했습니다. 두 health endpoint가 응답하지 않았고, Git Bash 신호 파이프 오류로 smoke 스크립트가 시작되지 않았습니다. |
| #440 · TC-02 | `AdminAiUsage.test.tsx`에서 관리자 화면의 로그아웃 응답 204·401과 공개 홈의 루트 경로 복귀를, `AuthGate.test.tsx`에서 요청 실패 시 관리자 경로 유지를 검증했습니다. `admin-ai-usage.spec.ts`에 같은 복귀 조건을 추가했으며, Playwright 실행은 Windows `spawn EPERM`으로 중단됐습니다. |
