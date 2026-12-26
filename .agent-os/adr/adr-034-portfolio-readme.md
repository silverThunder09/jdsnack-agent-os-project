# README는 포트폴리오형으로 쓰고 개발 세부는 분리한다

```yaml
id: adr-034-portfolio-readme
status: superseded
superseded_by: adr-057-readme-run-first
risk: Light
author: Claude
approved_by: 개발자 (2026-12-10 결정)
related_issues: "#454"
```

## Context

README는 PR #451로 main 기준 내용을 갖췄지만 119줄 중 절반 이상이 API 목록, 환경 변수, 루프 운영 규칙이었습니다. 저장소를 처음 여는 사람, 특히 채용 담당자는 서비스가 무엇을 하는지와 AI 에이전트로 어떻게 개발하는지를 찾기 어려웠습니다.

## Decision

- README의 독자는 처음 보는 사람(채용 담당자 포함)으로 정합니다.
- README에는 한 줄 소개와 링크, 핵심 기능, 개인정보 원칙, 아키텍처 그림, AI 에이전트 개발 방식과 운영 중 고친 문제, 기술 스택, 빠른 실행만 둡니다.
- API 목록, 환경 변수, 테스트·배포 명령, 저장소 구조, 개발 원칙, 자동화 세부 규칙은 `docs/development.md`로 옮깁니다.
- 자동화 규칙의 정본은 그대로 `.agent-os/operations/`이며 README와 개발 가이드는 요약과 링크만 둡니다.

## Alternatives considered

- 서비스 소개형: 사용자에게는 짧지만 이 저장소의 핵심인 에이전트 개발 방식이 드러나지 않습니다.
- 개발자 온보딩형(기존 틀 정리): 기여자에게는 편하지만 이 저장소의 기여자는 사실상 에이전트이고, 에이전트는 `AGENTS.md`부터 읽습니다.
- 짧은 README + 상세 문서: 분리 방식은 같지만 README가 너무 짧아 포트폴리오로서 설명이 부족합니다.

## Consequences

- 새 API·환경 변수는 `docs/development.md`에 적고, README는 기능이나 개발 방식이 바뀔 때만 고칩니다.
- README의 "운영하며 고친 문제" 표는 근거 이슈·PR 링크가 있는 사례만 씁니다.
