package com.jdsnack.coverletter;

import com.fasterxml.jackson.databind.JsonNode;
import com.jdsnack.analysis.AiUsageQuotaService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import com.jdsnack.diagnose.DiagnoseService;
import com.jdsnack.diagnose.DiagnosisMode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

/**
 * 자기소개서 문항별 경험 후보·개요·초안. 입력을 검증한 뒤 기존 일일 한도를 한 번 사용하고 provider를 호출한다.
 * 문항·이력서·초안은 저장하지 않는다.
 */
@Service
public class CoverLetterService {

    static final String QUOTA_ENDPOINT = "/api/analysis/cover-letter";
    static final int MAX_QUESTIONS = 5;
    static final int MAX_QUESTION_LENGTH = 500;
    static final int MAX_ANSWER_LENGTH = 3_000;

    private final DiagnosisMode diagnosisMode;
    private final DiagnoseService diagnoseService;
    private final AiUsageQuotaService quotaService;
    private final CoverLetterProvider stubProvider;
    private final CoverLetterProvider fixtureProvider;
    private final CoverLetterProvider geminiProvider;

    public CoverLetterService(
            @Value("${jdsnack.diagnosis.mode:stub}") String diagnosisMode,
            DiagnoseService diagnoseService,
            AiUsageQuotaService quotaService,
            StubCoverLetterProvider stubProvider,
            FixtureCoverLetterProvider fixtureProvider,
            GeminiCoverLetterProvider geminiProvider
    ) {
        this.diagnosisMode = DiagnosisMode.from(diagnosisMode);
        this.diagnoseService = diagnoseService;
        this.quotaService = quotaService;
        this.stubProvider = stubProvider;
        this.fixtureProvider = fixtureProvider;
        this.geminiProvider = geminiProvider;
    }

    public CoverLetterResponse generate(String userId, CoverLetterRequest request) {
        if (request == null) {
            throw new ApiException(ErrorCode.EMPTY_RESUME);
        }
        String resumeText = diagnoseService.validate(request.resumeText());
        List<CoverLetterQuestion> questions = questions(request.questions());

        quotaService.reserveAnalysis(userId, QUOTA_ENDPOINT);
        List<String> passages = CoverLetterComposer.passages(resumeText);
        return CoverLetterComposer.compose(passages, questions, selectProvider().select(passages, questions));
    }

    private List<CoverLetterQuestion> questions(List<CoverLetterRequest.Question> raw) {
        if (raw == null || raw.isEmpty() || raw.size() > MAX_QUESTIONS) {
            throw new ApiException(ErrorCode.INVALID_COVER_LETTER_INPUT);
        }
        List<CoverLetterQuestion> questions = new ArrayList<>();
        for (CoverLetterRequest.Question question : raw) {
            if (question == null || question.text() == null) {
                throw new ApiException(ErrorCode.INVALID_COVER_LETTER_INPUT);
            }
            String text = question.text().strip();
            int textLength = CoverLetterComposer.length(text);
            if (textLength < 1 || textLength > MAX_QUESTION_LENGTH) {
                throw new ApiException(ErrorCode.INVALID_COVER_LETTER_INPUT);
            }
            questions.add(new CoverLetterQuestion(text, maxLength(question.maxLength())));
        }
        return questions;
    }

    private int maxLength(JsonNode value) {
        if (value == null || !value.isIntegralNumber() || !value.canConvertToInt()) {
            throw new ApiException(ErrorCode.INVALID_COVER_LETTER_INPUT);
        }
        int maxLength = value.intValue();
        if (maxLength < 1 || maxLength > MAX_ANSWER_LENGTH) {
            throw new ApiException(ErrorCode.INVALID_COVER_LETTER_INPUT);
        }
        return maxLength;
    }

    private CoverLetterProvider selectProvider() {
        return switch (diagnosisMode) {
            case STUB -> stubProvider;
            case FIXTURE -> fixtureProvider;
            case AI_LOCAL -> geminiProvider;
        };
    }
}
