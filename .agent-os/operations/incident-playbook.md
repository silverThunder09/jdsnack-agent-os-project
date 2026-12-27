# 장애 대응 플레이북

## 목적

문제가 터졌을 때 “어디부터 볼지”를 빠르게 정리하기 위한 문서입니다.

## 우선순위

1. 사용자 영향 확인
2. Vercel 프론트와 프론트 경유 `GET /api/health` 확인
3. GitHub 커밋의 `Vercel`·`JDSNACK` 상태와 최근 변경 확인
4. 플랫폼 로그와 API 응답 상태 확인
5. 임시 완화책 적용

## 대표 장애 유형

### 외부 AI 연동 실패

- Railway 백엔드의 `GEMINI_API_KEY` 설정 여부, Gemini 외부 장애, 할당량과 요청 시간 초과를 확인합니다. 실제 키나 이력서·JD 원문은 장애 기록에 남기지 않습니다.
- 영향받는 기능과 API의 상태 코드·오류 응답을 확인하고 화면에서 복구 가능한 안내가 표시되는지 확인합니다. [분석 API 계약](../../docs/architecture/analysis-api-spec.md)

### 배포 후 화면 미노출

- Vercel 배포 상태와 브라우저 콘솔·네트워크를 확인합니다. 루트는 열리지만 하위 경로나 `/api`가 실패하면 SPA 대체 경로와 API rewrite를 확인합니다. [Vercel rewrite](../../frontend/vercel.json)
- 프론트 경유 `/api/health`와 Railway 백엔드의 `/api/health` 응답을 비교합니다. 백엔드가 기동하지 않으면 Railway 배포 로그에서 환경변수 누락, PostgreSQL 연결 오류, Flyway 마이그레이션 실패 여부를 확인합니다. [배포 런북](deploy-runbook.md)

### 계약 불일치

- `api-spec.md`와 실제 응답 비교
- `ui-spec.md`와 실제 화면 흐름 비교
- `traceability.md`에서 관련 요구사항과 테스트 확인
