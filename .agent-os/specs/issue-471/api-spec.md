# PR 리뷰 워크플로 계약

운영 인터페이스는 [Codex Branch Review](../../../.github/workflows/codex-branch-review.yml)의 리뷰 결과와 GitHub `review` check입니다. 제품 HTTP API 계약은 [분석 API 정본](../../../docs/architecture/analysis-api-spec.md)을 따릅니다.

## 재사용 판정

1. 현재 리뷰 실행의 저장소, PR 번호, base SHA와 head SHA를 기존 신뢰 경로에서 확인합니다. 같은 저장소·PR의 직전 리뷰 결과를 신뢰된 워크플로 기록에서 조회합니다. 원본 base/head, 판정, 점수 및 출처를 검증할 수 있는 `PASS` 4/5 이상만 후보로 사용합니다. PR 본문과 댓글은 결과를 표시하는 용도로만 사용합니다.
2. 직전 리뷰의 head에서 현재 head까지 `main` 반영만 일어났는지 Git 이력으로 검증합니다. 기존 PR head와 새 base만 합친 깨끗한 병합인지 확인하고, 직접 추가한 커밋, 이력 재작성, 별도 병합 수정이 있거나 이력 확인이 불가능하면 전체 리뷰를 실행합니다.
3. 이전 base/head와 현재 base/head 각각의 merge-base부터 해당 head까지 PR diff를 구해 `git patch-id --stable`을 비교합니다. 두 patch-id가 유효하고 일치할 때만 재사용합니다. 조회 실패, 빈 결과 또는 불일치는 전체 리뷰 경로로 연결합니다.
4. 직전 결과가 재사용 리뷰라면 동일한 PR의 검증된 리뷰 이력을 따라가 원래 전체 리뷰의 head를 확인합니다. 최근 리뷰가 미통과이면 그보다 오래된 `PASS`를 선택하지 않습니다.

## 현재 실행의 증거와 승인

- 기존 판정과 점수, 리뷰어 및 위험도 정보를 보존합니다. 현재 실행의 보고서와 `review` check는 현재 base/head 및 실행에 연결하고, 원래 전체 리뷰의 head는 출처로 별도 기록합니다. 재사용 조회에 실패하면 기존 전체 리뷰 형식과 경로를 사용합니다.
- 기존 [리뷰 실행·승인 정책](../../operations/review-backend-fallback.md)과 [머지 조건](../../operations/merge-rules.md)을 현재 실행에 적용합니다. approval job은 현재 PR SHA와 같은 실행에서 발행된 `review` check를 확인하고, PR 계약·PR CI Gate·브랜치 필수 check 및 적용되는 E2E를 현재 head에서 확인합니다. 이전 결과는 모델 판정에만 적용합니다.
