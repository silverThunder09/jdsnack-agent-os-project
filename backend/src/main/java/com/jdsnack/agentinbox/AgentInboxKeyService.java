package com.jdsnack.agentinbox;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;

@Service
public class AgentInboxKeyService {

    static final String KEY_PREFIX_MARKER = "jds_";
    private static final int KEY_BYTES = 32;
    private static final int PREFIX_LENGTH = 12;

    private final AgentInboxKeyRepository repository;
    private final SecureRandom secureRandom = new SecureRandom();

    public AgentInboxKeyService(AgentInboxKeyRepository repository) {
        this.repository = repository;
    }

    public AgentInboxKeyStatusResponse status(String userId) {
        return repository.findActiveByUserId(userId)
                .map(AgentInboxKeyStatusResponse::from)
                .orElseGet(AgentInboxKeyStatusResponse::none);
    }

    /**
     * 연결 키를 발급한다. 기존 활성 키가 있으면 폐기하고 새 키 하나만 남긴다. 원문은 이 응답에서만
     * 돌려주고 저장소에는 해시를 기록한다.
     */
    public AgentInboxKeyCreateResponse issue(String userId) {
        String rawKey = generateKey();
        repository.revokeAllByUserId(userId);
        AgentInboxKey created = repository.insert(userId, hash(rawKey), rawKey.substring(0, PREFIX_LENGTH));
        return new AgentInboxKeyCreateResponse(rawKey, created.keyPrefix(), created.createdAt());
    }

    public void revoke(String userId) {
        repository.revokeAllByUserId(userId);
    }

    /**
     * 인입 요청의 키를 검증하고 소유자 식별자를 돌려준다. 키가 없거나 폐기·불일치면 401로 거절한다.
     */
    public String verify(String rawKey) {
        if (rawKey == null || rawKey.isBlank()) {
            throw new ApiException(ErrorCode.AGENT_INBOX_KEY_REQUIRED);
        }

        Optional<AgentInboxKey> key = repository.findActiveByHash(hash(rawKey.trim()));
        AgentInboxKey matched = key.orElseThrow(() -> new ApiException(ErrorCode.AGENT_INBOX_KEY_INVALID));
        repository.touchLastUsed(matched.id());
        return matched.userId();
    }

    private String generateKey() {
        byte[] bytes = new byte[KEY_BYTES];
        secureRandom.nextBytes(bytes);
        return KEY_PREFIX_MARKER + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private String hash(String rawKey) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(rawKey.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is not available", exception);
        }
    }
}
