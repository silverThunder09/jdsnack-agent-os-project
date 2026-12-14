package com.jdsnack.agentinbox;

import java.time.Instant;

public record AgentInboxKeyStatusResponse(
        boolean hasKey,
        String prefix,
        Instant createdAt,
        Instant lastUsedAt
) {

    public static AgentInboxKeyStatusResponse none() {
        return new AgentInboxKeyStatusResponse(false, null, null, null);
    }

    public static AgentInboxKeyStatusResponse from(AgentInboxKey key) {
        return new AgentInboxKeyStatusResponse(true, key.keyPrefix(), key.createdAt(), key.lastUsedAt());
    }
}
