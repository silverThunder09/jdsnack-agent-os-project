package com.jdsnack.match;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

public record MatchPreviewResponse(
        int matchingScore,
        String summary,
        List<String> strengths,
        List<String> gaps,
        List<String> suggestions,
        List<String> matchedKeywords,
        List<String> partialKeywords,
        List<String> missingKeywords,
        @JsonInclude(JsonInclude.Include.NON_NULL) JdSections jdSections,
        @JsonInclude(JsonInclude.Include.NON_NULL) String headline,
        @JsonInclude(JsonInclude.Include.NON_NULL) List<MatchAssessments.Responsibility> responsibilities,
        @JsonInclude(JsonInclude.Include.NON_NULL) List<MatchAssessments.Preferred> preferred,
        @JsonInclude(JsonInclude.Include.NON_NULL) List<MatchAssessments.Requirement> requirements,
        @JsonInclude(JsonInclude.Include.NON_NULL) MatchExperience experience,
        @JsonInclude(JsonInclude.Include.NON_NULL) MatchTechStack techStack
) {
}
