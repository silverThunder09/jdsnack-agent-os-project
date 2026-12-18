package com.jdsnack.agentinbox;

/** 여러 건을 한 번에 처리한 결과. 화면은 이 개수로 목록을 다시 불러온다. */
public record AgentPostingBulkResult(int affected) {
}
