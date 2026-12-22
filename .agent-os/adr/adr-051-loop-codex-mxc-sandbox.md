# ADR-051 루프 Codex를 Windows MXC 샌드박스로 실행

- 상태: `accepted`
- 결정일: 2026-12-22
- 근거: [ADR-042](adr-042-codex-app-server-transport.md), [ADR-049](adr-049-loop-execute-node-publish.md), PR #606 수리 기록

## 맥락

개발자 PC의 루프 Codex는 Windows `codex.exe`를 `--sandbox workspace-write`로 실행합니다. 샌드박스 구현은 개발자의 `config.toml`(`[windows] sandbox = "unelevated"`)을 따랐습니다. unelevated는 현재 사용자에서 만든 제한 토큰으로 명령을 돌리는 옛 방식입니다. 이 안에서 `node`가 띄우는 자식 프로세스는 모두 `spawn EPERM`으로 막혔습니다. 그래서 Codex가 Playwright를 실행하면 브라우저와 테스트 워커가 뜨지 못했고, 화면 테스트를 로컬에서 확인하지 못한 채 게시했습니다. 리뷰가 CI Playwright 실패로 반려하고 다시 수리하는 일이 12-15부터 반복됐습니다(item 로그 12건에 같은 오류).

개발자 PC(Windows 11 26H2, Codex CLI 0.179)에서 같은 node 검사 스크립트로 비교했습니다.

- unelevated: node·cmd·Chromium 실행과 `fork` 모두 `EPERM`.
- elevated(별도 샌드박스 사용자): node·`fork`는 되지만 사용자 프로필 아래 `ms-playwright` 브라우저를 읽지 못해 Chromium 실행 실패.
- MXC(Microsoft Execution Containers): node·셸·`fork`·Chromium(기본 `ms-playwright` 경로) 모두 성공. app-server 턴(`codex-app-server-run.mjs`)에서도 같음.

Codex 문서는 MXC를 호환 Windows 기기의 권장 샌드박스로 안내하고, 관리자 설정·추가 계정·방화벽 규칙이 필요 없습니다. 명시적으로 `windows.sandbox = "mxc"`를 주면 지원되지 않을 때 조용히 다른 방식으로 바뀌지 않고 실패합니다.

## 결정

- `loop-execute.mjs`는 Windows `codex.exe`를 실행할 때(app-server·exec 모두) `--config windows.sandbox="mxc"`를 넘깁니다. 개발자의 `config.toml`과 데스크톱 앱 설정은 바꾸지 않습니다.
- `worker.env`의 `JDSNACK_CODEX_WINDOWS_SANDBOX`로 바꿀 수 있습니다. 빈 값이면 아무것도 넘기지 않아 `config.toml`을 따릅니다. 소문자 영문만 받고 그 밖의 값은 `codex_windows_sandbox_invalid`로 멈춥니다.
- Linux `codex`에는 넘기지 않습니다.
- 반려 이슈 본문은 고정 문구 "Codex 리뷰" 대신 리뷰 보고서의 `reviewer backend` 줄을 보고 실제 리뷰어(Claude·Codex, 없으면 "자동 리뷰")를 적습니다.

## 결과

- 루프 Codex가 Playwright와 node 자식 프로세스를 쓰는 검사를 PC에서 직접 돌릴 수 있습니다.
- MXC를 지원하지 않는 기기로 옮기면 Codex 실행이 실패합니다. 그때는 `JDSNACK_CODEX_WINDOWS_SANDBOX=elevated`나 빈 값으로 되돌립니다.
- Docker 엔진 연결(compose 확인)은 이 결정과 별개입니다.

## 검증 범위

- `loop-execute-test.sh`: `codex.exe`는 `windows.sandbox="mxc"`를 받고, 빈 값이면 받지 않고, Linux `codex`는 받지 않으며, 잘못된 값은 멈춤.
- `loop-feedback-file-test.sh`: 보고서의 reviewer backend(BOM·CRLF 포함)에 따라 Claude·Codex·자동 리뷰로 적음.
- 개발자 PC 수동 확인: 위 세 가지 샌드박스 비교와 MXC app-server 턴.
