package com.jdsnack.coverletter;

import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ApiResponse;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;

@RestController
public class CoverLetterController {

    private final CoverLetterService coverLetterService;

    public CoverLetterController(CoverLetterService coverLetterService) {
        this.coverLetterService = coverLetterService;
    }

    @PostMapping(value = "/api/analysis/cover-letter", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ApiResponse<CoverLetterResponse> generate(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @RequestBody(required = false) CoverLetterRequest request
    ) {
        return ApiResponse.success(coverLetterService.generate(userId, request));
    }
}
