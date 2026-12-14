# 추적성

| REQ | AC | TC | 계약 문서 | 티켓 |
|---|---|---|---|---|
| REQ-01 | AC-01 | TC-01 | api-spec.md | T1 |
| REQ-01 | AC-02 | TC-02 | api-spec.md | T2 |
| REQ-02 | AC-02 | TC-02 | api-spec.md | T2 |
| REQ-03 | AC-03 | TC-03 | api-spec.md | T1 |
| REQ-03 | AC-03 | TC-04 | api-spec.md | T2 |
| REQ-04 | AC-04 | TC-05 | api-spec.md | T1 |
| REQ-05 | AC-05 | TC-06 | api-spec.md | T2 |
| REQ-06 | AC-06 | TC-07 | api-spec.md | T2 |
| REQ-07 | AC-07 | TC-08 | ui-spec.md | T1, T2 |

## 검증 기록

| 티켓 | 시나리오 | 실행 결과 |
|---|---|---|
| T1 | TC-01, TC-08의 1슬롯 범위 | `scripts/loop-worker-test.sh`에 미설정·`1`의 한 항목 실행과 동일 댓글의 시작·진행·종료 슬롯 표시 검증을 추가했습니다. Windows 샌드박스에서 Git Bash의 `CreateFileMapping`과 WSL 실행이 권한 오류로 차단되어 워커 회귀 결과는 확인하지 못했습니다. |
| T1 | TC-03 | Vitest 설정 테스트 3건 통과. 기본 4173과 명시 포트의 서버 명령·준비 URL·브라우저 주소, 범위 밖 포트를 확인했습니다. 별도 Vite 서버가 4188을 점유한 상태에서 Playwright의 시작 거부를 확인했습니다. 브라우저 E2E는 `spawn EPERM`으로 시작하지 못했습니다. |
| T1 | TC-05 | Windows PowerShell 프로세스 대역 검사 통과. 대상 사본의 두 프로세스만 종료 대상으로 선택됐으며, 유사 경로의 다른 프로세스는 유지됐습니다. 완료 사본만 정리하는 워커 회귀는 Bash 실행 권한 오류로 확인하지 못했습니다. |
| T2 | TC-02, TC-04, TC-06, TC-07, TC-08의 2슬롯 범위 | `not-run` |

전체 백엔드 테스트는 451건 중 449건 통과, 2건은 스위트에서 건너뛰도록 표시됐으며 실패는 0건입니다. 프론트 lint와 빌드는 통과했습니다. 전체 Vitest 첫 실행은 17개 파일 중 11개 파일에서 실패했고, 해당 11개 파일의 재실행에서 테스트 107건이 모두 통과했습니다. Compose 설정 검사는 통과했으며 Docker API 접근이 거부되어 컨테이너 재빌드·상태·런타임 스모크는 확인하지 못했습니다.
