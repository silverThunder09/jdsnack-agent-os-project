package com.jdsnack.aicost;

import com.jdsnack.common.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** 관리자 전용 AI 사용량 API. role 판정은 AdminAccessInterceptor가 /api/admin/** 전체에 적용한다. */
@RestController
@RequestMapping("/api/admin/ai-usage")
public class AiUsageAdminController {

    private final AiUsageAdminService service;

    public AiUsageAdminController(AiUsageAdminService service) {
        this.service = service;
    }

    @GetMapping("/summary")
    public ApiResponse<AiUsageAdminResponses.Summary> summary(
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to
    ) {
        return ApiResponse.success(service.summary(from, to));
    }

    @GetMapping("/daily")
    public ApiResponse<List<AiUsageAdminResponses.DailyUsage>> daily(
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to
    ) {
        return ApiResponse.success(service.daily(from, to));
    }

    @GetMapping("/calls")
    public ApiResponse<AiUsageAdminResponses.CallPage> calls(
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            @RequestParam(required = false) String feature,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String page,
            @RequestParam(required = false) String size
    ) {
        return ApiResponse.success(service.calls(from, to, feature, status, page, size));
    }
}
