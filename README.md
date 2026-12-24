# JDSnack

개발자 이력서와 채용공고(JD)를 비교해 **공고의 주요업무 기준 적합도, 문장 첨삭, 면접 예상 질문**을 주는 웹 서비스입니다.
개인 프로젝트로 화면·API·DB·AI 연동·배포를 혼자 맡았고, 구현은 **AI 에이전트가 이슈부터 머지까지 도는 자동화 루프**로 진행합니다.

[서비스 바로가기](https://jdsnack-agent-os-project.vercel.app/) · [개발 가이드](docs/development.md) · [아키텍처](docs/architecture/system-overview.md) · [결정 기록(ADR)](.agent-os/product/decisions.md)

## 일반 사용자 데모

공고와 이력서 입력부터 적합도 분석, 문장 첨삭, 자기소개서 초안, 모의 면접까지 1분 49초에 볼 수 있습니다. 저장소의 테스트 공고와 이력서로 촬영했습니다. 영상에 나오는 이전 분석 기록은 촬영 뒤 없앤 기능입니다([#583](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/583)).

https://github.com/user-attachments/assets/876b4373-f3e3-49e9-b0ea-ba6706f13904

## 무엇을 해 주나

1. **채용공고 가져오기**: 사람인·원티드·잡코리아 URL을 넣으면 본문을 수집해 주요업무·자격요건·우대사항·기술 스택으로 나눕니다. 본문이 이미지뿐인 공고는 Gemini OCR로 읽습니다.
2. **이력서 넣기**: 텍스트 입력 또는 PDF/DOCX 업로드. 읽은 분량이 부족하면 AI를 호출하기 전에 경고합니다.
3. **분석 결과에서 이어서 준비하기**
   - **JD 적합도**: 주요업무 항목마다 `해 봤음 / 비슷함 / 근거 없음`과 이력서 원문 근거. 합격률 %는 쓰지 않습니다([ADR-031](.agent-os/adr/adr-031-jd-fit-by-main-duties.md)).
   - **문장 첨삭**: 새 창에서 문장별 수정안을 골라 이력서에 반영하고 복사
   - **면접 예상 질문**: 분석에서 나온 Gap을 근거로 질문을 만들고, 모의 면접에서 답변 피드백까지
   - 자기소개서 문항별 답변 초안, Markdown 내보내기·인쇄
4. **에이전트 추천함**: 개인 AI 에이전트가 연결 키로 보낸 공고를 모아 보고, 고른 공고로 바로 분석합니다([API 계약](docs/architecture/agent-inbox-api-spec.md)).

**이력서는 저장하지 않습니다.** 분석에 넣은 이력서 본문·공고와 분석 결과는 응답으로만 돌려줍니다([ADR-023](.agent-os/adr/adr-023-no-server-resume-storage.md)). DB에는 계정 식별자, 일일 사용량, 원문 없는 AI 비용·공고 수집 로그, 추천함 공고와 연결 키 해시를 저장합니다.

## 아키텍처

```mermaid
flowchart LR
  Browser["React SPA<br/>Montage 디자인 토큰"] -->|"/api + 세션 쿠키"| Api["Spring Boot API<br/>인증 · 입력 검증 · 분석 조율"]
  Agent["개인 AI 에이전트"] -->|"공고 + 연결 키"| Api
  Api --> Jd["JD 수집 어댑터<br/>사람인 · 원티드 · 잡코리아"]
  Jd -->|"본문이 이미지일 때만"| Gemini["Gemini API<br/>(서버 전용)"]
  Api -->|"적합도 · 첨삭 · 면접 질문"| Gemini
  Api --> Db[("PostgreSQL<br/>계정 · 사용량 · 추천함<br/>비용 · 수집 로그")]
```

- 프론트는 Vercel, 백엔드는 Railway에 따로 배포하고 Vercel이 `/api` 요청을 백엔드로 넘깁니다([설정](frontend/vercel.json)). Gemini 키와 외부 수집은 백엔드 경계 안에서만 다룹니다.
- 계정별 일일 AI 사용 한도와 관리자용 AI 비용·토큰 대시보드(`/admin/ai-usage`)가 있습니다.
- 상세 구조와 전체 데이터 흐름: [시스템 개요](docs/architecture/system-overview.md)

## AI 에이전트와 일하는 방식

사람이 **이슈를 쓰고 실행 라벨을 붙이면** 구현부터 머지까지는 자동화 루프가 진행합니다. 루프가 `needs-human`으로 멈추면 사람이 판단합니다.

```text
이슈 + codex-auto 라벨 → 기능은 Spec 승격(요구사항·합격 기준·테스트 시나리오·API/UI 계약), 버그는 바로 배정
→ 개발자 PC의 loop-queue가 다음 작업 선정 → 같은 PC의 워커에서 Codex 구현·테스트
→ 읽기 전용 리뷰어 5점 채점(PASS 4점 이상) + CI + PR 계약 검사 (+ JD 수집 변경 시 실제 공고 URL e2e)
→ 리뷰한 커밋 Squash 머지
```

- **기준을 먼저 만든다**: 새 기능은 에이전트에게 바로 코드를 쓰게 하지 않고 `REQ → AC → TC → API/UI 계약` 순서로 spec을 만든 뒤, 구현과 리뷰가 같은 기준을 읽게 합니다.
- **역할 분담**: Codex가 spec 계획·구현·테스트를 맡고, Claude는 게시 전 자체 리뷰, 기본 PR 리뷰와 Codex 한도·인증 장애 시 구현 폴백을 맡습니다. 모델과 추론 강도는 [backends.json](backends.json) 한 곳에서 정합니다.
- **멈추면 알린다**: 진행 상황·토큰 사용량·한도는 이슈 댓글에 남고, 30분 넘게 갱신이 없거나 리뷰가 3번 반려되면 `needs-human`으로 멈춥니다.

### 운영하며 고친 문제

| 문제 | 원인과 해결 | 근거 |
|---|---|---|
| 큰 티켓이 중간에 끊김 | Actions job의 45분 제한 안에서 구현을 돌렸습니다. 실행을 시간 제한 없는 PC 워커로 옮겼고, 이후 작업 선정도 PC로 합쳤습니다([ADR-050](.agent-os/adr/adr-050-loop-queue-on-pc.md)). | [#283](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/283) |
| 커밋 실패를 한도 초과로 오판 | 샌드박스가 `.git` 쓰기를 막았고 워커가 로그 속 `quota` 단어로 판정했습니다. 커밋은 실행기가 검사 후 하고, 한도 판정은 로그 끝부분만 봅니다. | [PR #299](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/299) |
| 같은 작업이 두 번 생성됨 | 동시에 돈 디스패처가 같은 항목을 만들었습니다. 본문 키로 중복을 다시 확인하고 조회될 때까지 기다립니다. | [PR #317](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/317) |
| 실패 원인이 안 보임 | 상태 댓글에 종료 코드만 남았습니다. 실행기가 남긴 실패 사유를 댓글 첫 줄에 보여 줍니다. | [PR #340](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/340) |

뒤의 두 버그는 이슈로 올리자 같은 워커가 직접 고쳐 PR로 올렸습니다. 전체 흐름과 현재 상태는 [자동화 목표 흐름](.agent-os/operations/automation-flow.md)을 보세요.

## 기술 스택

| 영역 | 사용 기술 |
|---|---|
| Frontend | React, TypeScript, Vite, 원티드 Montage 기준 디자인 토큰([ADR-030](.agent-os/adr/adr-030-montage-design-system.md)) |
| Backend | Spring Boot, Java, Gradle, Flyway |
| AI | Gemini API(서버 전용) |
| Storage | PostgreSQL, H2(로컬) |
| Test | JUnit, Vitest, Playwright, 실제 공고 URL e2e |
| Runtime·자동화 | Docker Compose, GitHub Actions, Codex·Claude 에이전트 루프 |

## 빠르게 실행

```bash
docker compose -f compose.local.yaml up --build
# 프론트 http://localhost:5173 · 백엔드 http://localhost:8080/api/health
```

실제 Gemini 호출에는 루트 `.env`의 `GEMINI_API_KEY`가 필요하고, `JDSNACK_DIAGNOSIS_MODE=stub`이면 외부 호출 없이 동작합니다.
API 목록, 환경 변수, 테스트·배포 명령, 저장소 구조, 자동화 세부 규칙은 [개발 가이드](docs/development.md)에 있습니다.
