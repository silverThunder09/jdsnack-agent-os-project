# 수용 기준

- [x] AC-01 iframe과 job_description 섹션이 없고 RSC payload에만 `GI_Read_Comt_Ifrm` 주소가 있는 공고 페이지에서 상세 문서 본문을 추출한다(`sourceSite=jobkorea`, `fetchMode=static-html`, 요청 URL 보존, 공고 페이지 title).
- [x] AC-02 payload의 JSON 이스케이프(`\"`, `\u0026`, `\/`)와 HTML 엔티티(`&amp;`)가 해제된 주소로 상세 문서를 요청한다.
- [x] AC-03 `Gno` 불일치·다른 호스트·다른 경로·포트·userinfo가 있는 payload 주소는 요청하지 않는다.
- [x] AC-04 상세 문서에 텍스트가 없고 이미지가 있으면 기존 OCR fallback으로 `image-ocr` 응답을 만든다.
- [x] AC-05 상세 문서 추출·OCR이 모두 실패하면 바깥 페이지 요약으로 성공 처리하지 않고 기존 error code로 실패한다.
- [x] AC-06 기존 iframe[src]·srcdoc 경로가 있으면 RSC 경로를 시도하지 않으며, 기존 잡코리아·사람인·원티드 테스트가 모두 통과한다.
- [ ] AC-07 실제 공고 https://www.jobkorea.co.kr/Recruit/GI_Read/50123075 로 로컬 e2e(JD 불러오기→분석 완료)를 확인하고 결과를 PR에 남긴다. 서버 User-Agent로 받은 응답에서도 같은 구조가 재현되는지 함께 기록한다.
