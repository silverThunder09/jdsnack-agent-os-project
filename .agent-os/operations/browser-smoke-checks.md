# 브라우저 스모크 체크

## 목적

브라우저 스모크 체크는 사용자가 가장 먼저 밟는 핵심 흐름이 깨지지 않았는지 빠르게 확인하는 얇은 검증입니다.

현재 스모크 체크는 1.5차 MVP 기준으로 **프론트 진입 가능 여부, 프론트 프록시, fixture 분석 응답, 업로드 오류 흐름**을 빠르게 확인하는 데 집중합니다.

## 현재 범위

### 현재 스모크 기준

1. 프론트 루트 페이지가 열린다.
2. 프론트 프록시를 통해 `/api/health`가 응답한다.
3. 짧은 이력서를 분석에 제출하면 `TEXT_TOO_SHORT`를 반환한다.
4. 통합 분석은 fixture의 JD 적합도와 문장 첨삭을 반환한다.
5. PDF 파일 확인에 성공하면 `READY`와 추출 글자 수를 반환한다.
6. DOCX 파일 확인에 성공하면 `READY`와 추출 글자 수를 반환한다.
7. TXT 업로드는 `UNSUPPORTED_FILE_TYPE`를 반환한다.
8. 깨진 PDF 업로드는 `FILE_TEXT_EXTRACTION_FAILED`를 반환한다.
9. 진단 fixture에 없는 DOCX도 추출에 성공하면 `READY`를 반환한다.
10. 로그인 세션으로 제거된 개별 진단·매칭·문장 첨삭 경로를 호출하면 HTTP 404 `NOT_FOUND`를 반환한다.

### Playwright 브라우저 smoke 기준

1. PDF 업로드 후 JD 직접 입력으로 매칭 리포트를 확인한다.
2. JD 링크 불러오기 성공 시 JD textarea가 자동 채워진다.
3. 자동 채움된 JD 본문으로 분석을 시작하면 JD 적합도 결과가 표시된다.
4. JD 링크 불러오기 실패 시 `JD 본문을 직접 붙여넣어 주세요.` 안내가 표시된다.
5. JD 링크 실패 후에도 기존 JD textarea 값이 유지되고 직접 입력으로 매칭 리포트를 확인할 수 있다.

## 실행 방식

기본 컨테이너 스모크 체크는 `compose.local.yaml`로 프론트/백엔드를 함께 띄운 뒤 프론트 진입점과 프록시 응답, 텍스트/파일 업로드 API 흐름을 검증하는 경량 스크립트로 운영한다.

Playwright smoke는 실제 외부 사이트와 Gemini를 호출하지 않고 route mock으로 화면 연결 흐름만 검증한다. CI 필수화는 별도 운영 PR에서 결정한다.

`ai-local` 수동 smoke는 사용자가 직접 설정한 로컬 `.env`와 Gemini API Key로 화면에서 실제 AI 결과를 확인하는 절차다. 이 검증은 CI에 포함하지 않고 `.agent-os/operations/gemini-local-test-policy.md`를 기준으로 수행한다.

실행 스크립트:

- [scripts/smoke-test.sh](../../scripts/smoke-test.sh)
- `cd frontend && npm run test:e2e`

## 로컬 실행 순서

```sh
docker compose -f compose.local.yaml up --build -d
./scripts/smoke-test.sh
docker compose -f compose.local.yaml down
```

기본 URL:

- 프론트: `http://localhost:5173`
- 백엔드: `http://localhost:8080`

## CI 적용 기준

- PR과 `main` push에서 컨테이너 기반 스모크 체크를 실행한다.
- 실패 시 PR은 머지하지 않는다.
- 실패 원인이 문서-구현 불일치면 spec 문서를 먼저 갱신한다.
- compose 기반 스모크 환경에서는 백엔드를 `fixture` 모드로 올린다.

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

## 향후 확장

- Playwright smoke를 CI 필수 체크로 승격
- 실제 브라우저 통합 smoke와 route mock smoke 분리
- 운영 배포용 Gemini 연동 검증은 별도 정책으로 분리
