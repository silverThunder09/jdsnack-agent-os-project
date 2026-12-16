package com.jdsnack.agentinbox;

import java.util.List;

/** 여러 건을 한 번에 처리할 때 고른 공고 id 목록. */
public record AgentPostingBulkRequest(List<String> postingIds) {
}
