# 테스트 시나리오

| ID | 시나리오 | 기대 결과 |
|---|---|---|
| TC-01 | `jobkorea-rsc-main.html`(iframe·job_description 섹션 없음, RSC payload에 같은 Gno 상세 주소) + 텍스트 상세 문서 mock | static-html, 상세 본문 추출, 공고 페이지 title, 요청 URL 보존 |
| TC-02 | payload 주소에 `&`·`\"`·`\/` 이스케이프 포함 | 이스케이프 해제된 `/Recruit/GI_Read_Comt_Ifrm?Gno=...&...`로 상세 요청 1회 |
| TC-03 | payload 주소의 Gno가 요청 공고 번호와 다름 | 상세 요청 없음, 바깥 페이지 기준 기존 실패 경로 |
| TC-04 | payload 주소가 다른 호스트·다른 경로·명시 포트·userinfo | 상세 요청 없음 |
| TC-05 | RSC 상세 문서가 이미지만 포함 | 기존 OCR fallback으로 image-ocr |
| TC-06 | RSC 상세 문서 본문 부족·OCR 불가 | 기존 error code로 실패, 바깥 요약으로 성공 처리 안 함 |
| TC-07 | 기존 iframe[src] 공고 페이지(`jobkorea-gi-read-main.html`)와 srcdoc 공고 페이지 | 기존 결과 그대로, RSC 경로 미사용 |
| TC-08 | 요청 URL이 `/Recruit/GI_Read/{숫자}` 형식이 아님 | RSC 경로 미시도 |
| TC-09 | 실제 URL e2e(50123075) | JD 불러오기와 분석 완료, 결과 PR 기록 |
