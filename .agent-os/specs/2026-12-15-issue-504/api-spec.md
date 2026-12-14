# AI 에이전트 추천함 API 계약

로그인 사용자의 추천함은 `/api/agent-inbox` 아래에 있습니다. 목록·가져오기·삭제·키 관리는 다른 보호 API와 같은 세션 쿠키 인증을 쓰고, 공고 인입만 사용자별 연결 키로 인증합니다. 모든 응답은 기존 봉투(`success`, `data`, `error`, `timestamp`)를 따릅니다. [요구사항](requirements.md) · [화면 계약](ui-spec.md)

## 연결 키

| 메서드 | 경로 | 인증 | 동작 |
|---|---|---|---|
| `GET` | `/api/agent-inbox/key` | 세션 | 활성 키 여부·접두사·발급 시각·마지막 사용 시각 |
| `POST` | `/api/agent-inbox/key` | 세션 | 새 키 발급(기존 활성 키 폐기), `201` |
| `DELETE` | `/api/agent-inbox/key` | 세션 | 활성 키 폐기, `204` |

`GET` 응답 `data`:

```json
{ "hasKey": true, "prefix": "jds_AbCdEfG", "createdAt": "2026-12-15T01:00:00Z", "lastUsedAt": "2026-12-15T02:10:00Z" }
```

키가 없으면 `{"hasKey": false, "prefix": null, "createdAt": null, "lastUsedAt": null}`입니다.

`POST` 응답 `data`:

```json
{ "key": "jds_XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX", "prefix": "jds_AbCdEfG", "createdAt": "2026-12-15T01:00:00Z" }
```

- 키는 `jds_` + 32바이트 난수 Base64URL(43자)입니다. 원문은 이 응답에서만 전달하고 서버는 SHA-256 16진 해시와 앞 12자 접두사만 저장합니다.
- 재발급은 기존 활성 키를 `revoked_at`으로 폐기하고 새 키 하나를 만듭니다. 사용자당 활성 키는 항상 하나입니다.
- `lastUsedAt`은 인입 인증에 성공할 때마다 갱신합니다.

## 공고 인입

`POST /api/agent-inbox/postings` · 인증: `X-Agent-Key: <발급받은 키>` · 본문: JSON

```json
{
  "agentName": "피클",
  "title": "백엔드 신입 개발자",
  "companyName": "JDSnack",
  "sourceUrl": "https://example.com/jobs/1",
  "deadline": "2026-12-31",
  "description": "Spring Boot 기반 API 개발"
}
```

- `title`, `sourceUrl`은 필수이고 나머지는 선택입니다. `agentName`이 비면 `AI 에이전트`로 기록합니다.
- 새 공고는 `201`, 같은 사용자·같은 `sourceUrl`의 재전송은 `200`과 `duplicate: true`입니다. 두 경우 모두 `data.posting`에 저장된 공고를 담습니다.

```json
{
  "duplicate": false,
  "posting": {
    "id": "8f1c…",
    "agentName": "피클",
    "title": "백엔드 신입 개발자",
    "companyName": "JDSnack",
    "sourceUrl": "https://example.com/jobs/1",
    "deadline": "2026-12-31",
    "description": "Spring Boot 기반 API 개발",
    "status": "NEW",
    "createdAt": "2026-12-15T01:00:00Z",
    "importedAt": null
  }
}
```

- 재전송은 요청에 담긴 값으로 제목을 갱신하고, 선택 값(회사명·마감·설명·에이전트 이름)은 요청에서 빠졌으면 기존 값을 유지합니다. `createdAt`과 `status`(가져감 여부)는 유지합니다.
- 같은 `sourceUrl`을 동시에 두 번 보내도 유니크 제약(`user_id`, `source_url`)으로 한 행만 남고, 경합에서 진 요청은 갱신 결과를 `duplicate: true`로 돌려줍니다.
- 서버는 `sourceUrl`을 요청하지 않습니다. 저장만 하므로 인입 경로에 SSRF 표면이 없습니다.

## 추천함 목록과 관리

| 메서드 | 경로 | 인증 | 동작 |
|---|---|---|---|
| `GET` | `/api/agent-inbox/postings` | 세션 | 내 공고 목록(최신 수신 순), `data`는 공고 배열 |
| `POST` | `/api/agent-inbox/postings/{postingId}/import` | 세션 | 가져감 표시, `data`는 갱신된 공고 |
| `DELETE` | `/api/agent-inbox/postings/{postingId}` | 세션 | 삭제, `204` |

- 목록은 `created_at DESC, posting_id DESC`입니다. 같은 사용자 공고만 포함하며 다른 사용자 공고는 조회·가져오기·삭제 모두 `404 AGENT_POSTING_NOT_FOUND`입니다.
- 가져오기는 멱등입니다. 이미 `IMPORTED`인 공고를 다시 요청해도 `importedAt`은 최초 값을 유지합니다.

## 입력 검증과 제한

| 항목 | 규칙 |
|---|---|
| `title` | 공백 제거 뒤 1~300자 |
| `companyName` | 선택, 공백 제거 뒤 200자 이하 |
| `sourceUrl` | 선택 아님, 512자 이하, `http`/`https` 스킴과 호스트 필수, 사용자 정보(`user:pass@`) 금지 |
| `deadline` | 선택, 64자 이하 (`상시채용` 같은 문구 허용) |
| `description` | 선택, 5,000자 이하 |
| `agentName` | 선택, 64자 이하, 없으면 `AI 에이전트` |

- 검증 실패는 `400 INVALID_AGENT_POSTING`, 빈 본문은 같은 오류로 처리합니다.

## 오류 코드

| 코드 | 상태 | 의미 |
|---|---|---|
| `AUTHENTICATION_REQUIRED` | 401 | 세션이 없는 보호 요청 |
| `AGENT_INBOX_KEY_REQUIRED` | 401 | 인입 요청에 `X-Agent-Key` 없음 |
| `AGENT_INBOX_KEY_INVALID` | 401 | 키가 없거나 폐기됨 |
| `INVALID_AGENT_POSTING` | 400 | 필수 값 누락·스킴/호스트 오류·길이 초과 |
| `AGENT_POSTING_NOT_FOUND` | 404 | 내 추천함에 없는 공고 |

## 인증 경계

`AuthenticationFilter`는 `/api/` 아래 요청에 세션을 요구하되, 정확히 `POST /api/agent-inbox/postings`만 예외로 두고 컨트롤러에서 연결 키를 검증합니다. 같은 경로의 `GET`(목록)과 그 밖의 메서드는 세션 검사를 그대로 받습니다. 키는 헤더로만 받고 쿼리·본문으로 받지 않습니다.
