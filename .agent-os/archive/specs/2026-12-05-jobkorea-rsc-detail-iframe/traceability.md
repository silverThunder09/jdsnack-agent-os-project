# 추적성

| REQ | AC | TC | 근거 문서 |
|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | requirements.md |
| REQ-01 | AC-02 | TC-02 | requirements.md |
| REQ-02 | AC-03 | TC-03 | requirements.md |
| REQ-02 | AC-03 | TC-04 | requirements.md |
| REQ-02 | AC-01 | TC-08 | requirements.md |
| REQ-03 | AC-04 | TC-05 | api-spec.md |
| REQ-03 | AC-05 | TC-06 | api-spec.md |
| REQ-04 | AC-06 | TC-07 | test-scenarios.md |
| REQ-04 | AC-07 | TC-09 | test-scenarios.md |

## T1 검증 결과

| 시나리오 | 자동 테스트 (`JdFetchImageOcrTest`) | 결과 |
|---|---|---|
| TC-01 | `jobKoreaReadsRscDetailAndKeepsPostingTitleAndRequestedUrl` | 통과 |
| TC-02 | `jobKoreaDecodesSplitPayloadAndUsesFirstValidDetailUrl` | 통과 |
| TC-03·04 | `jobKoreaIgnoresInvalidRscDetailUrls`, `jobKoreaRscDetailRejectsRedirectOffTheAllowlist` | 통과 |
| TC-05 | `jobKoreaRscImageDetailUsesOcr` | 통과 |
| TC-06 | `jobKoreaRscDetailFailureDoesNotReturnOtherwiseExtractableOuterText` | 통과 |
| TC-07 | `jobKoreaDeclaredIframeTakesPriorityOverRsc` 및 기존 JD 수집 테스트 | 통과 |
| TC-08 | `jobKoreaRscRequiresNumericPostingIdInRequestedPath` | 통과 |
| TC-09 | 실제 공고 50123075를 로컬 프론트 프록시를 통해 수집하고 분석 API에 전달 | API 통과, 브라우저 및 PR 기록 대기 |

- 백엔드 `gradlew.bat test bootJar` 성공. 256건 중 255건 통과, 1건 건너뜀. JD 테스트 103건 통과.
- 프론트 ESLint·빌드 통과. Vitest는 Windows 환경에서 worker threads와 20초 테스트 제한을 지정해 71건 통과.
- 2026-12-05 서버 User-Agent로 실제 공고가 HTTP 200을 반환했다. 응답 HTML에서 iframe 0개, `job_description` 섹션 0개, RSC payload의 `GI_Read_Comt_Ifrm` 주소 1개를 확인했다.
- 로컬 백엔드와 Vite 프록시를 통해 `POST /api/jd/fetch`가 HTTP 200과 `jobkorea`/`static-html` 본문 3,495자를 반환했다. 동일 본문으로 `POST /api/analysis`가 fixture 모드에서 HTTP 200과 JD 매칭·ATS 결과를 반환했다.
- Docker 데몬 접근과 Git Bash 실행에 권한 제한이 있어 Compose와 `scripts/smoke-test.sh` 검증은 미완료다. 로컬 백엔드와 프론트 프록시의 `/api/health`는 모두 `UP`이다. Playwright 프로세스 시작과 Chrome 연결이 권한 제한에 걸려 브라우저 화면 검증은 미완료다.
