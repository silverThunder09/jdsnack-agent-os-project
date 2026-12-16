# 에이전트 추천함 API 계약 (목록·상세·여러 건)

#510에서 바뀌는 `/api/agent-inbox` 계약입니다. 연결 키·인입 인증·중복 병합 규칙은 [#504 API 계약](../2026-12-15-issue-504/api-spec.md)을 그대로 따르고, 이 문서는 목록·상세·여러 건 처리와 인입 선택 필드만 더합니다. 모든 응답은 기존 봉투(`success`, `data`, `error`, `timestamp`)를 씁니다. [요구사항](requirements.md)

## 목록

`GET /api/agent-inbox/postings` · 인증: 세션

| 쿼리 | 규칙 |
|---|---|
| `status` | 선택. `NEW` 또는 `IMPORTED`. 그 밖의 값은 `400 INVALID_AGENT_INBOX_QUERY` |
| `q` | 선택. 제목·회사명 부분 일치(대소문자 무시), 100자 이하 |
| `cursor` | 선택. 이전 응답의 `nextCursor`. 깨진 값은 `400 INVALID_AGENT_INBOX_QUERY` |
| `limit` | 선택. 1~100, 기본 30 |

- 정렬은 `created_at DESC, posting_id DESC`이고, 커서는 그 두 값을 그대로 담아 중간에 새 공고가 들어와도 같은 자리에서 이어 읽습니다.
- 항목에는 `id`, `agentName`, `title`, `companyName`, `sourceUrl`, `career`, `deadline`, `deadlineDate`, `status`, `createdAt`, `importedAt`만 담습니다. `description`과 주요업무·자격요건·우대사항·기술스택, 근무지·고용형태는 목록에 넣지 않습니다.
- `summary`는 필터·검색과 관계없이 사용자의 모든 공고를 센 값입니다. 화면의 탭 개수와 `공고 N건 중 분석하지 않은 공고 M건` 문구가 필터를 바꿔도 흔들리지 않게 하려는 것입니다.
- `expiredCount`는 `deadline_date`가 오늘(한국 시각)보다 앞선 공고 수입니다.

```json
{
  "items": [
    {
      "id": "8f1c…", "agentName": "피클", "title": "백엔드 신입 개발자",
      "companyName": "JDSnack", "sourceUrl": "https://example.com/jobs/1",
      "career": "신입", "deadline": "2026-12-22", "deadlineDate": "2026-12-22",
      "status": "NEW", "createdAt": "2026-12-16T01:00:00Z", "importedAt": null
    }
  ],
  "nextCursor": "MjAyNi0xMi0xNlQwMTowMDowMFp8OGYxYw",
  "summary": { "total": 100, "newCount": 70, "importedCount": 30, "expiredCount": 5 }
}
```

## 상세

`GET /api/agent-inbox/postings/{postingId}` · 인증: 세션

```json
{
  "id": "8f1c…", "agentName": "피클", "title": "백엔드 신입 개발자",
  "companyName": "JDSnack", "sourceUrl": "https://example.com/jobs/1",
  "deadline": "2026-12-22", "deadlineDate": "2026-12-22",
  "location": "서울 강남구", "career": "신입", "employmentType": "정규직",
  "duties": ["Spring Boot API 개발", "배포 자동화"],
  "requirements": ["Java 17 이해"], "preferred": ["Docker 경험"],
  "techStack": ["Java", "Spring Boot", "PostgreSQL"],
  "description": "Spring Boot 기반 API 개발",
  "hasStructuredDetails": true,
  "status": "NEW", "createdAt": "2026-12-16T01:00:00Z", "importedAt": null
}
```

- 항목 배열은 항상 배열이고 값이 없으면 빈 배열입니다. `hasStructuredDetails`는 항목 배열 넷 중 하나라도 값이 있는지를 알려 주며, `false`면 화면이 설명 원문을 보여 줍니다.
- 다른 사용자의 공고 id는 `404 AGENT_POSTING_NOT_FOUND`입니다.

## 인입

`POST /api/agent-inbox/postings` · 인증: `X-Agent-Key` · 새 공고 `201`, 같은 사용자·같은 링크 재전송 `200` + `duplicate=true`

#504의 본문에 아래 선택 필드를 더합니다. 모두 없어도 되며, 없이 보낸 요청은 예전과 똑같이 처리됩니다.

| 필드 | 규칙 |
|---|---|
| `location` | 선택, 200자 이하 |
| `career` | 선택, 200자 이하 |
| `employmentType` | 선택, 100자 이하 |
| `duties[]` | 선택, 30개 이하, 항목 500자 이하 |
| `requirements[]` | 선택, 30개 이하, 항목 500자 이하 |
| `preferred[]` | 선택, 30개 이하, 항목 500자 이하 |
| `techStack[]` | 선택, 50개 이하, 항목 100자 이하 |

- 항목 배열은 앞뒤 공백을 지운 뒤 빈 값을 떼고 저장합니다. 개수·길이 상한을 넘으면 `400 INVALID_AGENT_POSTING`입니다.
- 재전송은 이번 요청에 담긴 값만 덮어씁니다. 빠진 값은 기존 값을 유지하고, `deadline`이 담겨 왔는데 날짜로 읽히지 않으면(예: `상시`로 바뀜) `deadline_date`도 비웁니다.
- 저장 형태는 근무지·경력·고용형태가 각각 한 칸, 네 개 항목 배열이 JSON 배열 문자열 한 칸씩입니다. 화면은 항목을 순서대로 보여 주기만 하고 개별 항목으로 조회하지 않습니다.

## 마감일

`deadline`은 자유 문자열 그대로 두고, 날짜로 읽히면 `deadline_date`(DATE)에 함께 저장합니다. 인입과 기존 행 마이그레이션이 같은 함수(`DeadlineParser`)를 씁니다.

| 입력 | deadline_date |
|---|---|
| `2026-12-22`, `2026.12.22`, `2026/12/22`, `2026년 12월 22일` | `2026-12-22` |
| `마감 2026-12-22 (D-6)` 같은 문장 속 날짜 | `2026-12-22` |
| `12/22`, `12.22`, `12월 22일` | 받은 해의 `12-22` (받은 날보다 30일 넘게 과거면 다음 해) |
| `상시`, `채용시까지`, 빈 값, 달력에 없는 날짜(`2026-13-45`) | `NULL` |

연도가 없는 마감일은 받은 해(한국 시각)로 채우되, 그 값이 받은 날보다 30일을 넘겨 과거면 다음 해의 마감으로 봅니다. 12월 31일에 받은 `1/2`은 다음 해 1월 2일이고, 12월 31일에 받은 `12/22`은 그대로입니다. 미래 날짜는 넘기지 않으므로 1월 5일에 받은 `12/30`은 받은 해 12월 30일입니다. 경계는 `DeadlineParser.YEAR_ROLLOVER_GRACE_DAYS` 하나로 두고 인입과 `V10.1` 백필이 함께 씁니다.

## 여러 건

| 메서드 | 경로 | 본문 | 응답 |
|---|---|---|---|
| `POST` | `/api/agent-inbox/postings/bulk-import` | `{"postingIds": ["…", "…"]}` | `{"affected": 2}` |
| `POST` | `/api/agent-inbox/postings/bulk-delete` | `{"postingIds": ["…", "…"]}` | `{"affected": 2}` |
| `POST` | `/api/agent-inbox/postings/purge-expired` | 없음 | `{"affected": 5}` |

- 한 요청의 id는 1~100개이고 중복은 한 번만 셉니다. 비었거나 100개를 넘으면 `400 INVALID_AGENT_INBOX_QUERY`입니다.
- id 중 하나라도 내 추천함에 없으면 아무것도 바꾸지 않고 `404 AGENT_POSTING_NOT_FOUND`입니다.
- `bulk-import`는 `NEW`인 공고만 옮기고 이미 `IMPORTED`인 공고는 `imported_at`을 유지하므로, 이미 옮긴 공고만 다시 보내면 `affected`가 0일 수 있습니다.
- `purge-expired`는 `deadline_date`가 오늘보다 앞선 내 공고만 지웁니다. 마감일이 없는 공고는 남깁니다.

## 오류

| 코드 | 상태 | 의미 |
|---|---|---|
| `INVALID_AGENT_INBOX_QUERY` | 400 | 목록 조건·커서·여러 건 id 목록이 올바르지 않음 |
| `INVALID_AGENT_POSTING` | 400 | 인입 필수 값·스킴·길이·항목 상한 위반 |
| `AGENT_POSTING_NOT_FOUND` | 404 | 내 추천함에 없는 공고(상세·가져오기·삭제·여러 건) |

## 인증 경계

`AuthenticationFilter`는 예전과 똑같이 정확히 `POST /api/agent-inbox/postings`만 세션 검사에서 제외합니다. 목록·상세·여러 건 처리는 모두 세션 검사를 받습니다.
