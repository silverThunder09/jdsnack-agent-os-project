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
| T1 (#498) | TC-08의 1슬롯 실패 종료 | PR #497의 `Workflow CI`에서 공백 검사 실패 줄의 기대값이 슬롯 표기와 달랐습니다. 공백 검사와 브랜치 게시 실패 모두 기존 문구와 `슬롯 1`을 첫 표시 줄 전체에서 검사하도록 기대값을 맞췄습니다. 로컬 워커 회귀 테스트와 문서 하네스는 Git Bash 권한 오류로 시작하지 못했습니다. |
| T1 | TC-03 | Vitest 설정 테스트 3건 통과. 기본 4173과 명시 포트의 서버 명령·준비 URL·브라우저 주소, 범위 밖 포트를 확인했습니다. 별도 Vite 서버가 4188을 점유한 상태에서 Playwright의 시작 거부를 확인했습니다. 브라우저 E2E는 `spawn EPERM`으로 시작하지 못했습니다. |
| T1 | TC-05 | Windows PowerShell 프로세스 대역 검사 통과. 대상 사본의 두 프로세스만 종료 대상으로 선택됐으며, 유사 경로의 다른 프로세스는 유지됐습니다. 완료 사본만 정리하는 워커 회귀는 Bash 실행 권한 오류로 확인하지 못했습니다. |
| T2 | TC-02, TC-04, TC-06, TC-07, TC-08 및 TC-01 회귀 | `scripts/loop-worker-test.sh`에 대역 장벽으로 실행 겹침, 이슈 소유권, 각 슬롯의 Windows 재검증 환경, 차단·중단 복구와 상태 댓글 검증을 추가했습니다. 워커·게시·실행기 회귀와 문서 하네스 실행은 Git Bash의 `CreateFileMapping` 권한 오류로 시작하지 못했습니다. WSL과 임시 Cygwin도 시작 권한 오류가 발생했습니다. |
| T2 (#501) | TC-02, TC-04, TC-07 | PR #500의 `Workflow CI`에서 #202와 #203은 동시에 실행 중이었고, #204는 보존 사본의 `origin`이 워커와 달라 재대기열로 돌아갔습니다. 루프 갱신 검증 후 `origin`을 복원하고, 빈 슬롯의 파일 잠금 해제와 대역의 환경 기록 완료를 확인한 뒤 기존 검증을 수행하도록 수정했습니다. Linux VM에서 `bash scripts/loop-worker-test.sh` 전체를 통과했습니다. |
| T2 | TC-03, TC-05 회귀 | Node로 Playwright 설정을 불러와 4173·4174·4175의 준비 URL, 브라우저 주소와 명시 포트의 서버 재사용 금지를 검증했습니다. 두 슬롯 포트에 Vite 서버를 따로 띄워 HTTP 200과 점유 포트의 시작 거부를 확인했습니다. `scripts/stop-worktree-processes-test.ps1`의 Windows 경로 대역 테스트도 통과했습니다. |
| T2 | 정적 검증 | `python scripts/check-ai-readiness.py`, `python scripts/autonomous_spec_loop.py validate`, `git diff --check` 및 변경된 Bash·PowerShell·Python 구문 검사가 통과했습니다. |
| T2 | 백엔드 회귀 | `gradlew.bat test --quiet` 451건 중 449건 통과, 스위트에서 제외한 2건, 실패 0건입니다. 테스트용 Gradle 데몬을 중지했습니다. |
| T2 | 프론트 회귀 | `npm run lint` 통과. `npm test`·`npm run build`·`npm run test:e2e`는 Vite 또는 Playwright의 프로세스 시작 권한 오류(`spawn EPERM`)가 발생했습니다. Vite의 네이티브 설정 로더와 심볼릭 링크 보존 옵션으로 빌드를 통과했습니다. 같은 설정과 Vitest 스레드로 전체 140건 중 132건이 통과했고 8건이 5초 제한에 걸렸습니다. 실패한 4개 파일 재실행에서 7건이 통과했습니다. 남은 `src/App.test.tsx` TC-08은 기본 5초 제한에서 시간 초과했고 게시 전 검증 기준인 30초로 실행해 통과했습니다. |

전체 백엔드 테스트는 451건 중 449건 통과, 2건은 스위트에서 건너뛰도록 표시됐으며 실패는 0건입니다. 프론트 lint와 빌드는 통과했습니다. 전체 Vitest 첫 실행은 17개 파일 중 11개 파일에서 실패했고, 해당 11개 파일의 재실행에서 테스트 107건이 모두 통과했습니다. Compose 설정 검사는 통과했으며 Docker API 접근이 거부되어 컨테이너 재빌드·상태·런타임 스모크는 확인하지 못했습니다.
