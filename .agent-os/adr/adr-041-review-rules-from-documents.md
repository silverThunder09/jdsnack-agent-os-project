# ADR-041 PR 리뷰 기준을 스크립트가 아니라 문서에서 읽기

- 상태: `accepted`
- 결정일: 2026-12-21
- 근거: [Issue #610](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/610)

## 맥락

`scripts/review-backend-fallback.ps1`은 루브릭(correctness·contract·tests·security·maintainability), 결정 규칙, 출력 계약을 스크립트 문자열로 고정하고 있었습니다. `.claude/agents/code-reviewer.md`의 루브릭(계약·테스트·에러·범위·보안)은 리뷰에 들어가지 않았고, `pr-review-gate.md`는 COMMENT를 "머지 가능"으로 설명했지만 실제로는 반려했습니다. 활성 Spec이 여러 개면 첫 번째만 넘겨 다른 Spec의 PR을 엉뚱한 기준으로 리뷰했습니다. Claude는 저장소 폴더에서 실행돼 CLAUDE.md를 자동으로 읽을 수 있었고, 프롬프트를 명령행 인자로 넘겨 큰 diff에서 Windows 명령행 길이 한도를 넘을 수 있었습니다.

## 결정

- 무엇을 볼지(루브릭·심각도)는 `code-reviewer.md`의 `## 루브릭`·`## 심각도` 절, 머지할지(결정 의미)는 `pr-review-gate.md`의 `## 리뷰 결정` 절이 정본입니다. 스크립트는 세 절 본문을 읽어 Claude·Codex 프롬프트 맨 앞에 넣고, 결정 규칙을 따로 적지 않습니다.
- 출력 계약은 루브릭 토큰 `contract`, `tests`, `error_handling`, `scope`, `security`와 `PASS|FAIL` 판정을 씁니다. 점수는 PASS 개수와 같아야 하고, FAIL 항목에는 finding이 있어야 합니다. 문서의 토큰이 계약과 다르거나 절이 없으면 `needs-human`으로 멈춥니다.
- 심각도는 blocker(`P0`·`P1`)·major(`P2`)·minor(`P3`)로 문서에 정의하고 출력은 기존 P 토큰을 유지합니다.
- PR이 바꾸는 Spec 폴더나 커밋 제목의 Spec 폴더 이름(`issue-N`)으로 대상 Spec을 고르고, 못 찾으면 활성 Spec 전부를 넘깁니다.
- Claude도 저장소 밖 빈 작업공간에서 실행하고 프롬프트는 stdin으로 넘기며, 제한 시간은 Codex와 같은 600초입니다.
- PR에 `needs-human` 라벨이 있으면 approval job이 Squash auto-merge를 켜지 않고 이미 켜진 요청은 끕니다.
- 로컬 pre-push 리뷰 훅의 루브릭은 이번 결정에 포함하지 않습니다.

## 결과

- 리뷰 기준을 바꾸려면 문서를 고치면 됩니다. 루브릭 토큰을 바꿀 때만 스크립트와 `codex-review-output.schema.json`을 같은 PR에서 바꿉니다.
- 머지 동작(COMMENT를 반려로 처리)은 바꾸지 않았고 문서를 실제 동작에 맞췄습니다. COMMENT 머지 허용은 Issue #588에서 다룹니다.
