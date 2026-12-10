# 실행 계획

- 구현 상태: `completed`
- 마지막 수정일은 2026-12-09입니다.
- 범위와 완료 기준은 [요구사항](requirements.md), [수용 기준](acceptance-criteria.md), [추적성](traceability.md)을 따릅니다. 티켓당 구현·검증 결과를 함께 기록하고, 머지 시 다음 티켓을 준비 상태로 변경합니다.

### T1. 공고 섹션 분리와 기본 조건, 확장 응답 골격

- 상태: `completed`
- 의존성: 없음.
- 범위: REQ-01, REQ-08. 제목 규칙 기반 섹션 분리와 AI 보완(프롬프트 `match-v2`), 기본 조건 추출, `match.result`의 `jdSections` 추가와 fixture 모드 결정적 결과를 구현합니다. 프론트 타입에 새 필드를 선택 필드로 추가하고 JD 적합도 영역에 기본 조건·섹션을 최소 표시합니다. 구 응답·구 포맷 이력 호환과 무저장을 검증합니다.
- 완료 조건: AC-01, AC-02, AC-10, AC-11과 TC-01~TC-04 통과. 백엔드 테스트(섹션 분리·기본 조건·무저장·이력 호환), Vitest(새 필드·구 응답·이력 상세·Markdown), Playwright route mock(결과 화면·이력 상세)을 실행합니다. 변경을 반영해 [분석 API](../../../../docs/architecture/analysis-api-spec.md), [분석 UI](../../../../docs/architecture/analysis-ui-spec.md) 정본 문서를 갱신합니다.
- 결과: PR #400으로 머지했습니다. 첫 리뷰 3/5(한 줄 JD 인라인 제목 누락, AC-10 기록) 후 리뷰 반려 #401을 루프 워커가 반영했고 재리뷰 PASS 5/5를 받았습니다. 백엔드·Vitest·필수 CI는 통과했고 Playwright 18건은 클라우드 Chromium에서 통과했습니다. [검증 기록](traceability.md)

### T2. 주요업무·우대사항 판정과 인용 검증, 개수 기준 한 줄 판정

- 상태: `completed`
- 의존성: T1.
- 범위: REQ-02, REQ-03, REQ-06. 주요업무·우대사항 항목별 판정과 조언, 이력서 원문 인용의 서버 검증과 판정 하향, 서버가 만드는 `headline`을 구현합니다. 결과 화면·이력 상세·Markdown에 판정 라벨·인용·조언·한 줄 판정을 최소 표시합니다.
- 완료 조건: AC-03~AC-05와 TC-05~TC-08 통과, TC-03·TC-04 회귀 통과. 백엔드 테스트(인용 검증·판정 하향·한 줄 판정), Vitest, Playwright route mock(판정 표시·Markdown)을 실행합니다. [용어집](../../../product/glossary.md)의 `JD Match` 정의와 정본 API·UI 문서를 갱신합니다.
- 결과: 판정·인용·한 줄 판정과 현재 결과·이력·내보내기 표시를 구현했습니다. #413에서 주요업무·우대사항 판정 값이 누락되거나 허용되지 않을 때 원문 인용을 비우도록 수정하고 AC-03~AC-05의 검증 결과를 확인했습니다. 자동 테스트와 로컬 실행 검증 범위는 [T2 검증 결과](traceability.md#t2-검증-결과)에 기록합니다.

### T3. 필수 요건·경력 연차·기술 스택, 제한 시간과 실제 공고 검증

- 상태: `completed`
- 의존성: T1, T2.
- 범위: REQ-04, REQ-05, REQ-07. 필수 요건 충족 판정, 이력서 경력 기간 기반 연차 계산과 미달·초과 경고, 기술 스택 세 묶음을 구현합니다. JD 적합도 전용 Gemini 제한 시간 설정과 항목 상한을 적용합니다. 실제 공고 e2e 하네스를 확장해 세 사이트 공고로 `/api/analysis` 연속 5회 실행을 검증합니다. 경고·필수 요건·기술 스택을 최소 표시합니다.
- 완료 조건: AC-06~AC-09와 TC-09~TC-13 통과, TC-03·TC-04 회귀 통과. 백엔드 테스트(연차·기술 스택·제한 시간·부분 실패), Vitest, Playwright route mock(경고·기술 스택 표시), 실제 공고 연속 5회 실행 결과(사이트·실행별 응답 시간)를 [추적성](traceability.md)에 기록합니다. 배포 경로의 요청 제한 시간 확인 결과를 [분석 API](../../../../docs/architecture/analysis-api-spec.md)에 반영하고 전체 수용 기준을 다시 검증합니다.
- 결과: 필수 요건 근거 검증, 경력 월수와 경고, 기술 스택 비교, JD 적합도 전용 90초 제한, 실제 공고 5회 실행 하네스를 구현했습니다. 백엔드 `test bootJar` 341개, Vitest 98개, 프런트 lint·빌드와 직접 실행한 fixture 스모크가 통과했습니다. PR #426 머지 후 기준으로 Playwright 21개, 실제 공고 분석 5/5(저장소 스크립트)까지 통과해 AC-01~AC-11을 모두 충족했습니다. 검증 기록은 [T3 검증 결과](traceability.md#t3-검증-결과)에 있습니다.

구현 티켓에서 백엔드 테스트·빌드, 프론트 테스트·lint·빌드와 Playwright를 실행합니다. 코드 변경의 런타임 검증은 [완료 정의](../../../standards/definition-of-done.md)와 [브라우저 스모크 기준](../../../operations/browser-smoke-checks.md)을 따릅니다. Compose smoke의 fixture 성공을 실제 Gemini 성공으로 기록하지 않습니다.
