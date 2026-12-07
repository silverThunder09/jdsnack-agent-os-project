# Work Start Checkpoint

## Target Spec
- .agent-os/archive/specs/2026-12-05-jobkorea-rsc-detail-iframe

## Risk Level
- High-risk: 외부 URL 수집 경로에 상세 문서 탐색을 추가한다. SSRF 경계는 기존 검증을 그대로 재사용한다.

## Change Scope
- `backend/src/main/java/com/jdsnack/jd/JdFetchService.java`의 잡코리아 상세 문서 탐색, 잡코리아 fixture와 테스트.
- 프론트, API 계약, 다른 출처 어댑터, CI·배포 설정은 제외한다.

## Read Scope
- AGENTS.md, `backend/src/main/java/com/jdsnack/jd/`, `backend/src/test/java/com/jdsnack/jd/`, 잡코리아 fixture, 이 spec.

## Do Not Read
- archive 전체(잡코리아 어댑터 archive spec 제외), node_modules, build, dist, .git.

## Test Plan
- TC-01~TC-08 단위·mock 테스트, `./gradlew test`.
- 실제 URL(50123075) 로컬 e2e: JD 불러오기와 분석 완료, 서버 User-Agent 응답 구조 확인.

## PR Scope
- #292 잡코리아 RSC 상세요강 추출 버그 하나와 직접 연결된 코드·fixture·테스트·spec 상태 갱신.
