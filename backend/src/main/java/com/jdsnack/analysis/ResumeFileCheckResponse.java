package com.jdsnack.analysis;

import com.fasterxml.jackson.annotation.JsonInclude;

public record ResumeFileCheckResponse(Status status, @JsonInclude(JsonInclude.Include.NON_NULL) Integer textLength) {
    public enum Status {
        READY,
        LOW_EXTRACTABLE_TEXT
    }
}
