# 배포 런북

## 목적

JDSnack의 기본 배포 방식과 운영 중 확인해야 할 항목을 기록합니다.

## 운영 배포

- Vercel은 GitHub 연동으로 `main` 커밋을 운영에 배포하고 PR은 미리보기로 배포합니다. Railway는 백엔드 감시 경로가 변경된 `main` 커밋을 배포합니다. [개발 가이드](../../docs/development.md#배포)
- 브라우저의 `/api` 요청은 Vercel rewrite를 통해 Railway로 전달됩니다. 프론트와 백엔드를 따로 배포할 때는 백엔드 API를 먼저 배포합니다. [Vercel rewrite](../../frontend/vercel.json) · [분석 API 계약](../../docs/architecture/analysis-api-spec.md)
- Railway 백엔드는 운영 DB에 `postgres` 프로파일을 사용합니다. DB 접속 정보, OAuth 비밀값, `GEMINI_API_KEY`는 플랫폼 환경변수로 관리하며 로그와 PR 본문에 값이 노출되지 않게 합니다.

## 배포 확인

1. 머지 전에 [CI 체크리스트](ci-checklist.md)와 [CD 체크리스트](cd-checklist.md)를 확인합니다.
2. 머지 후 GitHub 커밋의 `Vercel`·`JDSNACK` 상태를 확인합니다. Railway 감시 경로가 바뀌지 않은 커밋은 백엔드 배포를 건너뜁니다.
3. 운영 프론트 페이지와 프론트 경유 `GET /api/health` 응답을 확인합니다. OAuth 로그인과 변경이 닿는 핵심 사용자 흐름을 확인합니다.
4. 실패하면 영향 범위, 최근 배포와 오류 응답을 기록하고 [장애 대응 플레이북](incident-playbook.md)을 따릅니다.

## GHCR 이미지 검증

[Container Flow](../../.github/workflows/container.yml)는 게시 대상 경로가 변경된 `main` push에서 프론트·백엔드 이미지를 GHCR에 `latest`와 커밋 SHA 태그로 게시합니다. `JDSNACK_IMAGE_TAG`를 해당 SHA로 지정해 [`compose.prod.yaml`](../../compose.prod.yaml)로 두 이미지를 pull할 수 있는지 검증합니다. 게시한 이미지를 직접 실행할 때의 명령은 [개발 가이드](../../docs/development.md#이미지로-직접-실행)를 따릅니다.
