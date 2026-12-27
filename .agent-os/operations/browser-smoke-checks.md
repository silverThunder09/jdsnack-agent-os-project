# 브라우저 스모크 체크

## 목적

브라우저 스모크 체크는 사용자가 가장 먼저 밟는 핵심 흐름이 깨지지 않았는지 빠르게 확인하는 얇은 검증입니다.

Compose 스모크는 **프론트 진입점, 프록시 경유 API, fixture 분석과 파일 검증**을 확인합니다. Playwright는 브라우저에서 핵심 화면 동작을 확인합니다.

## 현재 범위

### Compose 스모크 기준

1. 프론트 루트 페이지가 열린다.
2. 프론트 프록시를 통해 `/api/health`가 응답한다.
3. 짧은 이력서를 분석에 제출하면 `TEXT_TOO_SHORT`를 반환한다.
4. `POST /api/analysis`는 fixture의 JD 적합도를 반환하고, 문장 첨삭은 `POST /api/analysis/sentence`가 별도로 반환한다.
5. PDF 파일 확인에 성공하면 `READY`와 추출 글자 수를 반환한다.
6. DOCX 파일 확인에 성공하면 `READY`와 추출 글자 수를 반환한다.
7. TXT 업로드는 `UNSUPPORTED_FILE_TYPE`를 반환한다.
8. 깨진 PDF 업로드는 `FILE_TEXT_EXTRACTION_FAILED`를 반환한다.
9. 분석 fixture에 없는 DOCX도 추출에 성공하면 `READY`를 반환한다.
10. 로그인 세션으로 제거된 개별 진단·매칭·문장 첨삭 경로를 호출하면 HTTP 404 `NOT_FOUND`를 반환한다.
11. 세션 조회로 로그인 전후 상태를 확인한다. 보호 API는 비로그인 요청에 HTTP 401 `AUTHENTICATION_REQUIRED`, 폐기된 분석 이력 API는 인증 요청에 HTTP 404 `NOT_FOUND`를 반환한다.

### Playwright 브라우저 smoke 기준

1. PDF 업로드 후 JD 직접 입력으로 매칭 리포트를 확인한다.
2. JD 링크 불러오기 성공 시 JD textarea가 자동 채워진다.
3. 자동 채움된 JD 본문으로 분석을 시작하면 JD 적합도 결과가 표시된다.
4. JD 링크 불러오기 실패 시 `JD 본문을 직접 붙여넣어 주세요.` 안내가 표시된다.
5. JD 링크 실패 후에도 기존 JD textarea 값이 유지되고 직접 입력으로 매칭 리포트를 확인할 수 있다.

## 실행 방식

기본 컨테이너 스모크 체크는 `compose.local.yaml`로 프론트/백엔드를 함께 띄운 뒤 프론트 진입점과 프록시 응답, 텍스트/파일 업로드 API 흐름을 검증하는 경량 스크립트로 운영한다.

Playwright 스모크는 route mock으로 화면 흐름을 검증합니다. [Playwright 시나리오](../../frontend/e2e/)

`ai-local` 수동 스모크는 로컬 서버 환경변수 `GEMINI_API_KEY`로 Gemini를 호출해 화면에서 실제 결과를 확인합니다. 실행 조건은 [로컬 Gemini 검증 정책](gemini-local-test-policy.md)을 따릅니다.

실행 스크립트:

- [scripts/smoke-test.sh](../../scripts/smoke-test.sh)
- `cd frontend && npm run test:e2e`

## 로컬 실행 순서

```sh
JDSNACK_DIAGNOSIS_MODE=fixture docker compose -f compose.local.yaml up --build -d
./scripts/smoke-test.sh
docker compose -f compose.local.yaml down
```

기본 URL:

- 프론트: `http://localhost:5173`
- 백엔드: `http://localhost:8080`

## CI 적용 기준

- [PR CI Router](../../.github/workflows/pr-ci-router.yml)는 앱 코드나 Compose 등 컨테이너 대상 경로가 변경된 PR에서 Compose 스모크를 실행합니다. `PR CI Gate`는 선택된 Compose 스모크의 성공을 요구합니다.
- [Container Flow](../../.github/workflows/container.yml)의 수동 실행은 Compose 스모크를 실행합니다. 대상 경로의 `main` push에서는 GHCR 이미지 게시와 게시 이미지 pull 검증을 수행합니다.
- 프론트 변경 PR에서는 `Playwright fixture browser evidence`가 호스팅 러너의 Chromium에서 route mock 시나리오를 실행합니다. `PR CI Gate`는 이 작업의 완료를 기다리며, Playwright 결과는 리뷰 근거로 사용합니다. Playwright 성공은 병합 필수 조건에 포함되지 않습니다.

## 실제 공고 URL e2e

CI smoke와 Playwright smoke는 fixture·route mock만 쓰므로 실제 채용 사이트 구조 변경이나 실제 Gemini OCR 실패를 잡지 못합니다. 이를 막기 위해 리뷰 PASS 뒤, 자동 머지 전에 실제 공고 URL e2e를 실행합니다.

- 실행 위치: `codex-branch-review.yml`의 `real_url_e2e` job. `[self-hosted, jdsnack]` 로컬 runner에서 리뷰한 PR head를 별도 worktree로 checkout합니다. 스크립트와 케이스 목록은 trusted base의 것을 사용합니다.
- 실행 조건: 리뷰 PASS 4점 이상이고 review check 게시가 성공한 경우. PR에 JD 추출 패키지(`backend/src/main/java/com/jdsnack/jd/`) 변경이 없으면 건너뛰고 통과합니다.
- 내용: [scripts/real-url-e2e.sh](../../scripts/real-url-e2e.sh)가 PR head 백엔드 jar를 빌드해 임시 포트(기본 18080)로 띄우고, [scripts/real-url-e2e-cases.json](../../scripts/real-url-e2e-cases.json)의 원티드·사람인·잡코리아 실제 공고로 `/api/jd/fetch`를 호출합니다. 성공 여부, `sourceSite`, 본문 최소 길이, 필수 문구, 허용 `fetchMode`를 확인합니다.
- Gemini 호출: 백엔드는 분석 `stub` 모드로 띄우므로 매칭 분석 호출은 없습니다. Gemini는 공고 본문이 이미지라 OCR 폴백이 일어날 때만, 공고 1건당 이미지 수(최대 10장)만큼 호출됩니다. 텍스트 공고만 있는 케이스 목록은 정상 추출 시 호출이 없습니다.
- 비밀값: runner의 로컬 env 파일 경로를 저장소 변수 `JDSNACK_REAL_E2E_ENV_FILE`로 지정합니다. `GEMINI_API_KEY`는 백엔드 프로세스에만 전달하고 로그에 출력하지 않습니다. 키가 없으면 건너뛰지 않고 실패합니다.
- Java: 백엔드 jar는 Java 17 이상으로 실행합니다. `JDSNACK_JAVA_BIN`, `JAVA_HOME`, PATH의 `java`, 흔한 JDK 설치 폴더 순으로 17 이상인 것을 찾습니다(Windows runner는 PATH 첫 `java`가 11이라 #442에서 실패).
- runner 전제: Git Bash, `jq`, `curl`, JDK 17.
- 결과: step summary에 케이스별 결과표(본문 원문 제외)를 남깁니다. 하나라도 실패하면 `queue_squash`가 실행되지 않습니다.
- 케이스 관리: 공고가 마감·삭제되면 실패하므로 `real-url-e2e-cases.json`의 URL을 살아 있는 공고로 교체합니다. 이미지형 공고 OCR을 고정하려면 해당 케이스에 `"fetchModes": ["image-ocr"]`를 둡니다.
- 로컬 수동 실행: 실행 중인 백엔드에는 `bash scripts/real-url-e2e.sh --base-url http://localhost:8080`, PR checkout에는 `bash scripts/real-url-e2e.sh --worktree . --env-file .env`를 사용합니다. Claude 폴백 등 자동 리뷰를 거치지 않는 PR도 PR 생성 전에 이 명령을 실행하고 결과표를 PR 본문에 남깁니다.
