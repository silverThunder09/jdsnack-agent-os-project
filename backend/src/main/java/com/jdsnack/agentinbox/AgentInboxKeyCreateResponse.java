package com.jdsnack.agentinbox;

import java.time.Instant;

/**
 * 발급 응답. {@code key}는 이 응답에서 한 번만 전달하며 서버는 해시만 보관한다.
 */
public record AgentInboxKeyCreateResponse(
        String key,
        String prefix,
        Instant createdAt
) {
}
