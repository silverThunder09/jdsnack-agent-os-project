# 테스트 시나리오

기존 [Workflow CI](../../../../scripts/workflow-ci-test.sh), 디스패처 테스트(#631 이후 `scripts/loop-queue-test.sh`), [Router 테스트](../../../../scripts/pr-ci-router-test.sh), [리뷰 workflow 테스트](../../../../scripts/codex-branch-review-workflow-test.sh), 피드백 workflow 테스트(#624 이후 `scripts/loop-feedback-scan-test.sh`)를 사용해 새 계약과 회귀를 검증합니다.

| ID | 실행 | 기대 결과 |
|---|---|---|
| TC-01 | Windows Git Bash의 실제 runner 환경에서 명령 해석(Python 실행 파일·경로, gh·jq, 날짜·base64, CRLF 처리 등)을 검증합니다. fixture로 승인된 main push·수동·Issue·댓글 이벤트와 미승인 작성자, 슬롯 부족, 중복/충돌, 의존성 누락을 재현하고 workflow의 권한·timeout·concurrency·checkout을 검사합니다. | 큐 선택·trusted marker 저장 및 기존 `no_action`/`needs_human` 결과가 보존됩니다. 미승인 job 실행과 Codex 호출은 없고 활성 디스패처의 중간 취소도 없습니다. |
| TC-02 | trusted main에 반영된 디스패처의 실제 run/job 메타데이터와 생성한 작업 항목을 확인합니다. 유휴 및 리뷰·실제 URL E2E 점유 상태의 실행을 관찰하여 원 이벤트 시각, run 생성, job 시작·종료 시각을 기록합니다. | 실제 runner 이름, 성공 결론, `loop:queued` 기록 링크와 대기·실행 시간(초)이 확인됩니다. 경쟁으로 진행이 지연되는 경우 기존 [루프 워커 운영 문서](../../../operations/loop-worker.md)에 별도 러너 인스턴스, 전용 라벨, shared runner와의 배정 구분, 검증 및 복구 절차가 있습니다. 관측하지 못한 경쟁 상태는 미측정으로 기록합니다. |
| TC-03 | 동일 경로의 일반 PR과 backend/frontend/container/docs/workflow 선택 PR을 변경 전후 비교합니다. 경로 감지 및 PR 계약의 성공·실패·누락·취소와 선택 CI 실패·취소·정상 skip을 구성하며 실제 check 이름과 gate 의존성을 검사합니다. | detect/contract 실행 job 수가 2→1로 줄고 동일 선택 결과와 기존 네 필수 check 및 자체 게이트가 보존됩니다. 예상된 skip만 성공 게이트와 양립합니다. |
| TC-04 | [CI 근거 fixture](../../../../scripts/ci-test-evidence-test.py)에서 기존 및 통합된 job 이름, 올바른 경로 artifact, 누락·다른 head/attempt·위조 출처를 검증합니다. 리뷰 성공·필수 CI 실패와 현재 head 변경을 재현하고 기존 승인·재사용·반려 감지 테스트를 실행합니다. | 검증된 항목만 출처와 연결되고 신뢰된 실행 정의·동일 head 요건이 유지됩니다. Router 성공 시 기존 리뷰, 실패 시 기존 반려 경로만 작동하고 미검증 결과를 통과로 채택하지 않습니다. |
| TC-05 | 구현 전 [브랜치 보호 검증](../../../operations/branch-protection-provisioning.md)을 수행하고 기존 main push 경로 필터와 PR Router의 검증 범위를 비교합니다. 보호된 PR 머지에 해당하는 문서 변경 및 publish 대상 변경 이벤트의 workflow/job 조건을 검사하고 반영 후 실제 main run을 확인합니다. | 세 독립 CI 자동 run과 두 중복 Container 검증 job 실행이 없으며 publish 대상 변경에서 `Publish images to GHCR`만 해당 CI 범위의 main 자동 job으로 실행됩니다. skip된 검증 job의 의존성 때문에 publish가 생략되지 않고 merge SHA에 해당하는 두 이미지 및 pull 검증 결과를 확인합니다. PR 사전 검증 범위와 strict 보호가 보존됩니다. |
| TC-06 | Backend CI, Frontend CI, Docs Harness, Container Flow 각각의 수동 트리거와 실행 job을 검증합니다. PR Router 성공/실패, 수동 main 및 Container Flow main publish 완료 이벤트를 대상으로 피드백 감지 fixture를 수행합니다. | 수동 검증의 각 테스트·build·health·smoke가 실행 가능하며 publish는 수동 실행에서 생략됩니다. 유효한 현재 루프 PR의 실패 복구만 동작하며 main 결과는 PR 반려·재실행 대상으로 여겨지지 않습니다. |
| TC-07 | 변경된 모든 workflow의 구조와 해당 티켓의 계약 테스트, 기존 Workflow CI 하위 스위트 및 `python3 scripts/check-ai-readiness.py`를 실행합니다. ADR 및 정본 링크, traceability를 검증합니다. | 새 계약과 기존 검증이 통과하고 구현 PR의 ADR·색인·운영 문서와 검증 기록이 일치합니다. |
| TC-08 | 동일 7일 기준의 job별 runner 종류와 시작·종료·횟수로 기존 및 예상 과금 분을 산출합니다. 통합 job의 예상 소요 시간과 남은 publish 등 비용을 포함해 PR에 비교표를 남깁니다. 실제 변경 후 동일 집계 방법으로 관찰 가능한 표본을 확인합니다. | 기준과 추정치 및 절감 근거, 목표 대비 차이, 실측 기간과 표본 또는 미측정 항목이 기록됩니다. |

## 운영 검증과 과금 추정

Issue의 7일 집계(2026-12-12~18)를 기준으로 사용합니다. 디스패처 237회, Router의 detect/contract/gate 각 99회, main 중복 CI 약 212분은 Issue에서 제시한 기준값이며 구현 시 조회 가능한 run/job 기록과 대조합니다. 실행된 GitHub-hosted job별 `ceil(실행 초/60)`을 합산하고 대기·미실행·self-hosted job은 제외합니다. 취소 실행은 실제 실행 시간을 기준으로 계산합니다. 통합 전 두 job 올림값의 합과 통합 후 실행 시간의 올림값 차이를 사용하므로 단순히 제거된 job 수 전체를 절감 분으로 확정하지 않습니다. publish 비용 등 잔존 job은 포함합니다. Issue의 예상 절감(A 약 236분, B 약 100~200분, C 약 160분)은 가설로 기록하며 같은 기준의 계산 결과로 갱신합니다.

실제 운영 증거에는 저장소·workflow·run/job 링크, 실행 ref/SHA, runner 이름·종류, 가능한 원 이벤트 시각과 job 시작·종료 시각을 기록합니다. 이벤트 시각을 확인할 수 없는 경우 run 생성→job 시작 대기를 대리 값으로 명시합니다. 도입 PR에서 trusted main 반영 이후에만 발생하는 결과는 [추적성](traceability.md)의 운영 확인으로 남기고 해당 PR 기록을 보완합니다. 이 과정에서 임의의 큐 생성이나 배포를 검증 성공 근거로 만들지 않습니다.
