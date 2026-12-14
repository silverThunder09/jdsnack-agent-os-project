# AI 사용 한도 API 계약

분석과 자기소개서의 입력·성공 응답은 [분석 API](../../../../docs/architecture/analysis-api-spec.md), 질문과 피드백은 [모의 면접 API](../../../../docs/architecture/interview-api-spec.md), 공고 가져오기는 [JD 수집 계약](../../../../docs/architecture/integration-architecture.md)을 따릅니다.

## 요청 단위와 설정

| 한도 종류 | 적용되는 POST 요청 | 일일 기본값 | 환경 변수 |
|---|---|---|---|
| `ANALYSIS` | `/api/analysis`, `/api/analysis/cover-letter` | 5 | `JDSNACK_AI_USAGE_DAILY_LIMIT` |
| `INTERVIEW` | `/api/interview/preview`, `/api/interview/feedback` | 30 | `JDSNACK_AI_USAGE_INTERVIEW_DAILY_LIMIT` |
| `JD_OCR` | `/api/jd/fetch`에서 Gemini 이미지 OCR을 시작하는 요청 | 10 | `JDSNACK_AI_USAGE_JD_OCR_DAILY_LIMIT` |

- 계정 ID·서울 날짜·한도 종류별로 유효한 요청을 한 번 예약합니다. 예약은 원자적으로 처리하고 제공자를 호출하기 전에 완료합니다. 예약 뒤 제공자 오류가 발생해도 시도한 요청으로 집계합니다. 인증·입력 검증 실패는 예약하지 않습니다.
- JD 수집은 로그인 세션의 계정 ID를 사용합니다. 공고 본문을 텍스트로 수집할 수 없는 경우에는 첫 이미지가 다운로드·검증된 뒤 OCR 제공자 호출 직전에 한 번 예약합니다. 같은 요청의 후속 이미지와 OCR 폴백 경로는 최초 예약을 사용합니다. OCR이 비활성 상태이거나 유효한 이미지가 없으면 예약하지 않습니다. 기존 본문 선택, 이미지 선별과 장수 제한은 [JD 수집 계약](../../../../docs/architecture/integration-architecture.md)을 따릅니다.
- 기존 사용자·날짜별 사용량은 분석 카운터에 이어서 사용합니다. 전환일에도 분석에는 새 설정 한도를 적용하고 이미 기록된 횟수를 보존합니다. 면접과 OCR은 전환 시 별도 카운터에서 시작합니다. 관리자 화면의 기존 분석 횟수 필드는 분석 카운터를 사용하고 기능별 실호출·비용은 기존 호출 로그에서 집계합니다. [관리자 AI 사용량 API](../../../../docs/architecture/admin-ai-usage-api-spec.md)
- `GET /api/auth/session`은 인증 상태와 무관하게 서버의 현재 분석 한도를 `data.dailyAnalysisLimit`에 담습니다.
- 예상 질문 생성과 답변 피드백은 `ai-local`과 `fixture`에서 입력 검증 후 같은 `INTERVIEW` 카운터를 각각 1회 예약합니다. 질문 수는 차감량에 영향을 주지 않습니다. `stub`은 기존 준비 중 응답을 반환하며 예약하지 않습니다. 기존 `LEGACY_INTERVIEW_FEEDBACK` 행은 보관하며 통합 면접 한도의 사용량에는 포함하지 않습니다.

## 한도 초과 응답

HTTP 429와 `error.code = AI_QUOTA_EXCEEDED`를 반환합니다. 기존 `error.metadata`에 `quotaType`을 추가합니다.

| `error.metadata` 필드 | 값 |
|---|---|
| `quotaType` | `ANALYSIS`, `INTERVIEW`, `JD_OCR` 중 하나 |
| `limit` | 해당 종류의 유효한 일일 설정값 |
| `remaining` | `0` |
| `resetAt` | 다음 서울 자정의 ISO 8601 오프셋 시각 |
| `retryAfter` | 초기화까지 남은 초 |

OCR 한도도 같은 응답으로 전달하며 공고 추출 오류로 변환하지 않습니다. 인증은 기존 API 공통 정책을 따릅니다. [API 표준](../../../standards/api.md)

## 제거 경로

로그인한 사용자가 다음 POST 경로를 호출하면 HTTP 404와 `error.code = NOT_FOUND`를 반환합니다. 서버는 Gemini를 호출하거나 한도를 예약하지 않습니다.

- `/api/diagnose`
- `/api/diagnose/file`
- `/api/match/preview`
- `/api/sentence/preview`

`POST /api/analysis`가 이력서 입력을 검증하고 `match.result`와 `sentence.result`를 반환합니다. 파일 업로드 상태와 추출 글자 수는 `POST /api/analysis/resume-file-check`에서 확인합니다. 백엔드 루트(`GET /`)의 `data.analysisPath`는 `/api/analysis`를 가리킵니다. [분석 API 계약](../../../../docs/architecture/analysis-api-spec.md)
