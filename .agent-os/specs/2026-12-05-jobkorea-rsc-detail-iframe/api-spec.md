# API 명세

기존 `POST /api/jd/fetch` 계약을 그대로 유지한다. 요청·응답 필드, error code, HTTP 상태는 바뀌지 않는다.

- 요청: 기존 `jdUrl`에 잡코리아 공고 URL(`/Recruit/GI_Read/{공고번호}`)을 전달한다.
- 응답: `jdText`, `sourceUrl`(요청 URL), `title`(공고 페이지 title), `fetchMode`(`static-html` 또는 `image-ocr`), `sourceSite`(`jobkorea`).
- 오류: 기존 `INVALID_JD_URL`(400), `JD_FETCH_UNSUPPORTED_SOURCE`·`JD_FETCH_EMPTY_CONTENT`(422), `JD_FETCH_FAILED`(502).
- 내부 변경: `JdFetchService`의 잡코리아 상세 문서 탐색에 RSC payload 경로를 추가한다. 외부로 나가는 요청은 공고 페이지 1회와 검증된 상세 문서 1회(필요 시 기존 OCR 이미지 요청)로 기존과 같다.
