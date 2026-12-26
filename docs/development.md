# 개발 가이드

개발할 때 찾아보는 API, 환경 변수, 배포, 자동화 세부 정보입니다. 소개, 로컬 실행, 기본 테스트, 저장소 구조는 [README](../README.md)를 보세요.

## 주요 API

- 상태: `GET /api/health` · 인증: `GET /api/auth/google/start`, `/api/auth/google/callback`, `/api/auth/session`, `POST /api/auth/logout`
- 통합 분석: `POST /api/analysis` (JSON 또는 multipart) · 문장 첨삭: `POST /api/analysis/sentence` · 이력서 파일 확인: `POST /api/analysis/resume-file-check` · 자기소개서: `POST /api/analysis/cover-letter`
- JD 수집: `POST /api/jd/fetch`
- 미리보기: `POST /api/ats/preview` · 모의 면접: `POST /api/interview/preview`, `/api/interview/feedback`
- 관리자(`ADMIN` 역할 전용): `GET /api/admin/ai-usage/summary`, `/daily`, `/calls`, `/users`, `/users/{userRef}`, `GET /api/admin/jd-fetch/summary`
- 에이전트 추천함: 공고 인입 `POST /api/agent-inbox/postings`(연결 키 인증), 목록·가져오기·삭제·키 관리는 [추천함 API 계약](architecture/agent-inbox-api-spec.md)

요청·응답 계약은 [인증 API 계약](architecture/auth-api-spec.md), [분석 API 계약](architecture/analysis-api-spec.md), [면접 API 계약](architecture/interview-api-spec.md)과 활성 spec의 `api-spec.md`를 따릅니다.

폐기된 `/api/analysis-histories` 경로는 인증된 요청에 `404 NOT_FOUND`를 반환합니다.

## 환경 변수

`ai-local` 모드에서 실제 Gemini 호출을 확인하려면 루트 `.env`에 `GEMINI_API_KEY`가 필요합니다. `.env`는 로컬 전용이며 커밋하지 않습니다.

자주 쓰는 백엔드 환경 변수(기본값):

- `JDSNACK_DIAGNOSIS_MODE`(compose 기본 `ai-local`, 백엔드 단독 기본 `stub`): `stub`이면 Gemini를 호출하지 않습니다.
- `JDSNACK_GEMINI_INTERVIEW_REQUEST_TIMEOUT_SECONDS`(`60`): 모의 면접 Gemini 요청 타임아웃입니다.
- `JDSNACK_GEMINI_THINKING_LEVEL_MATCH`·`JDSNACK_GEMINI_THINKING_LEVEL_SENTENCE`·`JDSNACK_GEMINI_THINKING_LEVEL_INTERVIEW`(기본값 없음): JD 적합도·문장 첨삭·모의 면접의 Gemini 추론 수준(`low`·`medium`·`high`·`xhigh`)입니다. 코드·기본 설정에 값을 두지 않으며, 비우면 모델 기본값을 씁니다.
- `JDSNACK_AI_USAGE_DAILY_LIMIT`(`5`): 계정별로 분석과 자기소개서 초안이 공유하는 일일 상한입니다. 서울 자정에 초기화하며, 당일 기존 사용량에도 현재 설정 상한을 적용합니다.
- `JDSNACK_AI_USAGE_INTERVIEW_DAILY_LIMIT`(`30`): 계정별로 모의 면접 예상 질문 생성과 답변 피드백이 공유하는 일일 상한입니다. 서울 자정에 초기화합니다.
- `JDSNACK_AI_USAGE_JD_OCR_DAILY_LIMIT`(`10`): 계정별 공고 이미지 OCR 요청의 일일 상한입니다. 한 수집 요청에서 여러 이미지를 읽어도 한 번 사용합니다. 텍스트 수집에는 차감이 없으며 서울 자정에 초기화합니다.
- `JDSNACK_AI_COST_LOG_RETENTION_DAYS`(`90`): 관리자 화면용 AI 호출 비용 로그 보관 일수입니다. 단가는 `JDSNACK_AI_COST_*_PER_MILLION_USD`, 환율은 `JDSNACK_AI_COST_KRW_PER_USD`로 바꿉니다.

관리자 화면(`/admin/ai-usage`)은 `ADMIN` 역할 계정만 열 수 있습니다. 역할은 DB에서 직접 지정합니다(`UPDATE app_user SET role = 'ADMIN' WHERE user_id = '<id>';`, Flyway `V6__app_user_role.sql`).

> 주의: `docker compose config` 결과와 `.env` 내용은 secret이 포함될 수 있어 공유하지 않습니다.

## 추가 검증

기본 테스트 명령은 [README](../README.md#테스트)에 있습니다. JD 수집을 바꾸면 실제 공고 URL e2e도 실행합니다.

```bash
scripts/real-url-e2e.sh
```

## 배포

`main`에 머지하면 Vercel과 Railway의 GitHub 연동이 각각 배포합니다.

| 대상 | 플랫폼 | 배포 조건 |
|---|---|---|
| 프론트 | Vercel | `main` 커밋마다 운영 배포, PR은 미리보기 배포 |
| 백엔드 | Railway | 백엔드가 바뀐 `main` 커밋만 배포. 감시 경로가 바뀌지 않으면 건너뜁니다. |

- 브라우저의 `/api` 요청은 [Vercel rewrite](../frontend/vercel.json)가 Railway 백엔드로 넘깁니다. 응답 대기 한도와 배포 순서는 [분석 API 계약](architecture/analysis-api-spec.md)을 따릅니다.
- 운영 DB는 `postgres` 프로파일과 `JDSNACK_DB_URL`, `JDSNACK_DB_USERNAME`, `JDSNACK_DB_PASSWORD`를 사용합니다. 비밀값은 플랫폼 환경 변수에만 둡니다.
- 배포 상태는 GitHub 커밋의 Vercel·JDSNACK 상태에서 확인합니다.

### 이미지로 직접 실행

백엔드나 프론트가 바뀐 `main` 커밋은 GHCR에 이미지로도 게시합니다. 이 이미지를 직접 띄울 때는 `compose.prod.yaml`을 씁니다.

```bash
docker compose -f compose.prod.yaml pull
docker compose -f compose.prod.yaml up -d
```

기본 태그는 `latest`이며 특정 커밋은 `JDSNACK_IMAGE_TAG=<git-sha>`로 지정합니다. `docker compose config` 출력에는 secret이 섞일 수 있으므로 구조만 볼 때 `--no-env-resolution`을 사용합니다.

## 핵심 문서

- 진입 지도: `AGENTS.md`(Codex) · `CLAUDE.md`(Claude)
- 제품·기술·용어: `./.agent-os/product/{mission,tech-stack,glossary}.md`
- 활성·보관 spec: `./.agent-os/specs/` · `./.agent-os/archive/specs/`
- 아키텍처: `docs/architecture/` · 결정(ADR): `.agent-os/adr/`, 색인 [`.agent-os/product/decisions.md`](../.agent-os/product/decisions.md)
- 자동화 흐름: [자동화 목표 흐름](../.agent-os/operations/automation-flow.md) · [루프 워커](../.agent-os/operations/loop-worker.md) · [Worker 모델 배정](../.agent-os/operations/worker-backends.md)
- 핵심 진입 파일: `frontend/src/App.tsx` · `backend/src/main/java/com/jdsnack/jd/JdFetchService.java` · `scripts/check-ai-readiness.py`
- 변경 이력: `git log --oneline` · 제품 검증 이력: `./.agent-os/product/roadmap.md`

## 개발 원칙

1. `AGENTS.md`를 먼저 읽고 `REQ -> AC -> TC -> API/UI -> 구현/테스트` 순서를 지킵니다.
2. API/UI 계약은 관련 spec과 함께 수정하고 Conventional Commits(`type(scope)`는 영어, summary는 한국어)를 사용합니다.
3. Spec 계획·기능 구현·테스트는 Codex가 맡습니다. Claude는 기본 PR 리뷰, 게시 전 자체 리뷰, Codex 한도·인증 오류 시 자동 폴백 구현과 문서·하네스 작업을 맡습니다. 역할별 모델과 effort의 정본은 [backends.json](../backends.json)이며 자동화 스크립트가 이 값을 그대로 읽습니다.
4. 결정이 생기면 같은 PR에 ADR(`.agent-os/adr/`)과 색인을 함께 씁니다.
5. 완료 후 테스트 결과와 PR 요약을 남깁니다. JD 수집 변경은 실제 공고 URL e2e 결과도 남깁니다.

## 개발 자동화 세부

전체 흐름과 단계별 현재 상태는 [자동화 목표 흐름](../.agent-os/operations/automation-flow.md)이 정본입니다.

- 이슈: [이슈 템플릿](../.github/ISSUE_TEMPLATE/codex-work-request.yml)으로 `[Bug]`/`[Feature]` 이슈를 올리고 `codex-auto` 라벨을 붙이면 루프가 처리합니다. Feature는 Codex가 Spec으로 승격하고, Spec PR이 머지되면 티켓(`plan.md`의 `T<n>`) 단위로 구현합니다.
- 자율 루프: 개발자 PC의 작업 스케줄러 워커가 loop-queue로 다음 작업을 `loop:queued` 이슈로 표시하고, Codex로 구현합니다. 워커는 `powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1`로 한 번 설치합니다. 실행기는 티켓 변경 범위로 백엔드·프론트 구현 페르소나를 고릅니다. 자세한 내용은 [루프 워커](../.agent-os/operations/loop-worker.md).
- 상태 댓글: 워커가 작업 이슈에 진행 상태, 티켓별 Codex 사용량(호출 수·토큰), Codex 5시간·주간 한도 사용률과 초기화 시각(KST), Claude 폴백 여부, Claude 자체 리뷰 점수를 남깁니다.
- Claude 폴백: Codex가 한도·인증 오류로 멈추면 승인 대기 없이 Claude CLI가 같은 티켓을 이어서 구현하고, PR에 `claude-fallback` 라벨을 붙입니다. 폴백 PR이 `High-risk`이면 자동 머지하지 않고 개발자가 머지합니다. 둘 다 한도면 초기화 후 자동 재개합니다([ADR-028](../.agent-os/adr/adr-028-claude-fallback-on-codex-limit.md)).
- 게시 전 자체 리뷰: 브랜치 게시 직전 Claude가 diff를 5점 루브릭으로 읽기 전용 리뷰합니다. 미달이어도 수정 없이 게시하고 수정은 PR 리뷰 반려 때 한 번만 합니다([ADR-033](../.agent-os/adr/adr-033-self-review-without-fix-round.md)).
- PR 리뷰·머지: 워커가 PR을 자동으로 열고, [PR 자동화 루프](../.agent-os/operations/pr-automation-loop.md)가 Claude 리뷰(실행 불가 시 Codex) PASS 4/5 이상과 필수 check 통과를 확인한 뒤 리뷰한 커밋을 Squash 머지합니다. 미달이면 `리뷰 반려` 이슈로 같은 브랜치를 고치고, 3회 실패하면 `needs-human`으로 멈춥니다. 자동 리뷰·머지는 `codex/*` 브랜치만 대상이며, `claude/` 브랜치(문서·하네스)는 개발자 승인 후 머지합니다.
- Git 훅: clone 직후 `git fetch origin main` 후 `git show refs/remotes/origin/main:scripts/install-git-hooks.sh | sh`로 trusted hook bundle을 설치합니다. bundle은 포함 파일 내용 기준으로 검증되므로 훅과 무관한 머지에는 재설치가 필요 없고, `main`에서 `scripts/trusted-hooks/*`·`backends.json`·리뷰 정책 등 bundle 포함 파일이 바뀌면 push가 재설치 명령을 안내하며 멈춥니다. 자세한 내용은 [Git 훅 표준](../.agent-os/standards/git-hooks.md).
