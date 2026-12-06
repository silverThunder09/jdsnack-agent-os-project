# 테스트 시나리오

| ID | 시나리오 | 기대 결과 |
|---|---|---|
| TC-01 | `jobkorea-rsc-main.html`(iframe·job_description 섹션 없음, RSC payload에 같은 Gno 상세 주소) + 텍스트 상세 문서 mock | static-html, 상세 본문 추출, 공고 페이지 title, 요청 URL 보존 |
| TC-02 | 연속 RSC 청크에 나뉜 payload에 `\"`·`\u0026`·`\/`·`&amp;` 포함 | 디코딩 후 첫 번째 유효 주소로 상세 요청 1회 |
| TC-03 | payload 주소의 Gno가 요청 공고 번호와 다름 | 상세 요청 없음, 바깥 페이지 기준 기존 실패 경로 |
| TC-04 | payload 주소가 다른 호스트·다른 경로·명시 포트·userinfo 또는 유효 주소가 허용 목록 외부로 리다이렉트 | 무효 주소를 요청하지 않고 허용 목록 외부로 이동하지 않음 |
| TC-05 | RSC 상세 문서가 이미지만 포함 | 기존 OCR fallback으로 image-ocr |
| TC-06 | 추출 가능한 바깥 요약이 있으나 RSC 상세 문서는 본문 부족·OCR 결과 없음 | `JD_FETCH_EMPTY_CONTENT` 반환 |
| TC-07 | 기존 iframe[src] 공고 페이지(`jobkorea-gi-read-main.html`)와 srcdoc 공고 페이지에 RSC 상세 주소도 선언 | iframe[src]와 srcdoc으로 상세 본문을 추출하고 RSC 주소는 요청하지 않음 |
| TC-08 | 요청 URL이 `/Recruit/GI_Read/{숫자}` 형식이 아님 | RSC 경로 미시도 |
| TC-09 | 실제 URL e2e(50123075) | JD 불러오기와 분석 완료, 결과 PR 기록 |
