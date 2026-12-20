# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | ui-spec.md | T1 |
| REQ-03 | AC-03 | TC-03 | api-spec.md | T2 |
| REQ-04 | AC-04 | TC-04 | api-spec.md | T2 |
| REQ-05 | AC-05 | TC-05 | api-spec.md | T3 |
| REQ-05 | AC-06 | TC-06 | api-spec.md | T3 |
| REQ-06 | AC-07 | TC-07 | requirements.md | T1, T2, T3 |
| REQ-06 | AC-08 | TC-08 | ui-spec.md | T1, T2, T3 |

## 검증 기록

- T1 (AC-01, TC-01): Windows 러너 지정, trusted main 및 Actions 토큰 권한, 이벤트 작성자 조건, native 도구 확인·LF·UTF-8·경로 변환, 큐 이슈 링크를 반영했습니다. `scripts/workflow-ci-test.sh`의 Ruby workflow 계약과 `scripts/loop-dispatcher-test.sh`의 이벤트, 누락 도구, trusted marker 회귀를 추가했습니다.
- T1 (AC-07, TC-07): Ruby workflow 계약 및 전체 YAML 파싱, PowerShell 도구 탐색 step 구문, `python3 scripts/autonomous_spec_loop.py validate`, Windows 네이티브 Python의 결정 엔진 `decide` 및 fake-gh 이슈 등록·UTF-8 marker·jq LF 출력, `python3 scripts/check-ai-readiness.py`는 통과했습니다. T1 변경 경로·계획 상태·PR 본문 제목도 정적으로 검증했습니다. Git Bash 시작 시 Win32 error 5, WSL 시작 시 E_ACCESSDENIED가 발생했고 샌드박스 밖 재시행 승인이 반환되지 않아 `scripts/workflow-ci-test.sh` 전체와 디스패처 셸 fixture 실행은 미확인입니다.
- T1 게시 전 검사 (AC-07, TC-07): `scripts/autonomous-spec-loop-test.sh`에서 Codex 실패 모의 실행이 기대한 종료 코드 42 대신 1을 반환했습니다. 2슬롯 워커의 상속 환경에서 `run_codex`가 앞에 추가하는 `--add-dir`가 fixture의 고정 인자 검사를 실패시키는 경로를 확인했습니다. 테스트 시작 시 `JDSNACK_LOOP_SLOTS`를 해제하여 기존 단일 슬롯 fixture 환경을 격리하고 종료 코드·토큰 사용량 등 기존 검증을 유지했습니다. 수정 후 `python -X utf8 scripts/check-ai-readiness.py` 및 `python -X utf8 scripts/autonomous_spec_loop.py validate`는 통과했습니다. 셸 테스트 재실행은 Git Bash/WSL 시작 권한 오류와 샌드박스 밖 실행 요청 실패로 미확인입니다.
- ADR과 결정 색인을 작성했습니다. `scripts/pr-contract-test.sh` 및 해당 회귀 테스트는 자동화 Spec과 `.agent-os/standards/index.yml`의 동시 변경을 반려하므로 표준 색인 등록은 별도 문서 PR 대상으로 남깁니다.
- T1 (AC-08, TC-08): Issue 기준 주 약 1,330분, 목표 약 800분 이하. 성공 203·실패 1·취소 33 run으로 Issue의 237회와 대조했고 성공 job 3개 표본은 각 1분입니다. Issue 절감 가설 236분 적용 시 1,094분(목표 +294분), 후속 가설 100~200분 및 160분 반영 시 734~834분입니다. 전체 취소 run의 실제 실행 여부 및 총 실행 초는 미집계입니다. [ADR-039](../../adr/adr-039-ci-hosted-runner-minutes.md)에 근거를 기록했습니다.

## 운영 검증 기록

- T1 이전 GitHub-hosted 표본: [run 50222824931](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50222824931) 생성 04:11:49Z, job 04:12:09~04:12:21Z (대기 20초/실행 12초), [run 50220543835](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50220543835) 생성 03:53:34Z, job 03:53:41~03:53:58Z (7초/17초), [run 50218488964](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50218488964) 생성 03:36:56Z, job 03:36:59~03:37:06Z (3초/7초). 모두 2026-12-18 UTC 성공 run이며 run 생성 시각을 원 이벤트 대리 값으로 사용했습니다.
- 2026-12-20 KST 조회에서 `jdsnack-windows-jeg`는 온라인·busy였습니다. 기존 [PR Feedback Detector run 50555180276](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50555180276)은 동일 러너에서 2026-12-19 23:42:40Z 생성, job 23:42:59~23:43:24Z 성공(대기 19초/실행 25초)으로 확인했습니다. 디스패처의 경쟁 지연은 이 표본으로 판단할 수 없습니다.
- T1 (AC-02, TC-02): 변경된 Windows 디스패처의 실제 큐 등록 run·이슈 링크, 대기·실행 시간 및 유휴/경쟁 상태는 trusted main 반영 후 [운영 절차](../../operations/loop-worker.md#windows-디스패처-운영-검증)에 따라 기록합니다. 현재 미측정입니다.
- Router 통합의 실제 PR check와 review/feedback 실행, main publish 및 수동 검증 실행 링크는 미확인입니다.
- [운영 검증](test-scenarios.md#운영-검증과-과금-추정)에 따라 티켓 구현 및 main 반영 후의 증거, 절감 추정 및 관측값을 여기에 추가합니다.
