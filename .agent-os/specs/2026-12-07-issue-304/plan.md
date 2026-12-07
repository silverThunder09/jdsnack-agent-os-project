# 분석 화면 단순화 실행 계획

- 구현 상태: `ready`
- 실행 큐 항목 `issue-304` · [Issue #304](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/304)

### T1. JD와 이력서 입력에서 기본 분석 결과까지

- 상태: `ready`
- 범위: REQ-01, REQ-02. 두 단계 입력에서 JD 적합도와 문장 첨삭을 요청하고, 결과와 내보내기·인쇄에서 JD 적합도 안에 누락 키워드를 표시한다.
- 의존성: PR #303으로 반영된 단계형 분석 입력.
- 완료 조건: AC-01~AC-03 및 TC-01~TC-04 통과. 분석 요청부터 결과 표시까지 갱신된 브라우저 시나리오를 실행한다.

### T2. 파일 텍스트 부족 경고에서 복구까지

- 상태: `pending`
- 범위: REQ-03. 서버 검증과 업로드 단계의 경고를 연결하며 파일 교체와 텍스트 직접 입력으로 분석을 재개할 수 있게 한다.
- 의존성: T1.
- 완료 조건: AC-04 및 TC-05~TC-06 통과. 실패한 파일 검증에 한도 차감·제공자 호출·이력 생성이 없음을 확인한다.

### T3. 기존 이력 열람 호환

- 상태: `pending`
- 범위: REQ-04. 과거 분석 결과를 포함한 이력 상세가 기존 권한 경계를 거쳐 열린다.
- 의존성: T2.
- 완료 조건: AC-05 및 TC-07 통과. 저장된 기존 결과와 소유권 경계의 회귀를 확인한다.

### T4. 사용자 품질 카드 제거와 관리자 정보 확인

- 상태: `pending`
- 범위: REQ-05. 사용자 품질 카드를 제거하고 관리자 비용·호출 및 품질 데이터 표시를 검증한다.
- 의존성: T3.
- 완료 조건: AC-06~AC-07 및 TC-08~TC-09 통과. 품질 데이터의 실제 제공 여부와 관리자 화면에서 검증한 상태를 PR에 기록한다. 전체 수용 기준 결과를 [추적성](traceability.md)에 반영하고 완료 PR에서 Issue #304와 연결한다.

## 공통 검증

- 백엔드 테스트·빌드(`./gradlew test bootJar`), 프론트 lint·테스트·빌드(`npm run lint`, `npm test`, `npm run build`)와 `npm run test:e2e`를 각 프로젝트 디렉터리에서 실행한다.
- [하네스 표준](../../standards/codex-harness.md)에 따라 Compose를 재빌드·재실행하고 컨테이너 상태, health, smoke를 확인한다. [브라우저 smoke](../../operations/browser-smoke-checks.md)에서 모의 응답과 실제 연동 결과를 구분한다.
- [문서 검증](../../../scripts/docs-harness.sh) 및 `python3 scripts/check-ai-readiness.py`를 실행하고 티켓별 검증 결과를 추적성에 기록한다. 테스트 결과를 바탕으로 다음 티켓을 준비한다.
