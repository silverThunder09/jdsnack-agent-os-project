package com.jdsnack.analysis;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.*;
@Service
public class AiUsageQuotaService {
    public static final ZoneId SERVICE_ZONE = ZoneId.of("Asia/Seoul");
    private final AiUsageQuotaRepository repository;
    private final int dailyLimit;
    public AiUsageQuotaService(AiUsageQuotaRepository repository, @Value("${jdsnack.ai.usage.daily-limit:20}") int dailyLimit) { this.repository = repository; this.dailyLimit = dailyLimit; }
    @Transactional
    public void consume(String userId, String endpoint) {
        ZonedDateTime now = ZonedDateTime.now(SERVICE_ZONE);
        ZonedDateTime reset = now.toLocalDate().plusDays(1).atStartOfDay(SERVICE_ZONE);
        long retryAfter = Math.max(0, Duration.between(now, reset).getSeconds());
        var usage = repository.consume(userId, now.toLocalDate(), dailyLimit, endpoint, retryAfter, reset.toOffsetDateTime());
        if (!usage.reserved()) {
            throw new AiQuotaExceededException(usage);
        }
    }

}
