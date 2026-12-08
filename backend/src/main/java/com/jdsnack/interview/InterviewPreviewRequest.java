package com.jdsnack.interview;

import java.util.List;
import java.util.Objects;

public record InterviewPreviewRequest(
        ResumeSource resumeSource,
        String jobTitle,
        String jdText,
        AnalysisContext analysisContext
) {

    public InterviewPreviewRequest {
        if (analysisContext == null) {
            analysisContext = new AnalysisContext(List.of(), List.of());
        }
    }

    public InterviewPreviewRequest(ResumeSource resumeSource, String jobTitle, String jdText) {
        this(resumeSource, jobTitle, jdText, null);
    }

    public record ResumeSource(
            String type,
            String value
    ) {
    }

    public record AnalysisContext(List<String> gaps, List<String> missingKeywords) {

        public AnalysisContext {
            gaps = normalize(gaps);
            missingKeywords = normalize(missingKeywords);
        }

        boolean hasEvidence() {
            return !gaps.isEmpty() || !missingKeywords.isEmpty();
        }

        private static List<String> normalize(List<String> entries) {
            if (entries == null) {
                return List.of();
            }
            return entries.stream()
                    .filter(Objects::nonNull)
                    .map(String::strip)
                    .filter(entry -> !entry.isBlank() && entry.length() <= 1_000)
                    .distinct()
                    .limit(20)
                    .toList();
        }
    }
}
