# ADR-042 루프 Codex 실행을 exec에서 app-server로 바꾸기

- 상태: `accepted`
- 결정일: 2026-12-21
- 근거: [Issue #615](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/615), [Issue #613](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/613)

## 맥락

루프 워커는 `codex exec`로 Codex를 실행했습니다. exec 세션은 `source=exec`로 저장되고 Codex 데스크톱 앱은 기본 목록에서 exec 세션을 빼므로, 개발자는 루프 작업 기록을 앱에서 볼 수 없었습니다. 워커와 앱은 이미 같은 `CODEX_HOME`을 씁니다. `codex app-server`(stdio)로 만든 비영속이 아닌 스레드는 `source=vscode`로 저장되어 앱 목록에 나타나는 것을 개발자 PC에서 확인했습니다(2026-12-19, #613 1차 검증). 이 변경은 얇은 루프 구조 전환의 1단계입니다.

## 결정

- `run_codex`의 `exec` 호출은 `scripts/codex-app-server-run.mjs`로 app-server 턴을 실행합니다. 클라이언트는 exec와 같은 인자(`--cd`, `--sandbox`, `--model`, `--config`, `--add-dir`, 프롬프트)를 받아 `thread/start`(`approvalPolicy: never`, `ephemeral: false`)와 `turn/start`로 바꾸고, `--config`·`--add-dir`는 app-server의 `-c` 설정으로 넘깁니다.
- Windows 워커(`CODEX_BIN`이 `.exe`)는 기본으로 app-server를 쓰고 Windows `node.exe`로 클라이언트를 실행합니다. 그 밖의 환경과 테스트 fixture는 기본 exec입니다. `JDSNACK_CODEX_TRANSPORT=exec|app-server`로 바꿀 수 있습니다.
- 클라이언트는 턴 완료 0, 실패·중단 1, app-server 시작 실패 75로 끝납니다. 75일 때만 같은 턴을 exec로 다시 실행합니다. 실패한 턴은 exec로 반복하지 않습니다.
- 진행 내용과 오류 문구는 stdout으로 내보내서 기존 로그, 한도 감지(로그 끝 60줄), Claude 폴백, 세션 파일 기반 사용량 보고를 그대로 씁니다.
- 대화 이름은 `[루프] <브랜치>`, Spec 계획은 `[루프] Spec 계획 <브랜치>`입니다.
- 리뷰어의 `codex exec --ephemeral`은 기록이 저장되지 않으므로 바꾸지 않습니다.

## 결과

- 루프 Codex 작업이 데스크톱 앱의 최근 목록에 보입니다. 바깥 app-server 스레드는 앱 프로젝트에 귀속되지 않고 실시간 진행 표시도 앱과 맞지 않습니다(#613). 프로젝트 귀속은 얇은 루프 3단계(앱 예약 작업 시범)에서 다룹니다.
- 끝난 항목의 대화 자동 보관은 이 단계에 넣지 않았습니다. 클라이언트는 `JDSNACK_CODEX_THREAD_LOG`가 있으면 스레드 ID를 기록하고, 보관은 실행기를 하나로 합치는 6단계에서 다룹니다.
- app-server 프로토콜은 실험 단계라 Codex 업데이트로 바뀔 수 있습니다. 깨지면 `JDSNACK_CODEX_TRANSPORT=exec`를 `worker.env`에 넣어 되돌립니다.
