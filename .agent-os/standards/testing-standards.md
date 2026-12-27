# 테스트 표준

## 목적

테스트는 “있으면 좋은 것”이 아니라 문서 계약을 검증하는 하네스입니다.

## 기본 규칙

- acceptance criteria 없는 테스트는 방향을 잃기 쉽습니다.
- test scenario 없는 acceptance criteria는 검증되지 않은 요구사항입니다.
- 가능하면 테스트명 또는 주석에 `AC-xx`, `TC-xx`를 연결합니다.

## 필수 검증 범주

- 정상 흐름
- 예외 흐름
- 경계값
- 외부 API를 사용하는 흐름은 실패, 시간 초과, 사용자 안내 검증
- 문서 계약과 실제 응답 일치 여부

## 이력서·JD 분석 필수 시나리오

- 로그인 세션에서 정상 이력서와 JD를 제출하면 `POST /api/analysis`가 JD 적합도를, `POST /api/analysis/sentence`가 문장 첨삭을 각각 반환합니다. 테스트에서는 fixture 또는 mock을 사용합니다.
- 이력서 텍스트의 누락·빈 값·공백, 최소·최대 길이와 범위 밖 입력을 검증합니다. PDF·DOCX 파일 확인 성공과 지원하지 않는 형식·텍스트 추출 실패도 검증합니다.
- 화면에서 입력, 로딩, 결과 표시, 요청 실패 안내를 확인합니다. JD 링크를 가져오지 못했을 때 기존 입력을 유지하고 본문을 직접 붙여넣어 분석하는 흐름을 검증합니다.

## 스모크 테스트 원칙

- Compose 스모크는 프론트 진입점, 프록시 경유 health와 인증, 분석·첨삭 응답, 파일 검증, 폐기 API 응답을 fixture 모드로 확인합니다. [스모크 스크립트](../../scripts/smoke-test.sh)
- Playwright 스모크는 route mock으로 업로드, JD 입력·불러오기, 결과 표시 등 화면 흐름을 확인합니다. [브라우저 스모크 체크](../operations/browser-smoke-checks.md)

## 문서 연결

- 기능별 상세 시나리오는 각 spec의 `test-scenarios.md`를 기준 문서로 봅니다.
- 공통 완료 기준은 [definition-of-done.md](definition-of-done.md)를 따릅니다.
