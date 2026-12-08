package com.jdsnack.analysis;

public record ResumeFileCheckResponse(Status status) {
    public enum Status {
        READY,
        LOW_EXTRACTABLE_TEXT
    }
}
