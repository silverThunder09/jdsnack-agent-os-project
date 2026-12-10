# JD 적합도 주요업무 중심 매칭 API 계약

이 문서는 변경되는 계약을 정의합니다. 인증, 응답 봉투, 입력 제한, 한도, 부분 실패(`{result, error}`), 무저장과 이력 API의 공통 규칙은 [분석 API 계약](../../../../docs/architecture/analysis-api-spec.md)을 따릅니다.

## 현재 코드 기준

- `POST /api/analysis`의 `data.match`는 `AnalysisService`가 `MatchPreviewService.preview`를 호출한 결과입니다. 결과 타입은 `MatchPreviewResponse`(`matchingScore`, `summary`, `strengths`, `gaps`, `suggestions`, `matchedKeywords`, `partialKeywords`, `missingKeywords`)입니다. 같은 타입을 `/api/match/preview`와 이력 상세의 `match`가 공유합니다.
- `jdsnack.diagnosis.mode=ai-local`이면 `GeminiMatchPreviewProvider`(프롬프트 `match-v2`)가, 그 밖에는 `MatchPreviewService`의 fixture 비교가 결과를 만듭니다.

## `match.result` 추가 필드

두 모드의 새 결과에 아래 필드를 포함합니다. 클라이언트는 모든 추가 필드를 선택 필드로 취급합니다. `/api/match/preview`도 같은 결과 타입을 사용하며, 이전 저장 이력은 저장 JSON에 없는 필드를 생략합니다.

| 필드 | 형식 | 설명 |
|---|---|---|
| `headline` | string | 검증 후 주요업무 판정 개수로 만든 한 줄 판정. 주요업무가 없으면 그 사실을 안내하는 문장. % 표현 금지. |
| `jdSections.responsibilities` | string[] | 주요업무 항목 |
| `jdSections.requirements` | string[] | 자격요건(필수) 항목 |
| `jdSections.preferred` | string[] | 우대사항 항목 |
| `jdSections.techStack` | string[] | 공고 기술 스택 |
| `jdSections.basics` | object | `employmentType`, `experience`, `location`, `deadline`. 공고에 없으면 각 값은 `null` |
| `jdSections.basics.experience` | object \| null | `text`(공고 원문), `minYears`, `maxYears`(정수 또는 `null`). 신입은 `0`/`0`, 경력무관은 둘 다 `null` |
| `jdSections.source` | `HEADING` \| `AI` \| `MIXED` | 섹션을 나눈 방식 |
| `responsibilities[]` | object | `item`, `verdict`(`DONE` \| `SIMILAR` \| `NO_EVIDENCE`), `evidence`(string[]), `advice`(string) |
| `preferred[]` | object | `item`, `verdict`(`MET` \| `PARTIAL` \| `NOT_MET`), `evidence`(string[]) |
| `requirements[]` | object | `item`, `status`(`MET` \| `NOT_MET` \| `UNKNOWN`), `evidence`(string[]) |
| `experience` | object | `resumeMonths`, `requiredMinYears`, `requiredMaxYears`(각각 정수 또는 `null`), `status`(`WITHIN` \| `BELOW` \| `ABOVE` \| `UNKNOWN`), `warning`(string 또는 `null`) |
| `techStack` | object | `matched`(string[]), `similar`(`{jd, resume}`[]), `missing`(string[]) |

화면 표시 문구는 `DONE`=해 봤음, `SIMILAR`=비슷함, `NO_EVIDENCE`=근거 없음, `MET`=있음, `PARTIAL`=일부, `NOT_MET`=없음입니다.

## 서버 규칙

- **섹션 분리**: 원티드(`주요업무`, `자격요건`, `우대사항`, `기술스택`), 사람인·잡코리아(`담당업무`, `주요업무`, `자격요건`, `지원자격`, `우대사항`, `근무조건`, `근무지`, `마감일`, `접수기간` 등) 제목 규칙으로 나눕니다. 규칙으로 채우지 못한 목록과 기본 조건은 같은 Gemini 호출에서 받은 공고 원문 구절로 보완합니다. 공백 정규화 후 공고에서 확인되는 문자열만 사용하고 경력 연차 범위는 서버에서 계산합니다. `source`는 규칙만 사용하면 `HEADING`, 규칙과 AI가 모두 값을 채우면 `MIXED`, 규칙으로 채운 값이 없는 AI 모드는 `AI`입니다. fixture 모드는 목록이 비어 있어도 `HEADING`을 반환합니다.
- **항목 판정**: `jdSections`에서 확정한 주요업무·우대사항 순서로 항목당 판정 하나를 반환합니다. Gemini 판정은 공백을 정규화한 `item`이 해당 공고 항목과 일치할 때 연결합니다. 판정 값이 누락되거나 허용된 문자열 값이 아니면 주요업무는 `NO_EVIDENCE`, 우대사항은 `NOT_MET`을 반환합니다. 이때 원문과 일치하는 인용이 들어 있어도 `evidence`는 빈 배열입니다. fixture 모드는 항목별 기본 판정과 주요업무 조언을 결정적으로 반환합니다.
- **인용 검증**: 공백·줄바꿈을 정규화해 부분 문자열인지 확인하고, 일치한 이력서 원문 구절을 반환합니다. 같은 인용은 한 번만 남깁니다. 검증 후 인용이 없는 `DONE`·`SIMILAR`는 `NO_EVIDENCE`, `MET`·`PARTIAL`(우대사항)은 `NOT_MET`으로 낮춥니다. 판정을 하향하거나 유효한 조언이 없는 주요업무에는 서버가 한 줄 조언을 채웁니다. T3 필수 요건에서는 근거가 없는 `MET`을 `UNKNOWN`으로 낮춥니다.
- **필수 요건**: 주요업무·우대사항과 같이 확정된 `jdSections.requirements` 순서로 판정을 반환합니다. 상태 값이 누락되거나 허용되지 않으면 `UNKNOWN`과 빈 인용 목록을 반환합니다. fixture의 필수 요건 상태는 `UNKNOWN`입니다.
- **경력 연차**: AI가 고른 최대 10개의 고용 기간 인용을 원문과 대조한 뒤, 서버가 검증한 인용에서 시작·종료 연월을 직접 읽습니다. 시작월과 종료월을 포함하고 겹치는 월은 한 번만 셉니다. `재직 중`·`현재`는 서울 기준 현재 월을 사용합니다. 연월을 알 수 없거나 역순·미래 기간인 인용은 제외합니다. 확인된 개월 수를 연차 조건에 12를 곱한 값과 비교해 `BELOW` 또는 `ABOVE`에서만 경고합니다. 조건이나 기간을 확인할 수 없으면 `UNKNOWN`입니다. fixture는 경력 기간을 추정하지 않아 `resumeMonths: null`을 반환합니다.
- **기술 스택**: 서버가 확정된 공고 기술을 대소문자 구분 없이 한 번씩 분류합니다. 이력서에 같은 기술명이 있으면 `matched`, 없고 검증된 대체 기술이 있으면 `similar`, 나머지는 `missing`입니다. `similar.resume`에는 이력서에 있는 기술명만 들어갑니다. fixture에서도 JPA와 MyBatis의 대체 관계를 적용합니다.
- **한 줄 판정**: 서버가 검증 후 `DONE` 개수와 전체 주요업무 개수로 `headline`을 만듭니다. 주요업무가 0개면 확인할 주요업무가 없다고 안내합니다. `matchingScore`는 JD 적합도 요약 점수입니다. `채용될 확률은 80%`처럼 합격·채용을 백분율로 예측하는 생성 문구는 제거합니다. 요약·조언을 제거했거나 강점·Gap·제안 목록이 비면 기본 문구로 채웁니다. 이미 측정한 실적은 같은 문장에 다른 대상의 예상이 이어져도 유지합니다. 예를 들어 `프로젝트에서 서류 합격률을 25% 높였고 다음 분기 서비스 개선을 예상합니다`는 유지합니다.
- **항목 상한**: 응답 크기와 지연을 줄이기 위해 섹션별 항목은 최대 10개, 항목당 인용은 최대 2개, 인용 길이는 최대 200자로 제한합니다. 초과분은 버립니다.
- **프롬프트 버전**: Gemini 응답을 한 번 받아 섹션 보완, 항목별 판정, 경력 기간 인용 선정, 대체 기술 후보 제안을 처리합니다. 호출 로그에는 `match-v2`를 기록합니다.
- **응답 검증**: 기존 필수 필드 검증(`matchingScore` 범위, `summary`, 강점·Gap·제안 비어 있지 않음)은 유지합니다. 새 필드의 형식 오류는 빈 목록 또는 항목별 기본 판정으로 처리합니다.

## 제한 시간

- JD 적합도 호출은 `jdsnack.gemini.match-request-timeout-seconds`(환경 변수 `JDSNACK_GEMINI_MATCH_REQUEST_TIMEOUT_SECONDS`)를 사용합니다. 기본값은 관측 최대 응답 63초보다 충분히 큰 90초로 둡니다. `application.properties`와 `application-postgres.properties`에 함께 둡니다.
- 진단·문장 첨삭·모의 면접·JD OCR의 제한 시간은 바꾸지 않습니다.
- 시간 초과는 기존처럼 `match.error`로 전달하고, 문장 첨삭은 병렬로 계속 실행합니다.
- 배포 경로(Vercel 프록시·Railway)에 요청 제한 시간이 있으면 새 기본값과의 관계를 [분석 API 계약](../../../../docs/architecture/analysis-api-spec.md)에 기록합니다.

## 이전 이력과 무저장

- `AnalysisHistoryService`는 저장 JSON을 알 수 없는 필드 허용으로 읽습니다. 새 필드가 없는 구 포맷 이력은 새 필드를 생략하거나 빈 값으로 응답하고 저장 레코드를 바꾸지 않습니다.
- 분석 요청은 입력·결과·인용을 DB에 쓰지 않습니다. `ai_call_log`는 [V5 스키마](../../../../backend/src/main/resources/db/migration/V5__ai_call_log.sql)의 메타데이터 열만 사용합니다.
