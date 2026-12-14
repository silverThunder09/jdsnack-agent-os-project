# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01, TC-02 | api-spec.md | T1 |
| REQ-02 | AC-02 | TC-02, TC-03 | api-spec.md, ui-spec.md | T1 |
| REQ-03 | AC-03 | TC-04 | api-spec.md | T2 |
| REQ-03 | AC-04 | TC-05 | api-spec.md, ui-spec.md | T2 |
| REQ-04 | AC-05 | TC-08 | api-spec.md | T1 |
| REQ-04 | AC-05 | TC-06, TC-07 | api-spec.md | T3 |
| REQ-05 | AC-06 | TC-09 | ui-spec.md | T1, T2, T3 |
| REQ-06 | AC-07 | TC-10 | test-scenarios.md | T1, T2, T3 |

## 검증 기록

- T1 · TC-01·TC-02·TC-03·TC-08·TC-09의 수집·OCR 한도·주소 검증·출처·비저장 경로를 관련 JUnit 112개와 Vitest 28개로 확인했습니다. 전체 JUnit은 410개 중 408개 통과, 2개는 `JDSNACK_DB_URL` 조건으로 비활성화됐습니다. 백엔드 `bootJar`, 프런트엔드 lint와 build가 통과했습니다. 전체 Vitest 129개 중 첫 실행에 실패한 14개는 실패 파일 재실행에서 통과했습니다. `App.test.tsx`의 마지막 재실행에 워커 1개와 20초 제한을 적용했습니다.
- T1 · TC-03·TC-09의 Playwright 화면 테스트는 Windows에서 테스트 워커 시작이 `spawn EPERM`으로 실패했습니다. Docker 엔진 접근과 Git Bash 실행도 거부됐습니다. 빌드한 JAR와 Vite를 로컬로 실행해 프런트 진입, 프록시 health, 인증 세션과 잘못된 모바일 ID의 400 응답을 확인했습니다.
- T1 · TC-10을 로컬 fixture 분석 모드에서 `/api/jd/fetch`로 확인했습니다. 사람인 모바일 `55805610`과 데스크톱 relay의 본문은 동일한 968자였고, 잡코리아 모바일 `50380630`은 988자를 반환했습니다. 두 케이스 모두 `static-html`이었습니다. 사람인 canonical 주소는 200으로 3,156자를 반환했습니다. 잡코리아 이미지 `50428880`은 Gemini 키 미설정 상태에서 `static-html` 181자로 OCR 기준을 충족하지 못했습니다. 기존 실공고 검증 스크립트는 Git Bash 권한 오류로 시작하지 못했습니다.
