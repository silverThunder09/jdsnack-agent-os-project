package com.jdsnack.agentinbox;

import java.time.Instant;

/**
 * 에이전트가 공고를 보낼 때 쓰는 사용자별 연결 키. 원문은 발급 응답에서 한 번만 보여 주고
 * 저장소에는 SHA-256 해시만 둔다.
 */
public record AgentInboxKey(
        String id,
        String userId,
        String keyHash,
        String keyPrefix,
        Instant createdAt,
        Instant lastUsedAt
) {
}
