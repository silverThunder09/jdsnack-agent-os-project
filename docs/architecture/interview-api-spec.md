# 모의 면접 API 계약

## 예상 질문 생성

로그인한 사용자는 `POST /api/interview/preview`에 `resumeSource: { type, value }`와 선택적인 `jobTitle`, `jdText`를 보냅니다. `type`은 `TEXT` 또는 `FILE`이며 `value`는 직접 입력하거나 파일에서 추출한 이력서 본문입니다. 본문의 기존 길이 제한과 인증·오류 계약을 따릅니다. `jobTitle`은 300 UTF-16 코드 단위, `jdText`는 10,000 UTF-16 코드 단위 이내이며, 넘으면 각각 `400 INVALID_REQUEST`, `400 JD_TEXT_TOO_LONG`을 반환합니다. 길이는 앞뒤 공백을 빼고 세고, 질문 생성에도 공백을 뺀 값을 사용합니다.

현재 분석의 JD 적합도 결과가 있으면 선택적인 `analysisContext: { gaps, missingKeywords }`를 함께 보냅니다. 두 목록은 JD 적합도 응답의 값을 사용합니다. 서버는 각 목록의 공백과 중복을 제거하고, 1,000자 이내의 항목을 목록당 최대 20개 사용합니다. 유효한 항목이 없으면 분석 근거 없이 질문을 생성합니다.

성공 응답은 `questions`, `strategy`, `summary`를 반환합니다. 질문은 기존 `question`, `category`, `keypoints`를 유지하고, 근거가 있으면 `evidence: { type, text }`를 추가합니다. `type`은 `GAP`, `MISSING_KEYWORD`, `RESUME`입니다. Gap과 누락 키워드 근거는 전달된 목록의 항목과 일치해야 하며, 이력서 근거는 입력 본문에서 인용합니다. 근거를 비교할 때는 양쪽의 앞뒤 공백을 제거하고 줄바꿈, 탭 등 연속된 공백을 한 칸으로 맞춥니다. Gap 및 누락 키워드 질문을 먼저 반환하고 이력서 경험 검증 질문이 뒤따릅니다. 각 그룹 안에서는 제공자의 순서를 유지합니다.

유효한 질문, 전략 또는 요약이 없거나, 분석 근거를 받은 요청에서 확인 가능한 Gap·누락 키워드 질문과 이력서 경험 검증 질문 중 한 그룹이 비면 HTTP 502 `INTERVIEW_QUESTION_GENERATION_FAILED`를 반환합니다. 서버 WARN 로그에는 실패 조건, 응답·통과 질문 수, 통과한 질문의 근거 유형별 개수, 제외 사유별 개수만 기록합니다. 분석 근거 없는 요청과 `evidence`가 없는 기존 질문 형식도 지원합니다. Gemini 호출 로그에는 `INTERVIEW`와 `interview-v2`를 기록합니다. 분석 근거와 이력서는 현재 질문 생성 요청에 사용합니다.

## 답변 피드백

로그인한 사용자는 `POST /api/interview/feedback`에 JSON `{ question, answer, resumeText, jdText? }`를 보냅니다. `question`과 `answer`는 각각 공백만으로 구성할 수 없으며 1,000 UTF-16 코드 단위 이내입니다. `resumeText`는 기존 이력서 텍스트 검증을 따릅니다. 선택 값 `jdText`는 10,000 UTF-16 코드 단위 이내입니다.

성공하면 `data`에 비어 있지 않은 문자열 `{ good, add, caution }`을 반환합니다. 질문, 답변, 이력서와 선택한 공고를 근거로 한국어 피드백을 만들며 합격 가능성을 평가하지 않습니다. `fixture`는 고정 피드백을 제공하고 `stub`은 `501 INTERVIEW_FEEDBACK_NOT_ENABLED`를 반환합니다. `ai-local`은 Gemini를 호출합니다.

비로그인은 `401`, 잘못된 질문·답변·공고 입력은 `400 INVALID_FEEDBACK_INPUT`입니다. 이력서 검증 오류와 Gemini 오류는 기존 오류 봉투를 따릅니다. Gemini 호출에는 `INTERVIEW`, `interview-feedback-v1`을 기록하며 질문·답변·이력서·공고·피드백은 이력이나 호출 로그에 저장하지 않습니다.

## 공통 일일 한도

예상 질문 생성과 답변 피드백은 계정별 `INTERVIEW` 한도(기본 30회)를 공유합니다. `ai-local`과 `fixture` 모드에서는 인증과 입력 검증을 통과한 요청마다 제공자 호출 전에 1회를 예약하며, 제공자 실패도 1회로 집계합니다. `stub` 모드에서는 한도를 쓰지 않습니다. 분석 한도는 독립적으로 집계합니다. 초과 시 두 API 모두 제공자를 호출하기 전에 HTTP 429와 `AI_QUOTA_EXCEEDED`를 반환합니다. `error.metadata`에는 `quotaType: "INTERVIEW"`, `limit`, `remaining: 0`, 다음 서울 자정의 `resetAt`과 남은 초 `retryAfter`가 포함됩니다. 설정 변수는 [개발 환경 설정](../development.md)에 있습니다.
