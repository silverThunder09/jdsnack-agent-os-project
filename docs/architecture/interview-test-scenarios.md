# 모의 면접 질문 생성 요구사항과 검증

[GitHub Issue #311](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/311)

| 요구사항 | 수용 기준 | 테스트 시나리오 | 계약 |
|---|---|---|---|
| REQ-01 현재 분석의 Gap과 누락 키워드로 면접 질문을 만든다. | AC-01 분석 결과 화면에서 질문을 준비하면 두 목록을 전달하고 질문의 근거와 답변 포인트를 볼 수 있다. | TC-01 Vitest(`App.test.tsx`)에서 분석 결과의 면접 예상 질문을 열어 두 목록이 포함된 요청과 화면에 나온 질문의 근거·답변 포인트를 확인한다. | [UI](interview-ui-spec.md) |
| REQ-02 Gap 기반 질문을 우선한다. | AC-02 출처가 확인된 Gap·누락 키워드 질문이 이력서 경험 검증 질문 앞에 나온다. 공백과 줄바꿈만 다른 근거도 인정한다. 검증 실패 시 HTTP 502와 기존 오류 코드를 반환하고, WARN에는 실패 조건과 집계값만 기록한다. | TC-02 Gemini HTTP mock과 제공자 테스트에서 뒤섞인 응답, PDF 추출 형태의 이력서, 공백과 줄바꿈이 다른 근거, 확인할 수 없는 근거를 전달한다. 프롬프트 입력, 근거 검증, 정렬 및 실패 시 오류 코드·상태와 원문 없는 WARN 집계를 확인한다. Fixture 모드 컨트롤러에서도 질문 순서를 확인한다. | [API](interview-api-spec.md) |
| REQ-03 분석 결과 없이도 질문을 생성할 수 있다. | AC-03 분석 근거를 생략한 요청과 근거가 없는 기존 응답이 동작한다. | TC-03 컨트롤러와 Vitest에서 분석 결과 없는 요청을 보내고 기존 형식의 질문과 답변 포인트를 확인한다. | [API](interview-api-spec.md) · [UI](interview-ui-spec.md) |
| REQ-04 변경된 프롬프트의 버전을 추적한다. | AC-04 Gemini 호출 로그에 새 버전이 기록된다. | TC-04 Gemini 호출 로그 테스트에서 성공과 실패 행의 `promptVersion`이 `interview-v2`인지 확인한다. | [API](interview-api-spec.md) |

면접 예상 질문 화면과 모의 면접 답변 피드백은 [화면 개편 시나리오](../../.agent-os/archive/specs/2026-12-08-issue-330-montage-redesign/test-scenarios.md)의 TC-08~11·13에서 검증합니다.
