# 화면 개편 API 계약

공고 가져오기 응답과 관리자 사용량 API의 변경을 정의합니다. 인증, 응답 봉투, 입력 제한, 한도, 무저장 규칙은 [분석 API 계약](../../../../docs/architecture/analysis-api-spec.md)과 [모의 면접 API 계약](../../../../docs/architecture/interview-api-spec.md)을 따릅니다.

## #329 응답에서 소비하는 항목

W4의 `match.result` 필드와 구 응답 호환 규칙은 [완료된 #329 API 계약](../2026-12-08-issue-329/api-spec.md)을 따릅니다. 탭에 표시할 필드와 대체 표시는 [W4 UI 계약](ui-spec.md#w4-분석-결과)에 둡니다.

W4는 기존 `POST /api/analysis`의 작업별 `result`와 `error`를 읽습니다. 성공한 작업의 결과만 Markdown과 인쇄에 사용합니다. 첨삭과 면접 질문 개수는 받은 `sentence.result.edits`와 면접 예상 질문 응답의 `questions`에서 각각 구합니다.

## 공고 가져오기 응답 확장

`POST /api/jd/fetch` 성공 응답의 `data.sectionCounts`에 `{ responsibilities, requirements, preferred, techStack }`를 추가합니다. 각 값은 최종 `jdText`를 #329의 제목 규칙으로 나눈 항목 수입니다. 중복을 제거한 뒤 섹션별 최대 10개이며 찾지 못한 섹션은 0입니다. HTML과 OCR 응답에 같은 규칙을 적용하고 개수 산출에는 AI를 호출하지 않습니다. 기존 요청 형식과 가져오기 실패 처리를 유지합니다. W3는 이 응답이 오면 별도 분석 요청 없이 개수를 표시하며, 구 응답에서 필드가 생략되면 개수 영역을 숨깁니다. 이후 분석에서 AI가 섹션을 보완하면 W4는 분석 응답의 값을 사용합니다.

## 이력서 파일 확인 응답 확장

`POST /api/analysis/resume-file-check` 성공 응답에서 `data.status`가 `READY`이면 기존 검증에 쓴 본문의 글자 수를 `data.textLength`로 반환합니다. `LOW_EXTRACTABLE_TEXT` 응답은 상태만 반환합니다. 구 응답으로 파일 읽기에 성공하면 W3에 파일 크기와 읽기 성공 상태를 표시합니다. 인증·입력 제한·오류·무저장 규칙은 [분석 API 계약](../../../../docs/architecture/analysis-api-spec.md#업로드-파일-확인)을 따릅니다.

## 기존 계약 재사용

- 분석 제출과 문장 첨삭 결과는 [분석 API 계약](../../../../docs/architecture/analysis-api-spec.md)을 사용합니다. 프론트는 분석 요청에 `options`를 보내지 않습니다. W3에서 면접 예상 질문을 선택하면 분석 응답의 이력서 본문과 입력 공고, 가능한 분석 근거로 질문 생성 API를 한 번 호출합니다. 분석 요청이 실패하거나 사용할 이력서 본문이 없으면 질문을 요청하지 않습니다.
- 면접 예상 질문은 [모의 면접 API 계약](../../../../docs/architecture/interview-api-spec.md)의 `POST /api/interview/preview`와 `evidence`를 사용합니다. 확인된 주요업무 연결이 있으면 해당 업무를 표시하고, 그 외에는 응답의 근거 유형과 본문을 사용합니다.
- 일일 한도 값과 남은 횟수는 서버에서 받은 값만 표시합니다. 현재 계약은 한도 도달 응답에서만 `limit`·`remaining`을 반환하므로, 값이 없으면 해당 문구를 숨깁니다.

W8은 기존 `GET /api/auth/session` 조회 결과의 `data.dailyAnalysisLimit`를 선택적으로 읽습니다. 양의 정수가 오면 그 값을 표시합니다. 현재 서버의 세션 응답에는 이 필드가 없으므로 공개 홈에서 무료 횟수 문구 전체를 숨깁니다. 기존 OAuth 시작·콜백·로그아웃 엔드포인트와 세션 계약을 사용합니다.

W5는 기존 `POST /api/analysis` 응답에서 `resumeText`와 `sentence.result.edits`의 `original`, `improved`, `reason`을 사용합니다. 첨삭 항목에 선택 값인 `responsibility`가 있으면 업무명과 필터에 사용합니다. 현재 서버는 이 선택 값을 반환하지 않으므로 기존 응답의 카드는 업무 표시 없이 동작합니다. 새 창에서 별도 API를 호출하지 않습니다.

W7은 선택한 질문과 작성한 답변, 현재 분석에서 받은 이력서 본문과 공고를 [답변 피드백 API](../../../../docs/architecture/interview-api-spec.md#답변-피드백)에 전달합니다. `good`, `add`, `caution`을 표시하며 입력 오류·한도 초과·제공자 실패 시 답변을 유지합니다.

## 관리자 사용자별 사용량 API (신규)

정본은 [관리자 AI 사용량 API](../../../../docs/architecture/admin-ai-usage-api-spec.md)입니다. 관리자 권한 검사(비로그인 401, 일반 사용자 403), 응답 봉투와 서울 날짜 규칙을 유지합니다. 사용자 코드와 DB 스키마 범위는 [ADR-032](../../../adr/adr-032-admin-search-by-user-code.md)를 따릅니다. `userRef`는 소문자 16진수 8자리입니다.

`GET /api/admin/ai-usage/summary`의 `data.userCount`에 선택 기간 호출 로그의 서로 다른 사용자 수를 추가합니다. 사용자 식별자가 없는 호출은 이 숫자에서 제외합니다. 기존 요청 기본값과 필드는 유지하고, W10은 `summary`·`daily`·`users`·`calls`에 선택한 기간의 `from`과 `to`를 명시합니다.

### `GET /api/admin/ai-usage/users`

| 파라미터 | 규칙 |
|---|---|
| `from`, `to` | 기존 summary와 같음. 기본 최근 30일 |
| `q` | 선택. 사용자 코드 앞부분 1~8자, `[0-9a-f]`만 허용. 그 밖의 값은 400 |
| `page`, `size` | 기본 0, 20. `size` 최대 50 |

응답 `data`는 `{ items: [{ userRef, role, joinedAt, todayUsedCount, dailyLimit, callCount, failureCount, costUsd, lastCalledAt }], page, size, totalCount }`입니다. 검색어를 생략하면 기간 호출이 있는 등록 계정만 조회합니다. 정렬은 기간 `callCount` 내림차순, 같으면 기간 `lastCalledAt` 내림차순입니다. 기간에 호출이 없는 검색 결과는 `callCount: 0`, `lastCalledAt: null`을 반환합니다. `todayUsedCount`·`dailyLimit`은 `ai_usage_quota`의 오늘 값입니다. 오늘 행이 없으면 0과 설정 한도를 반환합니다. `costUsd`는 비용 미계산 호출을 빼고 합산합니다.

### `GET /api/admin/ai-usage/users/{userRef}`

8자 사용자 코드 하나의 상세입니다. 없는 코드는 404, 형식이 틀리면 400입니다. 해시 앞 8자가 겹치는 사용자가 둘 이상이면 409 `AMBIGUOUS_USER_REF`를 반환합니다.

응답 `data`는 `{ userRef, role, joinedAt, todayUsedCount, dailyLimit, lastSevenDays: [{ date, analysisCount }], byFeature: [{ feature, callCount, costUsd }] }`입니다. `lastSevenDays`와 `byFeature`는 오늘 포함 7일을 집계합니다. 분석 횟수는 한도 사용량에서 가져오고 빈 날은 0입니다.

### `GET /api/admin/ai-usage/calls` 확장

선택 파라미터 `userRef`(8자)를 추가해 해당 사용자의 호출만 돌려줍니다. 형식 오류·미등록 코드·충돌은 상세 조회와 동일하게 처리합니다. 기간·기능·성공 여부 필터와 페이지 규칙은 기존 계약을 따릅니다.

모든 응답에 `user_id`, 이메일, 이름, provider subject, 이력서·공고 원문을 넣지 않습니다. 사용자 코드 계산은 서버 메모리에서 하고, 사용자 수가 늘어 검색이 느려지면 별도 이슈로 저장 컬럼을 검토합니다.
