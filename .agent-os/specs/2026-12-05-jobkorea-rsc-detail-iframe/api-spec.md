# API 명세

기존 `POST /api/jd/fetch` 계약을 그대로 유지한다. 요청·응답 필드, error code, HTTP 상태는 바뀌지 않는다.

- 요청: 기존 `jdUrl`에 잡코리아 공고 URL(`/Recruit/GI_Read/{공고번호}`)을 전달한다.
- 응답: `jdText`, `sourceUrl`(요청 URL), `title`(공고 페이지 title), `fetchMode`(`static-html` 또는 `image-ocr`), `sourceSite`(`jobkorea`).
- 오류: 기존 `INVALID_JD_URL`(400), `JD_FETCH_UNSUPPORTED_SOURCE`·`JD_FETCH_EMPTY_CONTENT`(422), `JD_FETCH_FAILED`(502).
- 상세 문서 탐색 순서: 검증을 통과한 iframe[src], 본문 섹션의 srcdoc, 인라인 RSC payload의 src 주소 순으로 선택한다. RSC는 요청 URL에서 공고 번호를 확인할 수 있을 때만 탐색하고, 기존 상세 주소 검증을 통과한 첫 주소를 요청한다.
- RSC 상세 문서는 기존 상세 요청의 timeout·응답 크기 상한·리다이렉트 검증을 적용한다. 상세 본문과 상세 이미지 OCR이 모두 비어 있거나 상세 요청이 실패하면 기존 오류 계약을 적용한다.
- 상세 문서에서 추출에 성공하면 공고 페이지 title을 사용한다. 공고 페이지 title이 비어 있으면 상세 문서 title을 사용한다.
