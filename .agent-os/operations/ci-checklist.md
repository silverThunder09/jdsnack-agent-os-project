# CI 체크리스트

## 목적

아직 백엔드와 프론트엔드 코드가 완성되지 않았더라도, CI가 무엇을 검증해야 하는지 먼저 문서 계약으로 고정합니다.

현재 CI 목표는 **문서 계약, 1.5차 MVP fixture 흐름, 빌드 가능성**을 자동으로 확인하는 것입니다.

## 현재 단계

- 상태: 문서 하네스 CI v1
- PR CI Router에서 문서 계약, 백엔드 테스트와 `bootJar` 빌드, 프론트엔드 린트·테스트·빌드, 컨테이너 health 및 Compose smoke를 검증합니다.
- `docs-harness.yml`, `backend-ci.yml`, `frontend-ci.yml`은 각각 `workflow_dispatch`로 동일 검사를 수동 실행할 수 있습니다. `container.yml`도 수동 실행으로 컨테이너 health와 Compose smoke를 검증할 수 있습니다.
- compose 기반 통합 검증은 `fixture` 모드 기준으로 텍스트/PDF/DOCX 흐름을 확인합니다.
- PR은 `.github/workflows/pr-ci-router.yml`이 변경 경로를 분류하고 필요한 Backend/Frontend/Container/Docs/Workflow job만 조건부 실행합니다. `backend/` 또는 `frontend/` 코드 변경은 테스트·빌드와 함께 Container/Compose smoke도 선택해야 합니다. 기존 main 검사 경로 전체를 Router가 포함하며, main push에서는 기존 게시 대상 경로에 한해 GHCR 게시와 게시 이미지 pull 검증을 실행합니다.
- main의 strict 보호 및 기존 네 required check(`Validate Agent OS docs`, `Test and build backend`, `Build backend container`, `Test and build frontend`)와 `PR CI Gate`를 유지합니다. [보호 설정 확인](branch-protection-provisioning.md) 및 [컨테이너 흐름](container-workflow.md)을 따릅니다.
- 모든 PR은 단일 `detect` job(`Validate PR contract`)에서 경로 감지와 Conventional Commits 제목·커밋 summary, PR 본문 필수 섹션, 기능/CI·운영 범위를 검증합니다. Router는 유효한 경로 출력과 계약 검사 성공 후 선택 CI를 병렬 실행합니다. `PR CI Gate`는 통합 job 및 선택 CI 성공과 미선택 CI의 `skipped` 결과를 요구하고 누락·실패·취소를 차단합니다.

PR Router는 통합 job에서 경로 선택(`ci-evidence-detect-{attempt}`) JSON artifact를 게시합니다. Workflow CI 하위 스위트는 별도 GitHub-hosted matrix job에서 직접 실행하며, aggregate `Workflow CI`는 정적 계약 검사와 모든 선택 스위트 성공을 요구합니다. 리뷰 수집기는 trusted Router의 blob SHA와 base/head/merge를 대조하고 동일 run의 최신 시도와 GitHub check/job/실행 step이 모두 일치한 스위트 결과만 채택합니다. PR이 작성한 스위트 artifact는 실행 근거로 허용하지 않습니다. 경로 선택은 기록기 blob과 통합 job의 경로 감지·출력 검증·PR 계약·기록·게시 step을 확인하며 사유 미확인 skip을 구별합니다. 이전 분리 job은 고정된 기존 trusted blob 쌍이 모든 ref에서 일치할 때 기존 계약으로 해석합니다. 누락 스위트 수는 검증된 `workflow=true`인 run에서만 집계하며 Checkout·실행 step 검증을 통해 실행 근거가 확인되지 않은 스위트를 포함합니다.

선택된 backend·PostgreSQL·frontend·container·Compose smoke·docs job은 GitHub 실행 step별 명령과 결과를 리뷰에 전달합니다. Gradle/Vitest/Playwright의 정규화 집계 artifact는 원본 로그 없이 게시하며 검증된 명령의 도구 보고값으로 연결합니다. `Playwright fixture browser evidence`는 frontend 변경에서 GitHub-hosted Chromium route mock 검증을 실행합니다. Gate가 완료를 기다리지만 기존 필수 실패 조건에는 추가하지 않습니다. fixture 결과와 `real_url_e2e`는 구별합니다. Playwright 시나리오를 추가하거나 제목을 바꾼 경우 trusted 수집기 카탈로그 갱신 전까지 새 보고 이름은 확인 불가로 표시됩니다.

## 권장 트리거

- PR 생성 또는 갱신
- `main` 브랜치 push는 기존 이미지 게시 대상 경로에서 GHCR 게시 및 pull 검증
- 수동 실행은 독립 CI 및 컨테이너 검증

## 필수 Job 설계

### 1. 문서 하네스 검증

검증 대상:

- `requirements.md`에 `REQ` 존재
- `acceptance-criteria.md`에 `AC` 존재
- `test-scenarios.md`에 `TC` 존재
- `traceability.md`에 `REQ -> AC -> TC` 매핑 존재
- 모든 `REQ`, `AC`, `TC`가 `traceability.md`에 빠짐없이 연결
- 각 traceability 행에 계약/설계 문서 경로 포함
- `standards/index.yml`의 경로가 실제 파일과 일치
- 1차 MVP 문서에 구버전 인증 키 입력 흐름이 남아 있지 않음

현재 워크플로우:

- `.github/workflows/docs-harness.yml`
- PR 메타데이터 계약은 `.github/workflows/pr-ci-router.yml`의 `Validate PR contract`와 `scripts/pr-contract-test.sh`가 검증합니다.
- `.github/workflows/backend-ci.yml`
- PR 운영 스크립트 변경 시 `scripts/pr-feedback-detector-test.sh`로 반려·CI 오류·환경 실패 경계를 검증하고 Docs Harness에서 실행합니다.
- Workflow 변경 시 `scripts/workflow-ci-test.sh`가 YAML 구조, PR CI Router, 반려 감지기, Codex 리뷰 workflow의 trigger·신뢰 경계를 함께 검증합니다.
- Windows self-hosted runner의 PR feedback detector와 autonomous loop 디스패처는 공백이 없는 8.3 절대 경로 `C:\PROGRA~1\Git\bin\bash.exe`로 Git Bash를 명시적으로 사용합니다. `.gitattributes`의 `*.sh text eol=lf`로 checkout된 스크립트 줄바꿈을 고정합니다.
- 디스패처는 `[self-hosted, jdsnack]`에서 trusted main을 checkout하고 PowerShell에서 `PYTHON_BIN`·`GH_BIN`·`JQ_BIN`의 Windows 실행 파일을 확인한 뒤 Git Bash에서 실제 의존성·큐 문서를 검사합니다. Actions `GH_TOKEN`으로 기존 큐 계약만 실행하며 PC 워커가 Codex 구현과 Spec 승격을 맡습니다. 누락·실행 실패는 `needs_human` 요약과 실패로 드러납니다. [운영 검증 절차](loop-worker.md#windows-디스패처-운영-검증)를 따릅니다.
- 자율 큐의 `no_candidate_start_condition_satisfied`는 제품 신호 대기로 분류합니다. `needs_human`과 작업 중단을 유지하되 종료 코드 0, GitHub notice·step summary로 보고합니다. `autonomous-spec-loop-test.sh`는 이 대기의 무디스패치·무완료 기록과 잘못된 상태/준비 티켓 누락의 종료 코드 20을 함께 검증합니다.
- publish 검증은 실제 Git pre-push 입력에 브랜치 ref가 전달되는지, 작업 브랜치와 publish 대상이 일치하는지, 원격 SHA가 로컬 HEAD와 같은지 확인합니다. SHA 자체를 push 원본 ref로 전달하지 않습니다.

### 2. 백엔드 CI

도입 시점:

- `backend/`에 Spring Boot 프로젝트가 생성된 뒤

검증 대상:

- 컴파일
- 단위 테스트
- `GET /api/health`
- `POST /api/analysis` 입력 검증
- `fixture` 모드 정상 입력 시 JD 적합도·문장 첨삭 결과
- 정확히 50자와 정확히 10,000자 경계값 검증
- `resumeText` 누락, `null`, 공백 문자만 있는 입력 검증
- `POST /api/analysis/resume-file-check` 업로드 상태와 파일 검증 오류
- 로그인 세션에서 제거된 개별 진단·매칭·문장 첨삭 POST 경로의 404 응답
- 저장소 변경 시 PR CI Router의 `Verify Flyway migrations on PostgreSQL` 잡에서 실제 PostgreSQL 프로파일의 최초 migration·재적용·fixture 중복 여부를 함께 검증합니다.

대표 명령 후보:

```sh
cd backend
gradle test
gradle bootJar
```

### 3. 프론트엔드 CI

검증 대상:

- 타입 체크
- 린트
- 테스트
- 프로덕션 빌드
- API 호출이 `services` 계층을 통하는지 리뷰

대표 명령 후보:

```sh
cd frontend
npm ci
npm run lint
npm run test
npm run build
```

### 4. 통합 스모크 테스트

도입 시점:

- 백엔드와 프론트엔드가 연결된 뒤
- 현재는 1.5차 MVP fixture 기준 시나리오를 적용한다.

검증 대상:

- 프론트 루트 페이지 응답
- 프론트 프록시 경유 `/api/health` 응답에 `status=UP`, `service=JDSnack`, `version=1.0.0` 포함
- 비로그인 세션 조회, 보호 API의 401 `AUTHENTICATION_REQUIRED`, 테스트 로그인 후 인증 세션 조회
- 로그인 세션에서 제거된 개별 진단·매칭·문장 첨삭 POST 경로의 404 `NOT_FOUND`
- `POST /api/analysis`에서 50자 미만 이력서 입력 시 `TEXT_TOO_SHORT`, 정상 입력 시 JD 적합도·문장 첨삭 결과 반환과 `atsScore` 미포함 확인
- 기존 분석 이력 쓰기 요청의 410 `ANALYSIS_HISTORY_WRITE_DISABLED`
- `POST /api/analysis/resume-file-check`에서 PDF·DOCX 파일 확인 성공 시 `READY`와 추출 글자 수 반환. 진단 fixture에 없는 DOCX도 추출에 성공하면 같은 상태를 반환합니다.
- 파일 확인에서 TXT는 `UNSUPPORTED_FILE_TYPE`, 깨진 PDF는 `FILE_TEXT_EXTRACTION_FAILED` 반환

현재 실행 기준:

- [browser-smoke-checks.md](browser-smoke-checks.md)
- [scripts/smoke-test.sh](../../scripts/smoke-test.sh)

## PR 필수 기준

- 문서만 변경한 PR은 문서 하네스 검증을 통과해야 합니다.
- 백엔드 변경 PR은 백엔드 CI 기준을 통과해야 합니다.
- 프론트엔드 변경 PR은 프론트엔드 CI 기준을 통과해야 합니다.
- 백엔드 또는 프론트엔드 코드 변경 PR은 컨테이너 빌드, health endpoint, Compose smoke까지 통과해야 합니다.
- API/UI 계약 변경 PR은 `Validate PR contract`에서 `api-spec.md`, `ui-spec.md` 또는 `test-scenarios.md` 동반 여부를 먼저 통과해야 하며, 관련 spec 문서와 테스트 시나리오를 함께 갱신해야 합니다.

## 실패 처리

- CI 실패는 코드 버그와 같은 급으로 봅니다.
- 실패를 우회해야 하면 PR 본문에 이유와 후속 조치를 남깁니다.
- 같은 실패가 2회 이상 반복되면 `standards/` 또는 Git 훅 규칙으로 승격합니다.
