# 화면 개편 API 계약

이 Spec이 새로 추가하는 API는 관리자 사용자별 사용량 조회뿐입니다. 인증, 응답 봉투, 입력 제한, 한도, 무저장 규칙은 [분석 API 계약](../../../docs/architecture/analysis-api-spec.md)과 [모의 면접 API 계약](../../../docs/architecture/interview-api-spec.md)을 따릅니다.

## #329 응답에서 소비하는 항목

분석 응답 확장은 [#329](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/329) Spec(`.agent-os/specs/2026-12-08-issue-329/api-spec.md`, PR #344 검토 중)이 정본입니다. 아래 필드명은 작성 시점의 #329 초안 기준이며, 다르면 #329 Spec을 따릅니다. 모두 `match.result`의 선택 필드이므로 값이 없는 이전 결과는 해당 영역을 숨깁니다.

| #329 필드 | 표시 문구 | 사용하는 화면 |
|---|---|---|
| `jdSections.responsibilities`·`requirements`·`preferred`·`techStack` 개수, `jdSections.basics` | `주요업무 n개` 등, 고용형태·경력·근무지·마감일 | W3 `공고에서 이렇게 나눠 읽었어요`, W4 머리말 |
| `responsibilities[]`의 `item`, `verdict`, `evidence[]`, `advice` | `DONE`=해 봤음, `SIMILAR`=비슷함, `NO_EVIDENCE`=근거 없음 | W4 주요업무, W2 폰 결과, W5 주요업무 필터 |
| `preferred[]`의 `item`, `verdict`, `evidence[]` | `MET`=있음, `PARTIAL`=일부, `NOT_MET`=없음 | W4 우대사항 |
| `requirements[]`의 `status`, `experience`의 `status`·`warning` | `BELOW`·`ABOVE`일 때만 경고 | W4 경고와 필수 요건(접기) |
| `techStack.matched`·`similar`·`missing` | 일치·비슷함·없음 | W4 기술 스택 |
| `headline`, 기존 종합 점수 | 개수 기준 한 줄 판정, 요약 | W4 제목·`한눈에 보기` |

## 기존 계약 재사용

- 분석 제출, 파일 확인, 문장 첨삭 결과는 [분석 API 계약](../../../docs/architecture/analysis-api-spec.md)을 그대로 사용합니다. 새 프론트도 `options`를 보내지 않습니다.
- 면접 예상 질문은 [모의 면접 API 계약](../../../docs/architecture/interview-api-spec.md)의 `POST /api/interview/preview`와 `evidence`를 사용합니다.
- 일일 한도 값과 남은 횟수는 서버에서 받은 값만 표시합니다. 현재 계약은 한도 도달 응답에서만 `limit`·`remaining`을 반환하므로, 값이 없으면 해당 문구를 숨깁니다.

화면에 필요한 값 중 위 계약과 아래 관리자 API에 없는 항목(로그인 전 한도 값, 첨삭 문장·질문의 주요업무 연결, 모의 면접 답변 피드백)은 이 Spec에서 API를 추가하지 않습니다. 계약이 생기기 전에는 [UI 계약](ui-spec.md)의 대체 표시를 따릅니다.

## 관리자 사용자별 사용량 API (신규)

기존 [관리자 AI 사용량 API](../../archive/specs/2026-12-03-ai-cost-admin-dashboard/api-spec.md)와 같은 `/api/admin/ai-usage` 아래에 두고, 같은 관리자 권한 검사(`ADMIN` 아니면 403), 응답 봉투, `from`·`to` 기간 규칙을 따릅니다. 사용자 코드는 기존 `userRef`(user_id SHA-256 앞 8자, 소문자 16진수)와 같은 값입니다. DB 스키마는 바꾸지 않습니다(Flyway 마이그레이션 없음).

### `GET /api/admin/ai-usage/users`

| 파라미터 | 규칙 |
|---|---|
| `from`, `to` | 기존 summary와 같음. 기본 최근 30일 |
| `q` | 선택. 사용자 코드 앞부분 1~8자, `[0-9a-f]`만 허용. 그 밖의 값은 400 |
| `page`, `size` | 기본 0, 20. `size` 최대 50 |

응답 `data`: `{ items: [{ userRef, role, joinedAt, todayUsedCount, dailyLimit, callCount, failureCount, costUsd, lastCalledAt }], page, size, totalCount }`. 정렬은 기간 `callCount` 내림차순, 같으면 `lastCalledAt` 내림차순입니다. 기간에 호출이 없는 사용자도 `q`로 찾으면 `callCount: 0`으로 나옵니다. `todayUsedCount`·`dailyLimit`은 `ai_usage_quota`의 오늘 값(없으면 0과 설정 한도)입니다. `costUsd`는 비용 미계산 호출을 빼고 합산합니다.

### `GET /api/admin/ai-usage/users/{userRef}`

8자 사용자 코드 하나의 상세입니다. 없는 코드는 404, 형식이 틀리면 400입니다. 해시 앞 8자가 겹치는 사용자가 둘 이상이면 409 `AMBIGUOUS_USER_REF`를 반환합니다.

응답 `data`: `{ userRef, role, joinedAt, todayUsedCount, dailyLimit, lastSevenDays: [{ date, analysisCount }], byFeature: [{ feature, callCount, costUsd }] }`. `lastSevenDays`는 오늘 포함 7일이며 빈 날은 0입니다.

### `GET /api/admin/ai-usage/calls` 확장

선택 파라미터 `userRef`(8자)를 추가해 해당 사용자의 호출만 돌려줍니다. 나머지 계약은 그대로입니다.

모든 응답에 `user_id`, 이메일, 이름, provider subject, 이력서·공고 원문을 넣지 않습니다. 사용자 코드 계산은 서버 메모리에서 하고, 사용자 수가 늘어 검색이 느려지면 별도 이슈로 저장 컬럼을 검토합니다.
