# 관리자 사용자 검색은 이메일 대신 사용자 코드로 한다

```yaml
id: adr-032-admin-search-by-user-code
status: accepted
risk: Medium
author: Claude
approved_by: 개발자 (2026-12-08)
related_issues: "#330, #346"
related_adrs:
  - adr-023-no-server-resume-storage
```

## Context

관리자 화면에서 사용자별 AI 사용량을 확인하려면 사용자를 찾을 방법이 필요합니다. 서버는 이메일·이름을 저장하지 않으며(`V4__minimize_account_storage.sql`, [ADR-023](adr-023-no-server-resume-storage.md)), 개인정보 처리방침도 아직 없습니다.

## Decision

- 관리자 검색 키는 기존 사용자 코드 `userRef`(user_id SHA-256 앞 8자)입니다.
- 관리자 API(`GET /api/admin/ai-usage/users`, `/users/{userRef}`, `calls?userRef=`) 응답에는 user_id·이메일·이름·원문을 넣지 않습니다. 마이그레이션은 없습니다.
- 이메일 검색은 개인정보 처리방침과 이메일 저장 결정이 먼저 있어야 하며, 그때 새 ADR로 바꿉니다.

## Alternatives considered

- 이메일 저장 후 이메일 검색: 처리방침 없이 개인정보를 새로 보관하게 됩니다.

## Consequences

- 관리자는 사용자에게 받은 사용자 코드로만 조회할 수 있습니다.
- 구현은 [#330 Spec](https://github.com/silverThunder09/jdsnack-agent-os-project/pull/346) T6입니다.
