# PR 리뷰 자동화 계약

[리뷰 워크플로](../../../.github/workflows/codex-branch-review.yml)와 [리뷰 실행 정본](../../operations/review-backend-fallback.md)이 진입점과 권한을 정의합니다. 이 문서는 기존 GitHub Actions·Checks·PR 댓글 계약에 추가되는 재사용 동작을 정의합니다.

## 이전 결과 선택과 변경 동일성

- 리뷰 대상이 고정되고 기존 진입 검증을 통과하면 모델 호출 전에 재사용 가능 여부를 확인합니다. 동일 저장소의 같은 PR에서 가장 최근에 확정된 이전 리뷰의 결과를 사용합니다. 신뢰된 리뷰 워크플로 실행, PR 번호와 당시 base/head SHA에 근거해 기록을 식별합니다. 리뷰 결과의 출처 증명에는 PR 본문, 일반 댓글, 커밋 메시지를 사용하지 않습니다.
- 이전 리뷰의 `PASS`와 점수 4/5 이상을 확인합니다. 이전에 기록된 base/head와 현재 base/head 각각에서 merge-base를 구해 merge-base부터 head까지의 PR diff에 `git patch-id --stable`을 적용합니다. 두 유효 ID가 일치해야 합니다.
- Git 이력과 충돌 없는 병합 결과를 대조해 이전 리뷰 head 이후 base의 갱신만 반영됐는지 확인합니다. `git merge-tree`가 두 부모의 실제 충돌을 보고하면 이전 기록의 유무와 관계없이 `needs-human`으로 중단합니다. 새 PR 쪽 커밋, force-push로 바뀐 이력, 충돌 없이 계산한 트리와 다른 수동 수정, Git 이력이나 신뢰된 기록의 검증 실패는 전체 리뷰로 보냅니다.

## 현재 실행에 결과 연결

- 재사용 결과는 원본 모델 판정·점수와 원본 리뷰 head를 보존합니다. 현재 실행의 구조화 결과와 승인용 근거는 현재 base/head에 연결하고, `review` check는 현재 실행에서 현재 head에 게시·갱신합니다. 재사용 출처는 현재 base/head와 구분해 기록합니다. 표시는 [운영자 표시 계약](ui-spec.md)을 따릅니다.
- 직전 결과가 재사용으로 생성됐다면 원본 실제 리뷰까지 출처와 갱신 이력을 검증합니다. 이번 base 갱신도 별도로 검증합니다. 게시를 재시도할 때 같은 PR·현재 head의 check와 재사용 댓글을 각각 갱신하거나 기존 기록을 사용합니다.
- 재사용 PASS를 게시하기 전에 현재 head의 PR CI Gate, PR 계약과 선행 필수 check를 확인합니다. 게시 후에는 [기존 승인 게이트](../../operations/review-backend-fallback.md#점수와-병합)에서 현재 실행의 리뷰 게시 증명, 해당 E2E, 최신 SHA, 미해결 변경요청 및 기존 병합 보류 조건을 평가합니다. 실제 충돌은 [기존 워커 처리](../../operations/loop-worker.md#워커-동작)를 따릅니다.

## T1의 출처와 현재 결과

- 같은 PR 번호 또는 해당 PR의 head 브랜치를 표시한 가장 최근 완료 실행을 찾습니다. 실제 재사용은 동일 저장소의 신뢰된 리뷰 워크플로, 동일 PR 번호와 이전 base/head SHA를 가진 실행 시도별 `review-provenance` artifact, 이전 head의 같은 실행이 게시한 GitHub Actions `review` 성공 check를 모두 확인한 경우에만 허용합니다.
- 현재 `main` SHA와 이전 실제 리뷰 head가 새 head의 두 부모여야 합니다. 해당 두 부모를 충돌 없이 자동 병합한 트리가 새 head의 트리와 일치해야 합니다. 출처 artifact 도입 전에 완료된 리뷰나 직전 결과가 이미 재사용된 리뷰는 전체 리뷰를 실행합니다.
- 재사용 게시를 재시도하면 해당 PR의 댓글 페이지에서 자동화 계정이 작성한 현재 head 표식을 찾아 같은 댓글을 갱신합니다. 일치하는 댓글이 없으면 생성합니다.
