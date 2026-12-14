package com.jdsnack.agentinbox;

/**
 * 검증을 마친 공고 입력. 저장 계층은 이 값만 받아 원문 형식 판단을 하지 않는다.
 * {@code agentName}이 {@code null}이면 저장할 때 {@link #DEFAULT_AGENT_NAME}로 기록한다.
 */
public record AgentJobPostingDraft(
        String agentName,
        String title,
        String companyName,
        String sourceUrl,
        String deadline,
        String description
) {

    public static final String DEFAULT_AGENT_NAME = "AI 에이전트";
}
