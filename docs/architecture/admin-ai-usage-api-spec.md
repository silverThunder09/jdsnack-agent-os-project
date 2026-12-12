# 관리자 AI 사용량 API 계약

`/api/admin/ai-usage` 아래의 조회는 관리자 세션을 사용하고 `ApiResponse` 봉투를 반환합니다. 비로그인은 401 `AUTHENTICATION_REQUIRED`, 일반 사용자는 403 `ADMIN_FORBIDDEN`입니다. 기간은 서울 날짜 기준 시작일과 종료일을 모두 포함합니다. `from`과 `to`는 `YYYY-MM-DD` 형식이고 최대 92일입니다. 잘못된 조건은 400 `INVALID_ADMIN_QUERY`로 반환합니다.

| GET 경로 | 기간 기본값과 조회 조건 | 응답 `data` |
|---|---|---|
| `/summary` | 이번 달 1일부터 오늘까지 | `from`, `to`, `todayCostUsd`, `periodCostUsd`, `krwPerUsd`, `callCount`, `userCount`, `failureCount`, `failureRate`, `uncostedCallCount`, `byFeature`, `byModel` |
| `/daily` | 오늘 포함 최근 30일 | 날짜별 `date`, `callCount`, `failureCount`, `costUsd`, `totalTokens`. 빈 날은 0으로 채웁니다. |
| `/calls` | 오늘 포함 최근 7일. 선택 필터는 `feature`, `status`(`SUCCESS`·`FAILURE`), `userRef`. `page` 기본 0, `size` 기본 50 및 최대 100 | 최신 호출부터 `items`, `page`, `size`, 필터 적용 후 `totalCount`를 반환합니다. |
| `/users` | 오늘 포함 최근 30일. 선택 `q`는 소문자 16진수 접두사 1~8자. `page` 기본 0, `size` 기본 20 및 최대 50 | `items`, `page`, `size`, 검색 적용 후 `totalCount` |
| `/users/{userRef}` | 사용자 코드 8자리. 상세는 오늘 포함 최근 7일로 집계합니다. | 사용자 상세 |

## 응답 필드

- 요약의 `userCount`는 선택 기간에 기록된 서로 다른 사용자 ID 수입니다. 사용자 없는 호출은 호출 수에 포함하고 사용자 수에서는 제외합니다. `todayCostUsd`는 선택 기간과 별도로 오늘의 비용을 표시합니다. 비용 미계산 호출은 합계에서 제외하며 호출 수에는 포함합니다. 원화 환율이 설정되지 않으면 `krwPerUsd`는 null입니다. `byFeature`는 `feature`, `callCount`, `costUsd`, `totalTokens`, `avgLatencyMs`를, `byModel`은 `model`, `callCount`, `costUsd`를 반환합니다.
- 사용자 목록 행의 필드는 `userRef`, `role`, `joinedAt`, `todayUsedCount`, `dailyLimit`, `callCount`, `failureCount`, `costUsd`, `lastCalledAt`입니다. 검색어 없이 조회하면 선택 기간에 호출이 있는 등록 사용자를 반환합니다. 검색하면 호출이 없는 일치 계정도 반환하고, 기간 집계는 0, `lastCalledAt`은 null입니다. 기간 호출 수 내림차순, 기간 마지막 호출 시각 내림차순으로 정렬합니다.
- 사용자 상세의 공통 필드는 `userRef`, `role`, `joinedAt`, `todayUsedCount`, `dailyLimit`입니다. `lastSevenDays`는 날짜 오름차순 `{ date, analysisCount }` 배열이고, `byFeature`는 같은 7일 동안의 `{ feature, callCount, costUsd }`입니다. 목록과 상세의 분석 횟수는 `ai_usage_quota`의 `ANALYSIS` 행만 집계하고 빈 날은 0으로 채웁니다. `dailyLimit`는 기존 행의 저장값이 아니라 현재 서버 분석 상한입니다. 기능별 실호출·비용은 `ai_call_log`의 호출 기록을 사용합니다.
- 호출 로그 행의 필드는 `callId`, `createdAt`, `feature`, `model`, `promptVersion`, `promptTokens`, `outputTokens`, `thinkingTokens`, `cachedTokens`, `latencyMs`, `status`, `failureCode`, `httpStatus`, `costUsd`, `userRef`입니다. 미계산 비용과 사용자 없는 호출의 코드는 null입니다. 날짜와 시각은 서울 기준으로 표시합니다.

사용자 코드는 서버에서 계산한 `user_id` SHA-256의 소문자 16진수 앞 8자리입니다. 상세와 로그 필터에서 형식 오류는 400, 등록 계정이 없으면 404 `NOT_FOUND`, 같은 코드의 등록 계정이 여럿이면 409 `AMBIGUOUS_USER_REF`입니다. 응답 필드는 관리자 조회 DTO로 제한하며 사용자 원시 ID, 이름, 이메일, 인증 제공자 식별자, 이력서·공고 원문은 포함하지 않습니다. [ADR-032](../../.agent-os/adr/adr-032-admin-search-by-user-code.md)
