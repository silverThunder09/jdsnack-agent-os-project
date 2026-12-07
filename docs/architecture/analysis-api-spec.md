# 분석 API 계약

로그인한 사용자는 `POST /api/analysis`로 분석을 실행합니다. 텍스트 입력은 JSON 본문으로 보내고, PDF·DOCX는 `resumeFile`과 JSON 형식의 `input` 파트를 사용합니다. 입력에는 `jdText`, 선택적인 `jdUrl`, 분석 옵션 `jdMatch`, `ats`, `sentence`, `keyword`가 포함됩니다. 텍스트 분석에서는 `resumeText`를 함께 보냅니다.

입력이 유효하면 분석 한 번에 사용자별 일일 한도를 한 번 사용합니다. 한도에 도달하면 제공자를 호출하기 전에 429 응답으로 남은 횟수와 한국 시간 기준 초기화 시각을 반환합니다. 분석 일부가 실패하면 정상 결과와 실패 항목의 오류를 한 응답으로 돌려줍니다. JD 적합도와 키워드는 같은 분석 결과를 사용합니다.

매칭과 문장 첨삭을 함께 선택하면 두 분석을 병렬로 시작합니다. 첨삭 작업용 스레드가 모두 사용 중이면 요청 스레드에서 처리합니다. 업로드 파일은 서버의 요청용 임시 파일로 처리되며 요청 종료 시 정리됩니다.

입력·상세 결과·실행별 원장은 새로 기록하지 않습니다. 로그인 DB에는 내부 사용자 ID와 제공자 식별자를 기록합니다. 로그인 과정에서 새로 받은 Google 이메일과 이름은 세션에만 기록합니다. 전환 전에 DB에 저장된 이메일과 이름은 기존 값으로 보존하며, 이후 로그인에서 갱신하지 않습니다. UI는 결과를 메모리에 두고 내보내기와 인쇄를 제공합니다. 브라우저에는 분석 옵션만 저장합니다.

이전에 저장한 분석은 소유자가 조회·내보내기·삭제할 수 있습니다. 분석 이력 생성, 이력을 통한 재시도, 자유 입력 피드백 경로는 410을 반환합니다. Flyway 마이그레이션은 기존 데이터를 일괄 삭제하지 않습니다.

Vercel과 Railway를 따로 배포할 때는 백엔드 API를 먼저 배포한 후 프론트를 배포합니다. 두 배포 사이에 열린 이전 프론트에서는 분석 이력 저장 단계가 410을 받을 수 있습니다.

## JD 적합도 Gap 보강 (#306)

`POST /api/match/preview`의 `data`와 `POST /api/analysis`의 `data.match.result`는 기존 `gaps: string[]`과 같은 순서의 `gapDetails` 배열을 추가로 반환합니다. 실제 Gap이 없는 결과나 이전 분석 이력에는 `gapDetails`가 없을 수 있습니다. `GET /api/analysis-histories/{historyId}`는 이전 JSON을 그대로 읽으며 백필하지 않습니다.

| `gapDetails` 항목 | 계약 |
|---|---|
| `jdEvidence` | JD에서 발췌한 요구사항 문구 |
| `rewriteExamples` | 이력서에 근거가 있으면 고쳐 쓴 문장 1~2개. 근거를 확인하지 못하면 빈 배열 |
| `improvementAdvice` | 예시가 없을 때 실제 경험을 확인하거나 보강하는 방법. 예시가 있으면 `null` |

Gemini 매칭 prompt version은 `match-v2`입니다. 서버는 공백 차이를 정규화해 JD 근거가 원문에 있는지 확인하고, 확인할 수 없는 JD 근거나 `gaps`와 개수가 다르거나 빠진 `gapDetails`를 잘못된 제공자 응답(`GEMINI_API_RESPONSE_INVALID`)으로 처리합니다. 이력서 원문에서 확인한 발췌가 있어야 예시를 최대 2개까지 반환하고, 발췌를 확인하지 못하면 예시를 버리고 보강 안내(제공자 안내가 비어 있으면 서버 기본 안내)를 반환하며, prompt는 근거에 없는 역할·기술·성과·수치의 추가를 금지합니다. 검증에 사용한 이력서 발췌는 별도 응답 필드로 반환하지 않습니다. Fixture 모드(prompt version `match-fixture-v2`)는 이력서에 없는 JD 키워드만 Gap으로 만들기 때문에, JD에서 해당 키워드가 포함된 문장을 근거로 인용하고 예시 대신 보강 안내를 생성합니다.

#306 검증: `GeminiMatchPreviewProviderTest`(근거 검증·예시 제한·prompt 규칙), `MatchPreviewFixtureModeControllerTest`, `MatchPreviewAiLocalModeControllerTest`, `MatchPreviewResponseCompatibilityTest`(이전 JSON 호환), 프론트 `AnalysisResultView.test.tsx`와 `analysisUtils.test.ts`(화면 표시·내보내기·이전 결과 폴백).

`AnalysisControllerTest`는 텍스트·파일 분석, 실패 항목 처리, 한도 차단, 기존 기록 소유권, DB 비저장을 확인합니다. 프론트 앱과 브라우저 테스트는 단일 분석 요청과 결과 표시 및 내보내기를 확인합니다.
