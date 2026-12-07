# 실행 계획

- 구현 상태: `ready`
- 활성화: 개발자 요청("스펙 올리자")으로 추가·활성화. 머지되면 자동 루프가 T1을 Codex에 디스패치한다.
- 출처: Issue #292

### T1. 잡코리아 RSC payload 상세 문서 탐색

- 상태: `ready`
- 범위: REQ-01~REQ-04. `JdFetchService.tryJobKoreaDetail`에 RSC payload 상세 주소 탐색과 기존 검증 재사용, 새 fixture(`jobkorea-rsc-main.html`, 상세 문서)와 회귀 테스트.
- 의존성: 없음.
- 완료 조건: AC-01~AC-07과 TC-01~TC-09, `cd backend && ./gradlew test`, 실제 URL e2e 결과를 PR 본문에 기록. PR 본문에 `Closes #292`를 넣는다.
- 로컬 구현과 검증 결과는 [추적성](traceability.md#t1-검증-결과)에 기록한다. 브라우저·Compose 검증과 PR 기록은 완료 조건으로 남아 있다.
