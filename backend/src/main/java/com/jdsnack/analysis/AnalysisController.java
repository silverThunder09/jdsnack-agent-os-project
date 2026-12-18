package com.jdsnack.analysis;

import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ApiResponse;
import com.jdsnack.sentence.SentencePreviewResponse;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.multipart.MultipartFile;

@RestController
public class AnalysisController {

    private final AnalysisService analysisService;

    public AnalysisController(AnalysisService analysisService) {
        this.analysisService = analysisService;
    }

    @PostMapping(value = "/api/analysis", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ApiResponse<AnalysisResponse> analyze(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @RequestBody(required = false) AnalysisRequest request
    ) {
        return ApiResponse.success(analysisService.analyze(userId, request));
    }

    @PostMapping(value = "/api/analysis", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<AnalysisResponse> analyzeFile(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @RequestPart("resumeFile") MultipartFile file,
            @RequestPart("input") AnalysisRequest request
    ) {
        return ApiResponse.success(analysisService.analyzeFile(userId, request, file));
    }

    @PostMapping(value = "/api/analysis/resume-file-check", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<ResumeFileCheckResponse> checkResumeFile(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @RequestPart(value = "resumeFile", required = false) MultipartFile file
    ) {
        return ApiResponse.success(analysisService.checkResumeFile(file));
    }

    @PostMapping(value = "/api/analysis/sentence", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ApiResponse<SentencePreviewResponse> previewSentence(
            @SessionAttribute(GoogleAuthService.SESSION_USER_ID) String userId,
            @RequestBody(required = false) SentenceAnalysisRequest request
    ) {
        return ApiResponse.success(analysisService.previewSentence(userId, request));
    }
}
