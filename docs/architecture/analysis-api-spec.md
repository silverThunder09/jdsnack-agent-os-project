# 분석 API 계약

로그인한 사용자는 `POST /api/analysis`로 분석을 실행합니다. 텍스트 입력은 JSON 본문으로 보내고, PDF·DOCX는 `resumeFile`과 JSON 형식의 `input` 파트를 사용합니다. `jdText`는 두 요청 형식에 필요하고 `jdUrl`은 선택입니다. JSON 요청에는 `resumeText`도 필요합니다. 구버전 클라이언트에서 보낸 `options`는 무시합니다. 파일 요청에서 `resumeFile`이나 `input` 파트가 없으면 `400 INVALID_REQUEST`를 반환합니다.

유효한 분석 요청은 자기소개서 초안(`/api/analysis/cover-letter`, 문항 묶음당 1회)과 공유하는 계정별 분석 한도를 한 번 예약합니다. 기본값은 5회입니다. 초과 시 제공자 호출 전에 `429 AI_QUOTA_EXCEEDED`와 `metadata.quotaType=ANALYSIS`, `limit`, `remaining=0`, `resetAt`(다음 서울 자정), `retryAfter`를 반환합니다. `GET /api/auth/session`은 로그인 여부와 무관하게 `data.dailyAnalysisLimit`에 현재 상한을, 로그인한 응답에는 `data.remainingAnalysisCount`에 오늘 남은 횟수를 제공합니다. [남은 횟수 계약](auth-api-spec.md#702-오늘-남은-분석-횟수) · [AI 한도 계약](../../.agent-os/archive/specs/2026-12-12-issue-463/api-spec.md)

성공 응답의 `data`는 `resumeText`와 `match`로 구성됩니다. `match`의 `{result, error}`로 JD 적합도 성공 결과와 실패 원인을 전달하고, 누락 키워드는 `match.result.missingKeywords`에 포함됩니다. 문장 첨삭은 분석 응답에 담지 않고 사용자가 `문장 첨삭` 화면을 열 때 `POST /api/analysis/sentence`로 따로 요청합니다. 이 엔드포인트는 `resumeText`·`jdText`·`jdUrl`(선택)을 받고 성공 시 `data.edits`를 반환합니다. 서버는 같은 사용자가 방금 실행한 분석의 이력서·공고 지문을 30분간 기억해, 그 안에 같은 입력으로 들어온 문장 첨삭 요청은 일일 한도를 다시 쓰지 않고 처리하며, 이미 만든 결과가 있으면 AI를 호출하지 않고 돌려줍니다. 지문이 다르거나 30분이 지나면 문장 첨삭 요청이 분석과 같은 일일 한도를 한 번 예약합니다.

유효한 분석 요청은 JD 적합도 한 번을 시작합니다. ATS 진단과 독립 키워드 분석, 문장 첨삭은 실행 대상에서 제외합니다. 업로드 파일은 서버의 요청용 임시 파일로 처리되며 요청 종료 시 정리됩니다.

## 문장 첨삭 빈칸과 이력서 대조

`data.edits`의 각 문장은 `original`, `improved`, `reason`을 담습니다. 아래 두 필드는 값이 있을 때만 있고, 없으면 `improved`는 완성된 문장입니다. 결정 배경은 [ADR-063](../../.agent-os/adr/adr-063-sentence-grounding.md)를 따릅니다.

- `blanks`: 사용자가 채울 자리의 배열입니다. 각 항목은 `start`, `end`, `label`이고, `improved.slice(start, end)`는 `[label]`과 같습니다. 위치는 UTF-16 단위이며 앞에서부터 순서대로입니다.
- `unverifiedWords`: 이력서에서 찾지 못한 우리말을 최대 6개까지 담습니다. 문장을 막지 않는 참고 값입니다.

```json
{
  "original": "배포 후 오류 로그를 확인해 원인을 찾았습니다.",
  "improved": "배포 후 [어떤 오류]가 났을 때 로그로 [원인]을 찾았습니다.",
  "reason": "무엇을 찾았는지 드러나지 않아요.",
  "blanks": [
    { "start": 5, "end": 12, "label": "어떤 오류" },
    { "start": 23, "end": 27, "label": "원인" }
  ]
}
```

모델은 이력서에 없는 사실이 필요하면 문장에 `{{안내 문구}}`를 남깁니다. 서버는 이를 빈칸으로 바꾼 뒤 나머지 문장을 이력서 본문과 대조해, 이력서에 없는 숫자는 `실제 숫자`, 없는 영문 기술 이름은 `실제로 쓴 기술` 빈칸으로 바꿉니다. 숫자에 단위가 있으면 단위까지 비교합니다. AI를 추가로 부르지 않습니다. 구 프론트는 `[안내 문구]`가 든 문장을 그대로 표시합니다.

| 수용 기준 (#702) | 검증 시나리오 |
| --- | --- |
| AC-01 이력서에 없는 수치와 기술이 완성된 문장으로 나가지 않는다 | TC-01 없는 숫자, 단위만 다른 숫자, 없는 기술이 빈칸이 되는지 확인합니다. TC-02 이력서에 있는 숫자와 기술은 표기가 조금 달라도 그대로인지 확인합니다. |
| AC-02 모델이 비운 자리의 위치와 안내 문구를 준다 | TC-03 빈 안내 문구, 긴 안내 문구, 깨진 표시를 포함해 위치와 문구를 확인합니다. |
| AC-03 이력서에 없는 우리말을 알린다 | TC-04 비교 테스트에서 나온 두 표현을 넣어 알리는 말을 확인합니다. |
| AC-04 채우지 않은 빈칸이 있으면 반영되지 않는다 | TC-05 빈칸과 공백만 있을 때 반영 버튼이 잠기고, 채우면 조사까지 맞춰 반영되는지 확인합니다. |
| AC-05 빈칸이 없는 문장은 기존 형식으로 동작한다 | TC-06 추가 필드가 응답에서 빠지고 기존 화면 테스트가 통과하는지 확인합니다. |

TC-01~04·06은 [SentenceGroundingTest](../../backend/src/test/java/com/jdsnack/sentence/SentenceGroundingTest.java), TC-05는 [sentenceEdits.test.ts](../../frontend/src/features/analysis/sentenceEdits.test.ts)와 [App.test.tsx](../../frontend/src/App.test.tsx)에서 검증합니다.

## 추론 수준

Gemini 3·4 모델에는 `generationConfig.thinkingConfig.thinkingLevel`을 보내 기능별 추론 깊이를 정합니다. 추론 수준은 코드나 기본 설정에 값을 두지 않고 운영·로컬 환경 변수 `JDSNACK_GEMINI_THINKING_LEVEL_MATCH`(JD 적합도)·`JDSNACK_GEMINI_THINKING_LEVEL_SENTENCE`(문장 첨삭)·`JDSNACK_GEMINI_THINKING_LEVEL_INTERVIEW`(면접 질문·답변 피드백)로만 정합니다. `low`·`medium`·`high`·`xhigh`를 받고, 값을 비우거나 모르는 값이면 파라미터를 보내지 않아 모델 기본값으로 동작합니다. Gemini 2.5 이전 모델은 이 파라미터를 오류로 처리하므로 모델 이름이 `gemini-3`·`gemini-4`로 시작할 때만 보냅니다. [Thinking 수준과 모델별 지원 값](https://docs.cloud.google.com/gemini/platform/models/capabilities/thinking)

## 공고 섹션과 기본 조건

`POST /api/jd/fetch`는 최종 공고 본문에 기존 제목 규칙을 적용한 개수 `data.sectionCounts`를 반환합니다. 키는 `responsibilities`, `requirements`, `preferred`, `techStack`이며 항목이 없는 섹션은 0이고 최대 10개입니다. 가져오기 응답용 계산은 AI 보완 없이 수행합니다. [화면 개편 API 계약](../../.agent-os/archive/specs/2026-12-08-issue-330-montage-redesign/api-spec.md#공고-가져오기-응답-확장)

`jdUrl`은 단일 URL 또는 링크 하나를 담은 공유 텍스트를 받습니다. 사람인·잡코리아 모바일 상세 링크와 잡코리아 앱 공유 링크의 공고 ID를 검증해 같은 공고의 데스크톱 주소에서 가져옵니다. 사람인 단축 링크는 허용된 이동을 확인한 뒤 최종 공고의 ID로 데스크톱 주소를 만듭니다. 이들 응답의 `sourceUrl`은 데스크톱 주소이고 `sourceSite`는 `saramin` 또는 `jobkorea`입니다. [모바일·공유 주소와 오류 계약](../../.agent-os/archive/specs/2026-12-14-issue-465/api-spec.md)

`match.result.jdSections`는 주요업무(`responsibilities`), 필수 자격요건(`requirements`), 우대사항(`preferred`), 기술 스택(`techStack`), 기본 조건(`basics`), 분리 방식(`source`)을 담습니다. 네 목록은 최대 10개이며 값이 없으면 빈 배열입니다. 기본 조건의 고용형태·경력 조건·근무지·마감일은 각각 없으면 `null`입니다. 경력 조건이 있으면 원문과 최소·최대 연차를 반환합니다.

제목 규칙으로 먼저 나누고, `ai-local`은 같은 Gemini 응답에서 공고 원문으로 확인되는 값만 보완합니다. 이때 제목 규칙이 이미 채운 섹션은 `jdSections` 출력 대상에서 빼고, 제목이 없어 비어 있는 섹션과 기본 조건만 요청합니다. Gemini 호출 로그에는 `match-v3` 프롬프트 버전을 기록합니다. fixture 모드는 제목 규칙으로 같은 입력에 같은 결과를 반환합니다. 구 포맷 이력 상세에서는 `jdSections`를 생략합니다. [JD 적합도 API 계약](../../.agent-os/specs/2026-12-08-issue-329/api-spec.md)

`match.result`는 `responsibilities`(주요업무별 판정·인용·조언), `preferred`(우대사항별 판정·인용), `headline`(검증된 `DONE` 개수 요약)도 제공합니다. 서버는 확정된 공고 항목에 판정을 연결하고, 공백을 정규화해 검증한 이력서 원문만 항목당 최대 두 개, 인용당 최대 200자로 반환합니다. 근거가 없는 긍정·부분 판정은 주요업무 `NO_EVIDENCE` 또는 우대사항 `NOT_MET`으로 낮춥니다. 판정 값이 누락되거나 허용되지 않으면 해당 기본 판정과 빈 `evidence` 배열을 반환합니다. 이전 이력에 없는 필드는 생략하며, 새 분석에서는 인용과 판정을 DB에 기록하지 않습니다. [JD 적합도 API 계약](../../.agent-os/specs/2026-12-08-issue-329/api-spec.md)

서버는 `채용될 확률은 80%`처럼 합격·채용을 백분율로 예측하는 JD 적합도 생성 문구를 제거합니다. 과거 실적 뒤 같은 문장에 `지원자의 서류 통과율은 70%입니다`가 이어지면 해당 생성 문구를 제거합니다. `지난 분기 지원자의 서류 통과율은 70%입니다`처럼 과거 시점이 명시된 실적은 유지합니다. 이미 측정한 실적은 같은 문장에 서비스 개선 등 별도 대상에 대한 예상이 이어져도 유지합니다. JD 적합도 요약 점수(`matchingScore`)도 유지합니다.

`requirements`는 필수 요건에 대한 충족·미충족·판단 불가와 검증된 인용을 반환합니다. 근거 없는 충족 판정은 판단 불가로 처리합니다. `experience`는 검증된 고용 기간에서 겹치는 월을 한 번만 계산하고, 공고 경력 조건에 미달·초과할 때 경고를 반환합니다. `techStack`은 공고 기술을 일치·비슷함·없음으로 한 번씩 분류하고, 비슷한 항목에는 이력서의 대체 기술을 함께 반환합니다. 세 필드도 현재 결과에서 사용하며 구 포맷 이력에서는 생략합니다. [JD 적합도 API 계약](../../.agent-os/specs/2026-12-08-issue-329/api-spec.md)

## JD 적합도 요청 제한 시간

서버의 `JDSNACK_GEMINI_MATCH_REQUEST_TIMEOUT_SECONDS`는 JD 적합도 Gemini 요청에만 적용되며 기본값은 90초입니다. 진단의 기본값 30초, 문장 첨삭의 30초, 모의 면접의 기본값 60초와 JD OCR 설정은 기존 값을 사용합니다. JD 적합도 요청이 시간 초과되면 `match.error`로 전달하고, 문장 첨삭은 `POST /api/analysis/sentence`에서 따로 요청합니다.

[프론트 Vercel rewrite 설정](../../frontend/vercel.json)은 Railway 백엔드로 연결됩니다. Vercel 외부 rewrite는 응답을 최대 120초 기다리며, Railway의 공개 HTTP 요청은 전송이 없으면 5분 후 닫힙니다. 서버 기본값 90초는 두 제한보다 짧습니다. Vercel의 120초에는 분석 요청의 업로드·입력 검증·처리 시간도 포함되므로 환경 변수로 늘릴 때 이 시간을 함께 고려합니다. [Vercel 외부 프록시 제한](https://vercel.com/docs/limits#proxied-request-timeout) · [Railway 공개 네트워크 제한](https://docs.railway.com/networking/public-networking/specs-and-limits)

## 업로드 파일 확인

로그인한 사용자는 `POST /api/analysis/resume-file-check`로 `resumeFile` 파트만 보내 분석 전에 파일을 확인할 수 있습니다. 분석 제출과 같은 추출기와 검증기로 최대 10MiB의 PDF·DOCX에서 본문을 추출하고, 양끝 공백을 제거한 뒤 길이를 확인합니다. HTTP 200 응답의 `data.status`는 50~10,000자인 경우 `READY`, 본문이 비었거나 50자 미만이면 `LOW_EXTRACTABLE_TEXT`입니다. 파일 누락·형식·크기·읽기·최대 길이 오류는 기존 오류 코드로 반환합니다.

파일 확인은 상태와 `READY`일 때의 `data.textLength`(검증된 본문의 글자 수)를 반환합니다. PDF이면 `data.pageCount`(문서의 실제 쪽수)도 반환합니다. DOCX는 파일만으로 실제 쪽수를 정확히 알 수 없어 `pageCount`를 넣지 않습니다. 원문 반환, AI 호출, 한도 차감, 이력 기록은 없습니다. 파일로 분석을 제출할 때는 서버가 다시 추출·검증한 뒤 한도와 분석을 처리합니다.

## 자기소개서 초안

분석 결과의 이력서 본문으로 `POST /api/analysis/cover-letter`를 호출해 자기소개서 문항(1~5개)별 경험 후보·두괄식 개요·글자 수 제한 이내 초안을 받습니다. 모델은 이력서 구절 번호만 고르고 서버가 원문으로 조합하므로 이력서에 없는 경험·수치는 만들지 않습니다. 근거가 없으면 `INSUFFICIENT_EVIDENCE`, 제한에 담을 문장이 없으면 `LIMIT_TOO_SHORT`를 문항별로 반환합니다. 유효한 요청 한 묶음은 같은 일일 한도를 한 번 사용하고, 모델 호출은 `COVER_LETTER` 기능·`cover-letter-v1` 프롬프트 버전으로 AI 호출 로그와 관리자 비용 화면에 따로 집계합니다. 세부 계약은 [자기소개서 초안 API 계약](../../.agent-os/archive/specs/2026-12-07-issue-310/api-spec.md)을 따릅니다.

## 저장과 배포

입력·상세 결과·실행별 원장은 새로 기록하지 않습니다. 로그인 DB에는 내부 사용자 ID와 제공자 식별자를 기록합니다. 로그인 과정에서 새로 받은 Google 이메일과 이름은 세션에만 기록합니다. 전환 전에 DB에 저장된 이메일과 이름은 기존 값으로 보존하며, 이후 로그인에서 갱신하지 않습니다. UI는 결과를 메모리에 두고 내보내기와 인쇄를 제공합니다. 입력과 결과는 브라우저 저장소에 기록하지 않습니다.

분석 기록 API(`/api/analysis-histories`와 하위 경로)는 폐기되었습니다. 인증 세션으로 요청하면 `404 NOT_FOUND`, 비인증 요청에는 `401 AUTHENTICATION_REQUIRED`로 응답합니다. 기존 기록 테이블(`analysis_feedback`, `analysis_history`, `analysis_input_snapshot`)과 데이터는 Flyway `V12__drop_legacy_analysis_tables.sql`에서 삭제합니다.

Vercel과 Railway를 따로 배포할 때는 백엔드 API를 먼저 배포한 후 프론트를 배포합니다. 배포 중 이전 프론트가 보내는 요청도 서버에서 기본 분석을 실행합니다.

`AnalysisControllerTest`는 텍스트·파일 분석, JD 적합도 실패 처리, 한도 차단, 문장 첨삭 이어 쓰기와 캐시·한도, 폐기 경로의 404, DB 비저장, 파일 확인의 길이 경계와 쪽수, 오류·인증을 검증합니다. `CoverLetterControllerTest`·`CoverLetterComposerTest`·`GeminiCoverLetterProviderTest`는 자기소개서 초안의 입력 검증, 한도, 원문 조합, 길이 경계, 호출 로그를 확인합니다. `GeminiGenerationConfigTest`와 각 provider 테스트는 모델별 `thinkingLevel` 전송과 JD 매칭 프롬프트의 `jdSections` 축소를 확인합니다. 프론트 앱과 브라우저 테스트는 파일 확인과 복구, 단일 분석 요청, 문장 첨삭 지연 요청, 결과 표시 및 내보내기를 확인합니다.
