# API 계약

## 수집 결과 기록

`POST /api/jd/fetch`의 기존 요청·응답은 [공고 수집 계약](../../../../docs/development.md)을 따릅니다. 수집 서비스 진입부터 최종 결과 확정까지 걸린 시간을 기록합니다.

| 항목 | 값 |
|---|---|
| `siteHost` | 입력 URL의 지원 사이트를 소문자 대표 호스트 `saramin.co.kr`, `jobkorea.co.kr`, `wanted.co.kr`로 기록합니다. 같은 사이트의 모바일·단축 링크도 같은 호스트로 묶습니다. 지원 사이트로 식별할 수 없으면 `null`입니다. 입력 문자열이나 리다이렉트 대상 URL은 저장하지 않습니다. |
| `success` | JD 수집 서비스가 정상 결과를 반환하면 `true`, 오류로 종료하면 `false`입니다. 외부 사이트의 HTTP 200만으로 성공을 판단하지 않습니다. |
| `failureCode` | 성공 시 `null`, 실패 시 기존 `ApiException`의 `ErrorCode` 이름입니다. 정형화된 오류가 없으면 `INTERNAL_ERROR`를 기록합니다. |
| `fetchMode` | 성공 시 기존 응답의 방식 값을 기록합니다. 실패 시 마지막으로 도달한 수집 방식이 확인되면 `static-html` 또는 `image-ocr`를 기록하고, 수집 전 검증 오류처럼 확인할 방식이 없으면 `null`입니다. |
| `durationMs` | 기록 쓰기 시간을 제외한 수집 서비스 처리 시간입니다. 단조 시계로 측정한 0 이상의 정수 밀리초입니다. |
| `completedAt` | 최종 결과가 확정된 UTC 시각입니다. |

수집 요청당 INSERT를 한 번 시도합니다. 기록용 저장 오류를 격리해 수집이 성공하면 기존 응답을 반환하고, 수집이 실패하면 원래 오류를 전달합니다.

완료 시각은 마이크로초 정밀도로 저장합니다. 매일 UTC 19시에 완료 시각이 90일 전보다 앞선 행을 정리합니다. OCR 후보를 찾고 이미지 수집에 진입한 뒤 오류로 종료되면, 이후 HTML 수집이 재개된 경우를 제외하고 마지막 방식은 `image-ocr`입니다.

## 관리자 조회

`GET /api/admin/jd-fetch/summary?days=N`은 기존 세션 인증과 `/api/admin/**` 관리자 권한 검사를 사용합니다. `days`는 1~90의 정수이며 생략하면 7입니다. 조회 시작 때 UTC 기준 시각 `to`를 한 번 정하고 `from = to - days × 24시간`으로 계산합니다. `from`은 포함하고 `to`는 제외합니다.

기존 `ApiResponse`의 `data`에는 기간과 사이트별 집계를 담습니다. 기간 내에 시도가 없는 사이트는 반환하지 않으며 해당 기간에 기록이 없으면 `sites`는 빈 배열입니다. 호스트 미식별 행은 `siteHost: null`로 한 그룹을 이루고, 호스트 오름차순 뒤에 반환합니다.

| 필드 | 값 |
|---|---|
| `days`, `from`, `to` | 적용한 일수와 UTC ISO 8601 조회 시작·종료 시각입니다. |
| `sites[].siteHost` | 기록의 대표 호스트입니다. 미식별 그룹은 `null`입니다. |
| `sites[].attemptCount` | 기간 내 사이트의 성공과 실패 기록을 합한 건수입니다. |
| `sites[].successCount` | 기간 내 사이트의 성공 건수입니다. |
| `sites[].successRate` | `successCount / attemptCount × 100`을 소수 둘째 자리까지 반올림한 0~100의 숫자입니다. |
| `sites[].topFailureReasons` | 해당 사이트 실패 기록의 상위 3개 `{"code": "JD_FETCH_FAILED", "count": 2}` 항목입니다. 건수 내림차순과 코드 오름차순으로 정렬하며 실패가 없으면 빈 배열입니다. |

| HTTP 상태 | 오류 코드 | 조건 |
|---|---|---|
| 400 | `INVALID_REQUEST` | `days`가 공백, 정수 형식 오류 또는 허용 범위 밖인 경우 |
| 401 | `AUTHENTICATION_REQUIRED` | 세션 인증이 없는 경우 |
| 403 | `ADMIN_FORBIDDEN` | 현재 계정에 관리자 권한이 없는 경우 |
| 500 | `INTERNAL_ERROR` | 집계 조회에 실패한 경우 |
