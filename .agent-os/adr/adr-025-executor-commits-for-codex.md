# Codex 대신 루프 실행기가 커밋한다

```yaml
id: adr-025-executor-commits-for-codex
status: accepted
risk: Medium
author: Claude
approved_by: 개발자 (2026-12-05 PR #299 머지)
related_issues: "#294, #299"
```

## Context

Windows Codex의 `workspace-write` 샌드박스는 `.git`을 읽기 전용으로 둡니다. #294 세 번째 시도에서 Codex가 구현과 검증을 끝냈지만 `.git/index.lock`을 쓰지 못해 커밋하지 못했고, 실행기는 "Codex did not create a new commit"으로 실패했습니다. 같은 실행에서 워커가 로그 전체의 `quota` 단어로 한도 오류를 오판해 대기열 전체를 `loop:blocked`로 멈췄습니다.

## Decision

- 티켓·버그·반려 수정 프롬프트는 Codex에게 "커밋하지 말고 변경을 남겨라"라고 지시합니다.
- 실행기(`scripts/autonomous-spec-loop.sh`)가 `git add -A` → `git diff --cached --check` → 정해진 커밋 메시지로 커밋하고 `publish-codex-branch.sh`로 게시합니다. 공백 검사에 실패하면 커밋하지 않고 작업 사본을 보존합니다.
- Codex가 직접 커밋한 경우(다른 환경)는 그대로 둡니다.
- 한도 오류 판정은 로그 마지막 60줄의 명시적 문구로만 합니다.

## Alternatives considered

- 샌드박스를 풀어 `.git` 쓰기 허용: Codex 권한을 넓히므로 택하지 않았습니다. Spec 승격 흐름이 이미 "실행기가 검증 후 커밋" 방식이라 이에 맞췄습니다.

## Consequences

- 커밋 메시지·공백 검사·게시가 실행기 한 곳에서 일관되게 처리됩니다.
- Windows Codex가 CRLF로 파일을 쓰면 공백 검사에서 걸리므로 `.gitattributes`의 줄바꿈 규칙과 함께 관리합니다(#351, PR #407).

## Verification

- `scripts/autonomous-spec-loop-test.sh`(커밋 없이 변경만 남긴 Codex 결과를 실행기가 커밋·게시), `scripts/loop-worker-test.sh`(로그 앞부분 `quota`는 일반 실패)
