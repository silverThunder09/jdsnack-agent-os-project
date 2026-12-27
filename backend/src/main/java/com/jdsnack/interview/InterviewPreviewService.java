package com.jdsnack.interview;

import com.jdsnack.analysis.AiUsageQuotaService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.DiagnosisMode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class InterviewPreviewService {

    private static final int MIN_RESUME_LENGTH = 50;
    private static final int MAX_RESUME_LENGTH = 10_000;
    private static final int MAX_JD_LENGTH = 10_000;
    private static final int MAX_JOB_TITLE_LENGTH = 300;

    private final DiagnosisMode diagnosisMode;
    private final AiUsageQuotaService quotaService;
    private final InterviewPreviewProvider stubInterviewPreviewProvider;
    private final InterviewPreviewProvider fixtureInterviewPreviewProvider;
    private final InterviewPreviewProvider geminiInterviewPreviewProvider;

    public InterviewPreviewService(
            @Value("${jdsnack.diagnosis.mode:stub}") String diagnosisMode,
            AiUsageQuotaService quotaService,
            StubInterviewPreviewProvider stubInterviewPreviewProvider,
            FixtureInterviewPreviewProvider fixtureInterviewPreviewProvider,
            GeminiInterviewPreviewProvider geminiInterviewPreviewProvider
    ) {
        this.diagnosisMode = DiagnosisMode.from(diagnosisMode);
        this.quotaService = quotaService;
        this.stubInterviewPreviewProvider = stubInterviewPreviewProvider;
        this.fixtureInterviewPreviewProvider = fixtureInterviewPreviewProvider;
        this.geminiInterviewPreviewProvider = geminiInterviewPreviewProvider;
    }

    public InterviewPreviewResponse preview(String userId, InterviewPreviewRequest request) {
        InterviewPreviewRequest validated = validate(request);
        if (diagnosisMode != DiagnosisMode.STUB) {
            quotaService.reserveInterview(userId, "/api/interview/preview");
        }
        return selectProvider().preview(validated);
    }

    /** 길이를 확인한 값과 제공자에 보내는 값이 같도록 앞뒤 공백을 뺀 요청을 돌려준다. */
    private InterviewPreviewRequest validate(InterviewPreviewRequest request) {
        if (request == null || request.resumeSource() == null) {
            throw new ApiException(ErrorCode.EMPTY_RESUME);
        }

        String type = normalized(request.resumeSource().type());
        String value = normalized(request.resumeSource().value());

        if (value == null || value.isBlank()) {
            throw new ApiException(ErrorCode.EMPTY_RESUME);
        }

        if (!"TEXT".equals(type) && !"FILE".equals(type)) {
            throw new ApiException(ErrorCode.EMPTY_RESUME);
        }

        if (value.length() < MIN_RESUME_LENGTH) {
            throw new ApiException(ErrorCode.TEXT_TOO_SHORT);
        }

        if (value.length() > MAX_RESUME_LENGTH) {
            throw new ApiException(ErrorCode.TEXT_TOO_LONG);
        }

        String jobTitle = normalized(request.jobTitle());
        if (jobTitle != null && jobTitle.length() > MAX_JOB_TITLE_LENGTH) {
            throw new ApiException(ErrorCode.INVALID_REQUEST);
        }

        String jdText = normalized(request.jdText());
        if (jdText != null && jdText.length() > MAX_JD_LENGTH) {
            throw new ApiException(ErrorCode.JD_TEXT_TOO_LONG);
        }

        return new InterviewPreviewRequest(
                new InterviewPreviewRequest.ResumeSource(type, value), jobTitle, jdText, request.analysisContext());
    }

    private InterviewPreviewProvider selectProvider() {
        return switch (diagnosisMode) {
            case STUB -> stubInterviewPreviewProvider;
            case FIXTURE -> fixtureInterviewPreviewProvider;
            case AI_LOCAL -> geminiInterviewPreviewProvider;
        };
    }

    private String normalized(String value) {
        return value == null ? null : value.trim();
    }
}
