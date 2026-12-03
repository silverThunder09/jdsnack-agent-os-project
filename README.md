# JDSnack

JDSnack은 개발자 이력서와 채용공고(JD)를 비교해 이력서 개선 포인트와 JD 매칭 인사이트를 제공하는 웹 서비스입니다.

현재 프로젝트는 **이력서 입력/업로드, JD 링크 수집, 로컬 Gemini 기반 AI 매칭, 결과 리포트 UI**를 하나의 서비스 흐름으로 안정화하는 단계입니다. `./.agent-os/`는 이 흐름을 일관되게 개발하기 위한 문서 하네스입니다.

## 현재 할 수 있는 것

- Google 로그인 후 이력서 텍스트 입력 또는 PDF/DOCX 업로드·추출
- JD 직접 입력 또는 URL 수집: 사람인(AJAX·상세 iframe 폴백), 원티드(`__NEXT_DATA__` 전문), 잡코리아(상세요강 iframe·`srcdoc` 본문), 본문 이미지 공고는 Gemini OCR
- 한 번의 분석 요청으로 이력서 진단·JD 매칭·ATS 점수·문장 개선·모의 면접 질문을 선택해 결과 카드로 확인
- 이전에 저장된 분석 기록 조회·삭제, 계정별 일일 AI 사용량 제한
- fixture/stub 모드로 외부 호출 없이 로컬 검증

## 주요 API

- 상태: `GET /api/health` · 인증: `GET /api/auth/google/start`, `/api/auth/google/callback`, `/api/auth/session`, `POST /api/auth/logout`
- 통합 분석: `POST /api/analysis` (JSON 또는 multipart) · 기록: `GET /api/analysis-histories`, `GET`/`DELETE /api/analysis-histories/{historyId}`
- JD 수집: `POST /api/jd/fetch`
- 개별 미리보기: `POST /api/diagnose`, `/api/diagnose/file`, `/api/match/preview`, `/api/ats/preview`, `/api/sentence/preview`, `/api/interview/preview`

요청·응답 계약은 [분석 API 계약](docs/architecture/analysis-api-spec.md)과 활성 spec의 `api-spec.md`를 따릅니다.

## 기술 스택

- Frontend: React, TypeScript, Vite · Backend: Spring Boot, Java, Gradle
- AI: Gemini API(서버 전용), 로컬 `ai-local` · Storage: H2(로컬)·PostgreSQL, Flyway migration
- Test: JUnit, Vitest, Playwright, 실제 공고 URL e2e(`scripts/real-url-e2e.sh`)
- Runtime: Docker Compose 분리 컨테이너 · Docs Harness: `./.agent-os/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`

## 저장소 구조

```text
jdsnack-agent-os/
├── AGENTS.md
├── CLAUDE.md
├── README.md
├── .agent-os/{product,specs,archive,standards,operations}/
├── .claude/{agents,skills}/
├── docs/architecture/
└── backend/ · frontend/ · scripts/
```

## 핵심 문서

- 진입 지도: `AGENTS.md`(Codex) · `CLAUDE.md`(Claude)
- 제품·기술·용어: `./.agent-os/product/{mission,tech-stack,glossary}.md`
- 활성·보관 spec: `./.agent-os/specs/` · `./.agent-os/archive/specs/`
- 아키텍처: `docs/architecture/` · 결정: `docs/decisions/`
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
3. Spec 계획·기능 구현·테스트·기본 PR 리뷰는 Codex가 맡고, Claude는 명시적으로 선택된 리뷰 backend와 사용자 승인 폴백만 맡습니다. 역할별 모델과 effort의 정본은 [backends.json](backends.json)이며 자동화 스크립트가 이 값을 그대로 읽습니다.
4. 완료 후 테스트 결과와 PR 요약을 남깁니다. JD 수집 변경은 실제 공고 URL e2e 결과도 남깁니다.

## 개발 자동화

- Git 훅: clone 직후 `git fetch origin main` 후 `git show refs/remotes/origin/main:scripts/install-git-hooks.sh | sh`로 trusted hook bundle을 설치합니다. bundle은 포함 파일 내용 기준으로 검증되므로 훅과 무관한 머지에는 재설치가 필요 없고, `main`에서 `scripts/trusted-hooks/*`·`backends.json`·리뷰 정책 등 bundle 포함 파일이 바뀌면 push가 재설치 명령을 안내하며 멈춥니다. 자세한 내용은 [Git 훅 표준](.agent-os/standards/git-hooks.md).
- 자율 루프: GitHub Actions 디스패처가 다음 작업을 `loop:queued` 이슈로 표시하고, 형 PC의 작업 스케줄러 워커가 Codex로 실행합니다. 워커는 `powershell -ExecutionPolicy Bypass -File scripts\install-loop-worker.ps1`로 한 번 설치하며, Codex 한도·로그인 오류는 `loop:blocked`로 멈춥니다. 자세한 내용은 [루프 워커](.agent-os/operations/loop-worker.md).
- PR 리뷰·머지: [PR 자동화 루프](.agent-os/operations/pr-automation-loop.md)가 리뷰 PASS 4/5 이상과 필수 check 통과를 확인한 뒤 Squash auto-merge를 큐에 넣습니다.
