# 주요 결정 기록

> **번호 체계(2026-07-18 일원화)**: ADR·DECISION·`.agent-os/adr/` 파일은 **하나의 연속 번호**를 공유합니다.
> 이 파일의 ADR-001~006·DECISION-007~013에 이어 기술 ADR 파일이 adr-014~018을 사용 중이며,
> **새 결정은 ADR-019부터 `.agent-os/adr/`에 파일로 추가**합니다(frontmatter: id·status·risk·related_specs).
> 이 파일은 기존 결정의 보관과 인덱스 역할을 유지합니다.
> 아키텍처·운영·제품 결정이 나오면 그 결정을 반영하는 PR(또는 결정 직후 문서 PR)에 ADR 파일과 이 색인 항목을 함께 추가합니다.

## ADR-001 단일 저장소 운영

- 결정: 문서, 백엔드, 프론트엔드를 한 저장소에서 관리합니다.
- 이유: 구조 파악이 쉽고 학습/개발 흐름을 한 번에 관리할 수 있습니다.

## ADR-002 문서 우선 개발

- 결정: 기능 구현 전 spec과 standards를 먼저 정리합니다.
- 이유: 구현과 문서가 어긋나면 유지보수가 어려워집니다.

## ADR-003 MVP는 단순 흐름 우선

- 결정: 복잡한 계정보다 이력서/JD 분석 핵심 흐름을 먼저 완성합니다.
- 이유: 가장 먼저 검증해야 할 가치는 분석 품질과 사용 흐름입니다.

## ADR-004 최종 배포는 분리 컨테이너형

- 결정: 프론트엔드와 백엔드는 각각 독립 컨테이너로 배포합니다.
- 이유: 역할 분리가 명확하고, 프론트 정적 자산과 백엔드 API를 독립적으로 교체하기 쉽습니다.
- 이유: 1.5차 MVP와 2차 MVP에서 업로드, 외부 AI 연동, 보안 설정이 늘어나도 배포 경계를 유지하기 좋습니다.
- 운영 기준: 로컬과 CI는 `compose.yaml`을 기준으로 통합 검증하고, 운영 환경에서도 reverse proxy 또는 ingress 뒤에서 `frontend`와 `backend`를 분리 유지합니다.

## ADR-005 실행 환경 중단과 run-state 기반 재개

- 결정: Codex 구현 루프는 실행 호스트의 상태에 의존합니다. Mac이 잠자기 또는 종료 상태가 되면 Codex 구현, `cron`·`launchd` 감지, Claude 리뷰 호출을 모두 중단합니다.
- 결정: 호스트가 깨어나거나 다시 시작되면 오케스트레이터가 영속적인 `run-state`를 읽고 마지막으로 저장된 단계부터 작업을 재개합니다.
- 결정: `run-state`에는 최소한 `run_id`, `spec_id`, 작업 브랜치, 현재 단계, 재시도 횟수, 마지막 완료 단계, 갱신 시각, 잠금 상태를 기록합니다.
- 결정: 실행 중단은 자동으로 spec을 새로 시작하거나 실패 처리하지 않습니다. spec의 생명주기 상태와 실행 중단 상태를 분리합니다.
- 결정: 이미 완료된 spec·단계·리뷰 시도는 멱등성 키와 상태 확인으로 다시 실행하지 않습니다. 외부 작업의 결과가 불확실한 경우에는 재실행 전에 GitHub 상태를 조회해 조정합니다.

### 이유

배터리 사용 환경에서는 Mac의 잠자기·종료를 피할 수 없습니다. 프로세스 메모리에만 상태를 두면 재부팅 후 같은 spec을 처음부터 구현하거나 PR·리뷰를 중복 실행할 수 있으므로, 실행 상태를 별도로 영속화해야 합니다.

### 영향

- Mac을 켜둔 동안에는 로컬 실행을 사용할 수 있습니다.
- 밤새 무인 실행이 필요하면 항상 켜진 VPS·홈서버·GitHub-hosted 실행 환경으로 오케스트레이터를 옮겨야 합니다.
- `run-state`의 구체적인 저장소와 복구 스크립트는 별도 오케스트레이터 구현 spec에서 정합니다.

## ADR-006 필수 테스트 의존성 중단 시 전체 spec 차단

- 결정: 현재 spec의 acceptance criteria 또는 test scenarios가 필수로 요구하는 DB·Redis·외부 서비스가 하나라도 준비되지 않으면 해당 spec 실행 전체를 중단합니다.
- 결정: 필수 의존성이 없는 상태에서는 구현 완료, 테스트 통과, 코드 리뷰, PR 생성·갱신, 다음 spec 진행을 허용하지 않습니다.
- 결정: 실행 상태에는 `status: blocked`, 차단 사유, 문제가 된 서비스 목록, 복구 후 재개할 단계(`resume_phase`)를 기록합니다.
- 결정: 의존성 복구 재시도는 코드 수정·리뷰 재시도 횟수와 분리합니다. 로컬 환경에서 Docker Desktop이나 Compose를 사용자 동의 없이 자동으로 다시 켜지 않습니다.

### 이유

필수 DB가 꺼진 상태에서 단위 테스트 일부만 실행하면 전체 검증이 끝난 것처럼 보이거나, 불완전한 결과로 PR과 다음 spec이 진행될 수 있습니다. 이를 막으려면 필수 의존성 하나의 중단을 현재 spec 전체의 차단 조건으로 취급해야 합니다.

### 재개 기준

의존성이 복구되면 오케스트레이터는 `run-state`를 읽고 저장된 `resume_phase`부터 재개합니다. 구현을 처음부터 다시 시작하지 않으며, 복구 전의 테스트 결과는 최종 통과 근거로 재사용하지 않습니다.

## DECISION-007 서비스 MVP 범위

- 결정: 서비스 MVP는 `OAuth 1개 공급자 로그인 → 이력서 저장 → JD 입력 또는 사람인 링크 수집 → AI 이력서 진단·JD 매칭 → 결과 저장 → 과거 결과 조회`의 완전한 사용자 흐름으로 정의합니다.
- 포함: 사용자 계정, 사용자 소유 데이터, PostgreSQL 기반 영속화 방향, 이력서·JD·분석 결과의 저장과 재조회.
- 제외: 추가 OAuth 공급자, JobKorea·RocketPunch 연동, ATS 분석, 모의면접, 결제, Redis 캐시·비동기 worker의 선제 도입.
- 기술 분리: PostgreSQL의 구체적인 스키마·마이그레이션·운영·복구 방식은 별도 technical ADR에서 확정한 뒤 구현합니다.

### 이유

기존 Phase 1~2.5는 기능 검증 중심의 MVP였고, 현재는 이력서와 분석 결과를 장기 보존하는 서비스 기반이 비어 있습니다. 서비스 MVP는 기능 목록이 아니라 사용자가 로그인부터 결과 재사용까지 한 번에 완료할 수 있는 제품 가치 단위로 정의합니다.

## DECISION-008 분석 이력 삭제 시 입력·결과 즉시 영구 삭제

- 결정: 사용자가 분석 이력을 삭제하면 해당 이력의 제출 당시 이력서 텍스트, JD, AI 분석 결과를 즉시 함께 영구 삭제합니다.
- 결정: PDF/DOCX 원본 파일은 애초에 텍스트 추출 후 보관하지 않습니다.
- 이유: 사용자의 삭제 의도를 입력 사본과 결과까지 일관되게 반영하고, 개인정보 최소 보관 원칙을 지킵니다.
- 영향: 삭제 후 해당 분석 이력은 조회·재시도할 수 없으며, 복구 기능은 제공하지 않습니다.

## DECISION-009 재시도는 새 분석 이력으로 저장

- 결정: 분석 재시도 결과는 기존 분석 이력을 덮어쓰지 않고 새 분석 이력으로 저장합니다.
- 결정: 재시도는 기존 분석 이력의 제출 당시 이력서 텍스트와 JD 사본을 그대로 사용합니다.
- 이유: 과거 결과와 재시도 결과를 비교할 수 있고, 제출 당시 결과의 불변성을 유지할 수 있습니다.
- 영향: 같은 입력으로 재시도해도 분석 이력이 추가됩니다.

## DECISION-010 1차 OAuth 공급자는 Google

- 결정: Service MVP의 단일 OAuth 공급자는 Google OAuth 2.0/OIDC로 시작합니다.
- 결정: MVP는 `openid`, `email`, `profile` 수준의 기본 식별 정보만 요청합니다.
- 이유: 기본 식별 스코프 중심으로 구현해 검수 부담을 낮추고, provider 토큰과 내부 사용자 식별을 분리할 수 있습니다.
- 영향: Kakao 등 추가 공급자는 MVP 범위에서 제외하며, 이후 별도 provider 경계로 추가합니다.
- 상세(Context·검토 대안·risk): [adr-015-oauth-provider](../adr/adr-015-oauth-provider.md) — 같은 결정의 기술 ADR. 내용 충돌 시 adr 파일이 정본.

## DECISION-011 이력서는 분석 이력의 입력 사본으로만 보존

- 결정: 별도의 이력서 라이브러리·작성 기능은 만들지 않고, 분석 요청 시 제출한 이력서 텍스트만 해당 분석 이력에 보존합니다.
- 결정: PDF/DOCX 원본 파일은 저장하지 않으며, 새 분석을 시작할 때 사용자가 기존 이력서를 다시 입력하거나 업로드합니다.
- 이유: JDSnack을 이력서 관리 도구가 아니라 기존 이력서 분석 도구로 한정하고, 보관 데이터를 최소화합니다.
- 영향: 재시도는 기존 분석 이력의 입력 사본을 사용하지만, 새 분석은 별도 입력으로 시작합니다.

## DECISION-012 JD 링크는 본문 스냅샷과 출처 URL을 저장

- 결정: 사람인 링크로 수집한 JD는 분석 당시 추출된 본문과 출처 URL을 함께 분석 이력에 저장합니다.
- 결정: 재시도·이력 조회에서는 저장된 본문 스냅샷을 사용하며 출처 URL을 다시 수집하지 않습니다.
- 이유: 당시 분석 내용을 재현하면서 원출처를 확인할 수 있고, 외부 공고 변경·삭제에 영향을 받지 않습니다.
- 영향: 저장된 URL은 출처 표시용 메타데이터이며 최신 JD 동기화 기능은 MVP 범위에 포함하지 않습니다.

## DECISION-013 AI 분석 실패도 실패 상태 이력으로 저장

- 결정: AI 분석이 실패해도 제출 당시 이력서 텍스트와 JD를 포함한 분석 이력을 `FAILED` 상태로 저장합니다.
- 결정: 실패 이력의 재시도는 기존 이력을 덮어쓰지 않고 새 분석 이력을 생성합니다.
- 이유: 사용자가 입력을 다시 제출하지 않고 재시도할 수 있으며, 분석 요청의 성공·실패 상태를 명확히 확인할 수 있습니다.
- 영향: 실패 이력에도 사용자 입력 사본이 보존되므로 일반 분석 이력과 동일한 삭제 정책을 적용합니다.

## ADR-019 PostgreSQL Service MVP 영속 저장소

- 결정: Service MVP 운영 영속 저장소는 PostgreSQL을 사용하고, 애플리케이션은 `JdbcTemplate` 기반 저장 경계를 사용합니다.
- 상태: `accepted` (2026-07-19 사용자 승인)
- 상세: [adr-019-postgresql-service-storage](../adr/adr-019-postgresql-service-storage.md)
- 대체: [ADR-014 PostgreSQL](../adr/adr-014-postgresql.md)

## ADR-020 분석 입력 스냅샷 사용자 소유 저장

- 결정: 제출 당시 정규화된 이력서 텍스트·JD 본문·출처 URL을 사용자 소유 Analysis Record 입력 스냅샷으로 저장하고 PDF/DOCX 원본은 저장하지 않습니다.
- 상태: `superseded` (2026-07-19 사용자 승인, 2026-12-03 [ADR-023](../adr/adr-023-no-server-resume-storage.md)으로 대체)
- 상세: [adr-020-analysis-input-record](../adr/adr-020-analysis-input-record.md)
- 대체: [ADR-017 Analysis Record](../adr/adr-017-analysis-record.md)

## ADR-021 결정론적 AI 품질 평가

- 결정: 성공한 분석 이력마다 결정론적 평가 기준으로 AI 응답 품질을 계산하고, 평가 기준 버전을 함께 보존합니다.
- 근거: 이력서 진단과 JD 매칭의 각 사용자 표시 주장에는 이력서 또는 JD 원문에서 확인 가능한 인용 근거를 하나 이상 배열로 포함합니다.
- 기준: `quality-v1`은 응답 형식 준수 30점, 원문 근거 연결성 50점, 결과 완성도 20점으로 계산하고 반복 실행 일관성은 제외합니다.
- 계산: 각 항목은 기대한 검증 중 통과한 비율로 점수를 계산하며, JSON 해석 불가는 품질 감점이 아닌 Result Unavailable입니다.
- 구간: 90점 이상은 `검증 양호`, 70~89점은 `일부 확인 필요`, 69점 이하는 `재분석 권장`, 결과 미생성은 점수 없이 `평가 불가`로 표시합니다.
- 표시: 사용자는 품질 점수·항목별 결과·평가 기준 버전만 보고, 모델·프롬프트 버전은 이력의 운영 메타데이터로 보존합니다.
- 근거 표시: 각 결과 항목의 출처·최대 200자 인용문은 모달이 아닌 기본 접힘 `근거 보기`로 사용자에게 제공합니다.
- 저장: 품질 평가와 실행 버전은 별도 테이블 없이 같은 `analysis_history` 행의 결과 스냅샷으로 영속 보관하고, 이력 삭제 시 함께 삭제합니다.
- 실행 버전: 이력서 진단·JD 매칭·품질 평가별 모델·프롬프트·평가 기준을 각각 기록합니다.
- 식별자: 버전은 서버 설정의 명시적 이름으로 저장하며 Git SHA와 프롬프트 원문은 저장하지 않습니다.
- 전환: 보존할 기존 사용자 이력이 없으므로 새 스키마부터 품질 스냅샷을 만들며, 백필·`평가 정보 없음` UI는 만들지 않습니다.
- 상태: 낮은 품질은 결과를 숨기지 않으며, 해석 주의와 재시도만 안내합니다.
- 실패 표시: 내부 `FAILED` 이력은 사용자에게 Result Unavailable로 보여 주고, 입력 보존·원인별 재시도 또는 입력 보완 행동을 안내합니다. 품질점수·기술 예외는 표시하지 않습니다.
- 완성 경계: 이력서 진단과 JD 매칭 중 하나라도 실패하면 부분 결과를 보여 주지 않고 Result Unavailable로 처리합니다.
- 제외: 첫 버전은 별도 AI 평가기 호출과 동일 입력 반복 실행을 하지 않습니다.
- 이유: 품질 신호를 재현·설명 가능하게 제공하면서 추가 AI 비용과 지연을 피합니다.
- 상세: [adr-021-deterministic-ai-quality-assessment](../adr/adr-021-deterministic-ai-quality-assessment.md)

## ADR-022 H2·PostgreSQL 스키마 마이그레이션

- 결정: Flyway를 사용하고 H2·PostgreSQL이 `backend/src/main/resources/db/migration/`의 같은 versioned migration을 실행합니다.
- 결정: `spring.sql.init`의 매 부팅 SQL 재실행은 사용하지 않습니다.
- 범위: 기존 수동 운영 DB 전환과 backup/restore는 별도 운영 작업으로 둡니다.
- 상태: `accepted` (Issue #175 implementation scope, 2026-09-15)
- 상세: [adr-022-flyway-schema-migrations](../adr/adr-022-flyway-schema-migrations.md)

## ADR-023 이력서 본문·상세 결과 서버 미저장

- 결정: 새 분석은 결과를 응답으로만 반환하고 이력서 본문·JD 입력·상세 결과를 DB에 저장하지 않습니다. 이력서 저장 재사용 기능은 만들지 않습니다.
- 상태: `accepted` (개발자 결정, 2026-12-03 Issue #250, 2026-12-08 #307·#324 종료)
- 상세: [adr-023-no-server-resume-storage](../adr/adr-023-no-server-resume-storage.md)
- 대체: [ADR-020](../adr/adr-020-analysis-input-record.md), DECISION-007(저장 흐름)·008·009·011~013의 저장 전제

## ADR-024 자율 루프 디스패처·PC 워커 분리

- 결정: Actions는 다음 작업을 이슈로 큐에 넣고 끝나며, 개발자 PC 상시 워커가 Codex 구현을 실행합니다.
- 상태: `accepted` (개발자 결정, 2026-12-03 Issue #283)
- 상세: [adr-024-loop-dispatcher-and-pc-worker](../adr/adr-024-loop-dispatcher-and-pc-worker.md)

## ADR-025 실행기가 Codex 대신 커밋

- 결정: Codex는 변경만 남기고 루프 실행기가 공백 검사 후 커밋·게시합니다.
- 상태: `accepted` (개발자 결정, 2026-12-05 PR #299)
- 상세: [adr-025-executor-commits-for-codex](../adr/adr-025-executor-commits-for-codex.md)

## ADR-026 리뷰 반려 수정은 PC 워커

- 결정: 리뷰 미통과 시 반려 이슈를 만들고 PC 워커가 같은 브랜치를 수정합니다. 3회 실패 후 needs-human.
- 상태: `accepted` (개발자 결정, 2026-12-09 PR #402)
- 상세: [adr-026-review-repair-on-pc-worker](../adr/adr-026-review-repair-on-pc-worker.md)

## ADR-027 게시 전 Claude 자체 리뷰

- 결정: 브랜치 게시 직전 Claude가 읽기 전용으로 리뷰하고, 미달이면 Codex 수정 1회 후 게시합니다.
- 상태: `superseded` (개발자 결정, 2026-12-09 PR #409, 2026-12-10 [ADR-033](../adr/adr-033-self-review-without-fix-round.md)으로 대체)
- 상세: [adr-027-claude-self-review-before-publish](../adr/adr-027-claude-self-review-before-publish.md)

## ADR-028 Codex 한도 시 Claude 자동 폴백

- 결정: 한도·인증 오류면 승인 없이 Claude가 이어서 구현하고, 폴백 PR이 High-risk면 개발자가 머지합니다.
- 상태: `accepted` (개발자 결정, 2026-12-09 PR #410)
- 상세: [adr-028-claude-fallback-on-codex-limit](../adr/adr-028-claude-fallback-on-codex-limit.md)

## ADR-029 Codex 토큰 절감 방식

- 결정: 티켓 분할 대신 테스트 범위·출력 축소 지시와 티켓별 사용량 기록으로 절감합니다.
- 상태: `accepted` (개발자 결정, 2026-12-09 PR #408)
- 상세: [adr-029-codex-token-reduction](../adr/adr-029-codex-token-reduction.md)

## ADR-030 Montage 디자인 시스템과 고정 화면 높이

- 결정: 화면은 Montage 기준이며 높이를 고정하고 본문만 내부 스크롤합니다.
- 상태: `superseded` (개발자 결정, 2026-12-08~09, 2026-12-30 [ADR-061](../adr/adr-061-confirmed-app-web-mockup.md)로 대체)
- 상세: [adr-030-montage-design-system](../adr/adr-030-montage-design-system.md)

## ADR-031 JD 적합도 주요업무 매칭 중심

- 결정: 주요업무 항목별 판정과 원문 근거로 보여 주고 합격률 %는 쓰지 않습니다.
- 상태: `accepted` (개발자 결정, 2026-12-08 Issue #329)
- 상세: [adr-031-jd-fit-by-main-duties](../adr/adr-031-jd-fit-by-main-duties.md)

## ADR-032 관리자 검색은 사용자 코드

- 결정: 관리자는 이메일 대신 userRef로 사용자를 찾고, 응답에 식별 정보·원문을 넣지 않습니다.
- 상태: `accepted` (개발자 결정, 2026-12-08)
- 상세: [adr-032-admin-search-by-user-code](../adr/adr-032-admin-search-by-user-code.md)

## ADR-033 자체 리뷰 미달이어도 수정 없이 게시

- 결정: 게시 전 Claude 자체 리뷰가 미달이어도 Codex 수정 없이 게시하고, 수정은 PR 리뷰 반려 때 한 번만 합니다.
- 상태: `accepted` (개발자 결정, 2026-12-10)
- 상세: [adr-033-self-review-without-fix-round](../adr/adr-033-self-review-without-fix-round.md)

## ADR-034 README는 포트폴리오형

- 결정: README는 처음 보는 사람 기준으로 기능·아키텍처·에이전트 개발 방식을 보여 주고, API·환경 변수·자동화 세부는 `docs/development.md`로 옮깁니다.
- 상태: `superseded` (개발자 결정, 2026-12-10 Issue #454, 2026-12-26 [ADR-059](../adr/adr-059-readme-run-first.md)으로 대체)
- 상세: [adr-034-portfolio-readme](../adr/adr-034-portfolio-readme.md)

## ADR-035 면접 화면은 조용한 목록·한 질문 집중

- 결정: W6 팝업은 선으로 나눈 질문 목록과 펼침형 답변 포인트, W7은 가운데 한 열에서 질문 하나에 집중하고 피드백은 색 배경 없이 `잘한 점`·`보탤 점`·`조심할 점`으로 표시합니다.
- 상태: `superseded` (개발자 결정, 2026-12-11 Issue #461, 2026-12-30 [ADR-061](../adr/adr-061-confirmed-app-web-mockup.md)로 대체)
- 상세: [adr-035-interview-screen-quiet-list](../adr/adr-035-interview-screen-quiet-list.md)

## ADR-036 AI 사용 한도를 기능별로 예약

- 결정: 계정·서울 날짜·한도 종류별로 제공자 호출 전에 예약하고, 분석과 자기소개서는 기존 사용량을 이어받아 기본 5회를 공유합니다.
- 상태: `accepted` (2026-12-12 Issue #463 T1)
- 상세: [adr-036-feature-specific-ai-quotas](../adr/adr-036-feature-specific-ai-quotas.md)

## ADR-037 활성 Spec 두 개와 경로 기반 병렬 배정

- 결정: 활성 Spec을 최대 두 개 유지하고, 디스패처는 슬롯이 남고 예상 변경 경로가 겹치지 않을 때 병렬로 배정합니다.
- 상태: `accepted` (2026-12-15 Issue #470 T2)
- 상세: [adr-037-parallel-feature-dispatch](../adr/adr-037-parallel-feature-dispatch.md)

## ADR-038 머지된 티켓의 완료 기록 복구

- 결정: 원본 PR 머지와 수용 기준을 확인한 뒤 계획서 갱신을 표준 PR 경로에 태웁니다. 검증이 남으면 Actions에서 사람 확인을 요청합니다.
- 상태: `accepted` (2026-12-15 Issue #496)
- 상세: [adr-038-reconcile-merged-spec-tickets](../adr/adr-038-reconcile-merged-spec-tickets.md)

## ADR-039 GitHub-hosted 러너 과금 분 절감

- 결정: 디스패처를 Windows self-hosted 러너로 이동하고 PR Router 통합과 main 중복 검사 제거를 후속 티켓으로 수행합니다.
- 상태: `accepted` (2026-12-20 Issue #582 T1)
- 상세: [adr-039-ci-hosted-runner-minutes](../adr/adr-039-ci-hosted-runner-minutes.md)

## ADR-040 PR 리뷰 Claude 우선

- 결정: `primaryReviewer`를 `claude`로 바꾸고, Claude가 쓸 수 없을 때의 Codex 대행 리뷰는 `gpt-6.2-sol` high로 실행합니다.
- 상태: `accepted` (2026-12-21 Issue #608)
- 상세: [adr-040-claude-primary-review](../adr/adr-040-claude-primary-review.md)

## ADR-041 PR 리뷰 기준을 문서에서 읽기

- 결정: 루브릭·심각도는 `code-reviewer.md`, 결정은 `pr-review-gate.md`가 정본이고 리뷰 스크립트는 두 문서를 읽어 프롬프트에 넣습니다. PR의 Spec만 넘기고, `needs-human` PR은 자동 머지를 켜지 않습니다.
- 상태: `accepted` (2026-12-21 Issue #610)
- 상세: [adr-041-review-rules-from-documents](../adr/adr-041-review-rules-from-documents.md)

## ADR-042 루프 Codex 실행을 app-server로 바꾸기

- 결정: Windows 루프 워커는 `codex exec` 대신 `scripts/codex-app-server-run.mjs`로 app-server 턴을 실행해 데스크톱 앱에 기록을 남깁니다. 시작 실패 때만 exec로 다시 실행하고, `JDSNACK_CODEX_TRANSPORT=exec`로 되돌립니다.
- 상태: `accepted` (2026-12-21 Issue #615)
- 상세: [adr-042-codex-app-server-transport](../adr/adr-042-codex-app-server-transport.md)

## ADR-043 루프 에이전트 규칙을 프롬프트에서 문서로 옮기기

- 결정: 루프 실행기가 Codex·Claude에게 주는 규칙의 정본은 `.agent-os/operations/loop-agent-guide.md`입니다. 프롬프트는 작업 종류, 읽을 절 이름, 실행마다 달라지는 값만 담습니다.
- 상태: `accepted` (2026-12-21 Issue #617)
- 상세: [adr-043-loop-rules-in-guide](../adr/adr-043-loop-rules-in-guide.md)

## ADR-044 루프 Codex는 앱 예약 작업 대신 app-server로 띄우기

- 결정: 앱 예약 작업은 할 일 없이 확인할 때마다 입력 2만~4만 토큰을 써서(30분 간격이면 주간 약 2~5%), 루프 Codex는 바깥 app-server로 할 일이 있을 때만 띄웁니다. 프로젝트 귀속·실시간 표시는 목표에서 뺍니다.
- 상태: `accepted` (2026-12-21 Issue #619)
- 상세: [adr-044-loop-codex-stays-app-server](../adr/adr-044-loop-codex-stays-app-server.md)

## ADR-045 PR 리뷰 스크립트를 loop-review 하나로 합치기

- 결정: 리뷰 재사용·리뷰·승인 스크립트와 check skip 정책을 `scripts/loop-review.ps1`(`-Step Reuse|Review|Approve`) 하나로 합칩니다. 워크플로 job과 필수 check 이름, 리뷰·승인 권한 분리는 그대로입니다. `review-risk.ps1`은 훅 묶음과 공유하므로 따로 둡니다.
- 상태: `accepted` (2026-12-21 Issue #621)
- 상세: [adr-045-loop-review-connector](../adr/adr-045-loop-review-connector.md)

## ADR-046 리뷰 지적은 한 번에 내고, 4점 이상 P2 이하 COMMENT는 머지하기

- 결정: 리뷰어는 P0~P2를 한 번에 모두 내고, 재리뷰는 직전 리뷰의 head·findings와 바뀐 줄 diff를 받아 이전 지적 해결 여부와 바뀐 줄만 봅니다. 4점 이상에 P2·P3만 남은 `COMMENT`는 필수 check가 통과하면 `PASS`로 처리하고, 남은 지적은 머지 큐 뒤 PR마다 버그 이슈 하나로 넘깁니다.
- 상태: `accepted` (2026-12-21 Issue #589, #588)
- 상세: [adr-046-review-findings-once-and-mergeable-comment](../adr/adr-046-review-findings-once-and-mergeable-comment.md)

## ADR-047 리뷰 반려·CI 실패 피드백을 loop-feedback 하나로 합치기

- 결정: `file-review-rejection.sh`·`pr-feedback-detector.sh`를 `scripts/loop-feedback.sh`(`file`·`detect`·`scan`) 하나로 합치고, CI 실패 감지는 루프 워커가 5분마다 부르는 `scan`으로 옮겨 `pr-feedback-detector.yml`을 없앱니다. 리뷰 반려는 리뷰 워크플로가 바로 남깁니다.
- 상태: `accepted` (2026-12-21 Issue #624)
- 상세: [adr-047-loop-feedback-connector](../adr/adr-047-loop-feedback-connector.md)

## ADR-048 PC 워커를 Node loop-run으로 바꾸고 슬롯마다 따로 돌기

- 결정: PC 워커를 WSL 안 Linux Node.js로 도는 `scripts/loop-run.mjs` 한 프로세스로 바꾸고, 슬롯마다 따로 폴링해 빈 슬롯이 다른 슬롯 작업 중에도 새 항목을 집게 합니다. 배제는 `worker-mode.guard` flock 하나, feedback scan·정리·한도 재개는 주기마다 돌며, 예전 워커는 설치 `-Runner bash`로 7단계까지 남깁니다.
- 상태: `accepted` (2026-12-21 Issue #627, #604)
- 상세: [adr-048-loop-run-node-runner](../adr/adr-048-loop-run-node-runner.md)

## ADR-049 Node 작업 실행기와 게시 검증 통합

- 결정: 항목마다 `scripts/loop-execute.mjs` Node 프로세스가 작업 사본 생성, Spec 승격·구현·수리, 커밋, 로컬 PR 검사, 최신 main 반영·재검증, 게시와 원격 SHA 확인을 처리합니다. Codex 한도 시 Claude 구현 폴백과 Claude 리뷰 장애 시 Codex 리뷰 폴백은 그대로이며, 기존 Bash 실행기·게시기는 `-Runner bash` 되돌리기용으로 7단계까지 남깁니다.
- 상태: `accepted` (2026-12-21 Issue #629)
- 상세: [adr-049-loop-execute-node-publish](../adr/adr-049-loop-execute-node-publish.md)

## ADR-050 작업 고르기를 PC로 옮기고 옛 루프 경로 정리

- 결정: `loop-dispatcher.sh`를 `loop-queue.sh`로 바꾸고 개발자 PC의 `loop-run.mjs`가 120초마다·항목 종료 직후 실행합니다. PC가 만든 항목을 믿도록 표식 신뢰 작성자를 `github-actions[bot]`과 저장소 소유자로 넓히고, 엔진 상태는 실행마다 임시 파일에 둡니다. `autonomous-loop.yml`과 bash 워커·실행기·게시기, `-Runner bash`를 지웁니다.
- 상태: `accepted` (2026-12-21 Issue #631)
- 상세: [adr-050-loop-queue-on-pc](../adr/adr-050-loop-queue-on-pc.md)

## ADR-051 루프 Codex를 Windows MXC 샌드박스로 실행

- 결정: Windows 루프 Codex는 `--config windows.sandbox="mxc"`로 실행해 unelevated 샌드박스의 node 자식 프로세스 `spawn EPERM`(Playwright 실행 불가)을 없앱니다. `JDSNACK_CODEX_WINDOWS_SANDBOX`로 바꾸고 빈 값이면 `config.toml`을 따릅니다. 반려 이슈는 실제 리뷰어 이름을 적습니다.
- 상태: `accepted` (2026-12-22)
- 상세: [adr-051-loop-codex-mxc-sandbox](../adr/adr-051-loop-codex-mxc-sandbox.md)

## ADR-052 Claude 리뷰·구현 폴백 모델을 Opus 5.6으로 올림

- 결정: `backends.json`의 Claude 리뷰와 Claude 구현 폴백 모델을 `claude-opus-5-5`에서 `claude-opus-5-6`으로 바꿉니다. Codex 구현·수리·리뷰 폴백 모델은 그대로 둡니다.
- 상태: `accepted` (2026-12-22)
- 상세: [adr-052-claude-opus-5-6](../adr/adr-052-claude-opus-5-6.md)

## ADR-053 충돌을 해결한 main 병합은 전체 리뷰로 넘김

- 결정: 리뷰 재사용 단계가 이전 리뷰 head와 main 사이의 실제 충돌을 만나면 `needs-human`으로 멈추지 않고 재사용 없이 전체 모델 리뷰를 실행합니다. 충돌이 있는 병합 head는 이미 사람이 해결한 새 코드이기 때문입니다.
- 상태: `accepted` (2026-12-22)
- 상세: [adr-053-review-resolved-conflict-merge](../adr/adr-053-review-resolved-conflict-merge.md)

## ADR-054 자동 머지를 예약하지 않고 리뷰한 커밋만 머지

- 결정: approval job은 리뷰한 head SHA를 지정해 바로 Squash 머지합니다. `main`이 앞서면 브랜치를 갱신하고, 새 head가 CI와 리뷰를 다시 통과해야 머지합니다.
- 상태: `accepted` (2026-12-23)
- 상세: [adr-054-merge-reviewed-head-only](../adr/adr-054-merge-reviewed-head-only.md)

## ADR-055 루프 작업 사본을 `.codex/worktrees` 아래에 두기

- 결정: 루프 작업 사본을 `<설치 폴더>/.codex/worktrees/item-<번호>/`에 만들어 Codex 데스크톱 앱이 루프 세션을 저장소 프로젝트 밑에 묶게 합니다.
- 상태: `accepted` (2026-12-23)
- 상세: [adr-055-loop-worktrees-under-codex-path](../adr/adr-055-loop-worktrees-under-codex-path.md)

## ADR-056 끝난 작업 사본 자리에 빈 저장소를 남기고 원격 주소 형식을 맞추기

- 결정: 끝난 루프 작업 사본은 내용을 지우고 원격 주소만 가진 빈 저장소를 남기며, 루프 클론의 주소는 `.git` 없는 형식으로 맞춥니다. Codex 앱이 세션을 프로젝트 밑에 묶는 데 두 조건이 모두 필요한 것으로 보입니다.
- 상태: `accepted` (2026-12-23)
- 상세: [adr-056-codex-app-placeholder-work-copies](../adr/adr-056-codex-app-placeholder-work-copies.md)

## ADR-057 pre-push AI 리뷰 훅 묶음과 수동 리뷰 게이트 스크립트를 지우기

- 결정: PR 자동 리뷰와 겹치는 pre-push Codex 리뷰 훅 묶음과 어디서도 부르지 않던 `pr-review-gate.sh`를 지우고, CI에서 돌지 않던 `autonomous_spec_loop_test.py`를 Workflow CI suite에 넣습니다. pre-commit 훅은 `git config core.hooksPath .githooks`로 켭니다.
- 상태: `accepted` (2026-12-26)
- 상세: [adr-057-remove-pre-push-review-hooks](../adr/adr-057-remove-pre-push-review-hooks.md)

## ADR-058 루프와 Codex 앱이 app-server 하나를 같이 쓰고, PR이 닫힐 때까지 코드를 남기기

- 결정: 루프의 Codex 턴을 앱과 같이 쓰는 로컬 서버에서 돌려 도는 세션에 앱에서 말을 걸 수 있게 하고, 게시한 작업 사본은 PR이 머지되거나 닫힐 때까지 남깁니다. 서버를 못 쓰면 기존 방식으로 실행합니다.
- 상태: `accepted` (2026-12-26)
- 상세: [adr-058-shared-codex-app-server](../adr/adr-058-shared-codex-app-server.md)

## ADR-059 README는 소개와 실행 방법 먼저

- 결정: README에는 짧은 소개·실행·테스트·기술 스택·저장소 구조를 두고, 에이전트 개발 방식은 `docs/agent-workflow.md`로 옮깁니다. `docs/development.md`는 개발 중 찾아보는 세부 정보를 맡습니다.
- 상태: `accepted` (개발자 결정, 2026-12-26 Issue #675)
- 상세: [adr-059-readme-run-first](../adr/adr-059-readme-run-first.md)

## ADR-060 루프가 멈추면 WSL 밖의 예약 작업이 알리기

- 결정: Windows 예약 작업이 5분마다 루프의 마지막 기록 시각을 보고, 멈췄으면 Windows 알림과 Slack으로 한 번 알립니다. WSL이 응답하지 않으면 자동으로 한 번 다시 시작합니다.
- 상태: `accepted` (2026-12-27)
- 상세: [adr-060-loop-stop-watchdog](../adr/adr-060-loop-stop-watchdog.md)

## ADR-061 화면은 2026-12-30 확정 앱·웹 시안 기준

- 결정: 흰 바탕에 선으로만 나누고 포인트 색은 파란색을 씁니다. 문장 고치기와 면접 예상 질문은 새 창과 팝업 없이 같은 창에서 열고, 웹의 모의 면접은 질문 목록을 왼쪽에 둡니다.
- 상태: `accepted` (개발자 결정, 2026-12-30 Issue #700)
- 상세: [adr-061-confirmed-app-web-mockup](../adr/adr-061-confirmed-app-web-mockup.md)

## ADR-062 리뷰 반려 수리 중 main 충돌 처리

- 결정: 리뷰 반려 수리에서 모델이 충돌 파일을 수정하고, 실행기가 병합 커밋과 테스트를 맡습니다. 게시 전 main이 전진하면 최대 세 번 더 합쳐 검증한 뒤 같은 PR 브랜치에 푸시합니다.
- 상태: `accepted` (2026-12-31 Issue #717)
- 상세: [adr-062-repair-main-merge-conflicts](../adr/adr-062-repair-main-merge-conflicts.md)

## ADR-063 첨삭 문장을 이력서와 대조하고 빈칸은 사용자가 채우기

- 결정: 이력서에 없는 숫자와 영문 기술 이름은 서버가 빈칸으로 바꾸고, 이력서에 없는 우리말은 문장 옆에 알립니다. 빈칸을 모두 채워야 고친 이력서에 반영합니다.
- 상태: `accepted` (2026-12-30 Issue #702)
- 상세: [adr-063-sentence-grounding](../adr/adr-063-sentence-grounding.md)
