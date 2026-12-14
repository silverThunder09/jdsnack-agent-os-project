package com.jdsnack.agentinbox;

/**
 * 인입 결과. 같은 사용자·같은 공고 주소를 다시 보내면 새로 쌓지 않고 {@code duplicate=true}로 알린다.
 */
public record AgentInboxIngestResponse(
        boolean duplicate,
        AgentJobPostingResponse posting
) {
}
