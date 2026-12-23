# 문서 생명주기

## 목적

문서를 한번 쓰고 버리는 것이 아니라, 기능의 생애주기와 함께 유지하기 위한 규칙입니다.

## 문서 단계

### 1. 초안

- 아이디어 또는 기능 초안
- 아직 구현 시작 전
- 보통 `requirements.md` 또는 `shape.md` 수준

### 2. 활성

- 현재 구현 중인 기능 문서
- `requirements`, `acceptance-criteria`, `test-scenarios`, `traceability`를 갖춘 상태
- `specs/` 아래의 Spec 경로에 위치합니다. 자동 승격은 큐에 경로가 없으면 `specs/<slug>/`를 씁니다.
- `active_specs`와 실행 큐의 `active` 상태에 같은 Spec 집합을 유지합니다. 활성 Spec은 최대 두 개이며, 전환 상태에서는 0개를 허용합니다. [ADR-037](../adr/adr-037-parallel-feature-dispatch.md)
- 실행 큐의 정본은 `.agent-os/product/spec-queue.json`입니다. `spec-backlog.md`는 사람이 읽는 후보 설명과 시작조건을 제공하고, 큐는 우선순위·상태·기계적으로 판정할 수 있는 승격조건을 보관합니다.
- 다중 티켓 Feature Spec은 `plan.md`에 `T1…Tn`의 상태·의존성·완료 조건과 `paths:`를 둡니다. 예상 경로에는 같이 갱신할 계획서와 추적성 문서를 포함합니다. 자동화는 각 Spec에서 의존성이 완료된 준비 티켓을 한 번에 하나 선택합니다.
- 티켓 PR이 머지되면 같은 Feature Spec의 티켓 상태와 traceability를 갱신하고, 다음 준비 티켓으로 진행합니다. 티켓 완료만으로 Spec을 archive하지 않습니다.
- 승격 PR은 완료된 Spec 한 건을 `.agent-os/archive/specs/`로 옮기고 해당 색인과 큐 항목을 갱신할 수 있습니다. 실행기는 다른 활성 Spec과 큐 항목을 보존했는지 먼저 확인합니다. 저장소 Markdown에서 이동한 Spec을 가리키는 상대 링크의 경로만 실행기가 보존 예외로 갱신하고 문서 하네스를 실행합니다. [승격 회귀 테스트 TC-03](../../scripts/loop-execute-test.sh)은 기존 활성 Spec의 링크 복구와 본문 변경 차단을 검증합니다.
- 유효 슬롯과 활성 자리가 남으면 자율 루프가 큐의 첫 번째 eligible 후보를 평가합니다. 승격은 한 번에 하나씩 진행하며, 새 Spec이 `main`에 반영되면 T1을 배정할 수 있습니다.
- 시작조건이 사람의 제품 판단이나 외부 신호를 요구하면 해당 후보를 추측해 승격하지 않고 `needs-human`으로 알립니다. `product-signal:*` Issue 라벨은 검증된 외부 신호로 큐의 조건을 해제합니다.

### 3. 안정화

- 구현 완료 후 기준 문서로 유지되는 상태
- API/UI 계약이 실제 구현과 일치

### 4. 보관

- 더 이상 활성 변경 대상이 아님
- 이전 계획, 폐기된 방향, 완료된 일정표 등을 보관
- 기능 폴더의 `archive/` 또는 추후 공용 `archive/`로 이동

## 문서 갱신 규칙

- 요구사항 변경 시:
  - `requirements.md`
  - `acceptance-criteria.md`
  - `traceability.md`
- API 변경 시:
  - `api-spec.md`
  - 필요 시 `test-scenarios.md`
- UI 흐름 변경 시:
  - `ui-spec.md`
  - 필요 시 `test-scenarios.md`
- 표준 변경 시:
  - `standards/` 하위 문서
  - 영향 받는 활성 spec의 참조 링크

## 문서 신선도 규칙

- 활성 기능 spec은 마지막 수정일을 유지합니다.
- 문서가 실제 구현과 다르면 구현이 아니라 문서가 먼저 부정확한 상태로 간주됩니다.
- 문서 드리프트가 반복되면 수동 리뷰가 아니라 표준 규칙으로 승격합니다.

## 최소 문서 세트

새 기능은 최소 아래 문서 없이 시작하지 않습니다.

- `requirements.md`
- `acceptance-criteria.md`
- `test-scenarios.md`
- `traceability.md`

다중 티켓 Feature Spec에는 `plan.md`도 포함하며, 각 티켓은 독립 PR·검증 결과를 남깁니다.

## 레거시 문서 처리

- 기존의 상세 문서는 당장 삭제하지 않습니다.
- 대신 `.agent-os/archive/specs/`로 이동하고, 필요한 경우 `레거시 상세 문서`로 표시합니다.
