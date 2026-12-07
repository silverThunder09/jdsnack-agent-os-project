# 분석 화면 단순화 API 계약

이 문서는 이번 기능의 계약 변경만 정의한다. 인증, JSON·multipart 본문, 한도, 부분 실패, 무저장 및 이력 정책은 [분석 API 계약](../../../docs/architecture/analysis-api-spec.md)이 정본이다. 구현 티켓에서 실제 적용된 변경을 정본에 반영한다.

## `POST /api/analysis`

새 화면은 텍스트 및 파일 제출 모두 프론트 서비스에서 `options: { jdMatch: true, ats: false, sentence: true, keyword: false }`를 전송한다. 기존 요청 스키마와 옵션이 있는 호출의 해석은 유지한다. 새 화면의 요청에서 `match`와 `sentence`의 결과·오류를 사용하고 `ats`는 `null`이다. 누락 키워드는 `match.result.missingKeywords`에서 읽는다. 기존 독립 preview API 제거는 이 계약의 범위 밖이다.

## `POST /api/analysis/resume-file/validate`

로그인 사용자 전용 파일 검증이다. `multipart/form-data`의 `resumeFile`로 PDF·DOCX 한 개를 받는다. 기존 파일 추출 서비스와 분석 본문의 텍스트 검증을 재사용한다. 앞뒤 공백을 정리한 뒤 기존 길이 범위(50~10,000자)를 통과하면 공통 성공 응답의 `data`로 `{ "valid": true }`를 반환한다.

| 조건 | 응답 |
|---|---|
| 추출한 텍스트가 비어 있거나 최소 길이 미달 | HTTP 400, `EMPTY_RESUME` 또는 `TEXT_TOO_SHORT` |
| 최대 텍스트 길이 초과 | HTTP 400, `TEXT_TOO_LONG` |
| 지원하지 않는 형식 또는 파싱 실패 | 기존 분석 업로드의 HTTP 상태와 `UNSUPPORTED_FILE_TYPE` 또는 `FILE_TEXT_EXTRACTION_FAILED` |
| 파일 크기 제한 초과 | 기존 분석 업로드의 크기 제한과 오류 계약 |

검증 결과에는 추출 원문을 포함하지 않는다. 검증 요청은 제공자 호출, 일일 분석 한도 차감, 신규 이력 생성을 수행하지 않는다. 실제 제출 API도 기존 업로드 검증을 적용한다.

## 기존 이력과 관리자 조회

- 소유자 이력 상세 `GET /api/analysis-histories/{historyId}`는 과거 결과에 선택적 ATS·키워드 정보가 포함되어도 유효한 진단·매칭 필드를 역직렬화하고 반환한다. 호환 처리는 이력 응답의 기존 소유권·삭제·쓰기 차단 계약을 따른다.
- 관리자 비용·호출 로그의 경로와 응답은 [관리자 API 계약](../../archive/specs/2026-12-03-ai-cost-admin-dashboard/api-spec.md)을 따른다. 기존 품질 평가 응답 경로가 있다면 관리자 권한 안에서 사용한다. 현재 소스에서 확인되는 비용 값을 품질 점수로 변환하거나 새 분석 원문을 저장하는 계약은 추가하지 않는다.
