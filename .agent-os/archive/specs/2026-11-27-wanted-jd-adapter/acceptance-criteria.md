# 수용 기준

- [ ] AC-01 숫자형 /wd/{id} URL이 WANTED_URL과 wanted로 식별된다.
- [ ] AC-02 실제 Wanted HTML의 직무 설명을 추출하고 추천·지원 UI 노이즈를 제외한다.
- [ ] AC-03 SSR 본문이 접혀 있거나 부족하면 `__NEXT_DATA__` 또는 요청 ID와 일치하는 App Router RSC 공고 데이터에서 포지션 상세·주요업무·자격요건·우대사항·혜택 및 복지·채용 전형을 이 순서대로 섹션 제목·줄바꿈과 함께 추출한다. 본문에는 풀지 못한 RSC 참조를 포함하지 않는다.
- [ ] AC-04 종료·숨김·비공개 공고 및 본문 품질 미달은 실패한다. RSC에서 요청 ID와 일치하는 공고 데이터가 없거나 여러 건이면 `JD_FETCH_UNSUPPORTED_SOURCE`를 반환한다.
- [ ] AC-05 허용된 설명 이미지에 한해 OCR을 실행하고 품질 미달 결과를 거부한다.
- [ ] AC-06 분석 이력에 URL·sourceSite·fetchMode·당시 JD snapshot을 저장한다.
- [ ] AC-07 허용되지 않은 URL·redirect·이미지·응답은 외부 요청 전에 차단한다.
- [ ] AC-08 로그인·지원 자동화·전용 API 키 연동이 없다.
