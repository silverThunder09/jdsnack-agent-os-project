# ADR-046 리뷰 지적은 한 번에 내고, 4점 이상 P2 이하 COMMENT는 머지하기

- 상태: `accepted`
- 결정일: 2026-12-21
- 근거: [Issue #589](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/589), [Issue #588](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/588), [Issue #621](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/621), [ADR-045](adr-045-loop-review-connector.md)

## 맥락

PR #579(#507 T1)는 리뷰 5회, 수리 4회를 돌았습니다. 수리 토큰 합계(11.4M)가 구현(6.0M)의 1.9배였고, 수리 3회 한도에 걸린 뒤 개발자를 4시간 19분 기다렸습니다. 원인은 두 가지였습니다.

- 리뷰어가 회차마다 지적을 하나씩 새로 냈습니다. 이전 지적을 모른 채 매번 처음부터 봤고, 1회차가 놓친 문제가 2회차에 나왔습니다.
- 3·4회차는 4/5에 P2 하나만 남았는데도 `COMMENT`라서 반려→수리→재리뷰를 다시 돌았습니다.

## 결정

- 리뷰어는 확인한 `P0`~`P2`를 한 번에 모두 적습니다. 규칙은 `pr-review-gate.md`의 `## 리뷰 결정` 절에 두고 프롬프트에도 한 줄 넣습니다.
- 같은 PR의 재리뷰에는 직전 리뷰(소유자 계정이 남긴 `# Review Result` 리뷰나 PASS 코멘트 중 현재와 다른 head를 본 가장 최근 것)의 head SHA와 findings 줄만 "이전 리뷰" 블록으로 넘깁니다. 이전 head 이후 PR 파일에서 바뀐 줄의 diff(4만 자 넘으면 파일 목록)를 함께 넘깁니다. 리뷰어는 이전 지적마다 해결 여부를 판정하고, 새 지적은 바뀐 줄에서만 내며, 바뀌지 않은 코드에서는 `P0`·`P1`만 냅니다. `conclusion`은 `이전 지적: 해결 N / 미해결 M`으로 시작하고, 보고서와 반려 이슈에 `previous review head SHA`·`previous findings` 줄이 남습니다.
- 이전 리뷰를 읽지 못하면 블록 없이 지금처럼 전체 리뷰를 합니다.
- 점수 4점 이상에 `P2`·`P3`만 남은 `COMMENT`는 필수 check가 모두 통과하면 `PASS`로 처리합니다. 보고서 결정 줄을 `PASS`로 바꾸고 `decision note`를 남기며, 이후 approval job의 게이트(현재 head, 필수 check, 위험도, needs-human 라벨)는 그대로 적용됩니다. 필수 check가 하나라도 실패하면 지금처럼 반려 경로로 갑니다. 이 판정은 수리 횟수와 관계없습니다.
- 남은 `P2`·`P3` 지적은 approval job이 Squash auto-merge를 큐에 넣은 뒤 PR마다 버그 이슈 하나로 엽니다(표식 `jdsnack-review-followup:pr-N`, 재실행 시 재사용, `codex-auto` 라벨 없음). 이슈 생성이 실패해도 머지는 막지 않고 단계 요약에 남깁니다.

## 결과

- P0·P1이 있거나 점수가 4점 미만이거나 필수 check가 실패한 PR은 지금처럼 머지되지 않습니다. 자동 머지 조건은 "보고서 결정 `PASS`와 4/5 이상"으로 그대로입니다.
- 재리뷰 프롬프트는 이전 findings와 바뀐 줄 diff만큼 커집니다. 지적 2건 fixture의 이전 리뷰 블록은 약 750자이고, 바뀐 줄 diff는 최대 4만 자로 자릅니다.
- 머지 후 루프 PR 3건 이상에서 PR당 리뷰·수리 회차와 리뷰~머지 시간을 #579(리뷰 5회, 수리 4회, 7시간 12분)와 비교해 보고합니다. 루프가 멈춘 동안에는 측정할 수 없습니다.
