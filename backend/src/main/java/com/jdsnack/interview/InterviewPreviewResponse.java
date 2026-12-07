package com.jdsnack.interview;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

public record InterviewPreviewResponse(
        List<Question> questions,
        String strategy,
        String summary
) {

    public record Question(
            String question,
            String category,
            String keypoints,
            @JsonInclude(JsonInclude.Include.NON_NULL) Evidence evidence
    ) {
        public Question(String question, String category, String keypoints) {
            this(question, category, keypoints, null);
        }

        boolean isGapBased() {
            return evidence != null && evidence.type() != EvidenceType.RESUME;
        }
    }

    public record Evidence(EvidenceType type, String text) {
    }

    public enum EvidenceType {
        GAP, MISSING_KEYWORD, RESUME
    }
}
