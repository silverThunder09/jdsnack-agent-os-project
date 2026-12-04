# 잡코리아 RSC 상세요강 iframe 추출 요구사항

출처: Issue #292. 2026-12-05 실제 공고 https://www.jobkorea.co.kr/Recruit/GI_Read/50123075 로 재현했다. 잡코리아 공고 페이지가 Next.js App Router 구조로 바뀌어, 서버가 받는 HTML에는 `iframe`과 `data-jobview-section="job_description"` 섹션이 모두 없다. 상세요강 iframe 주소는 `self.__next_f.push(...)` RSC payload 안의 `IframeViewer` prop(`"src":"/Recruit/GI_Read_Comt_Ifrm?Gno=50123075&isHiringCenter=false&hideMapView=false"`)에만 있다. 기존 iframe[src] 경로(#259)와 srcdoc 경로(#277)가 모두 빗나가 바깥 페이지 요약만 남는다. 상세 문서를 직접 요청하면 텍스트 본문이 정상으로 내려온다.

기존 잡코리아 어댑터 계약([archive spec](../../archive/specs/2026-09-18-jobkorea-jd-adapter/requirements.md), [ADR-016](../../adr/adr-016-jd-source-adapter.md))은 그대로 유지하고, 상세 문서 주소를 찾는 경로 하나만 추가한다.

## REQ-01 RSC payload의 상세 문서 주소 탐색
- 공고 페이지에 `iframe[src]`로 선언된 상세 문서도, job_description 섹션의 `iframe[srcdoc]`도 없으면, 페이지의 인라인 `<script>`에 있는 RSC payload에서 `GI_Read_Comt_Ifrm` 상세 문서 주소를 찾는다.
- payload 문자열의 JSON·JS 이스케이프(`\"`, `&`, `\/` 등)를 해제한 뒤 주소를 해석하고, 공고 페이지 URI 기준으로 resolve한다.
- 탐색 순서는 기존 iframe[src] → 기존 srcdoc → RSC payload 순서로 둔다. 앞선 경로가 성공하면 뒤 경로를 시도하지 않는다.

## REQ-02 주소 검증
- RSC payload에서 찾은 주소는 기존 iframe[src] 경로와 같은 검증을 모두 통과해야 따라간다: 잡코리아 allowlist 호스트, userinfo·명시 포트 없음, 경로 `/Recruit/GI_Read_Comt_Ifrm`(대소문자 무시), `Gno` 쿼리값이 요청 URL의 공고 번호와 정확히 일치.
- 조건을 만족하는 주소가 여러 개면 처음 만난 하나만 사용한다. 검증을 통과하지 못한 주소는 무시한다.
- 요청 URL이 `/Recruit/GI_Read/{숫자}` 형식이 아니면(공고 번호를 알 수 없으면) 이 경로를 시도하지 않는다.
- 상세 문서 요청에는 기존 상세 요청(`buildDetailRequest`)의 timeout·크기 상한·redirect 후 최종 호스트 검증을 그대로 적용한다. 잡코리아 전용 우회 경로를 두지 않는다.

## REQ-03 본문 추출과 응답 계약
- 찾은 상세 문서는 기존 `extractDetailDocument`로 추출한다. 성공 응답은 `sourceSite=jobkorea`, `fetchMode=static-html`, `sourceUrl`은 요청 URL 그대로, `title`은 공고 페이지 title(비어 있으면 상세 문서 title)이다.
- 상세 문서에 텍스트 본문이 없으면 기존처럼 상세 문서 이미지 OCR fallback을 시도하고, 성공 시 `fetchMode=image-ocr`이다.
- 상세 문서를 찾았지만 추출·OCR 모두 실패하면 바깥 페이지 요약·지원정보만으로 성공 처리하지 않는다. 오류는 기존 error code(`JD_FETCH_EMPTY_CONTENT`, `JD_FETCH_UNSUPPORTED_SOURCE`, `JD_FETCH_FAILED`)로만 표현한다.
- `JdFetchResponse` 필드, API, 프론트 계약은 바꾸지 않는다.

## REQ-04 회귀 방지
- 기존 잡코리아 fixture(iframe[src] 상세 문서, srcdoc 텍스트·이미지, 이미지 OCR, noise, 오류 페이지)와 사람인·원티드 테스트 결과가 바뀌지 않는다.
- 새 페이지 구조를 재현하는 fixture(`jobkorea-rsc-main.html`: iframe·job_description 섹션 없이 RSC payload에 상세 주소만 있는 공고 페이지)와 상세 문서 fixture를 추가한다. fixture는 실제 응답 구조를 따르되 개인정보·추적 스크립트는 제거한 최소본으로 만든다.

## 범위 제외
- 공고 번호만으로 상세 문서 주소를 직접 조립하는 방식(페이지가 선언한 주소만 따라간다는 기존 원칙 유지)
- 헤드리스 브라우저 렌더링, 봇 탐지 회피, 로그인·세션
- 사람인·원티드 어댑터 변경, OCR 공급자 변경
