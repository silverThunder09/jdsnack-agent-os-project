package com.jdsnack.agentinbox;

import java.util.List;

/**
 * 에이전트가 보내는 공고 본문. {@code title}과 {@code sourceUrl}만 필수이고 나머지는 선택이다.
 *
 * <p>항목별 상세 값({@code location}·{@code career}·{@code employmentType}·{@code duties}·
 * {@code requirements}·{@code preferred}·{@code techStack})은 나중에 붙은 선택 필드라, 보내지 않는
 * 기존 에이전트 요청도 그대로 통과한다. {@code agentName}을 비우면
 * {@link AgentJobPostingDraft#DEFAULT_AGENT_NAME}로 기록한다.
 */
public record AgentJobPostingIngestRequest(
        String agentName,
        String title,
        String companyName,
        String sourceUrl,
        String deadline,
        String description,
        String location,
        String career,
        String employmentType,
        List<String> duties,
        List<String> requirements,
        List<String> preferred,
        List<String> techStack
) {
}
