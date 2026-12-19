# ADR-039 GitHub-hosted 러너 과금 분 절감

- 상태: `accepted`
- 결정일: 2026-12-20
- 근거: [Issue #582](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/582)

## 맥락

비공개 저장소 전환 시 GitHub-hosted job의 분 단위 올림이 짧은 디스패처·PR 계약 검사에도 반복 적용됩니다. Issue의 2026-12-12~18 추정은 주 약 1,330분이며 목표는 주 약 800분 이하입니다.

## 결정

- T1에서 디스패처를 기존 Windows 러너 `jdsnack-windows-jeg`의 Git Bash로 옮깁니다. main checkout, Actions 토큰과 이벤트 신뢰 경계, concurrency 및 5분 제한을 유지합니다. 의존성 검사와 Windows 네이티브 명령의 LF·경로·UTF-8 처리를 적용합니다. 구현은 기존 PC 워커가 맡습니다.
- T2는 PR CI Router의 경로 감지·계약 검사 통합 및 리뷰 근거 정합화, T3는 main 중복 검증 제거와 게시·수동 검증 보존을 담당합니다. 각 티켓의 실제 결과로 이 결정을 보완합니다.

## 결과와 관측

- 기존 디스패처 237회 추정 중 성공 203회, 실패 1회, 취소 33회가 GitHub run 조회에서 확인됐습니다. 성공 run 세 표본의 실제 job 실행은 12·17·7초로 각 1분입니다. 취소 run의 실행 여부와 전체 실행 초는 미집계입니다.
- Issue의 디스패처 절감 가설인 약 236분을 적용하면 T1 후 주 약 1,094분(1,330−236), 목표보다 약 294분 높습니다. T2의 100~200분과 T3의 160분은 후속 가설입니다. 이 수치까지 적용한 전체 예상은 734~834분이고 800분 목표 대비 −66~+34분입니다. 실제 청구액과 변경 후 실측은 미확인입니다.
- 러너가 피드백 감지·리뷰·실제 URL E2E와 공유되므로 대기 증가 가능성이 있습니다. run 생성→job 시작, job 시작→종료 및 원 이벤트 시각을 [운영 절차](../operations/loop-worker.md#windows-디스패처-운영-검증)에 따라 기록합니다. 실제 큐 등록과 경쟁 지연은 trusted main 반영 후 [추적성](../specs/issue-582/traceability.md)에 보완합니다.
- [결정 색인](../product/decisions.md)에 연결했습니다. 기존 PR 계약의 자동화 Spec과 표준 색인 동시 변경 제한에 따라 표준 색인 등록은 별도 문서 PR 대상으로 남깁니다.
