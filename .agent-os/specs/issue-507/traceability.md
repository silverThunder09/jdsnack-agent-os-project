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

- 리뷰 반려 Issue #581 수정. TC-02/TC-03/TC-05에서 PR 작성 성공 artifact만 있는 경우, 실행 step 실패·skip·중복, 이전 시도·다른 head/job, trusted Router blob 불일치 및 경로 기록기 변조를 검증했습니다. `python -B scripts/ci-test-evidence-test.py` 7개 통과(종료 코드 0). Workflow CI는 Ubuntu에서 기존 하위 스위트 22개를 격리 job으로 실행하고 집계 check가 전체 성공을 요구합니다. Windows 전용 cygpath 조건 스위트는 기존 로컬 실행 경로에 남습니다.
- Issue #581 검증. PowerShell 리뷰·승인·재사용 계약 테스트, Ruby 전체 workflow YAML 파싱 및 Router matrix/gate 구조 검사, `python -B scripts/check-ai-readiness.py`, `python -B scripts/autonomous_spec_loop.py validate` 통과(종료 코드 0). `bash scripts/pr-ci-router-test.sh`와 `bash scripts/workflow-ci-test.sh --contracts-only`는 Git Bash Win32 error 5로 실행 전 차단(종료 코드 1), `bash scripts/docs-harness.sh --specs-only`도 같은 권한 오류로 실행 전 차단(종료 코드 -1073741502). 실제 matrix 실행과 셸 검증은 게시 후 CI 확인이 필요합니다.
- 새 스위트 근거는 trusted Router가 main에 반영된 뒤 동일한 실행 정의를 사용하는 PR에서 확인할 수 있습니다. 도입 PR 및 Router 변경 PR의 상세 결과는 확인 불가로 표시합니다. 동일 #497 타입 fixture와 고정 diff·검토 기준·모델 설정으로 #581 수정 전후 전체 프롬프트 크기를 다시 측정했습니다. Codex 6,074 → 6,477바이트(+403), Claude 6,185 → 6,588바이트(+403), 상세 근거 2,512 → 2,812바이트(+300)이며 16 KiB 제한 fixture도 통과했습니다.

- 리뷰 반려 Issue #585 수정. TC-01/TC-02에서 검증된 `workflow=true`의 누락 스위트 집계, `false`의 경로 생략, 경로 선택 누락·출처 불일치의 확인 불가를 검증했습니다. `python -B scripts/ci-test-evidence-test.py` 9개 통과(종료 코드 0). 기존 스위트 실행 및 출처 검증 회귀를 포함합니다.
- Issue #585 문서 검증. `python -B scripts/check-ai-readiness.py` 및 Python으로 동일한 활성 Spec 문서 존재·REQ/AC/TC ID 일치·추적성 행 형식 검사 통과(종료 코드 0). `bash scripts/docs-harness.sh --specs-only`는 Git Bash Win32 error 5(종료 코드 1)로 실행 전 차단되었으며 권한 상승 요청도 실패했습니다. 게시 후 CI에서 셸 하네스 실행 확인이 필요합니다.
- 리뷰 반려 Issue #586 수정. TC-01/TC-02에서 모든 스위트 job이 매칭되어도 Checkout·실행 step이 생략·누락·중복된 스위트는 누락 수에 포함하고, 실행이 검증된 성공·실패 스위트는 제외하는지 확인했습니다. 신규 fixture는 수정 전 6개 조건에서 실패했고 수정 후 `python -B scripts/ci-test-evidence-test.py` 10개 테스트가 통과했습니다(종료 코드 0).
- Issue #586 문서 검증. `python -B scripts/check-ai-readiness.py` 및 Python으로 활성 Spec 필수 문서·REQ/AC/TC ID 일치·추적성 행 형식 검사를 통과했습니다(종료 코드 0).

## 운영 검증 기록

- 기준은 Issue #507의 2026-12-14 사례 4건 중 #497 1건입니다.
- 머지 후 관찰 PR 0건, 실제 비교 결과 미측정입니다. [운영 검증 시나리오](test-scenarios.md#운영-검증)에 따라 3건 이상 확보한 후 PR·head·run 링크와 건수/비율을 기록합니다.
