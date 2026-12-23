# AI 에이전트 추천함 API 계약

로그인 사용자는 `/api/agent-inbox` 아래에서 AI 에이전트가 보낸 채용 공고를 확인합니다. 목록·상세·가져오기·삭제·여러 건 처리·연결 키 관리는 세션 쿠키 인증을 쓰고, 공고 인입만 사용자별 연결 키(`X-Agent-Key`)로 인증합니다. 모든 응답은 기존 `ApiResponse` 봉투를 따릅니다. 세부 필드·오류 코드·길이 제한은 [추천함 API 상세](../../.agent-os/archive/specs/2026-12-16-issue-510-511/api-spec.md)와 [#504 추천함 API](../../.agent-os/archive/specs/2026-12-15-issue-504/api-spec.md)를 따릅니다.

## 엔드포인트

| 메서드 | 경로 | 인증 | 동작 |
|---|---|---|---|
| `POST` | `/api/agent-inbox/postings` | `X-Agent-Key` | 공고 인입. 새 공고 `201`, 같은 링크 재전송 `200` + `duplicate=true` |
| `GET` | `/api/agent-inbox/postings` | 세션 | 내 추천함 목록 한 페이지(기본 30건, 커서). `status`·`q`·`cursor`·`limit` 조건과 `summary` |
| `GET` | `/api/agent-inbox/postings/{postingId}` | 세션 | 공고 한 건의 전체 값(상세 항목·설명 포함) |
| `POST` | `/api/agent-inbox/postings/{postingId}/import` | 세션 | 가져감 표시(멱등) |
| `POST` | `/api/agent-inbox/postings/bulk-import` | 세션 | 고른 공고를 한 번에 가져감 표시 |
| `POST` | `/api/agent-inbox/postings/bulk-delete` | 세션 | 고른 공고를 한 번에 삭제 |
| `POST` | `/api/agent-inbox/postings/purge-expired` | 세션 | 마감 지난 공고를 한 번에 삭제 |
| `DELETE` | `/api/agent-inbox/postings/{postingId}` | 세션 | 삭제 |
| `GET` | `/api/agent-inbox/key` | 세션 | 연결 키 상태(`hasKey`, `prefix`, `createdAt`, `lastUsedAt`) |
| `POST` | `/api/agent-inbox/key` | 세션 | 키 발급·재발급. 원문은 이 응답에서 한 번만 |
| `DELETE` | `/api/agent-inbox/key` | 세션 | 연결 해제(활성 키 폐기) |

## 인증과 소유 범위

- `AuthenticationFilter`는 `POST /api/agent-inbox/postings`만 세션 검사에서 제외하고, 해당 요청은 `AgentInboxKeyService#verify`가 `X-Agent-Key`를 검증합니다. 같은 경로의 `GET`과 그 밖의 추천함 경로는 세션 검사를 그대로 받습니다.
- 연결 키는 사용자 한 명에게 귀속되고 사용자당 활성 키가 하나입니다. 재발급·해제는 이전 키를 즉시 무효로 만듭니다.
- 저장소에는 SHA-256 해시(64자 16진)와 표시용 접두사(12자)만 두고, 원문은 응답·로그·DB에 남기지 않습니다.
- 목록·상세·가져오기·삭제·여러 건 처리는 항상 세션 사용자 범위로 조회합니다. 다른 사용자의 공고는 `404 AGENT_POSTING_NOT_FOUND`이고, 여러 건 처리에 다른 사용자의 id가 섞이면 아무것도 바꾸지 않고 거절합니다.

## 저장과 중복

- `agent_job_posting`은 `(user_id, source_url)` 유니크 제약으로 같은 공고를 한 번만 둡니다. 재전송은 요청에 담긴 값만 갱신하고, 빠진 선택 값(회사명·마감·설명·에이전트 이름·상세 항목)은 기존 값을 유지하며 `created_at`과 `status`는 바꾸지 않습니다.
- 공고는 근무지·경력·고용형태를 각각 한 칸, 주요업무·자격요건·우대사항·기술스택을 JSON 배열 문자열 한 칸씩(`V10`)에 저장합니다. `deadline`은 자유 문자열 그대로 두고 날짜로 읽히면 `deadline_date`(DATE)에 함께 저장합니다. 기존 행은 `V10.1` 자바 마이그레이션이 같은 규칙으로 채웁니다.
- 연도가 없는 마감일(`1/2`)은 받은 해(한국 시각)로 채우되, 그 값이 받은 날보다 30일을 넘겨 과거면 다음 해의 마감으로 봅니다. 12월 31일에 받은 `1/2`은 다음 해 1월 2일이고, 12월 31일에 받은 `12/22`은 그대로입니다. 경계는 `DeadlineParser.YEAR_ROLLOVER_GRACE_DAYS` 하나로 두며 인입과 `V10.1` 백필이 같은 규칙을 씁니다. 미래 날짜는 넘기지 않으므로 1월 5일에 받은 `12/30`은 받은 해의 12월 30일입니다.
- 목록 API는 `description`과 상세 항목을 싣지 않습니다. 100건이 쌓여도 응답이 수백 KB가 되지 않게 하려는 것이고, 항목을 고르면 상세 API가 전체 값을 줍니다.
- 공고 상태는 `NEW`와 `IMPORTED` 두 가지이며, 가져오기는 `imported_at`을 최초 한 번만 채웁니다.
- 인입 링크는 저장만 하고 서버가 열지 않습니다. http(s) 스킴·호스트 존재·512자 이하·사용자 정보 없음만 검증하므로 인입 경로에 SSRF 표면이 없습니다.

## 오류

| 코드 | 상태 |
|---|---|
| `AUTHENTICATION_REQUIRED` | 401 (세션 없는 보호 요청) |
| `AGENT_INBOX_KEY_REQUIRED` | 401 (키 헤더 없음) |
| `AGENT_INBOX_KEY_INVALID` | 401 (없거나 폐기된 키) |
| `INVALID_AGENT_POSTING` | 400 (필수 값·스킴·길이·항목 상한) |
| `INVALID_AGENT_INBOX_QUERY` | 400 (목록 조건·커서·여러 건 id 목록) |
| `AGENT_POSTING_NOT_FOUND` | 404 |

## 검증

`backend/src/test/java/com/jdsnack/agentinbox/AgentInboxControllerTest.java`가 인입·목록·상세·여러 건 처리·소유 범위를, `AgentInboxMigrationTest.java`가 상세 칸과 마감일 백필을, `DeadlineParserTest.java`가 마감일 해석 규칙을 확인합니다.
