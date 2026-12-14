package com.jdsnack.agentinbox;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

@Repository
public class AgentInboxKeyRepository {

    private final JdbcTemplate jdbcTemplate;

    public AgentInboxKeyRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public Optional<AgentInboxKey> findActiveByHash(String keyHash) {
        return jdbcTemplate.query(
                """
                        SELECT key_id, user_id, key_hash, key_prefix, created_at, last_used_at
                        FROM agent_inbox_key
                        WHERE key_hash = ? AND revoked_at IS NULL
                        """,
                rowMapper(),
                keyHash
        ).stream().findFirst();
    }

    public Optional<AgentInboxKey> findActiveByUserId(String userId) {
        return jdbcTemplate.query(
                """
                        SELECT key_id, user_id, key_hash, key_prefix, created_at, last_used_at
                        FROM agent_inbox_key
                        WHERE user_id = ? AND revoked_at IS NULL
                        ORDER BY created_at DESC, key_id DESC
                        """,
                rowMapper(),
                userId
        ).stream().findFirst();
    }

    public AgentInboxKey insert(String userId, String keyHash, String keyPrefix) {
        String keyId = UUID.randomUUID().toString();
        jdbcTemplate.update(
                """
                        INSERT INTO agent_inbox_key (key_id, user_id, key_hash, key_prefix, created_at, last_used_at, revoked_at)
                        VALUES (?, ?, ?, ?, ?, NULL, NULL)
                        """,
                keyId,
                userId,
                keyHash,
                keyPrefix,
                Instant.now()
        );

        return findActiveByUserId(userId).orElseThrow();
    }

    /** 재발급·연결 해제는 기존 활성 키를 모두 폐기한다. 사용자당 활성 키는 항상 하나다. */
    public int revokeAllByUserId(String userId) {
        return jdbcTemplate.update(
                "UPDATE agent_inbox_key SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL",
                Instant.now(),
                userId
        );
    }

    public void touchLastUsed(String keyId) {
        jdbcTemplate.update(
                "UPDATE agent_inbox_key SET last_used_at = ? WHERE key_id = ?",
                Instant.now(),
                keyId
        );
    }

    private RowMapper<AgentInboxKey> rowMapper() {
        return (resultSet, rowNum) -> new AgentInboxKey(
                resultSet.getString("key_id"),
                resultSet.getString("user_id"),
                resultSet.getString("key_hash"),
                resultSet.getString("key_prefix"),
                resultSet.getTimestamp("created_at").toInstant(),
                resultSet.getTimestamp("last_used_at") == null
                        ? null
                        : resultSet.getTimestamp("last_used_at").toInstant()
        );
    }
}
