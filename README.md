# JDSnack

개발자 이력서와 채용공고(JD)를 비교해 **주요업무 기준 적합도, 문장 첨삭, 면접 예상 질문**을 주는 웹 서비스입니다.

[서비스 바로가기](https://jdsnack-agent-os-project.vercel.app/) · [개발 가이드](docs/development.md) · [시스템 개요](docs/architecture/system-overview.md) · [결정 기록(ADR)](.agent-os/product/decisions.md)

- **채용공고 가져오기**: 사람인·원티드·잡코리아 URL에서 본문을 읽고, 이미지 공고는 OCR로 처리합니다.
- **JD 적합도**: 공고의 주요업무마다 이력서 원문 근거를 찾아 `해 봤음 / 비슷함 / 근거 없음`으로 보여 줍니다.
- **문장 첨삭·자기소개서**: 문장별 수정안과 문항별 답변 초안을 만듭니다.
- **모의 면접**: 부족한 경험을 근거로 질문을 만들고 답변에 피드백합니다.
- **에이전트 추천함**: 개인 AI 에이전트가 보낸 공고를 모아 보고 바로 분석합니다.

분석에 넣은 이력서와 분석 결과는 서버에 저장하지 않습니다([ADR-023](.agent-os/adr/adr-023-no-server-resume-storage.md)).

## 데모

공고와 이력서 입력부터 적합도 분석, 문장 첨삭, 자기소개서 초안, 모의 면접까지 1분 49초에 볼 수 있습니다. 저장소의 테스트 공고와 이력서로 촬영했습니다. 영상에 나오는 이전 분석 기록은 촬영 뒤 없앤 기능입니다([#583](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/583)).

https://github.com/user-attachments/assets/876b4373-f3e3-49e9-b0ea-ba6706f13904

## 빠르게 실행

Docker가 필요합니다. 저장소 루트에서 실행합니다.

```bash
cp .env.example .env    # GEMINI_API_KEY 입력
docker compose -f compose.local.yaml up --build
```

- 프론트: http://localhost:5173
- 백엔드 상태 확인: http://localhost:8080/api/health

분석 기능을 쓰려면 Google 로그인이 필요하므로 `.env`에 `GOOGLE_CLIENT_ID`와 `GOOGLE_CLIENT_SECRET`도 추가합니다. Gemini를 호출하지 않고 화면과 API만 띄우려면 `JDSNACK_DIAGNOSIS_MODE=stub`으로 실행합니다. 나머지 환경 변수는 [개발 가이드](docs/development.md#환경-변수)에 있습니다.

## 테스트

백엔드는 Java 17, 프론트는 Node.js 24를 기준으로 합니다.

```bash
(cd backend && ./gradlew test)                      # 백엔드
(cd frontend && npm ci && npm run lint && npm test) # 프론트 lint + 단위 테스트
(cd frontend && npm run test:e2e)                   # Playwright
```

## 기술 스택

| 영역 | 사용 기술 |
|---|---|
| 프론트엔드 | React, TypeScript |
| 백엔드 | Java, Spring Boot, Flyway |
| 데이터베이스 | PostgreSQL, H2(로컬) |
| AI | Gemini API(서버에서만 호출) |
| 빌드 도구 | Vite(프론트), Gradle(백엔드) |
| 테스트 | JUnit, Vitest, Playwright |
| 배포·CI | Vercel(프론트), Railway(백엔드), Docker Compose, GitHub Actions |

## 아키텍처

```mermaid
flowchart LR
  Browser["React SPA"] -->|"/api + 세션 쿠키"| Api["Spring Boot API<br/>인증 · 입력 검증 · 분석 조율"]
  Agent["개인 AI 에이전트"] -->|"공고 + 연결 키"| Api
  Api --> Jd["JD 수집 어댑터<br/>사람인 · 원티드 · 잡코리아"]
  Jd -->|"본문이 이미지일 때만"| Gemini["Gemini API<br/>(서버 전용)"]
  Api -->|"적합도 · 첨삭 · 면접 질문"| Gemini
  Api --> Db[("PostgreSQL<br/>계정 · 사용량 · 추천함<br/>비용 · 수집 로그")]
```

- 프론트는 Vercel, 백엔드는 Railway에 따로 배포하고 Vercel이 `/api` 요청을 백엔드로 넘깁니다([설정](frontend/vercel.json)). Gemini 키와 외부 수집은 백엔드 경계 안에서만 다룹니다.
- 계정별 일일 AI 사용 한도와 관리자용 AI 비용·토큰 대시보드(`/admin/ai-usage`)가 있습니다.
- 상세 구조와 전체 데이터 흐름: [시스템 개요](docs/architecture/system-overview.md)

## 저장소 구조

```text
jdsnack-agent-os-project/
├── backend/             # Spring Boot API
├── frontend/            # React 앱
├── docs/                # 개발 가이드와 아키텍처·API·UI 문서
├── scripts/             # 자동화 루프와 검증 스크립트
├── evals/               # AI 작업 준비도 평가
├── .agent-os/           # 제품 문서, Spec, 개발 표준, 운영 규칙, ADR
├── .github/             # CI, 이슈·PR 템플릿
├── AGENTS.md · CLAUDE.md # 에이전트 작업 규칙
└── backends.json        # 역할별 AI 모델 설정
```

## 개발 방식

이슈에 실행 라벨을 붙이면 Codex가 구현하고, Claude가 리뷰하고, 기준을 통과한 커밋을 자동으로 머지합니다. 루프가 `needs-human`으로 멈추면 사람이 판단합니다. 전체 흐름과 운영하며 고친 문제는 [AI 에이전트와 일하는 방식](docs/agent-workflow.md)에 있습니다.
