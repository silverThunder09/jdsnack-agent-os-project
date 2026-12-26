# 자동화 스크립트

## Purpose

로컬 smoke test, PR 피드백, AI 준비도 문서 검증을 한곳에서 실행합니다.

## Key files

- `check-ai-readiness.py`: 모듈 안내 문서, Markdown 링크, 정적 eval 케이스를 검사합니다. trusted hook bundle에서 실행할 때 전달된 checkout 경로가 현재 Git root와 같은지 확인하고, 일치하는 checkout의 정책만 읽습니다.
- `run-ai-readiness-evals.py`: Codex CLI를 읽기 전용으로 실행해 context-on/off 계획 결과와 지표를 기록합니다.
- `install-git-hooks.sh`: 기본적으로 `refs/remotes/origin/main`에서 외부 hook bundle을 만들고, source SHA·blob ID·ACL을 확인한 뒤 pre-commit/pre-push를 연결합니다. 최초 bootstrap은 명시 승인된 정확한 staged-tree SHA만 받습니다.
- `approve-trusted-hook-bootstrap.sh`: staged tree SHA를 검토자가 명시해 로컬 승인 ref/config에 고정하거나 승인을 철회합니다. unstaged·untracked 변경과 최신 `origin/main`을 포함하지 않는 checkout은 거부합니다.
- `trusted-hooks/`: trusted pre-commit/pre-push wrapper, bundle 검증기, main reviewer 렌더러, ACL 검증기입니다. reviewer 원본과 렌더러를 승인된 Git source에 고정하고, bundle 검증 때 생성 reviewer를 다시 렌더링해 비교합니다.
- `install-git-hooks-test.sh`: working tree 변조가 기본 bundle에 반영되지 않는지, 정확한 staged-tree를 승인하기 전에는 bootstrap 설치가 거부되고 승인 후에는 pin과 manifest가 검증되는지 fixture로 확인합니다.
- `pre-push-ai-review-test.sh`: trusted bundle의 read-only 격리 옵션, 위험도·라벨 대조, 구조화 결과 차단을 fixture로 검증합니다.
- `verify-trusted-hook-bundle-acl-test.ps1`: Windows ACL 및 POSIX 권한 검증기의 허용·거부 계약을 확인합니다.
- `pre-push-git-invocation-test.sh`: 로컬 bare remote에 대한 실제 `git push --dry-run`으로 hook 인자와 ref stdin 전달을 검증합니다.
- `review-risk.ps1`: PR 위험도 점수, 보호 정책, Security/Performance/Test Coverage/Architecture 라우팅을 결정론적으로 계산합니다.
- `smoke-test.sh`: 실행 중인 서비스의 기본 API smoke test를 수행합니다.
- `real-url-e2e.sh`: 리뷰 PASS 뒤 자동 머지 전에 PR head 백엔드를 띄우고 `real-url-e2e-cases.json`의 실제 공고 URL로 `/api/jd/fetch`를 검증합니다. TC-12 로컬 실호출은 `--analysis --worktree . --env-file .env --report <경로>`를 사용합니다. `--analysis`는 smoke 인증 응답의 `X-JDSnack-Diagnosis-Mode` 헤더가 `AI_LOCAL`일 때 실행합니다. 실행 중인 백엔드에 `--analysis --base-url`을 쓰려면 해당 헤더를 지원하는 버전에서 `ai-local` 모드와 smoke 인증을 켜야 합니다. `real-url-e2e-test.sh`는 mock 서버로 두 모드의 판정 계약을 확인합니다.
- `pr-review-gate.sh`: PR 리뷰 게이트 결과를 확인합니다.
- `loop-review.ps1`: 루프 PR 리뷰 연결부입니다. `-Step Reuse`(main만 바뀐 PR의 이전 리뷰 재사용), `-Step Review`(Claude 리뷰, 안 되면 Codex 대행), `-Step Approve`(게이트 재확인 후 리뷰한 커밋만 Squash 머지)를 한 파일에서 처리합니다.
- `../.github/workflows/pr-ci-router.yml`: PR 변경 경로에 맞는 CI만 선택적으로 실행합니다.
- `pr-ci-router-test.sh`: 백엔드 저장소 변경 시 실제 PostgreSQL 프로파일의 Flyway migration 검증이 PR CI Gate에 연결됐는지 확인합니다.
- `docs-harness.sh`: 문서 계약과 자동화 회귀 검사를 실행합니다.
- `workflow-ci-test.sh`: GitHub Actions YAML과 PR Router·Feedback Detector 계약을 검사합니다. CI는 `--contracts-only`로 정적 검사를 실행하고 하위 스위트는 각각 격리된 matrix job에서 실행합니다. 로컬 기본 실행은 전체 하위 스위트를 포함합니다.
- `ci-test-evidence.py`: PR Router의 경로 선택 요약을 게시하고 trusted 리뷰 경로에서 GitHub API로 현재 PR·run attempt·job·check·merge checkout과 trusted Router blob을 대조해 독립 스위트 실행 결과만 수집합니다. `python3 scripts/ci-test-evidence-test.py`로 출처·실패·크기 제한 fixture를 검증합니다.
- `loop-feedback.sh`: 리뷰 반려·필수 CI 실패를 같은 브랜치 수리 이슈로 되돌리는 연결부(`file`·`detect`·`scan`). 테스트는 `loop-feedback-{file,detect,scan}-test.sh`.
- `autonomous_spec_loop.py`: Spec 완료·승격·티켓 디스패치 결정을 결정론적으로 계산합니다.
- `loop-queue.sh`: 작업 고르기 연결부(ADR-050). 개발자 PC의 `loop-run.mjs`가 주기마다·항목이 끝난 직후 불러 현재 상태로 다음 작업을 정해 `loop:queued` 이슈로 표시하고 끝납니다. Codex를 호출하지 않습니다. [루프 워커](../.agent-os/operations/loop-worker.md) 참고. 테스트는 `loop-queue-test.sh`(`test-fixtures/fake-gh/gh`로 GitHub 상태를 흉내 냄).
- `loop-run.mjs`: 개발자 PC WSL의 Linux Node.js로 도는 루프 실행기(ADR-048). loop-queue로 작업을 고르고, 슬롯마다 따로 `loop:queued` 항목을 가져가 시간 제한 없이 실행하고 진행 상황을 이슈 댓글 하나에 남깁니다. `install-loop-worker.ps1`이 `install-loop-node.sh`로 Node.js를 받은 뒤 작업 스케줄러에 등록합니다. 테스트는 `loop-run-test.sh`.
- `loop-common.sh`: `loop-queue.sh`와 `loop-feedback.sh`가 공유하는 라벨·표식 함수입니다.
- `loop-execute.mjs`: Node 워커가 `--decision-file` 또는 `--resume-worktree`로 호출하는 실행기입니다. Codex의 Spec 계획과 구현, 수리, 커밋, 로컬 PR 검사, 최신 main 반영, 게시와 원격 SHA 확인을 한 프로세스에서 처리합니다. 모델 폴백과 작업 사본 복구 계약은 기존과 같습니다. 검사 실패는 21, 차단은 20으로 전달합니다. `--publish`는 같은 게시 검증만 따로 실행합니다. 테스트는 `loop-execute-test.sh`·`loop-execute-publish-test.sh`(둘 다 `loop-run-test.sh`와 문서 하네스가 실행).
- `codex-app-server-run.mjs`: 실행기가 Codex 턴 하나를 app-server로 돌리는 클라이언트입니다. 앱과 같이 쓰는 서버에 붙고, 안 되면 자기 서버를 띄웁니다(ADR-042, ADR-058). 테스트는 `codex-app-server-run-test.mjs`.
- `codex-shared-server.ps1`: 앱과 루프가 같이 쓰는 Codex 서버를 띄웁니다. `-OpenApp`은 앱을 그 서버에 붙여 열고, `-InstallShortcut`은 바탕 화면 바로가기를 만듭니다.
- `create-codex-worktree.sh`: 최신 `origin/main`에서 Codex worktree를 생성합니다. Windows `codex.exe` 실행 경로에서는 WSL Git worktree 메타데이터 대신 `.git` 디렉터리를 가진 standalone clone을 사용합니다.
- `sync-main-checkout.sh`: 머지 후 변경 없는 primary `main` checkout만 `origin/main`으로 fast-forward합니다.
- `sync-main-checkout-test.sh`: primary `main` 동기화의 clean/dirty/ahead/feature branch 계약을 검증합니다.

## Patterns

- 새 문서 검사는 표준 라이브러리만 사용하고 CI에서 재현 가능해야 합니다.
- 스크립트 추가·변경 시 [AI 준비도 정책](../.agent-os/ai-readiness.yml)과 [문서 인덱스](../.agent-os/standards/index.yml)를 함께 갱신합니다.

## Cross-module dependencies

```mermaid
flowchart LR
  Docs["AGENTS.md and module READMEs"] --> Gate["check-ai-readiness.py"]
  Gate --> CI["Docs Harness CI"]
  Eval["run-ai-readiness-evals.py"] --> Results["evals/results/"]
  Frontend["frontend"] --> Backend["backend API"]
  Backend --> Scripts["scripts and CI gates"]
```

## Gotchas

- `check-ai-readiness.py`의 제외 경로는 의존성·빌드 산출물·archive이며, 실제 문서 링크는 모두 검사합니다.
- [대표 eval](../evals/context-tasks.json)은 읽기 전용 계획 평가입니다. 구현 정확도·재작업률은 별도 PR/이슈 telemetry 없이는 측정하지 않습니다.
- 성공한 eval 전체 실행은 `evals/results/latest.json`으로 게시되며, 정책의 `eval_pass_rate_threshold` 미달 시 readiness gate가 실패합니다.
- API key는 사용하지 않습니다. 개발자 로컬 Codex 로그인 세션에서 실행하며, 결과 JSON은 `evals/results/`에만 저장됩니다.

## Dependencies

- CI는 [Docs Harness workflow](../.github/workflows/docs-harness.yml)에서 readiness gate를 실행합니다.
- 모델 eval은 의도적으로 CI에서 실행하지 않습니다. API 비용 대신 필요할 때만 로컬 Codex 사용 한도를 소모합니다.
- 서비스 변경은 [아키텍처 지도](../docs/ARCHITECTURE.md)와 활성 spec의 수용 기준을 함께 확인합니다.
- 작업 고르기와 Codex 실행은 개발자 PC의 루프 실행기(`loop-run.mjs`)가 맡습니다. Actions 디스패처 워크플로는 7단계에서 지웠습니다(ADR-050).

## Commands

```bash
python3 scripts/check-ai-readiness.py
git fetch origin main
git show refs/remotes/origin/main:scripts/install-git-hooks.sh | sh
python3 scripts/run-ai-readiness-evals.py --dry-run
bash scripts/smoke-test.sh
bash scripts/sync-main-checkout.sh
```
