# API·데이터 계약

## 데이터 (Flyway V5 `ai_call_log`, V6 `app_user.role`)

`ai_call_log`

| 컬럼 | 타입 | 설명 |
| --- | --- | --- |
| `call_id` | VARCHAR(36) PK | UUID |
| `user_id` | VARCHAR(36) NULL | 내부 사용자 id. FK 없음(사용자 삭제 후에도 비용 집계 유지) |
| `feature` | VARCHAR(32) | `DIAGNOSIS`, `MATCH`, `SENTENCE`, `INTERVIEW`, `JD_OCR` |
| `model_name` | VARCHAR(128) | 요청에 사용한 모델 |
| `prompt_version` | VARCHAR(64) NULL | provider의 prompt version |
| `prompt_tokens`, `output_tokens`, `thinking_tokens`, `cached_tokens` | INTEGER NULL | `usageMetadata`의 `promptTokenCount`, `candidatesTokenCount`, `thoughtsTokenCount`, `cachedContentTokenCount` |
| `latency_ms` | INTEGER | 요청 시작부터 응답·오류까지 |
| `status` | VARCHAR(16) | `SUCCESS`, `FAILURE` |
| `failure_code` | VARCHAR(64) NULL | 기존 `ErrorCode` 이름 또는 `TIMEOUT`, `PARSE_ERROR` |
| `http_status` | INTEGER NULL | Gemini 응답 HTTP 상태 |
| `estimated_cost_usd` | NUMERIC(12,6) NULL | 기록 시점 단가표로 계산. 미등록 모델은 null |
| `created_at` | TIMESTAMP | UTC 저장 |

인덱스: `(created_at)`, `(feature, created_at)`. 본문·키·이메일 컬럼은 두지 않는다.

`app_user.role VARCHAR(16) NOT NULL DEFAULT 'USER'`, `CHECK (role IN ('USER','ADMIN'))`. PostgreSQL 네이티브 enum 타입은 쓰지 않는다(H2 호환). Java는 `UserRole { USER, ADMIN }`.

관리자 부여(운영자 수동): `UPDATE app_user SET role = 'ADMIN' WHERE user_id = '<id>';`

## 설정

| 키 | 기본값 | 설명 |
| --- | --- | --- |
| `jdsnack.ai-cost.prices.<model>.input-per-million-usd` | 없음 | 입력 단가 |
| `jdsnack.ai-cost.prices.<model>.cached-input-per-million-usd` | 입력 단가와 같음 | 캐시 입력 단가 |
| `jdsnack.ai-cost.prices.<model>.output-per-million-usd` | 없음 | 출력 단가(thinking 포함) |
| `jdsnack.ai-cost.current-model` | `GEMINI_MODEL` | 지금 쓰는 모델 |
| `jdsnack.ai-cost.current-model-price.{input,cached-input,output}-per-million-usd` | env `JDSNACK_AI_COST_INPUT_PER_MILLION_USD`, `JDSNACK_AI_COST_CACHED_INPUT_PER_MILLION_USD`, `JDSNACK_AI_COST_OUTPUT_PER_MILLION_USD` | 현재 모델 단가. 입력·출력이 모두 있으면 단가표보다 우선한다. 모델을 바꿀 때 env만 바꾸면 된다 |
| `jdsnack.ai-cost.krw-per-usd` | 없음 | 원화 환산 환율. 없으면 원화 미표시 |
| `jdsnack.ai-cost.log-retention-days` | 90 | 로그 보관 기간 |

모델명에 점이 있어 실제 키는 `jdsnack.ai-cost.prices.[gemini-2.5-flash].input-per-million-usd`처럼 대괄호로 쓴다. `gemini-2.5-flash` 기본값은 입력 0.30, 캐시 입력 0.03, 출력 2.50 USD per 1M(https://ai.google.dev/gemini-api/docs/pricing Standard 유료 등급, 2026-12-03 확인)이며 `application.properties`에 출처를 주석으로 남겼다. 환율은 `JDSNACK_AI_COST_KRW_PER_USD`, 보관 기간은 `JDSNACK_AI_COST_LOG_RETENTION_DAYS`로 바꾼다.

비용 계산: `((prompt - cached) × input + cached × cachedInput + (output + thinking) × output단가) / 1,000,000`. 토큰이 null이면 0으로 본다.

## 세션 응답 변경

`GET /api/auth/session`의 `data.user`에 `role`(`"USER"` | `"ADMIN"`)을 추가한다. 하위 호환(필드 추가만).

## 관리자 API

공통: `ApiResponse` 봉투, 비로그인 401 `AUTHENTICATION_REQUIRED`, `USER` 403 `ADMIN_FORBIDDEN`("관리자 권한이 필요합니다."). 날짜 파라미터와 집계 경계는 Asia/Seoul. `from`·`to`는 `YYYY-MM-DD`, 둘 다 포함, 최대 92일, 형식 오류나 범위 초과는 400 `INVALID_ADMIN_QUERY`.

`GET /api/admin/ai-usage/summary?from=&to=` (기본: 이번 달 1일~오늘)

```json
{ "from": "2026-12-01", "to": "2026-12-03",
  "todayCostUsd": 0.0123, "periodCostUsd": 0.4567, "krwPerUsd": 1400,
  "callCount": 120, "failureCount": 3, "failureRate": 0.025, "uncostedCallCount": 0,
  "byFeature": [{ "feature": "MATCH", "callCount": 40, "costUsd": 0.2, "totalTokens": 120000, "avgLatencyMs": 5300 }],
  "byModel": [{ "model": "gemini-2.5-flash", "callCount": 120, "costUsd": 0.4567 }] }
```

`GET /api/admin/ai-usage/daily?from=&to=` (기본: 최근 30일) → 빈 날짜도 0으로 채운 배열 `[{ "date": "2026-12-03", "callCount": 10, "failureCount": 1, "costUsd": 0.05, "totalTokens": 30000 }]`

`GET /api/admin/ai-usage/calls?from=&to=&feature=&status=&page=0&size=50` (기본: 최근 7일, size 최대 100, `created_at` 내림차순) → `{ "items": [{ "callId", "createdAt", "feature", "model", "promptVersion", "promptTokens", "outputTokens", "thinkingTokens", "cachedTokens", "latencyMs", "status", "failureCode", "httpStatus", "costUsd", "userRef" }], "page", "size", "totalCount" }`. `userRef`는 `user_id` SHA-256 앞 8자이며 이메일·이름은 넣지 않는다.

## 보관 정리

`@Scheduled` 작업이 매일 04:30 KST(`jdsnack.ai-cost.log-retention-cron`)에 `created_at < now - retentionDays`인 행을 삭제한다. `created_at`은 JVM 시간대와 무관하게 UTC 벽시계 값으로 저장하고, 관리자 API가 Asia/Seoul로 변환해 `+09:00` 시각으로 응답한다.
