# 테스트 시나리오

자동 테스트는 백엔드 `backend/src/test/java/com/jdsnack/agentinbox/AgentInboxControllerTest.java`, 프론트 `frontend/src/features/agent-inbox/AgentInboxView.test.tsx`와 `frontend/src/App.agentInbox.test.tsx`에 있습니다.

| TC | 시나리오 | 기대 결과 |
|---|---|---|
| TC-01 | 세션 없이 목록·키 조회·가져오기·삭제·키 해제를 요청한다 | 모두 `401 AUTHENTICATION_REQUIRED`, 추천함 데이터 없음 |
| TC-02 | 세션 없이 키 없이 인입을 요청한다 | `401 AGENT_INBOX_KEY_REQUIRED`, 행이 생기지 않음 |
| TC-03 | 잘못된 문자열 키로 인입을 요청한다 | `401 AGENT_INBOX_KEY_INVALID` |
| TC-04 | 키를 발급하고 조회한다 | 발급 응답에 원문·접두사, DB에는 64자 해시만, 조회는 `hasKey=true`와 같은 접두사 |
| TC-05 | 키로 공고 두 건을 차례로 보내고 목록을 조회한다 | 두 건 모두 `201`, 목록은 최신 수신 순 |
| TC-06 | 같은 공고 링크를 제목만 바꿔 두 번 보내고, 이어서 제목과 링크만 담아 한 번 더 보낸다 | 모두 `200 duplicate=true`, 목록 1건, 제목은 마지막 값, 빠진 회사명·마감은 기존 값 유지 |
| TC-07 | 제목 누락·공백, 링크 누락·`ftp`·상대 경로·사용자 정보 포함·제목 301자를 보낸다 | 모두 `400 INVALID_AGENT_POSTING` |
| TC-08 | 다른 사용자 세션으로 목록·가져오기·삭제를 시도한다 | 목록 0건, 가져오기·삭제 `404 AGENT_POSTING_NOT_FOUND`, 소유자 목록은 그대로 |
| TC-09 | 가져오기를 두 번 요청한다 | `IMPORTED`로 바뀌고 `importedAt`은 최초 값 유지 |
| TC-10 | 가져간 공고를 같은 링크로 다시 인입한다 | `duplicate=true`, 상태는 `IMPORTED` 유지 |
| TC-11 | 키를 재발급한 뒤 이전 키와 새 키로 인입한다 | 이전 키 401, 새 키 201, 활성 키 1개 |
| TC-12 | 연결 해제 뒤 키로 인입하고 키 상태를 조회한다 | 인입 401, `hasKey=false` |
| TC-13 | 공고를 삭제하고 다시 조회·삭제한다 | 첫 삭제 `204`, 목록 0건, 두 번째 삭제 `404` |
| TC-14 | 에이전트 이름 없이 인입하고 키 마지막 사용을 확인한다 | `agentName`이 `AI 에이전트`, `last_used_at` 기록 |
| TC-15 | 추천함 화면에서 목록을 불러온다 | 새 공고·가져간 공고 배지, 회사·마감·에이전트, 원본 링크가 보인다 |
| TC-16 | 카드에서 가져와서 분석하기를 누른다 | 가져오기 API 1회, 카드가 가져간 공고로 바뀌고 분석 입력 이동 콜백에 `IMPORTED` 공고 전달 |
| TC-17 | 삭제 확인을 취소한 뒤 다시 승인해 삭제한다 | 취소 시 API 미호출, 승인 시 삭제 API 호출과 빈 상태 표시 |
| TC-18 | 키가 없을 때와 있을 때 연결 카드를 본다 | 없으면 `연결 키 만들기`, 있으면 접두사·`키 재발급`·`연결 해제` |
| TC-19 | 키를 발급하고 닫는다 | 키 원문이 한 번 보이고 `닫기` 뒤 사라진다 |
| TC-20 | 연결 해제를 누른다 | 해제 API 호출, `연결 키 만들기`로 돌아감 |
| TC-21 | 목록 요청이 실패한다 | `role="alert"` 오류 문구 표시 |
| TC-22 | 로그인 상태로 `/agent-inbox`를 연다 | 추천함 제목과 `에이전트 추천함` 메뉴(`aria-current="page"`) |
| TC-23 | 비로그인 상태로 `/agent-inbox`를 연다 | 공개 홈 제목만, 추천함 제목·내비게이션 없음 |
| TC-24 | 백엔드 전체 테스트와 프론트 lint·빌드·단위 테스트를 실행한다 | 모두 통과(백엔드 실패 0건, 프론트 149건 통과) |

## 보조 검증

- 로컬 실행 smoke: 빌드한 jar를 `--server.port=18080`과 `jdsnack.auth.smoke.enabled=true`로 띄워 스모크 세션을 만들고, 키 발급 → 인입(201) → 중복(200, `duplicate=true`) → 목록 → 가져오기 → 삭제(204/404) → 재발급·해제 → 로그에 키 원문 없음을 HTTP로 확인했습니다.
- 실행 환경에 Docker가 없어 Compose 기동과 `scripts/smoke-test.sh`는 실행하지 못했고, Playwright 브라우저 내려받기가 차단돼 `npm run test:e2e`는 실행하지 못했습니다.
