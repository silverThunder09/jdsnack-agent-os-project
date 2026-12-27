# CD 체크리스트

## 목적

Vercel 프론트엔드와 Railway 백엔드의 운영 배포 전후에 확인할 항목을 기록합니다. 배포 조건과 확인 절차는 [배포 런북](deploy-runbook.md)을 따릅니다.

## 배포 전 조건

- [CI 체크리스트](ci-checklist.md), [머지 규칙](merge-rules.md), [릴리즈 체크리스트](release-checklist.md)를 확인합니다.
- 앱 코드 변경은 PR CI Router의 컨테이너 빌드·health와 Compose 스모크를 통과해야 합니다. 동일 검사는 `container.yml`의 수동 실행으로도 수행할 수 있습니다.
- 백엔드 배포에 필요한 운영 DB·OAuth·Gemini 환경변수와 관련 요청 시간 제한을 확인합니다.

## 배포 후 확인

- GitHub 커밋의 `Vercel`·`JDSNACK` 상태를 확인합니다. Railway 감시 경로가 바뀌지 않은 커밋은 배포를 건너뜁니다.
- 운영 프론트 페이지가 로드되고 프론트 경유 `/api/health`가 `UP`을 반환하는지 확인합니다.
- OAuth 로그인, 이력서·JD 제출과 JD 적합도 결과를 확인합니다. 변경 범위에 따라 문장 첨삭, 파일·텍스트 입력 오류, 외부 AI 실패 안내도 확인합니다.
- 서버 로그에 비밀값이나 이력서 원문이 출력되지 않는지 확인합니다.

## GHCR 이미지 게시 확인

[Container Flow](../../.github/workflows/container.yml)는 대상 경로의 `main` push에서 두 이미지를 GHCR에 `latest`와 커밋 SHA 태그로 게시하고, `compose.prod.yaml`로 SHA 태그 pull을 검증합니다. 이 검사의 성공은 게시 이미지의 가용성을 확인하는 근거입니다.

## 롤백 기준

운영 기동·health 실패, 핵심 화면 접근 불가, 로그인·분석 계약 불일치가 발생하면 영향과 최근 정상 배포를 확인합니다.

- 변경된 플랫폼의 직전 정상 배포와 프론트·백엔드 호환성을 확인합니다.
- 백엔드를 롤백하기 전에 운영 DB의 `flyway_schema_history`를 롤백 대상 버전의 migration 목록과 대조해 이후 적용된 migration이 있는지 확인합니다. 현재 운영 스키마와 동일한 검증 환경에서 롤백 대상 백엔드가 Flyway 검증을 통과해 기동하고, 주요 DB 읽기·쓰기가 정상 동작하는지 확인합니다. 호환성을 확인할 수 없으면 백엔드 롤백을 보류합니다.
- 이미 적용된 migration 파일은 수정하거나 삭제하지 않습니다. 스키마 수정이 필요하면 새 버전의 migration을 추가합니다. [ADR-022](../adr/adr-022-flyway-schema-migrations.md)
- 복구 후 동일한 배포 후 확인 항목을 다시 검증합니다. 원인과 조치는 [장애 대응 플레이북](incident-playbook.md)에 따라 기록합니다.
