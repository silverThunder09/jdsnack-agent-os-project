# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |
| REQ-02 | AC-02 | TC-02 | ui-spec.md | T1 |
| REQ-03 | AC-03 | TC-03 | api-spec.md | T2 |
| REQ-04 | AC-04 | TC-04 | api-spec.md | T2 |
| REQ-05 | AC-05 | TC-05 | api-spec.md | T3 |
| REQ-05 | AC-06 | TC-06 | api-spec.md | T3 |
| REQ-06 | AC-07 | TC-07 | requirements.md | T1, T2, T3 |
| REQ-06 | AC-08 | TC-08 | ui-spec.md | T1, T2, T3 |

## 검증 기록

- Spec 승격 단계입니다. 구현 테스트, 실제 Actions 실행 및 과금 절감 검증은 미실행입니다.
- 승격 문서 검증은 `python3 scripts/check-ai-readiness.py`, `python3 scripts/autonomous_spec_loop.py validate`, 승격 범위 및 활성 Spec의 필수 문서·ID 집합·티켓 경로 검사(Python)를 통과했습니다. Git Bash에서 `scripts/docs-harness.sh --specs-only`는 Win32 error 5로 실행 전 차단되어 동일 문서 조건을 Python으로 확인했습니다.
- Issue 기준 주 약 1,330분, 목표 주 약 800분 이하. 변경 후 추정치와 실제 관측값은 미측정입니다.

## 운영 검증 기록

- Windows 디스패처의 실제 큐 등록 run·이슈 링크, 대기·실행 시간 및 경쟁 상태는 미확인입니다.
- Router 통합의 실제 PR check와 review/feedback 실행, main publish 및 수동 검증 실행 링크는 미확인입니다.
- [운영 검증](test-scenarios.md#운영-검증과-과금-추정)에 따라 티켓 구현 및 main 반영 후의 증거, 절감 추정 및 관측값을 여기에 추가합니다.
