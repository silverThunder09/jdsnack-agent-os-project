# ADR-039 GitHub-hosted 러너 과금 분 절감

- 상태: `accepted`
- 결정일: 2026-12-20
- 근거: [Issue #582](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/582)

## 맥락

비공개 저장소 전환 시 GitHub-hosted job의 분 단위 올림이 짧은 디스패처·PR 계약 검사에도 반복 적용됩니다. Issue의 2026-12-12~18 추정은 주 약 1,330분이며 목표는 주 약 800분 이하입니다.

## 결정

- T1에서 디스패처를 기존 Windows 러너 `jdsnack-windows-jeg`의 Git Bash로 옮깁니다. main checkout, Actions 토큰과 이벤트 신뢰 경계, concurrency 및 5분 제한을 유지합니다. 의존성 검사와 Windows 네이티브 명령의 LF·경로·UTF-8 처리를 적용합니다. 구현은 기존 PC 워커가 맡습니다.
- T2는 PR CI Router의 경로 감지·계약 검사를 `detect` job 하나에 통합합니다. `Validate PR contract` check, 필수 check 네 개, `PR CI Gate`와 완료 이벤트를 유지하며, 선택 CI 미실행도 게이트 실패로 처리합니다. 경로 artifact는 통합 job의 신뢰된 실행 step과 연결하고 기존 분리 정의는 고정된 trusted blob 쌍으로 해석합니다. T3는 main 중복 검증 제거와 게시·수동 검증 보존을 담당합니다.
- T3에서 세 독립 CI를 수동 실행으로 전환하고 Container Flow의 main push는 기존 경로 필터로 이미지 게시 및 SHA 태그 pull만 수행합니다. 수동 health·Compose smoke와 게시 job의 의존성을 제거하고 실행 조건을 분리합니다. PR Router 경로 선택과 strict 보호를 유지하며 PR Feedback Detector는 Router의 `pull_request` 완료 이벤트에만 연결합니다.

## 결과와 관측

- 기존 디스패처 237회 추정 중 성공 203회, 실패 1회, 취소 33회가 GitHub run 조회에서 확인됐습니다. 성공 run 세 표본의 실제 job 실행은 12·17·7초로 각 1분입니다. 취소 run의 실행 여부와 전체 실행 초는 미집계입니다.
- Issue의 디스패처 절감 가설인 약 236분을 적용하면 T1 후 주 약 1,094분(1,330−236), 목표보다 약 294분 높습니다. T2의 100~200분과 T3의 160분은 후속 가설입니다. 이 수치까지 적용한 전체 예상은 734~834분이고 800분 목표 대비 −66~+34분입니다. 실제 청구액과 변경 후 실측은 미확인입니다.
- 러너가 피드백 감지·리뷰·실제 URL E2E와 공유되므로 대기 증가 가능성이 있습니다. run 생성→job 시작, job 시작→종료 및 원 이벤트 시각을 [운영 절차](../operations/loop-worker.md#windows-디스패처-운영-검증)에 따라 기록합니다. 실제 큐 등록과 경쟁 지연은 trusted main 반영 후 [추적성](../archive/specs/issue-582/traceability.md)에 보완합니다.
- T1 반영 후 [run 50558356278](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50558356278)은 `jdsnack-windows-jeg`에서 성공했습니다. 2026-12-20 00:16:33Z 생성, 00:16:41Z 시작, 00:17:33Z 종료(대기 8초, 실행 52초) 후속 [T2 작업 이슈 #596](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/596)의 큐 라벨은 00:17:12Z에 기록됐습니다. 경쟁 상태의 대기는 미측정입니다.
- T2 변경 전 [Router run 50557342600](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50557342600)의 경로 감지 6초, 계약 검사 5초는 각각 1분으로 총 2분입니다. 통합 job이 60초 이하라는 가정에서 1분으로 줄어 표본 기준 주 99회 × 1분 = 99분을 절감합니다. 기존 두 job 합계가 198분에서 99분으로 감소하고, T1 절감 가설을 포함하면 주 약 995분(목표 +195분)입니다. T3의 가설 160분까지 적용하면 약 835분(목표 +35분)입니다. 실제 통합 job 시간·주간 분포 및 T3 결과는 미측정이며 Issue의 100~200분 가설은 이 표본으로 확정할 수 없습니다.
- T2 구현 시 main 보호 API에서 `strict=true`, 필수 check 네 개 및 필수 승인 수 0을 확인했습니다. 워크플로우 이름과 check 이름의 보존은 T2 계약 테스트에서 검증하며 실제 통합 PR 실행은 게시 후 관찰합니다.
- T2 반영 PR [#597](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/597)의 [Router run 50570886029](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50570886029)에서 통합 job 11초(1분), Workflow CI 및 PR CI Gate 성공을 확인했습니다. 기존 두 job 합계 2분과 비교한 절감 추정 99분을 유지합니다. [피드백 run 50571063821](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50571063821)은 성공했고 [리뷰 run 50571063842](https://github.com/silverThunder09/jdsnack-agent-os-project/actions/runs/50571063842)은 리뷰 job 실패로 끝났습니다. 전체 주간 통합 job 분포는 미집계입니다.
- T3 구현 전 main 보호 API에서 `strict=true`, 관리자 보호 활성, 필수 check 네 개 및 필수 승인 수 0을 재확인했습니다. 기존 main push 경로는 PR Router에서 모두 검증합니다. 2026-12-12~18 UTC main push run과 모든 job attempt를 GitHub API로 조회해 실행된 GitHub-hosted job별 올림 분을 계산했습니다.

| 기존 main job | 실행 횟수 | 과금 추정 분 | T3 이후 |
|---|---:|---:|---|
| Backend CI | 13 | 23 | 자동 중복 제거 |
| Frontend CI | 15 | 25 | 자동 중복 제거 |
| Docs Harness | 39 | 39 | 자동 중복 제거 |
| Build backend container | 19 | 37 | 자동 중복 제거 |
| Run compose smoke test | 19 | 40 | 자동 중복 제거 |
| Publish images to GHCR | 16 | 48 | 게시 유지 |
| 합계 | 121 | 212 | 164분 절감, 48분 유지 |

- Issue 기준 1,330분 − T1 가설 236분 − T2 표본 추정 99분 − T3 기존 실행 기준 164분 = 주 831분(목표 +31분, 절감 499분). 필요 시 수동 검사 실행으로 비용이 추가될 수 있고 전체 변경 후 실제 청구·주간 실행 결과는 미측정입니다. main 게시와 수동 실행의 실제 증거는 머지 후 추적성에 보완합니다.
- [결정 색인](../product/decisions.md)에 연결했습니다. 기존 PR 계약의 자동화 Spec과 표준 색인 동시 변경 제한에 따라 표준 색인 등록은 별도 문서 PR 대상으로 남깁니다.
