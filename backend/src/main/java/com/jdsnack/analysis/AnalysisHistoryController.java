package com.jdsnack.analysis;

import com.jdsnack.auth.GoogleAuthService;
import com.jdsnack.common.ApiException;
import com.jdsnack.common.ApiResponse;
import com.jdsnack.common.ErrorCode;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
public class AnalysisHistoryController {

    private final AnalysisHistoryService historyService;

    public AnalysisHistoryController(AnalysisHistoryService historyService) {
        this.historyService = historyService;
    }

    @PostMapping({
            "/api/analysis-histories",
            "/api/analysis-histories/file",
            "/api/analysis-histories/{historyId}/retry",
            "/api/analysis-histories/{historyId}/feedback"
    })
    public void rejectHistoryWrite() {
        throw new ApiException(ErrorCode.ANALYSIS_HISTORY_WRITE_DISABLED);
    }

    @GetMapping("/api/analysis-histories")
    public ApiResponse<List<AnalysisHistorySummaryResponse>> list(HttpSession session) {
        return ApiResponse.success(historyService.list(userId(session)));
    }

    @GetMapping("/api/analysis-histories/compare")
    public ApiResponse<AnalysisHistoryComparisonResponse> compare(
            @RequestParam(name = "historyIds", required = false) List<String> historyIds,
            HttpSession session
    ) {
        return ApiResponse.success(historyService.compare(userId(session), historyIds));
    }

    @GetMapping("/api/analysis-histories/{historyId}")
    public ApiResponse<AnalysisHistoryResponse> get(
            @PathVariable String historyId,
            HttpSession session
    ) {
        return ApiResponse.success(historyService.get(userId(session), historyId));
    }

    @DeleteMapping("/api/analysis-histories/{historyId}")
    public ResponseEntity<Void> delete(
            @PathVariable String historyId,
            HttpSession session
    ) {
        historyService.delete(userId(session), historyId);
        return ResponseEntity.noContent().build();
    }

    private String userId(HttpSession session) {
        return (String) session.getAttribute(GoogleAuthService.SESSION_USER_ID);
    }
}
