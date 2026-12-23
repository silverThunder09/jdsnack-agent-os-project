# 추적성

| REQ | AC | TC | 계약 문서 | 검증 테스트 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-04 | api-spec.md | `AgentInboxControllerTest.issuedKeyIsReturnedOnceAndStoredAsHash` |
| REQ-01 | AC-02 | TC-11, TC-12 | api-spec.md | `AgentInboxControllerTest.reissuedOrRevokedKeyStopsIngest` |
| REQ-02 | AC-03 | TC-02, TC-03 | api-spec.md | `AgentInboxControllerTest.ingestWithoutKeyIsRejectedBeforeTouchingInbox` |
| REQ-02 | AC-04 | TC-05, TC-14 | api-spec.md | `AgentInboxControllerTest.ingestStoresPostingAndListsNewestFirst`, `ingestFillsDefaultAgentNameAndRecordsLastUse` |
| REQ-03 | AC-05 | TC-06, TC-10 | api-spec.md | `AgentInboxControllerTest.sameUserAndSourceUrlIsKeptOnce`, `duplicateIngestKeepsImportedState` |
| REQ-04 | AC-07 | TC-01, TC-08 | api-spec.md | `AgentInboxControllerTest.unauthenticatedRequestCannotReadOrChangeInbox`, `otherUserCannotSeeOrChangePostings` |
| REQ-04 | AC-08 | TC-09, TC-13 | api-spec.md | `AgentInboxControllerTest.importMarksPostingAndRepeatsIdempotently`, `deleteRemovesOnlyOwnPosting` |
| REQ-05 | AC-09 | TC-22, TC-23 | ui-spec.md | `frontend/src/App.agentInbox.test.tsx` |
| REQ-06 | AC-10 | TC-16, TC-19 | ui-spec.md | `frontend/src/features/agent-inbox/AgentInboxView.test.tsx` |
| REQ-07 | AC-06 | TC-07 | api-spec.md | `AgentInboxControllerTest.ingestRejectsInvalidPosting` |
| REQ-05 | AC-11 | TC-24 | api-spec.md | `./gradlew test`, `npm run lint`, `npm run build`, `npm test` |

## 구현 위치

| 영역 | 구현 |
|---|---|
| 연결 키 | `agentinbox/AgentInboxKeyService`, `AgentInboxKeyRepository`, `V9__agent_job_inbox.sql` |
| 공고 인입 | `agentinbox/AgentInboxController#ingest`, `AgentJobPostingService#ingest`, `auth/AuthenticationFilter`의 인입 경로 예외 |
| 중복 병합 | `AgentJobPostingService#ingest`, `AgentJobPostingRepository#refresh`, 유니크 제약 `uq_agent_job_posting_user_url` |
| 추천함 관리 | `AgentInboxController`, `AgentJobPostingRepository`의 사용자 범위 조회·가져오기·삭제 |
| 화면과 가드 | `features/agent-inbox/AgentInboxView`, `components/AppShell` 메뉴, `App.tsx`의 `/agent-inbox` 경로·가드 |
| 분석 연결 | `App.tsx#handleUseAgentPosting`, `hooks/useAgentInbox#importPosting`, 추천함 카드 액션 |
| 입력 검증 | `AgentJobPostingService#toDraft/isHttpUrl`, `AgentInboxKeyService#hash` |

## 화면 세부 시나리오

TC-15·TC-17·TC-18·TC-20·TC-21은 `frontend/src/features/agent-inbox/AgentInboxView.test.tsx`의 목록 표시·삭제 확인·연결 카드·연결 해제·오류 표시 시나리오로 AC-09·AC-10의 화면 계약을 함께 검증합니다.

## 검증 결과 (2026-12-15)

- 백엔드: `cd backend && ./gradlew test` — 전체 테스트 492건, 건너뜀 2건, 실패 0건. 이 환경의 프로세스 한도(256) 때문에 한 번에 전체 스위트를 띄우면 `unable to create native thread`로 실행기가 멈춰, 14개 테스트 패키지를 묶음으로 나눠 실행하고 합산했다(모든 패키지 최소 1회 실행). 신규 `AgentInboxControllerTest` 12건은 단독 실행에서도 통과했다.
- 프론트: `cd frontend && npm run lint` 통과, `npm run build`(`tsc -b && vite build`) 통과, `npm test`(`vitest run`) 19개 파일 149건 통과.
- 로컬 실행 smoke: 빌드한 jar를 H2 기본 프로파일·스모크 세션으로 띄워 키 발급 → 인입(201) → 중복(200, `duplicate=true`, 빠진 선택 값 유지) → 목록 최신순 → 가져오기(200) → 삭제(204/404) → 재발급(이전 키 401)·해제(이후 401)와 로그에 키 원문이 없음을 HTTP로 확인했다.
- `python3 scripts/check-ai-readiness.py` 통과.
- PR CI(실행 49353448993): `Validate PR contract`, `Validate Agent OS docs`, `Test and build backend`, `Test and build frontend`, `Build backend container`, `Run compose smoke test`, `Verify Flyway migrations on PostgreSQL`, `PR CI Gate` 모두 통과. 첫 실행에서 `PostgresMigrationTest`의 적용 이력 목록이 V9를 담지 않아 실패했고(`AssertionFailedError at PostgresMigrationTest.java:80`), 1~9로 갱신하고 추천함 테이블·유니크 제약 검증을 추가해 재실행에서 통과했다. 로컬 PostgreSQL 재현은 이 환경에 `/etc/passwd` 항목이 없어 `initdb`가 실행 사용자 ID를 조회하지 못해 불가능했다.
- Docker가 없는 실행 환경이라 `docker compose -f compose.local.yaml up -d --build`와 `scripts/smoke-test.sh`는 실행하지 못했고, Playwright 브라우저 내려받기가 차단돼 `npm run test:e2e`도 실행하지 못했다. 런타임 smoke 없이 로컬 실행 검증을 완료로 보고하지 않는다.
