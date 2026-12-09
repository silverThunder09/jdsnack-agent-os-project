# JD 적합도는 주요업무 매칭 중심으로 보여 주고 합격률 %를 쓰지 않는다

```yaml
id: adr-031-jd-fit-by-main-duties
status: accepted
risk: Medium
author: Claude
approved_by: 개발자 (2026-12-08)
related_issues: "#329, #400, #412"
```

## Context

기존 JD 적합도는 점수와 강점·Gap 몇 줄뿐이라 내용이 적었습니다. 채용 담당자는 지원자가 실제 업무를 해 봤는지를 보고, 지원자도 공고에서 기술 스택보다 주요업무와 우대사항을 먼저 봅니다.

## Decision

- 공고 본문을 주요업무, 자격요건(필수), 우대사항, 기술 스택, 기본 조건(고용형태·경력·근무지·마감일)으로 나눕니다.
- 주요업무 항목마다 `해 봤음 | 비슷함 | 근거 없음` 판정과 이력서 원문 인용(실제 이력서에 있는 문장인지 검증), 한 줄 조언을 붙입니다.
- 화면 순서: 한 줄 판정(업무 기준) → 주요업무 매칭 → 우대사항 → 필수요건·기술 스택(접어서, 미달만 경고).
- 한 줄 판정은 점수가 아니라 개수 기준입니다(예: "주요업무 6개 중 3개는 해 본 일이에요"). 합격 가능성 % 같은 예측은 쓰지 않습니다. 종합 점수는 요약으로만 둡니다.

## Alternatives considered

- 기술 스택 일치율 중심: 실제 채용 판단 기준과 거리가 있습니다.
- 합격률 % 예측: 근거 없는 수치를 사용자에게 보여 주게 됩니다.

## Consequences

- 백엔드 응답 확장이 필요하며 [#329](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/329) Spec으로 진행합니다(T1 PR #400, T2 PR #412 머지).
- 채용 예측성 문구를 걸러내는 필터의 한계는 [#419](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/419)에서 다룹니다.
