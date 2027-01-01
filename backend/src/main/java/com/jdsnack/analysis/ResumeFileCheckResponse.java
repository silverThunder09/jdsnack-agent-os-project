package com.jdsnack.analysis;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record ResumeFileCheckResponse(Status status, Integer textLength, Integer pageCount) {
    public enum Status {
        READY,
        LOW_EXTRACTABLE_TEXT
    }
}
