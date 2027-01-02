# 이력서 본문과 상세 분석 결과를 서버에 저장하지 않음

```yaml
id: adr-023-no-server-resume-storage
status: accepted
risk: High
author: Claude
approved_by: 개발자 (2026-12-03 Issue #250, 2026-12-08 #324·#307 종료)
supersedes: adr-020-analysis-input-record
related_issues: "#250, #251, #307, #324"
```

## Context

[ADR-020](adr-020-analysis-input-record.md)은 제출 당시 이력서 텍스트·JD 본문을 사용자 소유 입력 스냅샷으로 저장하기로 했습니다. 이후 서비스에는 개인정보 처리방침 문서가 없고(로그인 화면 안내 문구만 있음), 이력서는 이름·연락처·경력 같은 개인정보를 담습니다. 분석에 필요한 처리는 한 요청 안에서 끝낼 수 있으므로, 보관 근거가 없는 데이터를 서버 DB에 남길 이유가 없었습니다.

2026-12-08에는 같은 이력서로 여러 공고를 분석하려고 이력서를 저장하는 기능(Issue #307, PR #324)이 올라왔지만, `saved_resume` 테이블에 이력서 본문을 평문으로 저장하는 방식이었습니다.

## Decision

- 새 분석 요청은 결과를 응답으로만 돌려주고, 이력서 본문·JD 입력·상세 결과·실행별 원장을 DB에 새로 기록하지 않습니다([PR #251](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/251)).
- DB에는 계정 식별자와 일일 사용량, AI 호출 비용 로그처럼 원문이 없는 운영 데이터만 남깁니다. 계정 이메일도 필수 저장 항목에서 뺐습니다(Flyway `V4__minimize_account_storage.sql`).
- [#583](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/583)에서 분석 기록의 조회·삭제와 쓰기 API를 폐기했습니다. 그때 유지했던 기존 기록 테이블(`analysis_feedback`, `analysis_history`, `analysis_input_snapshot`)과 보관 데이터는 Flyway `V12__drop_legacy_analysis_tables.sql`에서 삭제합니다.
- 이력서 저장 후 재사용 기능은 만들지 않습니다. [#307](https://github.com/silverThunder09/jdsnack-agent-os-project/issues/307)과 [PR #324](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/324)는 2026-12-08 개발자 결정으로 닫았습니다(not planned).
- 이 결정을 바꾸려면 개인정보 처리방침과 보관·파기 정책을 먼저 마련하고 새 ADR로 대체합니다.

## Alternatives considered

- ADR-020 유지(서버 DB에 입력 스냅샷 저장): 재시도·이력 재조회가 쉽지만 처리방침 없이 개인정보를 보관하게 됩니다.
- 이력서를 암호화해 서버에 저장: 보관 자체의 법적 근거 문제는 그대로입니다.
- 브라우저(localStorage·IndexedDB)에만 저장: 서버 보관 문제는 피하지만, 개발자가 기능 자체를 빼기로 해서 이번에는 구현하지 않습니다.

## Consequences

- 분석 재시도는 저장된 스냅샷이 아니라 사용자가 다시 제출하는 방식입니다. ADR-020과 DECISION-007(저장 흐름)·008·009·011~013 중 입력·결과 저장을 전제로 한 부분은 이 ADR로 대체됩니다.
- 과거 이력서 본문과 분석 결과는 `V12`가 적용되면 테이블째 지워지며, 마이그레이션으로 되돌릴 수 없습니다. Gemini 운영 키의 보관 조건 확인은 별도 운영 작업입니다.
- 관리자 기능도 원문·이메일 없이 동작해야 합니다([ADR-032](adr-032-admin-search-by-user-code.md)).

## Verification

- PR #251: 분석 요청 뒤 이력서 스냅샷·분석 결과·피드백·실행 원장 신규 기록 0건 테스트
- `PostgresMigrationTest`: `V12`가 기존 기록 테이블 3개만 지우고 계정과 사용량 데이터를 유지하는지 확인
