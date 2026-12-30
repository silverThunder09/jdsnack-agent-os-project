# 화면은 Montage 디자인 시스템을 기준으로 하고 높이를 고정한다

```yaml
id: adr-030-montage-design-system
status: superseded
superseded_by: adr-061-confirmed-app-web-mockup
risk: Medium
author: Claude
approved_by: 개발자 (2026-12-08 시안 확정, 2026-12-09 화면 높이 결정)
related_issues: "#330, #346"
```

## Context

기존 화면은 보라색 그라디언트, 영문 대문자 라벨 같은 자체 스타일이었습니다. 리디자인 시안을 여러 방향(자체 스타일, 금융 앱 계열, 초록 포인트 등)으로 비교했지만 개발자는 "AI가 만든 티"가 나거나 특정 서비스를 그대로 닮은 스타일을 원하지 않았습니다.

## Decision

- 공개 디자인 시스템 Montage를 화면 기준으로 삼습니다. 토큰(색·글자·간격)과 컴포넌트 규칙은 [#330 Spec](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/346)의 ui-spec을 따릅니다. 포인트 색은 개발자가 정하기 전까지 차콜을 씁니다.
- 글자 색은 배경 대비 4.5:1 이상이 되도록 글자용 진한 색 토큰을 따로 둡니다.
- 모든 화면 높이를 고정합니다(데스크톱 1280×800, 폰 390×844 기준). 헤더와 아래 버튼 줄은 고정하고 본문 영역만 안에서 스크롤합니다. 페이지 전체의 긴 스크롤은 쓰지 않습니다.
- 분석 결과는 JD 적합도 → 문장 첨삭 → 면접 예상 질문 순서의 탭이고, 첨삭은 새 창, 면접 예상 질문은 팝업으로 엽니다.

## Alternatives considered

- 자체 스타일 유지·다듬기: 개발자가 일관성과 "AI 티"를 이유로 거부했습니다.
- 다른 공개 디자인 시스템: 특정 앱과 너무 닮아 보이거나 포인트 색이 다른 AI 제품을 연상시켜 제외했습니다.
- 긴 단일 페이지 스크롤: 결과 항목이 많아지면 탐색이 어렵습니다.

## Consequences

- 구현은 [#330](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/330) Spec(T1~T6)으로 진행하며 [ADR-031](adr-031-jd-fit-by-main-duties.md)의 백엔드 확장(#329)에 의존합니다.
- 이슈·PR 제목에는 디자인 시스템 제공 회사 이름을 쓰지 않습니다.
