# README는 짧은 소개와 실행 방법을 먼저 보여 준다

```yaml
id: adr-059-readme-run-first
status: accepted
risk: Light
author: Claude
approved_by: 개발자 (2026-12-26 결정)
supersedes: adr-034-portfolio-readme
related_issues: "#675"
```

## Context

[ADR-034](adr-034-portfolio-readme.md)에 따라 README는 제품 소개와 에이전트 개발 방식을 앞세웠습니다. 개발자는 README가 제품 요구사항 문서처럼 읽히고, 실행 방법과 저장소 구조가 있는 개발 가이드가 오히려 README 같다고 판단했습니다.

## Decision

- README에는 짧은 소개와 기능별 한 줄 설명, 데모, 로컬 실행, 기본 테스트, 기술 스택, 아키텍처 그림, 저장소 구조를 둡니다.
- 에이전트 개발 방식과 운영하며 고친 문제는 `docs/agent-workflow.md`에 두고, README에는 요약과 링크만 둡니다.
- `docs/development.md`에는 API 목록, 환경 변수, 배포, 핵심 문서, 개발 원칙, 자동화 세부를 둡니다.
- 기술 스택의 빌드 도구는 프론트엔드·백엔드 기술과 나누어 적고, 디자인 토큰 기준은 적지 않습니다. 디자인 기준 자체는 [ADR-030](adr-030-montage-design-system.md)을 그대로 따릅니다.

## Alternatives considered

- ADR-034 유지: 개발 방식은 잘 드러나지만 실행 방법이 맨 끝에 있습니다.
- README와 개발 가이드를 그대로 맞바꾸기: 긴 환경 변수와 자동화 규칙이 README 앞에 옵니다.

## Consequences

- 새 API·환경 변수는 `docs/development.md`에, 운영 사례는 근거 이슈·PR 링크와 함께 `docs/agent-workflow.md`에 적습니다.
- 실행 명령, 기본 테스트, 최상위 폴더가 바뀌면 README를 고칩니다.
