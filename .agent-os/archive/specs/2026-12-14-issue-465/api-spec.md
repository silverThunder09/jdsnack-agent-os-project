# 모바일 공고 수집 API 계약

로그인 후 `POST /api/jd/fetch`의 기존 JSON 필드 `jdUrl`을 사용합니다. 앞뒤 공백이 붙은 URL과 제목 및 링크가 함께 들어 있는 공유 텍스트를 받습니다. 공백이나 줄바꿈으로 구분된 `http://`·`https://` 링크를 찾아 URL이 정확히 하나인지 확인한 뒤 주소를 검증합니다. 큰따옴표와 꺾쇠괄호로 둘러싼 링크도 인식합니다. URL이 없거나 여러 개면 지원 여부와 관계없이 외부 요청 전에 형식 오류를 반환합니다. 인증과 응답 틀은 [API 표준](../../../standards/api.md)을 따릅니다.

## 모바일 주소와 공유 링크

| 입력의 호스트와 경로 | 공고 식별 및 수집 주소 |
|---|---|
| `m.saramin.co.kr/job-search/view` | `rec_idx={id}` → `https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx={id}` |
| `m.jobkorea.co.kr/Recruit/GI_Read/{gno}` | 경로의 `gno` → `https://www.jobkorea.co.kr/Recruit/GI_Read/{gno}` |
| `m.jobkorea.co.kr/info/app_down.asp` | `Gno={gno}` → `https://www.jobkorea.co.kr/Recruit/GI_Read/{gno}`. 키는 대소문자를 구분하지 않으며 `positionId` 등 다른 쿼리는 무시합니다. |
| `saram.in/s/{code}`, `r.saramin.co.kr/r={rec_idx}` | 아래 규칙으로 도착한 사람인 공고의 ID → `https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx={id}` |

모바일 상세 주소와 앱 공유 주소는 정규화된 데스크톱 주소에서 기존 추출과 OCR을 실행합니다. 사람인 데스크톱 canonical·relay 주소와 원티드 공유 주소는 기존 수집 경로를 사용합니다.

공고 식별자는 ASCII 숫자로 이루어진 양의 정수입니다. 식별 쿼리 키는 한 번만 허용합니다. 입력 주소를 검증하고 공고 ID로 데스크톱 주소를 만든 뒤 기존 출처별 수집으로 넘깁니다. 사람인 데스크톱의 `/zf_user/jobs/view?rec_idx={id}`와 원티드의 `/wd/{id}?utm_source=...`도 지원합니다.

## 단축 링크 안전 검사

위 두 단축 호스트의 HTTP와 HTTPS 주소를 받습니다. `/s/{code}`의 코드는 ASCII 영문자·숫자·밑줄·하이픈으로 구성하며, `/r={rec_idx}`에는 양의 정수 ID가 필요합니다.

단축 주소는 HTTP 301·302·303·307·308의 `Location`을 최대 세 번 해석합니다. 상대 주소는 현재 요청 주소를 기준으로 해석하고, 각 대상에 [외부 요청 경계](../../../adr/adr-016-jd-source-adapter.md)와 단축 링크의 호스트·경로 규칙을 적용합니다. 중간에는 위 표의 유효한 사람인 단축 주소만 방문합니다. 도착지는 사람인 모바일 상세 경로나 `www.saramin.co.kr`·`saramin.co.kr`의 `/zf_user/jobs/view`·`/zf_user/jobs/relay/view`에 유효한 `rec_idx`가 있는 주소여야 합니다. 검증된 도착지에서 ID를 읽어 HTTPS 데스크톱 relay 주소로 일반 수집을 시작합니다.

## 응답과 오류

기존 응답 필드를 사용합니다. 정규화한 링크의 `data.sourceUrl`은 위 표의 데스크톱 주소이며 `data.sourceSite`는 `saramin` 또는 `jobkorea`입니다. `data.jdText`, `data.title`, `data.fetchMode`, `data.sectionCounts`는 데스크톱 공고와 같은 수집 경로에서 반환합니다. OCR 성공은 `image-ocr`로 표시합니다. [공고 섹션 응답](../../../../docs/architecture/analysis-api-spec.md#공고-섹션과-기본-조건) · [OCR 예약·오류 계약](../../../../docs/architecture/integration-architecture.md#jd-이미지-ocr)

| 조건 | HTTP 상태와 오류 코드 |
|---|---|
| URL 없음·여러 개, 잘못된 URL, 직접 입력의 모바일 상세·앱 공유 ID 누락·형식 오류·중복이나 `/r=` ID 오류, 사설 IP·사용자 정보·명시적 포트 | 400 `INVALID_JD_URL` |
| 허용하지 않은 호스트나 모바일·단축 경로, 단축 링크의 비리다이렉트 응답 또는 비공고·ID 오류·허용 범위 밖 이동 | 422 `JD_FETCH_UNSUPPORTED_SOURCE` |
| 수집 중 네트워크 오류, 리다이렉트 한도 초과, `Location` 누락·빈 값·파싱 실패 | 502 `JD_FETCH_FAILED` |

공고 본문 부족과 OCR 한도 초과는 현행 오류 계약을 따릅니다. 분석 및 기존 이력 API는 [분석 API 정본](../../../../docs/architecture/analysis-api-spec.md)을 따릅니다.
