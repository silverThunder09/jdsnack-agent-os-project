# 분석 화면 단순화 API 계약

이 문서는 변경되는 계약을 정의합니다. 인증, 응답 봉투, 입력 제한, 한도, 무저장과 이력 API의 공통 규칙은 [분석 API 계약](../../../docs/architecture/analysis-api-spec.md)을 따릅니다.

## 분석 제출

| 요청 | 입력 |
|---|---|
| `POST /api/analysis` JSON | `resumeText`, `jdText`, 선택적인 `jdUrl` |
| `POST /api/analysis` multipart | `resumeFile`에 PDF·DOCX, JSON 파트 `input`에 `jdText`와 선택적인 `jdUrl` |

- 새 프론트는 `options`를 보내지 않습니다. JSON 본문과 multipart `input`에 있는 구버전 `options`는 무시합니다.
- 유효한 입력은 한도를 한 번 사용하고 JD 적합도와 문장 첨삭을 각각 한 번 실행합니다. 성공 응답의 `data`는 `resumeText`, `match`, `sentence`를 반환합니다. 각 작업의 `{result, error}` 형식을 유지해 부분 실패를 전달합니다. JD 적합도 결과의 `missingKeywords`가 누락 키워드의 정본입니다. 번들 응답에서 `ats`를 제거합니다.
- 파일 제출은 직접 API를 호출하는 경우에도 기존 추출·본문 검증을 적용합니다. 파일 확인이 한도 검사나 제출 시 검증을 대신하지 않습니다.

## 업로드 파일 확인

`POST /api/analysis/resume-file-check`는 로그인 세션과 multipart `resumeFile` 한 개를 받습니다. `ResumeExtractionService`로 PDF·DOCX 파일을 최대 10MiB까지 처리하고, `DiagnoseService`로 추출 본문의 양끝 공백을 제거한 뒤 50~10,000자인지 검사합니다. 이 요청에는 JD를 보내지 않습니다.

| 결과 | 응답 |
|---|---|
| 추출 본문이 비었거나 최소 길이 미만 | HTTP 200, `data.status`는 `LOW_EXTRACTABLE_TEXT` |
| 분석 입력으로 사용 가능한 본문 | HTTP 200, `data.status`는 `READY` |
| 지원하지 않는 파일 형식 | HTTP 400, `UNSUPPORTED_FILE_TYPE` |
| 파일 누락·빈 파일·크기 초과·파싱 실패 | HTTP 400, `FILE_TEXT_EXTRACTION_FAILED` |
| 추출 본문 길이 초과 | HTTP 400, `TEXT_TOO_LONG` |
| 로그인 세션 없음 | HTTP 401, `AUTHENTICATION_REQUIRED` |

검사 성공 시 `data`에는 `status`만 담고, 오류는 공통 응답 봉투의 `error`에 담습니다. `Cache-Control: no-store`를 사용합니다. 파일은 현재 요청 안에서만 처리하며, 파일 확인에서는 AI 제공자 호출·한도 차감·분석 이력 쓰기가 발생하지 않습니다.

## 이전 이력과 관리자 조회

- `GET /api/analysis-histories`와 `GET /api/analysis-histories/{historyId}`는 소유자 조회 계약을 유지합니다. 진단·매칭 JSON은 지원하는 필드만 응답에 포함합니다. 미지원 ATS·키워드·품질 필드가 있는 저장 JSON도 수정 없이 읽을 수 있습니다. 사용자 분석 응답의 점수는 JD 적합도 계약을 따릅니다.
- `/api/admin/ai-usage/{summary,daily,calls}`의 비용과 로그 조회는 [관리자 API 계약](../../archive/specs/2026-12-03-ai-cost-admin-dashboard/api-spec.md)을 따릅니다. 비로그인은 401 `AUTHENTICATION_REQUIRED`, 일반 사용자는 403 `ADMIN_FORBIDDEN`을 받습니다. 현재 스키마와 조회 API에는 품질 평가 데이터 경로가 없습니다. 품질 평가 빈 상태는 기존 관리자 요약·일별 조회에 성공한 화면에서 표시합니다.
