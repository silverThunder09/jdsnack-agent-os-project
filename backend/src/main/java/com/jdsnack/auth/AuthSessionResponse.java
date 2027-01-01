package com.jdsnack.auth;

import com.fasterxml.jackson.annotation.JsonInclude;

public record AuthSessionResponse(
        boolean authenticated,
        AuthenticatedUserResponse user,
        int dailyAnalysisLimit,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer remainingAnalysisCount
) {

    public static AuthSessionResponse unauthenticated(int dailyAnalysisLimit) {
        return new AuthSessionResponse(false, null, dailyAnalysisLimit, null);
    }
}
