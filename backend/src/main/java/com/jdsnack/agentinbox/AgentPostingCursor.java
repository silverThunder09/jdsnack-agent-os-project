package com.jdsnack.agentinbox;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;

/**
 * 목록의 다음 페이지를 가리키는 커서. 정렬 키인 {@code (created_at, posting_id)}를 그대로 담아
 * 중간에 새 공고가 들어와도 같은 자리에서 이어 읽게 한다.
 *
 * <p>형식은 클라이언트가 해석하지 않도록 불투명한 Base64URL 문자열로 준다. 깨진 값은 400이다.
 */
public record AgentPostingCursor(Instant createdAt, String postingId) {

    private static final String SEPARATOR = "|";

    public String encode() {
        String raw = createdAt.toString() + SEPARATOR + postingId;
        return Base64.getUrlEncoder().withoutPadding().encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    public static AgentPostingCursor decode(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            String raw = new String(Base64.getUrlDecoder().decode(value.trim()), StandardCharsets.UTF_8);
            int separator = raw.indexOf(SEPARATOR);
            if (separator <= 0 || separator == raw.length() - 1) {
                throw new IllegalArgumentException("cursor is missing a sort key");
            }
            return new AgentPostingCursor(
                    Instant.parse(raw.substring(0, separator)),
                    raw.substring(separator + 1)
            );
        } catch (IllegalArgumentException exception) {
            throw new ApiException(ErrorCode.INVALID_AGENT_INBOX_QUERY);
        }
    }
}
