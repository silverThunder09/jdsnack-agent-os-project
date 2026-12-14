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
- T2 · TC-04·TC-05는 관련 JUnit 109개, TC-05·TC-09는 관련 Vitest 77개로 확인했습니다. 전체 JUnit 427개 중 425개가 통과했고 `JDSNACK_DB_URL`이 필요한 2개는 조건부 비활성화됐습니다. 전체 Vitest 136개, 백엔드 `bootJar`, 프런트엔드 lint·build가 통과했습니다.
- T2 · Playwright는 Windows에서 `spawn EPERM`으로 시작하지 못했습니다. 화면 컴포넌트 테스트에서 줄바꿈 붙여넣기, 잡코리아 출처, 데스크톱 URL로 분석 제출, 잘못된 입력의 요청 차단과 본문 유지·포커스를 확인했습니다. Docker 엔진과 Git Bash 접근이 거부됐습니다. JAR와 빌드한 프런트엔드를 Vite preview로 실행해 프런트 진입, 프록시 health, 인증 세션과 URL 없음·복수 URL·중복 ID의 HTTP 400 응답을 확인했습니다.
- T2 · TC-10은 개발자 PC의 백엔드 `stub` 모드에서 기존 실공고 케이스의 수집 API 판정 기준으로 확인했습니다. `50473897`은 데스크톱과 앱 공유 모두 HTTP 422 `JD_FETCH_UNSUPPORTED_SOURCE`였습니다. 케이스로 채택한 `50380630`은 두 입력 모두 HTTP 200, `jobkorea`, `static-html`, 본문 988자를 반환했고 본문과 섹션 개수가 일치했습니다. Git Bash 권한 오류로 `real-url-e2e.sh` 대신 로컬 HTTP 검증을 사용했습니다.
- T3 · TC-06·TC-07과 기존 수집·OCR 회귀는 관련 JUnit 133개로 확인했습니다. TC-09의 단축 주소 전달, 사람인 출처 표시, 데스크톱 주소로 분석 제출 및 이력 비저장은 관련 Vitest 52개에 포함했습니다. 전체 JUnit은 451개 중 449개가 통과했고 `JDSNACK_DB_URL`이 필요한 2개는 실행 조건을 충족하지 않았습니다. 전체 Vitest 137개, 백엔드 `bootJar`, 프론트 lint·빌드가 통과했습니다.
- T3 · Playwright는 Windows에서 `spawn EPERM`으로 시작하지 못했고, Compose와 Bash 스모크는 Docker 엔진 및 Git Bash 접근 오류로 완료하지 못했습니다. 빌드한 JAR와 Vite preview로 프론트 진입, 백엔드·프록시 health, 인증 세션과 잘못된 단축 경로·ID의 HTTP 422·400을 확인했습니다.
- T3 · TC-10은 실제 URL 네 건을 로컬 `fixture` 분석 모드의 `/api/jd/fetch`에 보내 케이스 파일의 출처·수집 방식·본문 길이를 비교했습니다. 사람인 모바일 `55805610`은 `saramin`, `static-html`, 961자로 통과했습니다. 잡코리아 모바일 상세와 앱 공유의 `50380630`은 각각 `jobkorea`, `static-html`, 988자로 통과했습니다. 잡코리아 모바일 이미지 `50428880`은 Gemini 키 미설정 상태에서 `jobkorea`, `static-html`, 181자로 응답해 OCR 조건을 충족하지 못했습니다.
