# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | api-spec.md | T1 |
| REQ-01 | AC-03 | TC-03 | api-spec.md | T1 |
| REQ-03 | AC-04 | TC-04 | ui-spec.md | T1 |
| REQ-04 | AC-05 | TC-05 | api-spec.md | T1 |
| REQ-02 | AC-06 | TC-06 | api-spec.md | T2 |
| REQ-02 | AC-07 | TC-07 | api-spec.md | T2 |
| REQ-05 | AC-08 | TC-08 | ui-spec.md | T2 |

## 검증 기록

- T1 구현 완료. `python scripts/ci-test-evidence-test.py`는 TC-01~TC-03, TC-05의 출처·실패·경계 fixture 5개 통과(종료 코드 0).
- `powershell -NoProfile -File scripts/review-backend-fallback-contract-test.ps1 -Workspace <저장소>`와 `powershell -NoProfile -File scripts/reuse-pr-review-test.ps1 -Workspace <저장소>`는 TC-03~TC-05의 기존 필수 게이트, 동일 CI 실행 판단, 인용·미사용 및 재사용 계약 통과(종료 코드 0).
- `powershell -NoProfile -File scripts/complete-review-approval-contract-test.ps1 -Workspace <저장소>`, `powershell -NoProfile -File scripts/codex-review-outcome-parser-test.ps1 -Workspace <저장소>` 통과(종료 코드 0). YAML 두 파일 Ruby 파싱 통과.
- `bash scripts/pr-ci-router-test.sh`는 Git Bash의 `couldn't create signal pipe, Win32 error 5`와 WSL의 `E_ACCESSDENIED`로 실행 전 차단되었습니다. `bash scripts/workflow-ci-test.sh`, `bash scripts/docs-harness.sh`도 Git Bash 실행 권한 오류(종료 코드 -1073741502)로 차단되었습니다. `python -B scripts/check-ai-readiness.py` 및 `python -B scripts/autonomous_spec_loop.py validate`는 통과했습니다. 전체 셸 검증 및 실제 Actions 실행 링크는 PR 게시 후 확인해야 합니다.
- #497 타입 fixture(같은 diff·검토 기준·모델 설정, 현재 head·base 및 Workflow CI 성공 스위트 1개)의 전체 프롬프트 UTF-8 크기. Codex 3,053 → 6,117바이트(+3,064), Claude 3,170 → 6,234바이트(+3,064). 상세 근거 2,512바이트이며 16 KiB 제한 fixture 통과.
- T2는 다음 구현 준비 상태(`ready`)입니다.
- 리뷰 반려 Issue #580 수정. TC-04에서 Codex JSON의 `review_summary.tests` 및 Claude Markdown 요약을 실제 파서로 처리하여 보고서와 PASS 댓글의 `evidence` 줄에 검증된 스위트 식별자·출처 링크가 기록되는지 확인했습니다. 미사용·확인 불가 및 위조 식별자 거부 회귀를 포함한 `powershell -NoProfile -File scripts/review-backend-fallback-contract-test.ps1` 통과(종료 코드 0).
- Issue #580 문서 검증은 `python -B scripts/check-ai-readiness.py`와 PowerShell에서 활성 Spec 필수 문서·REQ/AC/TC ID 일치·추적성 행 형식 확인을 통과했습니다. `bash scripts/docs-harness.sh --specs-only`는 Git Bash의 Win32 error 5(종료 코드 -1073741502)로 실행 전 차단되어 CI 확인이 필요합니다.

## 운영 검증 기록

- 기준은 Issue #507의 2026-12-14 사례 4건 중 #497 1건입니다.
- 머지 후 관찰 PR 0건, 실제 비교 결과 미측정입니다. [운영 검증 시나리오](test-scenarios.md#운영-검증)에 따라 3건 이상 확보한 후 PR·head·run 링크와 건수/비율을 기록합니다.
