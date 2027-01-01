# 통합 아키텍처

## 핵심 요약

운영에서는 Vercel이 React SPA를 제공하고 Railway가 Spring Boot API를 실행합니다. 브라우저는 SPA와 같은 출처로 API를 요청합니다.

## 통합 원칙

- 운영의 `/api/:path*` 요청은 [Vercel rewrite](../../frontend/vercel.json)를 거쳐 경로를 유지한 채 Railway 백엔드로 전달됩니다.
- 로컬·CI 통합 검증에서는 [`compose.local.yaml`](../../compose.local.yaml)로 프론트와 백엔드 컨테이너를 빌드합니다. 이때 Vite 프록시는 `VITE_API_PROXY_TARGET`의 백엔드로 API를 전달합니다.
- 이미지 게시 검증에서는 [`compose.prod.yaml`](../../compose.prod.yaml)로 GHCR에 게시된 이미지를 가져옵니다.

## 런타임 흐름

1. 사용자가 Vercel의 SPA에 접속합니다.
2. 프론트 서비스가 같은 출처의 `/api`로 요청하고 Vercel이 Railway로 전달합니다.
3. Spring Boot가 입력값을 검증하고 해당 서비스에서 계산하거나 필요한 외부 provider를 호출합니다.
4. 프론트가 응답을 받아 결과 또는 오류 상태를 표시합니다.

## 사람인 단축 링크 수집

사람인 단축 링크의 응답은 서버에서 한 단계씩 확인합니다. 대상이 허용된 사람인 단축 주소일 때만 다음 이동을 요청하고, 최종 공고의 ID를 확인하면 HTTPS 데스크톱 relay 주소에서 기존 JD 수집을 실행합니다. 단축 응답 본문은 폐기합니다. [허용 경로와 오류 계약](../../.agent-os/archive/specs/2026-12-14-issue-465/api-spec.md#단축-링크-안전-검사)

## 원티드 공고 수집

원티드 어댑터는 `__NEXT_DATA__` 또는 App Router의 RSC 조각에서 공고의 `initialData`를 읽어 모집 상태를 확인합니다. 한 스크립트에서 초기화에 이어지는 본문 호출을 포함해 RSC 조각을 순서대로 합칩니다. JSON 행의 중첩 객체가 직접 가진 `initialData`도 집계해 요청 URL의 공고 ID와 일치하는 데이터가 한 건일 때만 수집합니다. 긴 본문은 RSC 문자열 행의 UTF-8 바이트 길이만큼 읽어 복원하고, 대상 행이 누락됐거나 속성 경로가 붙은 참조는 해당 섹션에서 생략합니다. 공고 데이터와 서버 렌더링 본문 중 품질 기준을 통과한 더 완전한 본문을 사용합니다. [수집 계약과 회귀 시나리오](../../.agent-os/archive/specs/2026-11-27-wanted-jd-adapter/test-scenarios.md)

## JD 이미지 OCR

`POST /api/jd/fetch`는 텍스트 공고를 추출하고, 본문이 이미지로 제공될 때 OCR을 시도합니다. 이미지 허용 호스트, 리다이렉트, 응답 타입과 크기 제한을 적용한 뒤 첫 유효한 이미지를 Gemini에 보내기 직전에 로그인 계정의 `JD_OCR` 한도를 예약합니다. 같은 요청에서 읽는 모든 이미지가 한 번의 예약을 공유하며 제공자 호출이 실패해도 차감은 유지됩니다.

기본 상한은 하루 10회이며 서울 자정에 초기화합니다. 초과 시 `429 AI_QUOTA_EXCEEDED`와 `quotaType: JD_OCR`을 반환하며 이미지를 Gemini에 전송하지 않습니다. 텍스트로 수집된 공고와 OCR에 보낼 이미지가 없는 요청에는 차감이 없습니다. 집계와 비용 로그에는 공고 본문이나 이미지가 포함되지 않습니다.

## Common changes and gotchas

- 코드 변경은 compose 재빌드 후 health endpoint와 관련 smoke test까지 확인해야 합니다.
- 세션·Gemini key 같은 비밀값은 compose 로그·PR 본문·브라우저 저장소에 남기지 않습니다.

## 운영 문서 연결

- 릴리즈 체크리스트: [release checklist](../../.agent-os/operations/release-checklist.md)
- 배포 런북: [deploy runbook](../../.agent-os/operations/deploy-runbook.md)
- 장애 대응: [incident playbook](../../.agent-os/operations/incident-playbook.md)
