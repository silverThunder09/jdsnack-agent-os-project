package com.jdsnack.interview;

import com.jdsnack.analysis.AiUsageQuotaService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.DiagnoseService;
import com.jdsnack.diagnose.DiagnosisMode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class InterviewFeedbackService {

    static final String QUOTA_ENDPOINT = "/api/interview/feedback";

    private final DiagnosisMode mode;
    private final DiagnoseService diagnoseService;
    private final AiUsageQuotaService quotaService;
    private final GeminiInterviewPreviewProvider gemini;

    public InterviewFeedbackService(
            @Value("${jdsnack.diagnosis.mode:stub}") String mode,
            DiagnoseService diagnoseService,
            AiUsageQuotaService quotaService,
            GeminiInterviewPreviewProvider gemini
    ) {
        this.mode = DiagnosisMode.from(mode);
        this.diagnoseService = diagnoseService;
        this.quotaService = quotaService;
        this.gemini = gemini;
    }

    public InterviewFeedbackResponse evaluate(String userId, InterviewFeedbackRequest request) {
        if (request == null || !validEntry(request.question()) || !validEntry(request.answer())
                || (request.jdText() != null && request.jdText().length() > 10_000)) {
            throw new ApiException(ErrorCode.INVALID_FEEDBACK_INPUT);
        }
        String resumeText = diagnoseService.validate(request.resumeText());
        if (mode == DiagnosisMode.STUB) {
            throw new ApiException(ErrorCode.INTERVIEW_FEEDBACK_NOT_ENABLED);
        }
        quotaService.reserveLegacyFeedback(userId, QUOTA_ENDPOINT);
        if (mode == DiagnosisMode.FIXTURE) {
            return new InterviewFeedbackResponse(
                    "답변에서 본인이 맡은 역할을 설명했어요.",
                    "어떤 판단을 내렸고 결과를 어떻게 확인했는지 덧붙여 보세요.",
                    "팀의 성과와 본인의 기여를 구분해 설명해 보세요."
            );
        }
        return gemini.feedback(new InterviewFeedbackRequest(
                request.question().strip(), request.answer().strip(), resumeText, request.jdText()
        ));
    }

    private boolean validEntry(String text) {
        return text != null && text.length() <= 1_000 && !text.isBlank();
    }
}
