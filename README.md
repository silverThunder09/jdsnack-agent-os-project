# JDSnack

JDSnack은 개발자 이력서와 채용공고(JD)를 비교해 공고의 주요업무 기준 적합도, 문장 첨삭, 면접 예상 질문을 제공하는 웹 서비스입니다.

현재 프로젝트는 **이력서 입력/업로드, JD 링크 수집, Gemini 기반 AI 분석, 결과 화면**을 하나의 흐름으로 안정화하면서, 화면 전체를 원티드 Montage 디자인 시스템 기준으로 개편하는 단계입니다([Issue #330](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/330), T1~T3 완료). `./.agent-os/`는 이 흐름을 일관되게 개발하기 위한 문서 하네스이고, 구현은 개발자 PC의 자율 루프가 진행합니다.

## 현재 할 수 있는 것

- Google 로그인 후 이력서 텍스트 입력 또는 PDF/DOCX 업로드. 파일은 분석 전에 읽은 분량을 미리 검사하고 부족하면 경고합니다.
- JD 직접 입력 또는 URL 수집: 사람인(AJAX·상세 iframe 폴백), 원티드(`__NEXT_DATA__` 전문), 잡코리아(상세요강 iframe·`srcdoc` 본문), 본문 이미지 공고는 Gemini OCR. 공고는 주요업무·자격요건·우대사항·기술 스택·기본 조건으로 나눠 보여 줍니다.
- 단계형 입력 화면에서 한 번 분석하면 결과를 탭으로 확인합니다.
  - **JD 적합도**: 주요업무 항목마다 `해 봤음 / 비슷함 / 근거 없음` 판정과 이력서 원문 근거를 보여 주고, 한 줄 판정은 개수 기준입니다(합격률 %는 쓰지 않음, [ADR-031](.agent-os/adr/adr-031-jd-fit-by-main-duties.md)). ATS·키워드 분석은 적합도에 통합했습니다.
  - **문장 첨삭**, 분석 Gap 근거의 **면접 예상 질문**과 모의 면접, 자기소개서 문항별 경험 후보와 답변 초안
  - 결과 Markdown 내보내기·인쇄
- 계정별 일일 AI 사용량 제한(서버 값 기준 무료 횟수 표시)
- 관리자 화면(`/admin/ai-usage`): AI 호출 비용·토큰 요약, 일별 추이, 호출 로그. 사용자는 이메일 대신 사용자 코드(`userRef`)로 찾습니다([ADR-032](.agent-os/adr/adr-032-admin-search-by-user-code.md)). AI 품질 카드는 결과 화면이 아니라 관리자 화면에서만 봅니다.
- fixture/stub 모드로 외부 호출 없이 로컬 검증

### 개인정보 원칙

이력서 본문·JD 입력·상세 분석 결과는 서버 DB에 저장하지 않고 응답으로만 돌려줍니다. DB에는 계정 식별자, 일일 사용량, 원문 없는 AI 호출 비용 로그만 남깁니다. 기존에 보관된 분석 기록은 소유자가 조회·삭제할 수 있고, 기록 생성·재시도·피드백 API는 410을 반환합니다. 이력서 저장·재사용 기능은 만들지 않습니다([ADR-023](.agent-os/adr/adr-023-no-server-resume-storage.md)).

## 주요 API

- 상태: `GET /api/health` · 인증: `GET /api/auth/google/start`, `/api/auth/google/callback`, `/api/auth/session`, `POST /api/auth/logout`
- 통합 분석: `POST /api/analysis` (JSON 또는 multipart) · 이력서 파일 확인: `POST /api/analysis/resume-file-check` · 자기소개서: `POST /api/analysis/cover-letter`
- 기존 기록: `GET /api/analysis-histories`, `GET`/`DELETE /api/analysis-histories/{historyId}` (쓰기 API는 410)
- JD 수집: `POST /api/jd/fetch`
- 개별 미리보기: `POST /api/diagnose`, `/api/diagnose/file`, `/api/match/preview`, `/api/ats/preview`, `/api/sentence/preview`, `/api/interview/preview`
- 관리자(`ADMIN` 역할 전용): `GET /api/admin/ai-usage/summary`, `/daily`, `/calls`

요청·응답 계약은 [분석 API 계약](docs/architecture/analysis-api-spec.md), [면접 API 계약](docs/architecture/interview-api-spec.md)과 활성 spec의 `api-spec.md`를 따릅니다.

## 기술 스택

- Frontend: React, TypeScript, Vite, 원티드 Montage 기준 디자인 토큰([ADR-030](.agent-os/adr/adr-030-montage-design-system.md)) · Backend: Spring Boot, Java, Gradle
- AI: Gemini API(서버 전용), 로컬 `ai-local` · Storage: H2(로컬)·PostgreSQL, Flyway migration
- Test: JUnit, Vitest, Playwright, 실제 공고 URL e2e(`scripts/real-url-e2e.sh`)
- Runtime: Docker Compose 분리 컨테이너 · Docs Harness: `./.agent-os/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.codex/`
- 개발 자동화: GitHub Actions 디스패처 + 개발자 PC 루프 워커(Codex 구현, Claude 자체 리뷰·한도 폴백). 역할별 모델은 `backends.json`

## 저장소 구조

```text
jdsnack-agent-os-project/
├── AGENTS.md · CLAUDE.md · CONTEXT.md · README.md
├── backends.json                    # 역할별 모델·effort 정본
├── .agent-os/{product,specs,archive,standards,operations,adr}/
├── .claude/{agents,skills}/ · .codex/agents/ · .agents/skills/
├── docs/architecture/ · docs/decisions/
├── evals/
└── backend/ · frontend/ · scripts/
```

## 핵심 문서

- 진입 지도: `AGENTS.md`(Codex) · `CLAUDE.md`(Claude)
- 제품·기술·용어: `./.agent-os/product/{mission,tech-stack,glossary}.md`
- 활성·보관 spec: `./.agent-os/specs/`(현재 #329 JD 적합도, #330 화면 개편) · `./.agent-os/archive/specs/`
- 아키텍처: `docs/architecture/` · 결정(ADR): `.agent-os/adr/`, 색인 [`.agent-os/product/decisions.md`](.agent-os/product/decisions.md)
- 자동화 흐름: [자동화 목표 흐름](.agent-os/operations/automation-flow.md) · [루프 워커](.agent-os/operations/loop-worker.md) · [Worker 모델 배정](.agent-os/operations/worker-backends.md)
- 핵심 진입 파일: `frontend/src/App.tsx` · `backend/src/main/java/com/jdsnack/jd/JdFetchService.java` · `scripts/check-ai-readiness.py`
- 변경 이력: `git log --oneline` · 제품 검증 이력: `./.agent-os/product/roadmap.md`

## 로컬 실행

루트 디렉토리에서 프론트와 백엔드를 함께 실행합니다. 로컬 개발/검증은 소스에서 이미지를 빌드하는 `compose.local.yaml`을 사용합니다.

```bash
docker compose -f compose.local.yaml up --build
```

접속 주소:

- 프론트 `http://localhost:5173` · 백엔드 `http://localhost:8080` · 헬스 `http://localhost:8080/api/health`

`ai-local` 모드에서 실제 Gemini 호출을 확인하려면 루트 `.env`에 `GEMINI_API_KEY`가 필요합니다. `.env`는 로컬 전용이며 커밋하지 않습니다.

자주 쓰는 백엔드 환경 변수(기본값):

- `JDSNACK_DIAGNOSIS_MODE`(compose 기본 `ai-local`, 백엔드 단독 기본 `stub`): `stub`이면 Gemini를 호출하지 않습니다.
- `JDSNACK_GEMINI_INTERVIEW_REQUEST_TIMEOUT_SECONDS`(`60`): 모의 면접 Gemini 요청 타임아웃입니다.
- `JDSNACK_AI_USAGE_DAILY_LIMIT`(`20`): 계정별 일일 AI 사용 한도입니다.
- `JDSNACK_AI_COST_LOG_RETENTION_DAYS`(`90`): 관리자 화면용 AI 호출 비용 로그 보관 일수입니다. 단가는 `JDSNACK_AI_COST_*_PER_MILLION_USD`, 환율은 `JDSNACK_AI_COST_KRW_PER_USD`로 바꿉니다.

관리자 화면은 `ADMIN` 역할 계정만 열 수 있습니다. 역할은 DB에서 직접 지정합니다(`UPDATE app_user SET role = 'ADMIN' WHERE user_id = '<id>';`, Flyway `V6__app_user_role.sql`).

> 주의: `docker compose config` 결과와 `.env` 내용은 secret이 포함될 수 있어 공유하지 않습니다.

## 배포 실행 기준

배포/운영은 registry 이미지를 사용하는 `compose.prod.yaml`을 사용하며 `build:`를 두지 않습니다.

```bash
docker compose -f compose.prod.yaml pull
docker compose -f compose.prod.yaml up -d
```

기본 태그는 `latest`이며 특정 커밋은 `JDSNACK_IMAGE_TAG=<git-sha>`로 지정합니다. `docker compose config` 출력에는 secret이 섞일 수 있으므로 구조만 볼 때 `--no-env-resolution`을 사용합니다.

## 개발 원칙

1. `AGENTS.md`를 먼저 읽고 `REQ -> AC -> TC -> API/UI -> 구현/테스트` 순서를 지킵니다.
2. API/UI 계약은 관련 spec과 함께 수정하고 Conventional Commits(`type(scope)`는 영어, summary는 한국어)를 사용합니다.
3. Spec 계획·기능 구현·테스트·기본 PR 리뷰는 Codex가 맡습니다. Claude는 게시 전 자체 리뷰, Codex 한도·인증 오류 시 자동 폴백 구현, 명시적으로 선택된 리뷰와 문서·하네스 작업을 맡습니다. 역할별 모델과 effort의 정본은 [backends.json](backends.json)이며 자동화 스크립트가 이 값을 그대로 읽습니다.
4. 결정이 생기면 같은 PR에 ADR(`.agent-os/adr/`)과 색인을 함께 씁니다.
5. 완료 후 테스트 결과와 PR 요약을 남깁니다. JD 수집 변경은 실제 공고 URL e2e 결과도 남깁니다.

## 개발 자동화

전체 흐름과 단계별 현재 상태는 [자동화 목표 흐름](.agent-os/operations/automation-flow.md)이 정본입니다.

- 이슈: [이슈 템플릿](.github/ISSUE_TEMPLATE/codex-work-request.yml)으로 `[Bug]`/`[Feature]` 이슈를 올리고 `codex-auto` 라벨을 붙이면 루프가 처리합니다. Feature는 Codex가 Spec으로 승격하고, Spec PR이 머지되면 티켓(`plan.md`의 `T<n>`) 단위로 구현합니다.
- 자율 루프: GitHub Actions 디스패처가 다음 작업을 `loop:queued` 이슈로 표시하고, 개발자 PC의 작업 스케줄러 워커가 Codex로 구현합니다. 워커는 `powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1`로 한 번 설치합니다. 실행기는 티켓 변경 범위로 백엔드·프론트 구현 페르소나를 고릅니다. 자세한 내용은 [루프 워커](.agent-os/operations/loop-worker.md).
- 상태 댓글: 워커가 작업 이슈에 진행 상태, 티켓별 Codex 사용량(호출 수·토큰), Codex 5시간·주간 한도 사용률과 초기화 시각(KST), Claude 폴백 여부, Claude 자체 리뷰 점수를 남깁니다.
- Claude 폴백: Codex가 한도·인증 오류로 멈추면 승인 대기 없이 Claude CLI가 같은 티켓을 이어서 구현하고, PR에 `claude-fallback` 라벨을 붙입니다. 폴백 PR이 `High-risk`이면 자동 머지하지 않고 개발자가 머지합니다. 둘 다 한도면 초기화 후 자동 재개합니다([ADR-028](.agent-os/adr/adr-028-claude-fallback-on-codex-limit.md)).
- 게시 전 자체 리뷰: 브랜치 게시 직전 Claude가 diff를 5점 루브릭으로 읽기 전용 리뷰합니다. 미달이어도 수정 없이 게시하고 수정은 PR 리뷰 반려 때 한 번만 합니다([ADR-033](.agent-os/adr/adr-033-self-review-without-fix-round.md)).
- PR 리뷰·머지: 워커가 PR을 자동으로 열고, [PR 자동화 루프](.agent-os/operations/pr-automation-loop.md)가 Codex 리뷰 PASS 4/5 이상과 필수 check 통과를 확인한 뒤 Squash auto-merge를 큐에 넣습니다. 미달이면 `리뷰 반려` 이슈로 같은 브랜치를 고치고, 3회 실패하면 `needs-human`으로 멈춥니다. 자동 리뷰·머지는 `codex/*` 브랜치만 대상이며, `claude/` 브랜치(문서·하네스)는 개발자 승인 후 머지합니다.
- Git 훅: clone 직후 `git fetch origin main` 후 `git show refs/remotes/origin/main:scripts/install-git-hooks.sh | sh`로 trusted hook bundle을 설치합니다. bundle은 포함 파일 내용 기준으로 검증되므로 훅과 무관한 머지에는 재설치가 필요 없고, `main`에서 `scripts/trusted-hooks/*`·`backends.json`·리뷰 정책 등 bundle 포함 파일이 바뀌면 push가 재설치 명령을 안내하며 멈춥니다. 자세한 내용은 [Git 훅 표준](.agent-os/standards/git-hooks.md).
