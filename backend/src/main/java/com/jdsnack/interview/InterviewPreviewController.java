package com.jdsnack.interview;

import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ApiResponse;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;

@RestController
public class InterviewPreviewController {

    private final InterviewPreviewService interviewPreviewService;
    private final InterviewFeedbackService interviewFeedbackService;

    public InterviewPreviewController(InterviewPreviewService interviewPreviewService, InterviewFeedbackService interviewFeedbackService) {
        this.interviewPreviewService = interviewPreviewService;
        this.interviewFeedbackService = interviewFeedbackService;
    }

    @PostMapping("/api/interview/preview")
    public ApiResponse<InterviewPreviewResponse> preview(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @RequestBody(required = false) InterviewPreviewRequest request
    ) {
        return ApiResponse.success(interviewPreviewService.preview(userId, request));
    }

    @PostMapping(value = "/api/interview/feedback", consumes = "application/json")
    public ApiResponse<InterviewFeedbackResponse> feedback(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @RequestBody(required = false) InterviewFeedbackRequest request
    ) {
        return ApiResponse.success(interviewFeedbackService.evaluate(userId, request));
    }
}
