package com.jdsnack.auth;

import jakarta.servlet.http.HttpSession;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnProperty(name = "jdsnack.auth.smoke.enabled", havingValue = "true")
public class SmokeAuthController {

    private static final String SMOKE_PROVIDER_SUBJECT = "jdsnack-smoke-provider-subject";

    private final UserService userService;

    public SmokeAuthController(UserService userService) {
        this.userService = userService;
    }

    @PostMapping("/internal/test-auth/session")
    public ResponseEntity<Void> createSmokeSession(HttpSession session) {
        var profile = new GoogleUserProfile(
                SMOKE_PROVIDER_SUBJECT,
                "smoke-test@jdsnack.local",
                "JDSnack Smoke Test"
        );
        UserRecord user = userService.upsertGoogleUser(profile);
        session.setAttribute(GoogleAuthService.SESSION_USER_ID, user.id());
        session.setAttribute(GoogleAuthService.SESSION_PROFILE,
                new AuthenticatedUserResponse(user.id(), profile.email(), profile.displayName()));
        return ResponseEntity.noContent().build();
    }
}
