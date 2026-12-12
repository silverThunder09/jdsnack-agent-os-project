package com.jdsnack.auth;

public record AuthSessionResponse(
        boolean authenticated,
        AuthenticatedUserResponse user,
        int dailyAnalysisLimit
) {

    public static AuthSessionResponse unauthenticated(int dailyAnalysisLimit) {
        return new AuthSessionResponse(false, null, dailyAnalysisLimit);
    }
}
