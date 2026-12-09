package com.jdsnack.auth;

import com.jdsnack.diagnose.DiagnosisMode;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnProperty(name = "jdsnack.auth.smoke.enabled", havingValue = "true")
public class SmokeAuthController {

    private static final String SMOKE_PROVIDER_SUBJECT = "jdsnack-smoke-provider-subject";

    private final UserService userService;
    private final DiagnosisMode diagnosisMode;

    public SmokeAuthController(UserService userService, @Value("${jdsnack.diagnosis.mode:stub}") String diagnosisMode) {
        this.userService = userService;
        this.diagnosisMode = DiagnosisMode.from(diagnosisMode);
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
        return ResponseEntity.noContent()
                .header("X-JDSnack-Diagnosis-Mode", diagnosisMode.name())
                .build();
    }
}
