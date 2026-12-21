# Worker 모델 배정

## 목적

Worker의 역할·권한·작업 경계와 모델 배정을 분리합니다.

- 역할과 작업 경계의 정본은 `AGENTS.md`, `CLAUDE.md`, 이 문서입니다.
- provider, 모델명, 역할별 선택 근거의 정본은 루트 [backends.json](../../backends.json)입니다.

모델 교체는 `backends.json`의 해당 역할 한 곳만 수정합니다. 역할 문서에 모델명을 다시 적지 않습니다.

## 역할

| Worker 역할 | 책임 | 배정 키 |
|---|---|---|
| Codex 문서 계획 | Spec·계약·운영 문서 설계, 자동 Spec 승격 | `workers.codex.documentation-planning` |
| Codex 구현 | 기능 구현, 관련 테스트, 커밋, push | `workers.codex.implementation` |
| Codex 테스트 | 테스트 코드 작성, 실패 결과 분석 | `workers.codex.test-authoring-and-analysis` |
| Codex PR 리뷰 | 기본 PR reviewer 또는 Claude 리뷰의 읽기 전용 대체 reviewer | `workers.codex.review-fallback` |
| Claude 리뷰 | 독립 리뷰, 변경 범위·품질 판정 | `workers.claude.review` |
| Claude 구현 폴백 | Codex outage 시 구현·테스트 대행 | `workers.claude.implementation-fallback` |

## 변경 규칙

- 배정에는 `provider`, `model`, `reason`을 모두 둡니다.
- 모델명 변경은 `backends.json`만 수정하고, 역할·권한 변경은 이 문서와 `AGENTS.md` 또는 `CLAUDE.md`를 함께 수정합니다.
- 빌드·lint·test·E2E 명령 실행 자체에는 모델 배정을 적용하지 않습니다.
- Codex 문서 계획은 자동 Spec 승격의 기본 경로이며 자동화 러너가 동일한 `CODEX_BIN`과 `backends.json`의 `documentation-planning.model`로 계획을 실행합니다. 활성 Spec 티켓과 신뢰된 버그 구현은 `implementation.model`을 사용합니다. Codex가 실행되지 않거나 모델 배정이 없거나 출력 형식이 깨지면 Spec 승격을 진행하지 않고 `needs-human`으로 중단합니다. 현재 PR review 기본값은 Claude이며, Claude가 unavailable이거나 구조화 결과 누락·오류일 때만 Codex 읽기 전용 리뷰를 실행합니다. 유효한 리뷰의 `REQUEST_CHANGES`, `COMMENT`, `NEEDS_HUMAN`, 점수 미달은 Codex 결과로 덮어쓰지 않습니다.

## 리뷰 폴백 전환 조건

- `scripts/review-policy.json`의 `primaryReviewer`를 사용합니다. 현재 값은 `claude`이므로 Claude가 먼저 리뷰하고, valid result가 없으면 Codex로 전환하며, Claude stdout/stderr 원문은 PR에 공개하지 않습니다.
- Claude가 유효한 리뷰 결과를 냈을 때는 `REQUEST_CHANGES`, `COMMENT`, `NEEDS_HUMAN`, 점수 미달을 Codex fallback으로 바꾸지 않습니다.
- Codex는 read-only sandbox에서 diff와 해당 acceptance/test 기준만 읽고 `decision`, `score`, `risk`, `findings`를 반환합니다. 위험도 score와 Security·Performance·Test Coverage·Architecture 라벨은 trusted base의 결정론 계산기가 정하고 Codex가 임의로 바꾸지 않습니다.
- Codex가 실행되지 않거나 출력 형식이 깨지거나 score가 4점 미만이면 `needs-human`입니다.
- valid `PASS`와 score 4점 이상, 최신 SHA와 모든 필수 게이트가 통과하면 위험도 라벨과 무관하게 Squash auto-merge를 큐에 넣습니다. 예외: 구현 backend가 `claude-fallback`이고 위험도가 `High-risk` 구간이면 자동 머지하지 않고 개발자가 직접 머지합니다. `codex-branch-review.yml`의 `queue_squash`가 PR의 `claude-fallback` 라벨과 리뷰 리포트의 `risk band: High-risk`를 함께 확인해 자동 머지를 멈추고 PR에 안내 댓글을 남깁니다.

## 리뷰 산식과 병합 조건

- 고정 산식과 경로 규칙은 [review-routing.md](review-routing.md)와 `scripts/review-policy.json`에 둡니다. fallback 프롬프트와 로컬 `pre-push` hook은 같은 규칙을 사용합니다.
- 현재 기본값은 Claude 리뷰입니다([ADR-040](../adr/adr-040-claude-primary-review.md)). Claude subscription unavailable은 Codex read-only reviewer로 넘기는 한 가지 fallback 사유입니다.
- Claude unavailable 시 Codex 리뷰 fallback은 `backends.json`의 `model`과 `effort`를 그대로 사용합니다. 현재 설정은 `gpt-6.2-sol` 모델과 `high` 추론 강도이며, pre-push와 PR fallback 실행 경로 모두 같은 값을 전달합니다.
- `dryRun=false`입니다. 위험도별 사람 승인 수는 0이며, GitHub branch protection에 실제 필수 승인 수가 설정된 경우에만 그 규칙을 따릅니다.

## 폴백 전환 조건 (outage 판정)

1. 실행기(`scripts/loop-execute.mjs`, Bash 되돌리기용 `scripts/autonomous-spec-loop.sh`)의 구현 단계에서 Codex가 0이 아닌 코드로 끝나고 출력 마지막 60줄이 사용 한도·인증 오류 문구(워커의 `loop:blocked` 판정과 같은 문구)와 맞으면 outage로 판정합니다. 그 밖의 실패는 폴백하지 않고 기존처럼 실패로 남깁니다. 한도 응답은 이미 풀린 한도를 가리킬 수 있어(2026-12-09 T3: 한도 초기화 뒤에도 폴백), 실행기는 `JDSNACK_CODEX_LIMIT_RECHECK_SECONDS`(기본 30초) 뒤 Codex를 한 번 더 시도하고 그래도 한도일 때만 폴백합니다. 한도에 걸린 Codex는 작업 전에 바로 거절하므로 재시도는 토큰을 쓰지 않습니다.
2. outage 판정 시 **승인 대기 없이** Claude(`workers.claude.implementation-fallback`)가 같은 작업 사본에서 같은 프롬프트로 이어서 구현합니다(2026-12-09 개발자 결정). Claude는 `acceptEdits` 권한과 읽기·편집·빌드/테스트 명령(`./gradlew`, `npm`, `npx`, `git status/diff/log`)만 허용되며, 커밋·푸시는 실행기가 합니다. 같은 실행의 이후 단계도 먼저 Codex를 다시 시도하고, 여전히 한도일 때만 Claude가 맡습니다. Claude도 한도면 항목은 `loop:blocked`로 멈추고, 워커가 한도 응답에 적힌 재시도 시각(없으면 60분 뒤)에 남은 작업 사본으로 자동 재개합니다.
3. 워커는 PR 본문 끝에 `backend: claude-fallback`을 붙이고 PR에 `claude-fallback` 라벨을 달며, 상태 댓글에 전환 사실을 남깁니다. 알림 채널 연결은 [자동화 목표 흐름](automation-flow.md) 3단계에서 합니다. `JDSNACK_CLAUDE_FALLBACK=0`이면 폴백하지 않고 기존처럼 `loop:blocked`로 멈춥니다.

## 폴백 중 가드레일

- **리뷰 backend 기록**: PR review report에 실제 실행한 `reviewer backend`와 direct-primary/fallback 사유를 기록합니다. Codex 리뷰는 파일을 수정하지 않습니다.
- **중간 교체 금지**: 진행 중인 구현 티켓은 시작한 구현 백엔드로 완주합니다. 단, Claude review backend unavailable은 구현 티켓 백엔드를 바꾸는 것이 아니라 별도로 정의된 읽기 전용 리뷰 fallback 전환입니다.
- **범위 동결**: 폴백 중에도 active spec의 준비된 티켓만 구현합니다. spec 변경·범위 확장·백로그 승격은 하지 않습니다.
- **규약 동일**: 브랜치(`codex/<spec-slug>-<ticket-id>`)·PR·traceability 규약은 백엔드와 무관하게 동일합니다. 단, PR 본문에 `backend: claude-fallback`을 명시해 리뷰·머지 단계에서 강등 여부를 판별할 수 있게 합니다.

## 폴백 복귀 조건

- 실행마다 Codex를 먼저 시도하므로 Codex가 돌아오면 다음 실행부터 **자동으로 primary 복귀**합니다. 별도 승인은 필요 없습니다.
- 진행 중 티켓은 폴백 백엔드로 완주한 뒤, 다음 티켓부터 복귀합니다.

## 폴백 상태의 run-state 기록

[pr-automation-loop.md](pr-automation-loop.md)의 run-state 최소 필드 중 아래 4개가 폴백 상태를 담습니다.

```yaml
active_backend: codex | claude-fallback
fallback_reason: codex-auth | codex-quota | null
fallback_since: <ISO8601> | null
fallback_approved: true | false
active_reviewer: claude | codex-fallback
review_fallback_reason: claude-auth | claude-subscription | claude-quota | claude-unavailable | claude-invalid-structured-result | null
```

Claude의 실행 오류·구조화 결과 누락/오류는 Codex 리뷰 fallback 사유입니다. Codex의 실행 실패·구조화 결과 오류는 `needs-human` 사유입니다. 실제 reviewer와 전환 사유를 함께 기록합니다.
