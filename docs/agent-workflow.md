# AI 에이전트와 일하는 방식

JDSnack을 개발하는 자동화 루프와, 실제로 운영하며 고친 문제를 정리했습니다. 서비스 소개와 실행 방법은 [README](../README.md)를 보세요.

사람이 **이슈를 쓰고 실행 라벨을 붙이면** 구현부터 머지까지는 자동화 루프가 진행합니다. 루프가 `needs-human`으로 멈추면 사람이 판단합니다.

```text
이슈 + codex-auto 라벨 → 기능은 Spec 승격(요구사항·합격 기준·테스트 시나리오·API/UI 계약), 버그는 바로 배정
→ 개발자 PC의 loop-queue가 다음 작업 선정 → 같은 PC의 워커에서 Codex 구현·테스트
→ 읽기 전용 리뷰어 5점 채점(PASS 4점 이상) + CI + PR 계약 검사 (+ JD 수집 변경 시 실제 공고 URL e2e)
→ 리뷰한 커밋 Squash 머지
```

- **기준을 먼저 만든다**: 새 기능은 에이전트에게 바로 코드를 쓰게 하지 않고 `REQ → AC → TC → API/UI 계약` 순서로 spec을 만든 뒤, 구현과 리뷰가 같은 기준을 읽게 합니다.
- **역할 분담**: Codex가 spec 계획·구현·테스트를 맡고, Claude는 게시 전 자체 리뷰, 기본 PR 리뷰와 Codex 한도·인증 장애 시 구현 폴백을 맡습니다. 모델과 추론 강도는 [backends.json](../backends.json) 한 곳에서 정합니다.
- **멈추면 알린다**: 진행 상황·토큰 사용량·한도는 이슈 댓글에 남고, 30분 넘게 갱신이 없거나 리뷰가 3번 반려되면 `needs-human`으로 멈춥니다.

## 운영하며 고친 문제

| 문제 | 원인과 해결 | 근거 |
|---|---|---|
| 큰 티켓이 중간에 끊김 | Actions job의 45분 제한 안에서 구현을 돌렸습니다. 실행을 시간 제한 없는 PC 워커로 옮겼고, 이후 작업 선정도 PC로 합쳤습니다([ADR-050](../.agent-os/adr/adr-050-loop-queue-on-pc.md)). | [#283](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/283) |
| 커밋 실패를 한도 초과로 오판 | 샌드박스가 `.git` 쓰기를 막았고 워커가 로그 속 `quota` 단어로 판정했습니다. 커밋은 실행기가 검사 후 하고, 한도 판정은 로그 끝부분만 봅니다. | [PR #299](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/299) |
| 같은 작업이 두 번 생성됨 | 동시에 돈 디스패처가 같은 항목을 만들었습니다. 본문 키로 중복을 다시 확인하고 조회될 때까지 기다립니다. | [PR #317](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/317) |
| 실패 원인이 안 보임 | 상태 댓글에 종료 코드만 남았습니다. 실행기가 남긴 실패 사유를 댓글 첫 줄에 보여 줍니다. | [PR #340](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/340) |

뒤의 두 버그는 이슈로 올리자 같은 워커가 직접 고쳐 PR로 올렸습니다. 전체 흐름과 현재 상태는 [자동화 목표 흐름](../.agent-os/operations/automation-flow.md)을 보세요.
