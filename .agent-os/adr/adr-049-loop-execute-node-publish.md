# ADR-049 Node 작업 실행기와 게시 검증 통합

- 상태: `accepted`
- 결정일: 2026-12-21
- 근거: [ADR-048](adr-048-loop-run-node-runner.md), [PR #628](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/628)

## 맥락

6a에서 PC 워커를 WSL Node.js로 바꾸었으나 항목 실행과 게시를 각각 `autonomous-spec-loop.sh`와 `publish-codex-branch.sh`에 맡겼습니다. 6b는 이 두 책임을 한 항목 실행 프로세스에 통합합니다.

## 결정

- `loop-run.mjs`는 슬롯과 GitHub 작업 상태를 계속 관리합니다. 각 항목은 `loop-execute.mjs`의 별도 Node 프로세스에서 실행하여 한 슬롯의 빌드나 모델 실행이 다른 슬롯을 막지 않습니다.
- 새 실행기는 신뢰된 결정 파일에 따라 작업 사본 생성, 구현·Spec 승격·수리, 커밋, 검증, 게시를 처리합니다. 보존 사본은 같은 실행기의 `--resume-worktree`로 재검증합니다.
- 게시 기능은 실행기 안에서 호출합니다. 최신 main, 현재 HEAD, 로컬 PR 계약, 변경 기반 재검증, create-only 원격 보호 및 게시 SHA 대조를 유지합니다. `--publish`로 독립 회귀 테스트도 실행할 수 있습니다.
- Codex 실행 장애에 따른 Claude 구현 폴백 및 Claude PR 리뷰 장애에 따른 Codex 읽기 전용 폴백 정책은 그대로 적용합니다. 전송 방식 app-server 시작 실패 시 exec로 전환하는 계약도 유지합니다.
- 7단계 전까지 `-Runner bash`로 돌아갈 수 있도록 기존 실행기 및 게시기를 보존합니다. 신규 경로와 기존 경로는 동일한 격리 fixture로 검증합니다.
- 배수 회귀 테스트는 `--loop-home`으로 자신의 fixture 프로세스만 정지합니다. 실제 설치의 배수 동작은 기존과 같습니다.

## 검증 범위

- 구현, bug, 수리, Spec 승격, 계획서 정리, 사본 복구, 게시 실패·재시도, 두 슬롯 및 기존 리뷰/승인 경계를 검증합니다.
- 운영 스크립트·계약 테스트·CI 및 운영 문서에 한정한 통합 변경입니다. 제품 코드나 활성 Spec에는 변경이 없습니다. 실행기와 게시기를 같은 PR에서 연결해야 중간 상태 없이 전환할 수 있어 변경 줄 수가 일반 범위 한도를 넘을 수 있습니다.
- 실제 워커 설치 및 실행 확인은 머지 이후 별도 운영 검증에서 수행합니다.
