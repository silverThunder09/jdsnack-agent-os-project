package com.jdsnack.auth;

public record AuthenticatedUserResponse(
        String id,
        String email,
        String displayName,
        UserRole role
) {

    public AuthenticatedUserResponse(String id, String email, String displayName) {
        this(id, email, displayName, UserRole.USER);
    }

    public static AuthenticatedUserResponse from(UserRecord user) {
        return new AuthenticatedUserResponse(user.id(), user.email(), user.displayName(), user.role());
    }

    /** role은 세션에 캐시하지 않고 매번 DB 값으로 채운다. */
    public AuthenticatedUserResponse withRole(UserRole currentRole) {
        return new AuthenticatedUserResponse(id, email, displayName, currentRole);
    }
}
