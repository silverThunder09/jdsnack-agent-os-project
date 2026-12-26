# ADR-057 pre-push AI 리뷰 훅 묶음과 수동 리뷰 게이트 스크립트를 지우기

- 상태: `accepted`
- 결정일: 2026-12-26
- 근거: 개발자 요청("scripts 폴더가 난잡하니 중복을 없애 달라"), [ADR-040](adr-040-claude-primary-review.md), [ADR-041](adr-041-review-rules-from-documents.md)

## 맥락

`scripts/`에 PR 자동 리뷰와 겹치는 두 갈래가 남아 있었습니다.

- pre-push AI 리뷰 훅 묶음: `pre-push-ai-review.sh`, `install-git-hooks.sh`, `approve-trusted-hook-bootstrap.sh`, `trusted-hooks/`, Codex 로그인 캐시·임시 폴더 ACL 검사 스크립트와 각 테스트, `.githooks/pre-push`. push 전에 Codex로 diff를 리뷰했지만 루프 워커와 Claude 경로에는 설치되지 않았고, 같은 리뷰를 PR 자동 리뷰(`loop-review.ps1`)가 다시 합니다. 리뷰 기준도 ADR-041 이전의 내장 루브릭이었습니다.
- 수동 게이트 `pr-review-gate.sh`: 문서에는 High-risk PR마다 실행한다고 적혀 있었지만 워크플로와 루프 어디에서도 부르지 않았습니다. 하는 일은 `pr-contract-test.sh`와 PR CI가 이미 합니다.

## 결정

- 위 파일과 테스트를 지우고, Workflow CI suite·경로 필터·`ci-test-evidence.py` 목록·계약 테스트·문서 색인에서 뺍니다.
- `.githooks/pre-commit`(main 커밋 차단과 AI 준비도 검사)은 남기고, 설치는 `git config core.hooksPath .githooks` 한 줄로 합니다.
- CI에서 돌지 않던 `autonomous_spec_loop_test.py`를 Workflow CI suite에 넣습니다.
- 남기는 것: `review-risk.ps1`(PR 자동 리뷰가 씀), `google-test.sh`(백엔드 `googleTest`의 키 로딩 경로), `run-ai-readiness-evals.py`(`check-ai-readiness.py`가 검사하는 `evals/results`를 만듦), `stop-worktree-processes.ps1`과 테스트.

## 결과

- push 전 로컬 AI 리뷰는 없어집니다. 리뷰는 PR 자동 리뷰 한 곳에서만 합니다.
- 이미 훅 bundle을 설치한 PC는 `core.hooksPath`가 지워진 bundle 경로를 가리키므로 `git config core.hooksPath .githooks`를 한 번 실행해야 합니다.
- `stop-worktree-processes-test.ps1`은 Windows 경로 규칙을 시험하므로 Linux CI에서는 실패합니다. Windows 러너가 생기기 전까지 CI에 넣지 않습니다.

## 검증 범위

- `workflow-ci-test.sh --contracts-only`, `pr-ci-router-test.sh`, `codex-branch-review-workflow-test.sh`, `ci-test-evidence-test.py`, `autonomous_spec_loop_test.py`, `docs-harness.sh`.
