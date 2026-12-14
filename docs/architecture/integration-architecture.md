# 통합 아키텍처

## 핵심 요약

이 문서는 프론트, 백엔드, 배포 단위를 어떻게 연결할지 설명합니다.  
비유하면 각 부품의 연결 규격을 정한 “조립 설명서”입니다.

## 통합 원칙

- 프론트엔드와 백엔드는 분리 컨테이너로 배포합니다.
- 프론트 컨테이너는 SPA 제공과 사용자 진입점을 담당합니다.
- 백엔드 컨테이너는 `/api/**` 요청과 비즈니스 로직을 담당합니다.
- 로컬 개발에서는 프록시 또는 개발용 CORS 설정을 허용합니다.
- 운영 환경에서는 reverse proxy 또는 ingress로 프론트와 백엔드를 묶어 같은 서비스처럼 노출합니다.

## 런타임 흐름

1. 사용자가 SPA에 접속합니다.
2. 프론트 컨테이너가 API 요청을 백엔드 컨테이너로 전달합니다.
3. Spring Boot가 입력값을 검증합니다.
4. 유효한 입력이면 fixture/stub 또는 명시적 `ai-local` provider가 결과를 반환합니다.
5. 프론트가 결과 카드 또는 오류 상태를 렌더링합니다.

## 사람인 단축 링크 수집

사람인 단축 링크의 응답은 서버에서 한 단계씩 확인합니다. 대상이 허용된 사람인 단축 주소일 때만 다음 이동을 요청하고, 최종 공고의 ID를 확인하면 HTTPS 데스크톱 relay 주소에서 기존 JD 수집을 실행합니다. 단축 응답 본문은 폐기합니다. [허용 경로와 오류 계약](../../.agent-os/archive/specs/2026-12-14-issue-465/api-spec.md#단축-링크-안전-검사)

## JD 이미지 OCR

`POST /api/jd/fetch`는 텍스트 공고를 추출하고, 본문이 이미지로 제공될 때 OCR을 시도합니다. 이미지 허용 호스트, 리다이렉트, 응답 타입과 크기 제한을 적용한 뒤 첫 유효한 이미지를 Gemini에 보내기 직전에 로그인 계정의 `JD_OCR` 한도를 예약합니다. 같은 요청에서 읽는 모든 이미지가 한 번의 예약을 공유하며 제공자 호출이 실패해도 차감은 유지됩니다.

기본 상한은 하루 10회이며 서울 자정에 초기화합니다. 초과 시 `429 AI_QUOTA_EXCEEDED`와 `quotaType: JD_OCR`을 반환하며 이미지를 Gemini에 전송하지 않습니다. 텍스트로 수집된 공고와 OCR에 보낼 이미지가 없는 요청에는 차감이 없습니다. 집계와 비용 로그에는 공고 본문이나 이미지가 포함되지 않습니다.

## Common changes and gotchas

- 로컬 검증은 `compose.local.yaml`, 배포 검증은 `compose.prod.yaml`을 사용합니다.
- 코드 변경은 compose 재빌드 후 health endpoint와 관련 smoke test까지 확인해야 합니다.
- 세션·Gemini key 같은 비밀값은 compose 로그·PR 본문·브라우저 저장소에 남기지 않습니다.

## 운영 문서 연결

- 릴리즈 체크리스트: [release checklist](../../.agent-os/operations/release-checklist.md)
- 배포 런북: [deploy runbook](../../.agent-os/operations/deploy-runbook.md)
- 장애 대응: [incident playbook](../../.agent-os/operations/incident-playbook.md)
