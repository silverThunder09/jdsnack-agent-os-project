package com.jdsnack.jd;

import com.jdsnack.common.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
class JdFetchAdminController {
    private final JdFetchSummaryService service;

    JdFetchAdminController(JdFetchSummaryService service) {
        this.service = service;
    }

    @GetMapping("/api/admin/jd-fetch/summary")
    public ApiResponse<JdFetchSummary> summary(@RequestParam(name = "days", required = false) String days) {
        return ApiResponse.success(service.summarize(days));
    }
}
