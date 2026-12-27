# 기술 스택 (Tech Stack)

## 백엔드 (Backend)

- **Spring Boot 3.x (Java 17+)**와 **Spring Web**으로 인증, JD 수집, 이력서 입력 검증과 분석 API를 제공합니다.
- 운영 DB는 [PostgreSQL(ADR-019)](../adr/adr-019-postgresql-service-storage.md)을 사용하고 스키마는 [Flyway(ADR-022)](../adr/adr-022-flyway-schema-migrations.md)로 관리합니다.

## 프론트엔드 (Frontend)

- **Vite + React (TypeScript)**로 SPA를 빌드합니다. 화면 디자인은 [원티드 Montage 디자인 시스템 계열(ADR-030)](../adr/adr-030-montage-design-system.md)의 토큰과 컴포넌트 기준을 따릅니다.

## 인프라 및 배포 (Infrastructure & Deployment)

- 운영 프론트엔드는 **Vercel**, 백엔드는 **Railway**에 배포합니다. 브라우저의 `/api` 요청은 Vercel rewrite를 통해 Railway로 전달됩니다. [개발 가이드](../../docs/development.md#배포)
- 로컬·CI 통합 검증에는 `compose.local.yaml`을 사용합니다. GHCR에 게시한 이미지는 `compose.prod.yaml`로 직접 실행할 수 있습니다. [컨테이너 흐름](../operations/container-workflow.md)

## AI 연동

- 백엔드는 **Gemini API**를 JD 적합도, 문장 첨삭, 자기소개서 초안, 모의 면접, 이미지형 공고 OCR에 사용합니다. `GEMINI_API_KEY`는 서버 환경변수로 주입합니다.
- 로컬에서는 `ai-local` 모드로 실호출을 확인할 수 있습니다. CI 통합 스모크는 `fixture` 모드로 실행합니다. [로컬 Gemini 검증 정책](../operations/gemini-local-test-policy.md)
