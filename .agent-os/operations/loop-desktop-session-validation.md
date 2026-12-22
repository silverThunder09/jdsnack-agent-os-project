# 자동 루프 데스크톱 세션 표시 검증 계획

- 상태: 검증 초안
- 연결 이슈: [#613](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/613)
- 검증 대상: [루프 워커](loop-worker.md), [PR 리뷰 게이트](pr-review-gate.md), [리뷰 실행 정책](review-backend-fallback.md)

## 목표와 관측 사실

Codex로 실행되는 Spec 계획·구현·테스트·수리 작업을 기존 Codex 데스크톱 `jdsnack-agent-os-project-main` 프로젝트 아래에서 조회한다. Claude가 수행하는 실제 PR 리뷰는 Claude Desktop에서 조회한다. Claude가 실행 불가하여 Codex가 대행한 PR 리뷰도 실제 Codex 세션과 연결한다.

Windows에서 실행한 Codex App Server 시험은 비영속 옵션을 끈 스레드를 생성하고, 앱에서 완료 답변을 열 수 있다는 점을 입증했다. 형님의 앱 화면에서는 이 스레드가 프로젝트 없는 최근 항목으로 표시되었다. 프로젝트 귀속과 실행 중 가시성은 아직 미검증이다. 설치 Codex CLI 0.179.0의 `thread/start` 스키마에는 `cwd`, `ephemeral`, `sandbox` 필드가 있으며 프로젝트 ID 필드는 없다. 현재 Claude Code 2.1.348은 세션 ID 지정 및 Desktop에서 완료 세션 열기를 지원하지만 실제 PR 리뷰 세션 표시는 확인하지 못했다.

## 시험 절차

실제 대기열·운영 워커와 격리된 무해한 시험 작업에서 수행한다. 실제 프로젝트 세션 위치 확인을 제외한 파일 접근은 독립 작업 사본에 한정한다. 현재 차단된 [수리 이슈 #611](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/611)을 사용하지 않는다.

| ID | 시나리오 | 수행·관찰 | 수용 조건 | 현재 |
|---|---|---|---|---|
| TC-613-01 | Codex 완료 기록 | Windows App Server를 stdio로 시작하고 `initialize`, `initialized`, `thread/start`(`ephemeral: false`), `turn/start`를 호출한다. 반환된 스레드 ID와 앱 기록을 비교한다. | 같은 스레드의 요청·응답·종료 상태가 앱에서 조회된다. | 기존 읽기 전용 시험 PASS |
| TC-613-02 | Codex 프로젝트 귀속 | JDSnack의 독립 작업 사본 경로로 시험 스레드를 만든다. 생성 당시에 기존 프로젝트 아래 자동 분류되었는지 확인하고 앱 재시작 후 다시 대조한다. 필요 시 앱이 지원하는 프로젝트·worktree 연결 방식 또는 생성 경로를 검증한다. | 기존 `jdsnack-agent-os-project-main` 프로젝트 아래에 표시된다. 최근에만 나타나거나 수동 이동이 필요한 경우 실패. 작업 사본의 `cwd`는 독립 경로를 유지한다. | 미검증 |
| TC-613-03 | Codex 실행 중 가시성 | 60초 이상 수행되는 안전한 읽기 전용 작업을 실행하며 앱에서 메시지와 도구 진행을 확인한다. 앱을 닫았다 다시 열어 같은 ID를 찾고 완료 상태를 대조한다. | 실행 중 진행과 완료 후 기록이 동일 스레드에서 확인된다. | 미검증 |
| TC-613-04 | Claude 리뷰 기록 | 기존 self-hosted 러너와 같은 로그인 환경·임시 격리 경계에서 가상의 diff를 대상으로 `claude -p`를 사용하고 고유 `--session-id`를 지정한다. 실행 후 `claude --desktop --resume <session-id>` 지원 경로로 해당 결과를 열고, 실행 중 앱에 표시되는지도 관찰한다. | Claude Desktop에서 같은 리뷰 세션의 진행 및 완료 결과를 조회한다. 격리·도구 제한·출력 계약이 유지된다. | 사용 한도 복구 후 검증 |
| TC-613-05 | Codex 대행 리뷰 | 실제 Claude 호출 실패 대신 재현용 실패 fixture로 대행 분기를 시험한다. 무해한 diff에 대한 Codex 읽기 전용 세션과 실제 리뷰 결과·ID를 비교한다. | Codex 앱의 JDSnack 프로젝트에서 동일 PR 대행 리뷰 세션이 보이고, 구현자 권한과 독립 리뷰 권한은 분리된다. | 미검증 |
| TC-613-06 | 장애 복구 및 중복 방지 | 시험 실행 중 앱 종료, 실행기 연결 단절, 재시작, 중단을 재현한다. 기존 슬롯/이슈 잠금, 저장된 세션·턴 ID, 작업 사본 상태를 대조한다. | 기존 작업 외 중복 턴·PR을 생성하지 않고 실패 시 작업을 보존한다. 승인 게이트를 우회하지 않는다. | 미검증 |

### 프로젝트 귀속 검증 분기

현재 등록된 프로젝트의 루트는 기존 JDSnack primary checkout이다. 루프 작업 사본은 별도 경로에 생성되므로 `cwd`만 맞추는 것으로 해당 프로젝트에 분류된다고 가정하지 않는다.

1. 같은 Git 원격 저장소의 독립 worktree/standalone clone에서 App Server로 스레드를 생성하고 실제 앱 프로젝트 분류를 확인한다.
2. 경로 기반 연결이 실패하면 앱이 제공하는 프로젝트 지정 worktree 생성 또는 세션 이동 기능의 자동 연결 가능성을 확인한다. 작업 사본 경로에 대한 별도 접근 동의가 필요한지, 외부 워커에서 지원되는 호출 경로가 있는지 확인한다.
3. 외부 실행기에서 지원되는 연결을 확인하지 못하면 프로젝트 자동 귀속 기준은 미충족으로 유지하고 구현 방향을 결정한다. 앱의 내부 세션 DB나 설정 파일을 직접 고치지 않는다.

### Claude 연결 검증 분기

현재 리뷰 실행은 제한 모드, 빈 도구 목록, plan 권한, 임시 격리 디렉터리, 구조화 결과 검증으로 구성되어 있다. 고유 세션 ID, PR·base/head SHA·시도, 실행 주체를 대조하면서 이를 유지한다. 공식 Desktop CLI 세션 열기는 진행 중인 백그라운드 작업에 적용하지 못할 수 있다. 실행 중 표시가 가능하려면 지원되는 연결과 무인 리뷰 방식이 양립하는지 확인한다. 한도 장애일 때 Claude 모델을 반복 호출하지 않는다.

## 검증 결과 기록

각 시험 후 아래 항목을 이슈에 기록한다.

- 설치 CLI 및 Desktop 버전, 실행 환경(Windows 사용자 일치 여부), 실제 실행 주체
- 시험 ID, 시작·종료 상태, 세션 ID, 프로젝트 귀속 결과, 앱의 실행 중·완료 기록 확인 결과
- 검토 대상 PR·base/head SHA 및 시도 번호(실제 리뷰 연결 시험), 읽기/쓰기 권한 확인
- PASS/FAIL/BLOCKED 판정과 재현 근거. 개인정보·토큰·실제 비공개 diff를 시험 로그나 첨부에 게시하지 않는다.

## 앱 예약 작업 시범 결과 (얇은 루프 3단계, #619)

- 예약 작업이 할 일 신호를 확인해 앱 자체 기능으로 작업 대화를 만들면, 그 대화는 앱 worktree에서 프로젝트 밑에 귀속됩니다.
- 할 일 없음 확인 1회에 입력 43,020 토큰, 작업 대화 생성 실행에 약 2만 1천 토큰을 썼습니다. 30분 간격 확인이면 주간 한도 약 2~5%를 대기에 씁니다(추정).
- 결정: 루프 Codex는 바깥 app-server로 할 일이 있을 때만 띄웁니다([ADR-044](../adr/adr-044-loop-codex-stays-app-server.md)). TC-613-02·03의 프로젝트 귀속·실행 중 가시성은 루프 운영 목표에서 뺍니다.

## 후속 범위

이 문서는 첫 검증 계획이다. 수용 기준 확인 후 App Server 실행 연결, Claude 리뷰 세션 연결, 루프 상태 복구와 스크립트 통합을 단계적으로 구현한다. 독립 CI·리뷰·승인 계약과 기존 운영 상태를 유지한다.

공식 자료: [Codex App Server](https://learn.chatgpt.com/docs/app-server), [Claude Desktop](https://code.claude.com/docs/en/desktop), [Claude CLI](https://code.claude.com/docs/en/cli-reference).
