# ADR-048 PC 워커를 Node loop-run으로 바꾸고 슬롯마다 따로 돌기

- 상태: `accepted`
- 결정일: 2026-12-21
- 근거: [Issue #627](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/627), [Issue #604](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/604), [ADR-047](adr-047-loop-feedback-connector.md), [ADR-042](adr-042-codex-app-server-transport.md)

## 맥락

PC 워커 `loop-worker.sh`는 한 사이클에서 슬롯 1·2를 함께 띄우고 둘 다 끝나야 다음 사이클을 시작했습니다. 2슬롯 설정이어도 슬롯 2는 사이클 시작 때만 일을 집어서, 슬롯 1이 긴 티켓을 도는 동안 들어온 항목은 대기만 했습니다(#604). 같은 이유로 `loop-feedback scan`도 항목 처리 중에는 밀렸습니다. 얇은 루프 구조 6단계에서 실행부를 Node로 다시 쓰기로 했고(개발자 결정 2026-12-21), 크기 때문에 워커(6a)와 실행기·게시 스크립트 합치기(6b)로 나눕니다.

## 결정

- PC 워커는 `scripts/loop-run.mjs` 하나입니다. `--loop`(예약 작업), `--serve`(상시 폴링), `--once`(한 번) 모드가 있습니다. 항목 실행은 지금처럼 `autonomous-spec-loop.sh`를 부릅니다(6b에서 합침).
- WSL 안의 Linux Node.js로 돕니다(개발자 결정). Windows `node.exe`는 WSL의 flock과 경로를 그대로 쓸 수 없어서, 실행 환경까지 바꾸면 멈췄을 때 원인을 찾기 어렵기 때문입니다. `install-loop-node.sh`가 고정 버전(v24.19.0)을 `~/.local/share/jdsnack-loop`에 받고 공식 SHASUMS256으로 확인합니다.
- 실행기는 한 프로세스입니다. 슬롯마다 비동기 작업으로 따로 돌고, 빈 슬롯은 다른 슬롯이 일하는 중에도 다음 주기에 대기 항목을 집습니다. 한 프로세스 안에서 항목 소유를 기억하므로 이슈별·슬롯별 파일 잠금은 없앴습니다.
- 다른 실행기와의 배제는 `~/.local/state/jdsnack-loop/guards/worker-mode.guard` 배타 flock 하나로 합니다. 예전 워커도 같은 파일을 잠그므로 두 실행기가 같이 큐를 잡지 않습니다. 잠금은 `flock` 프로세스가 쥐어 Codex가 남긴 빌드 데몬이 잠금을 물려받지 않습니다.
- feedback scan, 작업 사본 정리, 한도 재개는 항목 처리와 상관없이 주기마다 돕니다(ADR-047의 남은 한계 해소).
- `--serve`는 모든 슬롯이 쉴 때만 워커 clone을 `origin/main`으로 갱신합니다. 실행 중 스크립트가 clone을 읽기 때문입니다. 갱신으로 HEAD가 바뀌면 종료하고 `--loop`가 새 코드로 다시 띄웁니다.
- SIGTERM을 받으면 새 작업을 집지 않고 실행 중 항목을 끝낸 뒤 종료합니다. 재설치 배수(`loop-worker-drain.py`)는 이 신호를 보내고 종료를 기다립니다. SIGHUP은 무시하고, 하위 프로세스도 SIGHUP을 무시한 채 시작합니다.
- 상태 댓글 문구, 라벨 전이, 상태 파일(`state/item-N.json`, `blocked-N.resume`, 슬롯 잠금 폴더·로그 이름)은 예전 워커와 같습니다. 예전 워커로 되돌리는 스위치는 설치 스크립트의 `-Runner bash`이고 7단계까지 남깁니다.

## 결과

- #604가 고쳐지고, 2슬롯일 때 실제로 병렬이 일어날 수 있습니다.
- 줄 수: `loop-worker.sh` 1,022줄 → `loop-run.mjs` 1,200줄. JSON·라벨·PR 처리 로직은 짧아졌지만 bash가 jq·grep·sed로 하던 상태 댓글 서식과 테스트용 내보내기가 들어갔습니다. 계약 테스트는 `loop-worker-test.sh` 791줄 → `loop-run-test.sh` 637줄입니다. 예전 워커와 테스트는 되돌리기용으로 7단계에서 지웁니다.
- 두 슬롯이 계속 바쁘면 clone 갱신이 미뤄집니다. 그동안 시작하는 항목은 이전 main의 실행기 스크립트로 돕니다(작업 사본은 실행기가 최신 main으로 만듭니다).
- 실제 확인(재설치, Spec 승격·티켓·수리 각 1건과 2슬롯 병렬)은 루프를 다시 돌린 뒤에 합니다.
