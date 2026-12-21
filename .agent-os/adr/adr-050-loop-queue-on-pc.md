# ADR-050 작업 고르기를 PC로 옮기고 옛 루프 경로 정리

- 상태: `accepted`
- 결정일: 2026-12-21
- 근거: [ADR-024](adr-024-loop-dispatcher-and-pc-worker.md), [ADR-048](adr-048-loop-run-node-runner.md), [ADR-049](adr-049-loop-execute-node-publish.md), [Issue #631](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/631)

## 맥락

ADR-024 이후 다음 작업 고르기는 GitHub Actions `autonomous-loop.yml`이 main push·이슈·댓글 이벤트마다 self-hosted 러너의 Git Bash에서 `loop-dispatcher.sh`로 했고, 실행은 개발자 PC의 워커가 했습니다. PC 실행기는 항목이 끝나면 워크플로를 다시 깨웠습니다. 이벤트를 받는 곳이 Actions와 PC 두 곳이라 멈춘 곳을 찾기 어려웠습니다. 6a·6b로 실행기가 Node(`loop-run.mjs`, `loop-execute.mjs`)로 바뀐 뒤에도 되돌리기용 bash 워커·실행기·게시기와 그 테스트가 남아 있었습니다. 얇은 루프 설계 7단계는 작업 고르기를 PC로 모으고 옛 경로를 지우는 단계입니다.

## 결정

- `loop-dispatcher.sh`를 연결부 이름인 `loop-queue.sh`로 바꿉니다. 판단 규칙(반려 수리 → 버그 → Feature 엔진, 슬롯 정원·경로 겹침·주간 한도 80% 슬롯 1, 키 중복 방지, 머지된 티켓 계획서 갱신)은 그대로입니다.
- `loop-run.mjs`가 `JDSNACK_LOOP_QUEUE_SECONDS`(기본 120초, 0이면 끔)마다, 그리고 항목이 끝난 직후와 시작·재시작 직후에 loop-queue를 실행합니다. 정원은 loop-run의 `JDSNACK_LOOP_SLOTS`를 그대로 넘깁니다. 출력은 워커 로그의 `queue:` 줄로 남습니다. 워크플로 깨우기 호출은 없앱니다.
- PC에서 만든 작업 항목과 배정 댓글은 저장소 소유자 이름으로 올라갑니다. 표식을 믿는 작성자를 `github-actions[bot]`과 저장소 소유자 둘로 정합니다(대소문자 무시). 그 밖의 작성자 표식은 지금처럼 무시합니다. 남아 있는 예전 봇 항목도 계속 처리됩니다.
- 결정 엔진의 상태 파일은 loop-queue 실행마다 임시 파일(`JDSNACK_LOOP_ENGINE_STATE`)로 둡니다. 오래 사는 PC clone에 받아들인 이슈 후보가 남아 닫힌 이슈를 다시 고르는 일을 막고, 매번 새로 checkout하던 Actions와 같은 결과를 냅니다. 실행기(loop-execute)의 claim·record 상태는 그대로 clone에 둡니다.
- `.github/workflows/autonomous-loop.yml`, `loop-worker.sh`·`loop-worker-test.sh`, `autonomous-spec-loop.sh`, `publish-codex-branch.sh`를 지웁니다. 설치 스크립트의 `-Runner bash`를 없앱니다. 실행기·게시 테스트는 Node 실행기만 검사하는 `loop-execute-test.sh`·`loop-execute-publish-test.sh`로 이름을 바꿔 남깁니다.
- 실행기가 아직 부르는 `create-codex-worktree.sh`, `commit_title.py`, `notify-needs-human.sh`, `stop-worktree-processes.ps1`, 결정 엔진 `autonomous_spec_loop.py`, 공용 `loop-common.sh`는 남깁니다.

## 결과

- 루프 이벤트는 PC 한 곳에서 받습니다. Actions에는 리뷰(필수 check)와 제품 CI만 남습니다.
- 이슈 라벨·main 변화는 이벤트 즉시가 아니라 늦어도 다음 주기(기본 120초)에 반영됩니다. 항목이 끝나면 바로 다음 작업을 고르므로 연속 처리에는 지연이 없습니다.
- PC가 꺼져 있으면 작업 고르기도 멈춥니다. 실행도 PC에서만 했으므로 실제 처리량은 같습니다.
- 예전 Actions 저장소 변수 `JDSNACK_LOOP_SLOTS`·`JDSNACK_LOOP_CODEX_WEEKLY_THRESHOLD`는 더 읽지 않습니다. 주간 기준은 `worker.env`로 바꿉니다.
- 되돌리기는 이 PR revert와 설치 스크립트 재실행입니다.

## 검증 범위

- `loop-queue-test.sh`: 예전 디스패처 계약 전부, 소유자 작성 항목 신뢰·대소문자 무시·다른 작성자 무시, 실행 사이에 엔진 상태가 clone에 남지 않음.
- `loop-run-test.sh`: 첫 패스·간격·항목 종료 직후 loop-queue 호출, 워크플로 깨우기 없음, 소유자 작성 항목 실행, 실행기·게시 테스트 포함.
- `install-loop-worker-test.ps1`, `workflow-ci-test.sh --contracts-only`, `ci-test-evidence-test.py`, `loop-feedback-scan-test.sh`, 문서 하네스.
- 실제 확인은 머지 뒤 개발자 PC 실행기가 새 main으로 다시 떠 로그에 큐 판단이 찍히는지, 루프 재개 때 항목 1건이 PC 큐로 만들어지는지 봅니다.
