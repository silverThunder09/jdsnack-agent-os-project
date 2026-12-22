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

T1에서 프론트 소비자를 제거했고 T2에서 Controller 매핑을 제거했습니다. 인증된 요청은 기록의 존재 여부와 관계없이 미등록 경로의 오류 계약인 `404`, `success: false`, `error.code: "NOT_FOUND"`를 따릅니다. 비인증 요청은 인증 필터에서 `401 AUTHENTICATION_REQUIRED`를 반환합니다. 기록 전용 Repository와 모델을 제거했으며 기존 데이터와 Flyway migration은 유지합니다.

현재 분석, 문장 첨삭, 면접, 인증, JD 수집 및 관리자 API 계약은 [개발 안내](../../../../docs/development.md)를 따릅니다. 원문 및 상세 결과 무저장 기준은 [ADR-023](../../../adr/adr-023-no-server-resume-storage.md)을 따릅니다.
