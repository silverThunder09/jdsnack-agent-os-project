# ADR-040 PR 리뷰를 Claude 우선으로, Codex 대행 리뷰는 gpt-6.2-sol high로

- 상태: `accepted`
- 결정일: 2026-12-21
- 근거: [Issue #608](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/608)

## 맥락

`scripts/review-policy.json`의 `primaryReviewer`가 `codex`여서 `scripts/review-backend-fallback.ps1`이 Claude 호출을 건너뛰고 모든 PR을 Codex `gpt-6-luna`(max)로 리뷰했습니다. 개발자가 의도한 순서는 Claude 리뷰가 먼저이고 Codex는 Claude가 쓸 수 없을 때만 대신하는 것입니다.

## 결정

- `primaryReviewer`를 `claude`로 바꿉니다. Claude가 실행 불가·인증/쿼터 오류·timeout·구조화 결과 누락/형식 오류일 때만 Codex 읽기 전용 리뷰로 넘어갑니다. Claude의 유효한 `COMMENT`·`REQUEST_CHANGES`·`NEEDS_HUMAN`·점수 미달은 기존처럼 Codex로 덮어쓰지 않습니다.
- `backends.json`의 `workers.codex.review-fallback`을 `gpt-6-luna`/`max`에서 `gpt-6.2-sol`/`high`로 바꿉니다. pre-push와 PR 대행 리뷰가 같은 값을 씁니다.
- 리뷰 프롬프트·루브릭 통일과 scripts 정리는 이 결정에 포함하지 않고 별도 단계로 다룹니다.

## 결과

- Windows 러너 서비스 계정(`.\JEG`)에서 `claude` CLI 2.1.348이 스크립트와 같은 옵션(`--restricted --tools "" --permission-mode plan --permission-prompts none`)으로 응답하는 것을 확인했습니다(2026-12-21 KST).
- 머지 후 첫 PR 리뷰의 실행 요약에서 Claude 결과 사용 여부를 확인합니다. Claude가 구조화 계약을 못 맞춰 Codex로 넘어가면 실행 요약에 fallback 사유가 남습니다.
