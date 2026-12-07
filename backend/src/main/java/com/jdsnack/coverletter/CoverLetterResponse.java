package com.jdsnack.coverletter;

import java.util.List;

public record CoverLetterResponse(
        List<Answer> answers
) {

    public record Answer(
            String question,
            int maxLength,
            List<String> experiences,
            List<String> outline,
            String draft,
            CoverLetterStatus status
    ) {
    }
}
