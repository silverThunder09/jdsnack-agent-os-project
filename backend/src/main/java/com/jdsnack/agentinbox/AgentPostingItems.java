package com.jdsnack.agentinbox;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.util.List;

/**
 * 목록 항목 배열을 DB 한 칸(TEXT)에 담고 다시 읽는다. 항목이 여러 개인 값을 테이블로 나누지 않고
 * JSON 배열 문자열로 두는 이유는, 화면이 항목을 순서대로 보여 주기만 하고 개별 항목으로 조회할 일이
 * 없기 때문이다.
 */
final class AgentPostingItems {

    private static final TypeReference<List<String>> STRING_LIST = new TypeReference<>() {
    };

    private AgentPostingItems() {
    }

    /** 빈 목록은 {@code null}로 저장해 "값 없음"과 "빈 배열"을 DB에서 같게 다룬다. */
    static String toJson(ObjectMapper objectMapper, List<String> values) {
        if (values == null || values.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(values);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("공고 항목을 저장 형식으로 바꾸지 못했습니다.", exception);
        }
    }

    static List<String> fromJson(ObjectMapper objectMapper, String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            List<String> values = objectMapper.readValue(json, STRING_LIST);
            return values == null ? List.of() : List.copyOf(values);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("저장된 공고 항목을 읽지 못했습니다.", exception);
        }
    }
}
