# 시스템 개요

## 핵심 요약

JDSnack은 운영에서 React SPA를 Vercel에, Spring Boot API를 Railway에 배포합니다. [Vercel rewrite](../../frontend/vercel.json)가 브라우저의 `/api` 요청을 Railway로 전달합니다.

## 시스템 구성

- 사용자 브라우저에서 React SPA 실행
- React가 공고, 이력서 두 단계를 거쳐 공고와 이력서를 `/api/analysis`로 한 번에 전송
- 공고 링크는 `/api/jd/fetch`에서 본문과 제목 기준 섹션별 개수를 반환하고, 이력서 파일은 `/api/analysis/resume-file-check`에서 파일 상태와 읽기 성공 시 글자 수를 반환
- 로컬·CI 통합 검증은 [`compose.local.yaml`](../../compose.local.yaml)로 프론트와 백엔드 컨테이너를 함께 실행
- Spring Boot가 인증·입력 검증·분석 orchestration·JD 수집을 담당
- Gemini 호출과 사람인·원티드·잡코리아 JD 수집은 백엔드 provider/adapter 경계에서만 수행
- 새 분석은 요청 중에 JD 적합도만 실행하고, 문장 첨삭은 사용자가 문장 고치기를 누를 때 `/api/analysis/sentence`로 따로 실행한다. 같은 분석의 연속 요청은 일일 한도를 다시 쓰지 않는다. DB에는 계정 식별자와 일일 사용량을 기록한다.
- 독립 ATS 미리보기(`/api/ats/preview`)는 서버 규칙으로 키워드와 이력서 구조를 평가한다.
- 자기소개서 초안은 분석 결과의 이력서 본문으로 별도 요청하며, 같은 일일 한도를 쓰고 AI 호출 로그에는 `COVER_LETTER` 메타데이터만 남긴다
- 저장 스키마는 H2·PostgreSQL 공통 Flyway migration으로 기동 시 버전 관리하며, SQL 초기화 파일을 매 부팅 재실행하지 않는다
- AI 에이전트(피클 등)는 사용자별 연결 키(`X-Agent-Key`)로 `/api/agent-inbox/postings`에 공고를 보내고, 로그인 사용자는 추천함에서 목록(30건씩 나눠 읽기)·상세·가져오기·여러 건 정리를 합니다. 인입 링크는 저장만 하고 서버가 열지 않는다

## Dependency & data flow

```mermaid
flowchart LR
  Browser["Browser"] --> Frontend["React frontend\ncomponents → hooks → services"]
  Frontend -->|"/api + session cookie via Vercel rewrite"| Backend["Spring Boot on Railway\nController → Service"]
  Backend --> Auth["Google OAuth / session"]
  Backend -->|"/api/analysis/resume-file-check"| ResumeCheck["Extract and validate resume → status, READY text length"]
  Backend -->|"/api/analysis"| Bundle["Validate input and reserve ANALYSIS quota"]
  Bundle --> Analysis["JD match"]
  Backend -->|"/api/analysis/sentence"| Sentence["Sentence editing\nReuse ANALYSIS quota for the same analysis"]
  Sentence -->|"Gemini mode · cache miss"| Gemini
  Backend -->|"/api/ats/preview"| Preview["ATS preview\nServer-side rule-based scoring"]
  Agent["AI 에이전트 (피클 등)"] -->|"X-Agent-Key: /api/agent-inbox/postings"| AgentInbox["연결 키 검증 → 사용자 추천함 저장"]
  Frontend -->|"/api/agent-inbox · session cookie"| AgentInbox
  AgentInbox -->|"목록 · 가져오기 · 삭제 · 연결 키"| Frontend
  AgentInbox --> Store
  Backend -->|"/api/analysis/cover-letter"| CoverLetter["Cover letter draft (same ANALYSIS quota)"]
  Bundle --> Quota[("Quota by account, Seoul date, and type")]
  CoverLetter --> Quota
  CoverLetter --> Gemini
  Analysis -->|"JD 적합도 결과: 공고 섹션 · 판정과 인용 · 경력 비교 · 기술 스택 · Gap · 누락 키워드"| Frontend
  Frontend -->|"화면 메모리: 이력서 원문 · 첨삭 목록"| ResumeCompare["결과 화면의 문장 고치기 · 이력서 비교와 복사"]
  Backend -->|"/api/interview/preview · /api/interview/feedback"| Interview["Validate input and reserve INTERVIEW quota"]
  Interview --> Quota
  Interview --> Gemini
  Backend -->|"/api/jd/fetch"| JdUrl["Extract and validate one URL · resolve allowed Saramin short links · normalize to desktop"]
  JdUrl --> Jd["JD fetch adapter\nSaramin fallback · Wanted Next.js and RSC ID matching · JobKorea iframe/srcdoc/RSC"]
  Jd -->|"유효 이미지 최초 전송 전"| Ocr["Reserve JD_OCR quota once per fetch"]
  Ocr --> Quota
  Ocr -->|"예약 성공"| Gemini
  Jd -->|"최종 공고 본문 · 제목 기준 섹션별 개수"| Frontend
  JdUrl -->|"서비스 완료 시 성공·실패 한 건"| JdLog[("JD 수집 결과")]
  Jd -->|"서비스 완료 결과에 수집 방식 포함"| JdUrl
  Backend -->|"/api/admin/jd-fetch/summary · 세션 및 관리자 인가"| JdSummary["사이트별 수집 집계"]
  JdSummary -->|"UTC 조회 구간"| JdLog
  JdRetention["일일 보관 정리"] -->|"90일 초과 행 삭제"| JdLog
  Analysis --> Gemini["Gemini provider\nserver-side only"]
  Backend --> Store["Account identity + daily usage"]
  Frontend -->|"/api/admin/ai-usage · 기간 / 사용자 코드"| AdminUsage["관리자 인가 → AI 사용량 조회"]
  AdminUsage -->|계정과 일일 한도| Store
  AdminUsage --> CallLog["AI 호출 메타데이터"]
  AdminUsage -->|요약 / 사용자별 집계 / 호출 로그| Frontend
  Backend -->|"startup"| Flyway["Flyway\nversioned migrations"]
  Flyway --> Store
  Flyway --> JdLog
  Flyway --> Legacy["Legacy analysis tables\nretained schema and data"]
  Backend --> Tests["JUnit + fixture + compose smoke"]
  Frontend --> UiTests["Vitest + Playwright"]

  MainPush["main / codex-auto Issues"] --> Dispatcher["loop-queue.sh\nPC loop-run: 120s마다·항목 종료 직후"]
  Dispatcher --> Queue["spec-queue.json + codex-auto Issues\n활성 Spec별 준비 티켓과 승격 후보"]
  Dispatcher --> DispatchGuard["슬롯 정원·차단·경로 겹침 확인"]
  DispatchGuard --> Item["loop:queued Issue\n목록 반영 뒤 다음 배정 평가"]
  DispatchGuard -->|"머지 후 계획서 갱신 확인"| MergeEvidence["원본 티켓 PR·수용 기준"]
  MergeEvidence -->|확인 완료| Item
  MergeEvidence -->|검증 대기| Human
  DispatchGuard -->|Spec 승격 후보| PromotionGuard["열린 Spec 작업과 PR 확인\n고아 Spec 브랜치 기록·정리"]
  PromotionGuard -->|승격 가능| Item
  Item --> Worker["PC loop worker\nloop-run.mjs (Task Scheduler → WSL Node)"]
  Worker --> Admission["신규 배정 차단 확인\n공통 실행 잠금·프로세스 내 항목 소유권과 라벨 확인"]
  Admission --> Slot["실행 슬롯 1 또는 2\n슬롯별 상태·Gradle 홈·Playwright 포트"]
  Slot --> SpecPlanner["Codex Spec planner\nbackends.json documentation-planning"]
  SpecPlanner --> ArchiveLinks["실행기에서 기존 Spec 보존 확인\n보관 링크 갱신 후 문서 하네스 실행"]
  ArchiveLinks --> SpecPR["automation/spec-* promotion PR"]
  Slot --> Codex["Codex T1..Tn / bug worker\nbackends.json implementation"]
  Slot --> ReviewRepair["리뷰 반려 수리\n모델은 충돌 파일 수정, 실행기는 병합·테스트"]
  Slot --> PlanSync["최신 main 재검증\n계획서 갱신 PR"]
  Codex --> Publish["loop-execute.mjs\n게시 전 main 반영·재검증"]
  Slot -->|"동일 작업의 보존 커밋"| Publish
  Publish --> Preflight["로컬 PR 계약·변경 경로별 문서 하네스"]
  Preflight -->|통과| Branch["codex/* push"]
  Preflight -->|"오류, 최대 2회"| Repair["Codex 수정"]
  Repair --> Publish
  Preflight -->|재검사 실패| Human
  Branch --> PullRequest["검증된 제목·본문으로 PR 생성\n또는 기존 PR과 대조"]
  ReviewRepair -->|"검증 통과 후 같은 브랜치에 푸시"| PrContract
  ReviewRepair -->|"모델 한도·로그인 중단"| RepairWait["loop:blocked\n재개 시각 기록"]
  RepairWait -->|"대기 후 기존 PR 수리 재배정"| Admission
  ReviewRepair -->|"충돌 해결·검증 실패"| Human
  PullRequest -->|확인| PrContract["PR CI Router\ndetect: 경로 선택 + Validate PR contract\nPR CI Gate: 선택 CI 결과 검증"]
  PullRequest -->|확인 실패| Human
  PlanSync --> PrContract
  SpecPR --> PrContract
  PrContract --> Reuse["직전 PASS에서 원본 리뷰까지 출처 추적\n각 base 갱신과 현재 CI 확인"]
  Reuse -->|조건 충족| Check["현재 head에 review check 게시"]
  PrContract --> CiEvidence["현재 head CI 근거\ntrusted Router + 독립 job/step + 경로 선택 + 정규화 도구 보고"]
  PrContract --> BrowserEvidence["frontend 선택 시 Playwright fixture\nGitHub-hosted, Gate 완료 대기"]
  BrowserEvidence --> CiEvidence
  Reuse -->|"전체 리뷰 (충돌 해결 커밋 포함)"| CiEvidence
  CiEvidence -->|"GitHub run/attempt/job/check/checkout 대조"| Review["review job\nClaude primary / Codex read-only fallback\nPASS ≥ 4, risk = labels only"]
  Review -->|PASS| Check
  Check -->|PASS| RealUrl["real_url_e2e\n(JD extraction changes only)"]
  RealUrl -->|pass| Approval["dependent approval job\nrecheck PR SHA + required checks"]
  Approval -->|squash merge reviewed head| MainPush
  MainPush -->|기존 이미지 게시 대상 경로| GhcrPublish["Container Flow\nGHCR latest + merge SHA / prod pull"]
  ManualCi["workflow_dispatch\nBackend / Frontend / Docs / Container"] --> ManualChecks["테스트·빌드·health·Compose smoke"]
  Review -->|"fail / invalid result"| Human["needs-human alert"]
  Review -->|"NEEDS_HUMAN / REQUEST_CHANGES"| Rejection["리뷰 반려: codex/* Issue\n(runner 소유자 로그인)"]
  PrContract -->|"현재 head 필수 CI 실패"| CiFeedback["PR Feedback Detector\n루프 PR·현재 head·실패 근거 확인"]
  CiFeedback -->|"일반 실패, 연속 3회 미만"| Rejection
  CiFeedback -->|"연속 3회 도달"| Human
  CiFeedback -->|"일시적 실패만, 첫 시도"| CiRerun["같은 Actions run 1회 재실행\n(runner 소유자 로그인)"]
  CiRerun -->|"재실행 완료 이벤트"| CiFeedback
  CiFeedback -->|"ACTION_REQUIRED · run 확인 불가 · 재실행 거부"| Human
  Rejection --> Dispatcher
  Worker -->|"loop:failed / loop:blocked"| Human
```

### Change impact guide

| 변경 지점 | 함께 확인할 대상 |
|---|---|
| `frontend/src/services/*` | hook, `App.test.tsx`, UI spec, backend controller contract |
| `backend/.../Controller` | Service, request/response DTO, API spec, controller test |
| `backend/.../Service` | provider/adapter, fixture test, error contract |
| 인증·세션 | `AuthGate`, authentication filter, 보호 API 401 test, smoke test |
| 에이전트 인입(`X-Agent-Key`) | `AuthenticationFilter` 예외 경로, `agentinbox` Controller/Service, 추천함 화면, [추천함 API 계약](agent-inbox-api-spec.md) |
| compose·runtime | container workflow, health endpoint, `scripts/smoke-test.sh` |

## 문서 역할

- 상세 백엔드 구조: [backend-architecture.md](backend-architecture.md)
- 상세 프론트 구조: [frontend-architecture.md](frontend-architecture.md)
- 통합/배포 구조: [integration-architecture.md](integration-architecture.md)
- 현재 구현 계약: [`../../.agent-os/standards/index.yml`](../../.agent-os/standards/index.yml)의 active spec과 이 문서를 함께 확인

## 핵심 불변 조건

- 운영 브라우저는 Vercel과 같은 출처의 `/api` 경로를 사용합니다.
- JD 적합도, 문장 첨삭, 자기소개서 초안, 모의 면접, JD 이미지 OCR의 Gemini 호출은 백엔드 경계에서만 수행합니다. 프론트는 API 계약과 비밀값 비노출 규칙을 지킵니다.
- 프론트는 API 계약에만 의존하고 외부 AI 세부 구현은 모릅니다.
- 새 분석의 이력서와 결과는 요청에만 사용합니다. 분석 기록의 메뉴와 API를 폐기했으며 기존 기록 테이블과 데이터는 유지합니다. [분석 API 계약](analysis-api-spec.md) · [분석 UI 계약](analysis-ui-spec.md)
- 현재 분석의 Gap과 누락 키워드는 브라우저 메모리에서 예상 질문 요청으로 이어집니다. 모의 면접의 답변 피드백은 로그인한 사용자에게 제공하며, 요청 내용과 결과를 저장하지 않습니다. [모의 면접 API 계약](interview-api-spec.md) · [모의 면접 UI 계약](interview-ui-spec.md)
- 에이전트가 보낸 공고는 사용자별 추천함에만 저장합니다. 공고는 근무지·경력·고용형태와 주요업무·자격요건·우대사항·기술스택을 항목별 칸에, 마감일을 `deadline_date`(DATE)에 함께 저장해 목록에서 마감 순서·마감 지난 정리를 할 수 있습니다. 키 원문은 발급 시 한 번만 보여 주고 해시만 저장하며, 인입 링크를 서버가 열지 않습니다. [추천함 API 계약](agent-inbox-api-spec.md) · [추천함 UI 계약](agent-inbox-ui-spec.md)
- Spec 자동화는 `spec-queue.json`을 실행 큐로 사용합니다. 개발자 PC의 [루프 워커](../../.agent-os/operations/loop-worker.md)가 주기마다 loop-queue로 활성 Spec별 준비 티켓을 평가하고 슬롯과 예상 변경 경로가 허용하는 범위에서 항목을 배정한 뒤 Codex로 실행합니다(ADR-050).
