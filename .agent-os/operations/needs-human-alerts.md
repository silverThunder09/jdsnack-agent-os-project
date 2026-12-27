# Needs-human Discord 알림

## 목적

무인 루프가 사람 판단을 기다리는 상태에 도달하면 macOS Keychain을 사용하는 환경에서 Discord로 보조 알림을 보냅니다. 워커의 실행이 멈췄을 때 보내는 Slack·Windows 알림은 [루프 워커의 멈춤 알림](loop-worker.md#루프-멈춤-알림)에서 확인합니다. [ADR-060](../adr/adr-060-loop-stop-watchdog.md)

## 발송 범위

- [PR 피드백 감지기](../../scripts/loop-feedback.sh)가 `needs_human`을 처리할 때(`--source pr-feedback-detector`)
- 같은 스크립트가 CI 실패 자동 수리 한도에 도달해 멈출 때(`--source ci-rejection`)
- [루프 실행기](../../scripts/loop-execute.mjs)가 작업을 `needs-human`으로 종료할 때(`--source autonomous-spec-loop`)

알림에는 발생원, 브랜치, 사유, 링크만 포함합니다. 호출자가 링크를 생략하면 저장소 PR 목록 또는 GitHub 알림 페이지로 연결합니다.

## Keychain 설정

webhook URL은 저장소·`.env`·GitHub Issue에 넣지 않고 macOS Keychain에만 저장합니다.

```sh
read -rs 'JDSNACK_DISCORD_WEBHOOK_URL?Discord webhook URL: '
security add-generic-password -U \
  -s jdsnack-discord-webhook \
  -a webhook-url \
  -w "$JDSNACK_DISCORD_WEBHOOK_URL"
unset JDSNACK_DISCORD_WEBHOOK_URL
```

기본 Keychain service/account는 `jdsnack-discord-webhook` / `webhook-url`입니다. 다른 값을 사용해야 하면 실행기에 `JDSNACK_DISCORD_KEYCHAIN_SERVICE`, `JDSNACK_DISCORD_KEYCHAIN_ACCOUNT` 환경변수로만 전달합니다.

## 호출 계약

```sh
bash scripts/notify-needs-human.sh \
  --source pr-feedback-detector \
  --repository silverThunder09/jdsnack-agent-os-project \
  --branch codex/example \
  --reason required_checks_unknown \
  --url https://github.com/silverThunder09/jdsnack-agent-os-project/pulls
```

[알림 스크립트](../../scripts/notify-needs-human.sh)는 `security` 또는 `curl`이 없는 환경에서 경고만 남기고 종료 코드 0을 반환합니다. Keychain에서 webhook을 읽을 수 없으면 발송 없이 종료하며, Discord 전송 실패 시에는 경고를 남깁니다.

`--event-key`와 `shasum`을 사용할 수 있으면 macOS Application Support의 상태 파일로 같은 사건의 재발송을 막습니다. 전송 실패 시 상태 파일을 남기지 않아 다음 실행에서 재시도할 수 있습니다.
