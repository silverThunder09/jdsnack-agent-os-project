# Codex 토큰 절감은 티켓 분할이 아니라 테스트 출력 축소로 한다

```yaml
id: adr-029-codex-token-reduction
status: accepted
risk: Low
author: Claude
approved_by: 개발자 (2026-12-09 #349 종료, PR #408 머지)
related_issues: "#349, #350, #408"
```

## Context

2026-12-09 개발자 PC의 Codex 세션 기록을 집계한 결과(12-01~09), 토큰의 98%가 캐시 입력이었고 루프 구현은 티켓당 평균 약 56회 호출·6.8M 토큰을 썼습니다. 구현 중 테스트 로그를 계속 대화에 쌓는 것이 주요 원인으로 보였습니다([#350](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/350)).

## Decision

- 구현·버그·반려 수정 프롬프트에 "관련 테스트만 실행하고 출력은 실패 부분만 확인"하는 테스트 범위 지시를 넣습니다.
- 실행기가 Codex 세션 기록에서 티켓별 호출 수·입력·캐시·출력 토큰을 읽어 워커 상태 댓글에 "Codex 사용량" 줄로 남깁니다. 이후 티켓은 기준값(56회·6.8M)과 비교합니다.
- 모델·effort는 바꾸지 않습니다(`backends.json` 유지). 리뷰 effort를 낮추던 PR #349는 효과가 작아 닫았습니다.

## Alternatives considered

- 티켓을 더 잘게 쪼개기: 티켓마다 저장소 탐색이 반복돼 총량이 줄지 않을 수 있습니다.
- 리뷰·Spec 계획 effort 하향(#349): 해당 단계 비중이 작아 효과가 미미합니다.

## Consequences

- 절감 효과는 측정 줄로 확인합니다. 사용량 줄이 "확인 못함"이면 세션 경로 탐지를 점검합니다(PR #414).
