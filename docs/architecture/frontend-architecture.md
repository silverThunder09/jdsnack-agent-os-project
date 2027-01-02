# 프론트엔드 아키텍처

## 핵심 요약

React SPA의 [`App.tsx`](../../frontend/src/App.tsx)는 인증 경계와 기능별 화면을 조합합니다. 컴포넌트는 화면을 그리고, 훅은 상태 전환을 관리하며, 서비스는 백엔드 API를 호출합니다.

## 소스 구조

- [`components/`](../../frontend/src/components/)에는 `AppShell`, `AuthGate`, `StatusMessage` 등 공통 UI를 둡니다.
- [`features/admin/`](../../frontend/src/features/admin/)은 관리자 AI 사용량 화면을, [`features/agent-inbox/`](../../frontend/src/features/agent-inbox/)는 공고 추천함과 연결 키 화면을 담당합니다.
- [`features/analysis/`](../../frontend/src/features/analysis/)에는 `AnalysisInputView`, `AnalysisProgress`, `AnalysisResultView`, 예시 결과(`ExampleResultView`)와 문장 고치기(`SentenceFix`), 이력서 비교(`ResumeCompareView`), 면접 예상 질문·모의 면접 화면이 있습니다.
- [`hooks/`](../../frontend/src/hooks/)의 `useAnalysisProgress`는 분석 진행 상태를, `useJdFetch`와 `useResumeFileCheck`는 공고 수집과 이력서 파일 확인 요청 상태를 관리합니다.
- [`services/`](../../frontend/src/services/)는 백엔드 API를 호출하고, [`types/`](../../frontend/src/types/)는 API 계약에 맞춰 타입을 정의합니다.
- 전역 스타일은 [`index.css`](../../frontend/src/index.css), 앱 스타일은 [`App.css`](../../frontend/src/App.css)에 둡니다. 기능별 스타일은 해당 컴포넌트와 같은 디렉터리에 둡니다.
- 폰(640px 미만)과 웹의 차이는 CSS로 처리하고, 요소의 순서나 구성이 달라 CSS로 바꿀 수 없을 때만 `usePhone`을 씁니다.
- [`features/legal/`](../../frontend/src/features/legal/)은 로그인 없이 `/terms`와 `/privacy` 주소로 열리는 이용약관과 개인정보 처리방침을 담당합니다.
- [`features/faq/`](../../frontend/src/features/faq/)는 첫 화면의 질문 목록과 `/faq` 화면을 담당합니다. 푸터는 `components/SiteFooter.tsx`에 있습니다.

## 하네스 규칙

- 컴포넌트에서 직접 `fetch`를 호출하지 않습니다.
- API 호출은 `services/api.ts` 또는 동등한 서비스 계층을 통해서만 수행합니다.
- 화면 렌더링 로직과 상태 전환 로직을 분리합니다.
- UI 흐름이 바뀌면 `ui-spec.md`와 `test-scenarios.md`를 함께 갱신합니다.

## Common changes and gotchas

- 새 API는 `services/` → hook → component 순서로 연결합니다. 컴포넌트의 직접 `fetch`는 금지합니다.
- 보호 API는 세션 쿠키를 위해 `credentials: 'include'`를 유지하고, `AuthGate`가 비로그인 호출을 막습니다.
- 비동기 화면 상태는 loading/success/error/not-enabled를 테스트로 고정합니다.

## 관련 문서

- UI 계약: [분석 UI 계약](analysis-ui-spec.md)
- 기능 요구사항: [분석 결과 리포트 내보내기 requirements](../../.agent-os/archive/specs/2026-07-21-analysis-report-export/requirements.md)
- 모듈 진입점: [frontend README](../../frontend/README.md)
