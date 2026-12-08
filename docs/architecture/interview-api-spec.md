# 모의 면접 API 계약

로그인한 사용자는 `POST /api/interview/preview`에 `resumeSource: { type, value }`와 선택적인 `jobTitle`, `jdText`를 보냅니다. `type`은 `TEXT` 또는 `FILE`이며 `value`는 직접 입력하거나 파일에서 추출한 이력서 본문입니다. 본문의 기존 길이 제한과 인증·오류 계약을 따릅니다.

현재 분석의 JD 적합도 결과가 있으면 선택적인 `analysisContext: { gaps, missingKeywords }`를 함께 보냅니다. 두 목록은 JD 적합도 응답의 값을 사용합니다. 서버는 각 목록의 공백과 중복을 제거하고, 1,000자 이내의 항목을 목록당 최대 20개 사용합니다. 유효한 항목이 없으면 분석 근거 없이 질문을 생성합니다.

성공 응답은 `questions`, `strategy`, `summary`를 반환합니다. 질문은 기존 `question`, `category`, `keypoints`를 유지하고, 근거가 있으면 `evidence: { type, text }`를 추가합니다. `type`은 `GAP`, `MISSING_KEYWORD`, `RESUME`입니다. Gap과 누락 키워드 근거는 전달된 목록의 항목과 일치해야 하며, 이력서 근거는 입력 본문에서 인용합니다. Gap 및 누락 키워드 질문을 먼저 반환하고 이력서 경험 검증 질문이 뒤따릅니다. 각 그룹 안에서는 제공자의 순서를 유지합니다.

Gemini의 분석 근거 포함 응답에서 확인 가능한 Gap 또는 누락 키워드 질문과 이력서 경험 검증 질문을 각각 얻지 못하면 기존 `INTERVIEW_QUESTION_GENERATION_FAILED`를 반환합니다. 분석 근거 없는 요청과 `evidence`가 없는 기존 질문 형식도 지원합니다. Gemini 호출 로그에는 `INTERVIEW`와 `interview-v2`를 기록합니다. 분석 근거와 이력서는 현재 질문 생성 요청에 사용합니다.
