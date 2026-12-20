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
- T2 (AC-03~AC-04, TC-03~TC-04): `scripts/pr-ci-router-test.sh`에 통합 job 구성·결과 바인딩 및 실제 Gate의 32개 경로 조합, 실패·취소·누락·부적절한 skip fixture를 추가했습니다. `python -B -X utf8 scripts/ci-test-evidence-test.py -q` 13개 통과(종료 코드 0). 현재/이전 trusted 정의, 잘못된 blob·step·attempt·artifact 출처, 통합 artifact 생성에 대한 회귀를 포함합니다. `pwsh -NoProfile -File scripts/complete-review-approval-contract-test.ps1 -Workspace .`, `scripts/review-backend-fallback-contract-test.ps1`, `scripts/reuse-pr-review-test.ps1`는 각각 통과했습니다.
- T2 (AC-07, TC-07): Ruby로 전체 workflow YAML, 전후 경로 필터/출력/check 이름과 2→1 통합, Router 구조 assertion 및 Ruby fixture 구문을 검증했습니다. `python -B -X utf8 scripts/check-ai-readiness.py`, `python -B -X utf8 scripts/autonomous_spec_loop.py validate`, `git diff --check`는 통과했습니다. `scripts/pr-ci-router-test.sh`와 `scripts/workflow-ci-test.sh` 실제 셸 실행은 Git Bash Win32 error 5로 시작 실패했고 샌드박스 밖 명령 실행 요청이 실패했습니다. 실제 Gate shell fixture, 리뷰·피드백 workflow 및 전체 셸 회귀는 실행기 CI에서 확인해야 합니다.
- T2 전체 회귀: `cd backend && gradlew.bat test --quiet` 종료 코드 0, 53개 스위트 511개 테스트 중 실패·오류 0, 기존 조건에 따른 skip 4개. daemon 종료 지연을 `gradlew.bat --stop`으로 해소하고 원래 명령 종료 코드 0을 확인했습니다. `cd frontend && npm ci --quiet --no-progress`, `npm run lint -- --quiet`도 종료 코드 0으로 통과했습니다. 기본 `npm test`는 fork worker의 EPERM으로 실행 실패했고 샌드박스 밖 실행 요청은 실패했습니다. 전체 `npm test -- --pool=threads --reporter=dot`는 177개 중 164개 통과, 13개 실패(7개 파일)였습니다. 실패 파일만 `--maxWorkers=1`로 재실행한 결과 6개 파일 통과, `App.test.tsx` 7개 타임아웃(94개 중 87개 통과)을 확인했습니다. 마지막 실패 파일만 `npm test -- --pool=threads --maxWorkers=1 --testTimeout=20000 --reporter=dot src/App.test.tsx`로 재실행해 45개 전부 통과(종료 코드 0)했습니다. 테스트 코드·설정을 변경하지 않고 분할 재실행으로 전체 22개 파일 177개 테스트의 통과를 확인했습니다.

## 운영 검증 기록

- T1 이전 GitHub-hosted 표본: [run 50222824931](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50222824931) 생성 04:11:49Z, job 04:12:09~04:12:21Z (대기 20초/실행 12초), [run 50220543835](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50220543835) 생성 03:53:34Z, job 03:53:41~03:53:58Z (7초/17초), [run 50218488964](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50218488964) 생성 03:36:56Z, job 03:36:59~03:37:06Z (3초/7초). 모두 2026-12-18 UTC 성공 run이며 run 생성 시각을 원 이벤트 대리 값으로 사용했습니다.
- 2026-12-20 KST 조회에서 `jdsnack-windows-jeg`는 온라인·busy였습니다. 기존 [PR Feedback Detector run 50555180276](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50555180276)은 동일 러너에서 2026-12-19 23:42:40Z 생성, job 23:42:59~23:43:24Z 성공(대기 19초/실행 25초)으로 확인했습니다. 디스패처의 경쟁 지연은 이 표본으로 판단할 수 없습니다.
- T1 (AC-02, TC-02): trusted main `818432411cae0e164b9d2634da1102cd5aea3c5c`의 [run 50558356278 / job 156002888217](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50558356278/job/156002888217)은 `jdsnack-windows-jeg`에서 2026-12-20 00:16:33Z 생성, 00:16:41Z 시작, 00:17:33Z 종료로 성공했습니다. run 생성 기준 대기 8초, 실행 52초, `enqueued` 로그 00:17:19Z 및 [작업 이슈 #596](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/596)의 `loop:queued` 라벨 00:17:12Z를 확인했습니다. 동일 run에서 작업 경로 충돌로 인한 `no_action`도 기록됐습니다. 이는 러너 점유 시간 측정과 별개이며 유휴/경쟁 상태 비교는 미측정입니다.
- T2 (AC-03, TC-03): main 보호 API에서 `strict=true`, 필수 check `Validate Agent OS docs`, `Test and build backend`, `Build backend container`, `Test and build frontend` 및 필수 승인 수 0을 확인했습니다. 기존 Router의 경로 출력과 check 이름을 보존하고 `detect`/`pr_contract`를 통합했습니다. 선택된 CI 성공, 미선택 CI 정상 생략 및 통합 job 성공을 각각 요구합니다.
- T2 (AC-08, TC-08): 전환 전 [경로 감지 job](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50557342600/job/155999646661) 2026-12-20 00:05:49~55Z(6초), [PR 계약 job](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50557342600/job/155999714765) 00:06:02~07Z(5초)는 각 1분으로 합계 2분입니다. 7일 기준 99회씩의 198분에서 통합 job 99회 × 1분(60초 이하 가정)인 99분으로 감소한다고 추정합니다. 기준 1,330분에서 T1 236분 및 T2 99분을 제외하면 995분(목표 +195분), T3 예상 160분까지 적용하면 835분(목표 +35분)입니다. 12~18일 기준 건수에 이후 표본을 적용했으며 실제 통합 시간과 전체 주간 분포·절감분은 미측정입니다. [ADR-039](../../adr/adr-039-ci-hosted-runner-minutes.md) 참조.
- Router 통합의 실제 PR check와 review/feedback 실행, main publish 및 수동 검증 실행 링크는 미확인입니다.
- [운영 검증](test-scenarios.md#운영-검증과-과금-추정)에 따라 티켓 구현 및 main 반영 후의 증거, 절감 추정 및 관측값을 여기에 추가합니다.
