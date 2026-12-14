package com.jdsnack.agentinbox;

/**
 * 에이전트가 보내는 공고 본문. {@code agentName}을 비우면 {@link AgentJobPostingDraft#DEFAULT_AGENT_NAME}로 기록한다.
 */
public record AgentJobPostingIngestRequest(
        String agentName,
        String title,
        String companyName,
        String sourceUrl,
        String deadline,
        String description
) {
}
