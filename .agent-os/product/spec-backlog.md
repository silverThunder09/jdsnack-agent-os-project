# JDSnack 후보 백로그

이 문서는 다음 기획 후보의 사람이 읽는 설명을 관리합니다. 실행 상태·우선순위·자동 승격 조건의 정본은 [`spec-queue.json`](spec-queue.json)입니다.

## 현재 active Feature Spec

현재 구현 중인 Spec은 없습니다.

## 최근 완료 Feature Spec

- 완료된 **JD 수집 결과 기록과 관리자용 사이트별 성공률 조회**는 [Spec](../archive/specs/issue-584/requirements.md)에 보관합니다(Issue #584).
- 완료된 **GitHub-hosted 러너 과금 분 절감**은 [Spec](../archive/specs/issue-582/requirements.md)에 보관합니다(Issue #582).
- 완료된 **에이전트 추천함 목록·상세와 여러 건 처리**는 [Spec](../archive/specs/2026-12-16-issue-510-511/requirements.md)에 보관합니다(Issue #510·#511).
- 완료된 **에이전트 추천함과 공고 인입**은 [Spec](../archive/specs/2026-12-15-issue-504/requirements.md)에 보관합니다(Issue #504).
- 완료된 **분석 기록 메뉴와 API 제거**는 [Spec](../archive/specs/issue-583/requirements.md)에 보관합니다(Issue #583).
- 완료된 **리뷰어에게 현재 PR의 CI 테스트·E2E 실행 근거 전달**은 [Spec](../archive/specs/issue-507/requirements.md)에 보관합니다(Issue #507).
- 완료된 **루프 PR의 필수 CI 실패를 같은 브랜치에서 자동 수정**은 [Spec](../archive/specs/issue-508/requirements.md)에 보관합니다(Issue #508).
- 완료된 **update-branch 후 이전 PR 리뷰 재사용**은 [Spec](../archive/specs/issue-471/requirements.md)에 보관합니다(Issue #471).
- 완료된 **디스패처의 Feature 티켓 병렬 배정**은 [Spec](../archive/specs/2026-12-15-issue-470/requirements.md)에 보관합니다(Issue #470).
- 완료된 **자율 루프 워커의 병렬 실행 슬롯**은 [Spec](../archive/specs/2026-12-14-issue-469/requirements.md)에 보관합니다(Issue #469).
- 완료된 **모바일 공고 링크 수집과 이미지 OCR**은 [Spec](../archive/specs/2026-12-14-issue-465/requirements.md)에 보관합니다(Issue #465).
- 완료된 **분석·면접·JD 이미지 OCR의 AI 사용 한도**는 [Spec](../archive/specs/2026-12-12-issue-463/requirements.md)에 보관합니다(Issue #463).
- 완료된 **전체 화면 디자인 개편 (데스크톱·폰, 관리자 포함)**은 [Spec](../archive/specs/2026-12-08-issue-330-montage-redesign/requirements.md)에 보관합니다(Issue #330).
- 완료된 **JD 적합도 주요업무 중심 매칭**은 [Spec](../archive/specs/2026-12-08-issue-329/requirements.md)에 보관되어 있습니다(PR #429, Issue #329).
- 완료된 **분석 화면 단순화**는 [Spec](../archive/specs/2026-12-07-issue-304/requirements.md)에 보관되어 있습니다(PR #319·#336·#341, Issue #304).
- 완료된 **잡코리아 RSC 상세요강 iframe 추출**은 [archive](../archive/specs/2026-12-05-jobkorea-rsc-detail-iframe/)로 이동했습니다(PR #300, Issue #292).
- 완료된 **AI 비용·호출 로그 관리자 대시보드**는 [archive](../archive/specs/2026-12-03-ai-cost-admin-dashboard/)로 이동했습니다(PR #290, Issue #263).
- 완료된 **분석 입력 및 결과 화면 디자인 개선**은 [archive](../archive/specs/2026-11-27-ui-redesign/)로 이동했습니다(PR #246, 무저장 전환 REQ-04는 PR #251).
- 완료된 **원티드 JD Source Adapter**는 [archive](../archive/specs/2026-11-27-wanted-jd-adapter/)로 이동했습니다(PR #244).
- 완료된 **JobKorea JD adapter**는 [archive](../archive/specs/2026-09-18-jobkorea-jd-adapter/)로 이동했습니다(T1~T3·전체 수용 기준 검증 완료).
- 완료된 **AI 호출량·비용 제한**은 [archive](../archive/specs/2026-09-16-ai-usage-cost-limit/)로 이동했습니다(PR #205·#208).
- `analysis-progress-feedback`는 PR #194에서 완료되었고 [archive](../archive/specs/2026-09-15-analysis-progress-feedback/)로 이동했습니다.
- 분석 시작 후 결과 화면으로 먼저 전환되어 사용자가 전체 분석의 진행 여부를 알기 어려운 문제를 해결합니다.
- 백엔드 진행률 스트리밍·비동기 worker·가짜 퍼센트는 이번 범위에 포함하지 않고, 브라우저가 실제로 알고 있는 요청 상태만 표시합니다.
- 완료된 **AI 품질 평가와 prompt/model version**은 `.agent-os/archive/specs/2026-07-21-ai-quality-versioning/`로 이동했습니다. GitHub Issue #168(`product-signal:analysis-data`)에서 승격됐습니다.
- 이전 완료 Spec **분석 결과 리포트 내보내기**는 `.agent-os/archive/specs/2026-07-21-analysis-report-export/`에 있습니다.
- 이전 완료 Spec **ATS 점수·포맷 진단**은 `.agent-os/archive/specs/2026-07-20-ats-score-format/`에 있습니다.

## Post MVP 후보

| 후보 | 시작 조건 |
|---|---|
| RocketPunch JD adapter | JobKorea 범위와 효과를 검증한 뒤 |
| 비동기 analysis worker와 Redis | 동기 분석이 사용자 경험을 막는다고 확인된 뒤 |
| 결제 연동 — 토스페이먼츠 빌링 확정 | 요금제 도입 뒤 |
| 분석·수집 관측성과 장애 대응 | 운영 신호가 필요한 뒤 |
| 요금제·사용량 제한 — 횟수 미터링 방식 확정 | 실사용자·비용 신호 확인 뒤 (기존 "AI 호출량·비용 제한" 후보와 통합 검토) |
| 결정론적 AI 품질 평가 (quality-v1) — [ADR-021](../adr/adr-021-deterministic-ai-quality-assessment.md) | 설계는 승인 완료(2026-07-24). 품질 점수 계산과 백엔드 응답 계약 구현은 `product-signal:analysis-quality` 신호 확인 뒤 시작합니다. [ADR-023](../adr/adr-023-no-server-resume-storage.md)에 따라 새 분석 결과는 서버 DB에 저장하지 않으므로, Spec 승격 시 이 기준에 맞춰 저장 범위를 다시 정합니다. |

결정 근거: [2026-07-16 spec backlog grill decisions](../archive/research/2026-07-16-spec-backlog-grill-decisions.md)

## 승격 규칙

- 승격 절차의 정본은 [doc-lifecycle.md](../standards/doc-lifecycle.md)와 [`spec-queue.json`](spec-queue.json)입니다.
- 자동 판정 가능한 시작조건을 충족한 첫 후보는 이벤트 기반 루프가 자동 승격합니다.
- 제품 신호가 필요한 후보는 해당 `product-signal:*` 라벨이 붙은 Issue가 생길 때까지 자동으로 추측하지 않습니다.
- 실행 명령 순서: `queue select → spec generate → spec validate → T1 dispatch → ticket advance → feature complete → queue select`.
