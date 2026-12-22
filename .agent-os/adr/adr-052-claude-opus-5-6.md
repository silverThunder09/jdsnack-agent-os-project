# ADR-052 Claude 리뷰·구현 폴백 모델을 Opus 5.6으로 올림

- 상태: `accepted`
- 결정일: 2026-12-22
- 근거: [ADR-040](adr-040-claude-primary-review.md), [Worker 모델 배정](../operations/worker-backends.md), 개발자 결정(2026-12-22)

## 맥락

루프의 Claude 역할은 두 가지입니다. PR 기본 리뷰(`workers.claude.review`)와 Codex 한도·로그인 장애 때의 구현 폴백(`workers.claude.implementation-fallback`)입니다. 둘 다 `claude-opus-5-5`였습니다. 더 새 모델인 Claude Opus 5.6(`claude-opus-5-6`)을 쓸 수 있게 되었습니다.

## 결정

- `backends.json`의 `workers.claude.review.model`과 `workers.claude.implementation-fallback.model`을 `claude-opus-5-6`으로 바꿉니다. 추론 강도(high)는 그대로 둡니다.
- 구현·수리·문서 계획·테스트의 주 모델(Codex `gpt-6.2-sol`)과 리뷰 폴백(Codex `gpt-6.2-sol`)은 바꾸지 않습니다.
- 스크립트는 이미 `backends.json`에서 모델을 읽으므로(`loop-review.ps1`, `loop-execute.mjs`) 코드 변경은 없습니다.

## 결과

- 머지 뒤 다음 PR 리뷰와 다음 Claude 폴백 실행부터 Opus 5.6을 씁니다. PC 워커는 main 변경 시 자동으로 새 설정을 읽습니다.
- 개발자 PC의 `claude` CLI 2.1.353에서 `--model claude-opus-5-6`으로 실제 응답을 확인했습니다(`modelUsage`에 `claude-opus-5-6`). CLI 내장 목록이 아직 이 ID를 몰라 `unrecognized_model` 경고를 stderr에 한 줄 남기지만 실행 결과에는 영향이 없습니다.
- PC의 `claude` CLI가 이 모델 ID를 받지 못하면 리뷰는 기존 규칙대로 Codex 리뷰 폴백으로 넘어갑니다.
