# API 계약

## 폐기 대상

| 메서드 | 경로 | 최종 응답(인증 세션) |
|---|---|---|
| GET | `/api/analysis-histories` | 404 |
| GET | `/api/analysis-histories/{historyId}` | 404 |
| DELETE | `/api/analysis-histories/{historyId}` | 404 |
| POST | `/api/analysis-histories` | 404 |
| POST | `/api/analysis-histories/file` | 404 |
| POST | `/api/analysis-histories/{historyId}/retry` | 404 |
| POST | `/api/analysis-histories/{historyId}/feedback` | 404 |

T1에서 프론트 소비자를 제거하고 T2에서 Controller 매핑을 제거합니다. 기존 410 쓰기 응답도 폐기됩니다. 미등록 경로의 오류는 기존 [API 표준](../../standards/api.md)의 `NOT_FOUND` 응답을 따릅니다. 모든 `/api/` 요청에 적용되는 인증 필터는 유지하므로 비인증 요청은 기존 401 계약을 따릅니다. 연결된 기록 전용 조회·삭제 Repository와 미사용 모델을 함께 정리하며 DB migration은 변경하지 않습니다.

현재 분석, 문장 첨삭, 면접, 인증, JD 수집 및 관리자 API 계약은 [개발 안내](../../../docs/development.md)와 각 기존 구현을 따릅니다. 원문 및 상세 결과 무저장 기준은 [ADR-023](../../adr/adr-023-no-server-resume-storage.md)을 따르며 폐기된 기록 API 예외 조항은 T2 구현에 맞춰 갱신합니다.
