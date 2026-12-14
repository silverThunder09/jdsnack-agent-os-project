# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01, TC-02 | api-spec.md, ui-spec.md | T1 |
| REQ-02 | AC-02 | TC-03, TC-04 | api-spec.md, ui-spec.md | T2 |
| REQ-03 | AC-03 | TC-05, TC-06 | api-spec.md, ui-spec.md | T3 |
| REQ-04 | AC-04 | TC-07 | api-spec.md | T1, T2, T3 |
| REQ-05 | AC-05 | TC-08 | api-spec.md, ui-spec.md, ../../../../docs/architecture/analysis-api-spec.md | T4 |
| REQ-02 | AC-06 | TC-09 | ui-spec.md, ../../../../docs/architecture/interview-api-spec.md | T2, T4 |

## 검증 기록

- T1 / TC-01·TC-07(분석): `CoverLetterControllerTest`, `AnalysisControllerTest`, `AiUsageQuotaRepositoryTest`, `AiUsageAdminControllerTest`, `AuthenticationFilterTest`, `InterviewFeedbackControllerTest` 통과(56건). H2에서 V7→V8 이관, 서울 자정, 계정 분리, 잔여 1회 경쟁, 제공자 차단 및 관리자 집계를 확인했습니다. `PostgresMigrationTest`는 실DB 접속 설정이 없어 로컬 미실행입니다.
- T1 / TC-02: `App.test.tsx`, `CoverLetterSection.test.tsx`와 프론트 전체 Vitest(121건) 통과. `upload-and-jd-preview.spec.ts`의 서울 외 시간대 시나리오는 탐색되었으나 Playwright가 `spawn EPERM`으로 시작하지 못했습니다. Compose·health·스모크도 로컬 환경에서 검증하지 못했습니다.
- T2 / TC-03·TC-07(면접): `InterviewPreviewAiLocalModeControllerTest`, `InterviewPreviewFixtureModeControllerTest`, `InterviewFeedbackControllerTest`, `AiUsageQuotaRepositoryTest` 및 관련 회귀 테스트 72건을 통과했습니다. 두 경로의 기본 30회 공유와 차단 시 제공자 미호출, 분석 한도와의 독립성, 환경 설정·서울 자정·계정 격리·동시 예약을 확인했습니다. `PostgresMigrationTest` 2건은 실DB 접속 설정이 없어 실행되지 않았습니다.
- T2 / TC-04: `App.test.tsx`, `InterviewWorkspace.test.tsx`에서 자동·직접 질문 생성과 피드백 429, 구 응답 및 상태 보존을 확인했습니다. Playwright 시나리오는 로컬 실행이 `spawn EPERM`으로 시작되지 않았습니다.
- T2 / TC-09: 독립 실행한 Spring Boot `fixture`와 Vite 프록시의 health가 모두 정상입니다. 테스트 로그인 세션으로 분석·질문·피드백 성공, 면접 두 API의 429, 초과 후 분석 재요청 성공을 확인했습니다. Chromium 직접 실행과 Docker 데몬 접근, Git Bash 스모크 실행은 권한 제약으로 실패했습니다. 브라우저 기반 TC-09와 Compose 통합 스모크는 미검증입니다.
- T3 / TC-05·TC-07(OCR) — `JdFetchImageOcrTest`, `JdFetchServiceTest`, `JdFetchControllerTest`, `AiUsageQuotaRepositoryTest`에서 첫 이미지 전송 전 예약, 여러 이미지의 1회 차감, 초과 후 텍스트 수집, 비활성·무효 이미지·공급자 실패, 기본값·설정값·서울 자정·계정과 종류 분리·동시 예약, 인증·검증 경계를 확인했습니다. 백엔드 전체 424건 및 bootJar가 통과했습니다. 실DB 접속 설정이 없어 PostgreSQL 2건은 실행되지 않았습니다.
- T3 / TC-06 — `App.test.tsx`에서 429 안내, 링크 보존, 붙여넣기, 텍스트 공고 재수집을 확인했습니다. 프론트 전체 126건과 lint·build가 통과했습니다. Playwright는 서울 외 시간대 시나리오를 탐색했으나 `spawn EPERM`으로 시작하지 못했습니다.
- T3 런타임 — 독립 실행한 Spring Boot `fixture`와 Vite 프록시에서 health, 테스트 세션, JD 수집 비인증 401 및 잘못된 링크 400, 이력서 fixture 200을 확인했습니다. Docker API 권한과 Git Bash 시작 오류로 Compose·셸 스모크를 검증하지 못했습니다. 실제 공고 URL e2e도 Git Bash 시작 오류와 로컬 `.env` 부재로 검증하지 못했습니다.
- T4 / TC-08 — `AnalysisControllerTest`에서 인증 세션의 제거 경로 네 개가 404 `NOT_FOUND`를 반환하고 분석 작업이나 한도 예약이 시작되지 않는 것을 확인했습니다. `AnalysisFixtureModeControllerTest`에서 통합 분석의 JD 적합도·문장 첨삭과 기술 비교의 결정성을 확인했습니다. 백엔드 관련 테스트 62건과 전체 테스트 393건 및 `bootJar`가 통과했습니다. PostgreSQL 실DB 2건은 접속 설정이 없어 로컬에서 실행되지 않았습니다.
- T4 / TC-08 — `api.test.ts`, `useJdFetch.test.tsx`, `App.test.tsx` 관련 테스트 47건과 프론트 전체 Vitest 123건·lint·build가 통과했습니다. 공고 가져오기 성공·실패 및 OCR 한도 안내, 파일 확인과 통합 분석 화면을 다시 확인했습니다.
- T4 / TC-09 — 독립 실행한 Spring Boot `fixture`와 Vite 프록시에서 health 200, 테스트 로그인 204, 인증 세션 조회, 분석·예상 질문·답변 피드백 각 200을 확인했습니다. 프록시 경유로 제거 경로의 404, PDF·DOCX 확인 성공과 오류도 확인했습니다. Playwright는 워커 시작 시 `spawn EPERM`, Compose는 Docker API 접근 거부, 셸 스모크는 Git Bash 시작 시 `CreateFileMapping` 접근 거부가 발생했습니다. 브라우저 화면 경로는 2026-12-14 PR #481 head에서 PostgreSQL 16·`ai-local`(실제 Gemini 4회)·Chromium으로 로그인 → 분석 → 예상 질문 → 답변 피드백까지 확인했습니다.
