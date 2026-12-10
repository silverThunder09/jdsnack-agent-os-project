package com.jdsnack.aicost;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

/** 관리자 AI 사용량 조회. 날짜 경계와 파라미터는 Asia/Seoul 기준이다. */
@Service
public class AiUsageAdminService {

    static final ZoneId SERVICE_ZONE = ZoneId.of("Asia/Seoul");
    static final int MAX_RANGE_DAYS = 92;
    static final int DEFAULT_PAGE_SIZE = 50;
    static final int MAX_PAGE_SIZE = 100;
    private static final int USER_PAGE_SIZE = 20;
    private static final int MAX_USER_PAGE_SIZE = 50;

    private final AiCallLogRepository repository;
    private final AiUsageUserRepository userRepository;
    private final AiCostProperties properties;
    private final int dailyLimit;
    private final Clock clock;

    @Autowired
    public AiUsageAdminService(AiCallLogRepository repository, AiUsageUserRepository userRepository,
                               AiCostProperties properties, @Value("${jdsnack.ai.usage.daily-limit:20}") int dailyLimit) {
        this(repository, userRepository, properties, dailyLimit, Clock.systemUTC());
    }

    AiUsageAdminService(AiCallLogRepository repository, AiUsageUserRepository userRepository, AiCostProperties properties,
                        int dailyLimit, Clock clock) {
        this.repository = repository;
        this.userRepository = userRepository;
        this.properties = properties;
        this.dailyLimit = dailyLimit;
        this.clock = clock;
    }

    /** 기본: 이번 달 1일 ~ 오늘. */
    public AiUsageAdminResponses.Summary summary(String fromParam, String toParam) {
        LocalDate today = today();
        DateRange range = range(fromParam, toParam, today.withDayOfMonth(1), today);
        List<AiCallLogRow> rows = repository.findBetween(range.startInstant(), range.endInstant());
        List<AiCallLogRow> todayRows = repository.findBetween(startOf(today), startOf(today.plusDays(1)));

        long failures = rows.stream().filter(AiCallLogRow::failed).count();
        return new AiUsageAdminResponses.Summary(
                range.from().toString(),
                range.to().toString(),
                sumCost(todayRows),
                sumCost(rows),
                properties.krwPerUsd(),
                rows.size(),
                rows.stream().map(AiCallLogRow::userId).filter(Objects::nonNull).distinct().count(),
                failures,
                rows.isEmpty() ? 0.0 : (double) failures / rows.size(),
                rows.stream().filter(row -> row.estimatedCostUsd() == null).count(),
                byFeature(rows),
                byModel(rows)
        );
    }

    /** 기본: 최근 30일. 호출이 없는 날도 0으로 채운다. */
    public List<AiUsageAdminResponses.DailyUsage> daily(String fromParam, String toParam) {
        LocalDate today = today();
        DateRange range = range(fromParam, toParam, today.minusDays(29), today);
        Map<LocalDate, List<AiCallLogRow>> byDate = new LinkedHashMap<>();
        for (LocalDate date = range.from(); !date.isAfter(range.to()); date = date.plusDays(1)) {
            byDate.put(date, new ArrayList<>());
        }
        for (AiCallLogRow row : repository.findBetween(range.startInstant(), range.endInstant())) {
            List<AiCallLogRow> bucket = byDate.get(row.createdAt().atZone(SERVICE_ZONE).toLocalDate());
            if (bucket != null) {
                bucket.add(row);
            }
        }
        return byDate.entrySet().stream()
                .map(entry -> new AiUsageAdminResponses.DailyUsage(
                        entry.getKey().toString(),
                        entry.getValue().size(),
                        entry.getValue().stream().filter(AiCallLogRow::failed).count(),
                        sumCost(entry.getValue()),
                        entry.getValue().stream().mapToLong(AiCallLogRow::totalTokens).sum()
                ))
                .toList();
    }

    /** 기본: 최근 7일, 50건, 최신순. */
    public AiUsageAdminResponses.CallPage calls(
            String fromParam,
            String toParam,
            String featureParam,
            String statusParam,
            String userRef,
            String pageParam,
            String sizeParam
    ) {
        LocalDate today = today();
        DateRange range = range(fromParam, toParam, today.minusDays(6), today);
        String feature = enumName(featureParam, AiCallFeature.values());
        String status = enumName(statusParam, AiCallStatus.values());
        int page = integer(pageParam, 0, 0, Integer.MAX_VALUE / MAX_PAGE_SIZE);
        int size = integer(sizeParam, DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
        String userId = userRef == null ? null : resolveUser(userRef).userId();

        List<AiUsageAdminResponses.CallItem> items = repository
                .findPage(range.startInstant(), range.endInstant(), feature, status, userId, page * size, size)
                .stream()
                .map(this::item)
                .toList();
        long total = repository.count(range.startInstant(), range.endInstant(), feature, status, userId);
        return new AiUsageAdminResponses.CallPage(items, page, size, total);
    }

    public AiUsageAdminResponses.UserPage users(String from, String to, String q, String pageParam, String sizeParam) {
        LocalDate today = today();
        DateRange range = range(from, to, today.minusDays(29), today);
        if (q != null && !q.matches("[0-9a-f]{1,8}")) {
            throw invalid();
        }
        int page = integer(pageParam, 0, 0, Integer.MAX_VALUE);
        int size = integer(sizeParam, USER_PAGE_SIZE, 1, MAX_USER_PAGE_SIZE);

        var usageByUser = userRepository.periodUsage(range.startInstant(), range.endInstant()).stream()
                .collect(Collectors.toMap(AiUsageUserRepository.PeriodUsage::userId, Function.identity()));
        var quotaByUser = userRepository.quotas(today, today, null).stream()
                .collect(Collectors.toMap(AiUsageUserRepository.Quota::userId, Function.identity()));
        List<AiUsageAdminResponses.UserUsage> matches = userRepository.accounts().stream()
                .filter(account -> q != null || usageByUser.containsKey(account.userId()))
                .map(account -> userUsage(account, usageByUser.get(account.userId()), quotaByUser.get(account.userId())))
                .filter(item -> q == null || item.userRef().startsWith(q))
                .sorted(Comparator.comparingLong(AiUsageAdminResponses.UserUsage::callCount).reversed()
                        .thenComparing(AiUsageAdminResponses.UserUsage::lastCalledAt,
                                Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(AiUsageAdminResponses.UserUsage::userRef)
                        .thenComparing(AiUsageAdminResponses.UserUsage::joinedAt))
                .toList();
        return new AiUsageAdminResponses.UserPage(
                matches.stream().skip((long) page * size).limit(size).toList(), page, size, matches.size());
    }

    private AiUsageAdminResponses.UserUsage userUsage(AiUsageUserRepository.Account account,
                                                       AiUsageUserRepository.PeriodUsage usage,
                                                       AiUsageUserRepository.Quota quota) {
        return new AiUsageAdminResponses.UserUsage(
                userRef(account.userId()), account.role(), displayTime(account.joinedAt()),
                quota == null ? 0 : quota.usedCount(), quota == null ? dailyLimit : quota.dailyLimit(),
                usage == null ? 0 : usage.callCount(), usage == null ? 0 : usage.failureCount(),
                usage == null ? BigDecimal.ZERO : usage.costUsd(),
                usage == null ? null : displayTime(usage.lastCalledAt())
        );
    }

    public AiUsageAdminResponses.UserDetail user(String ref) {
        var account = resolveUser(ref);
        LocalDate today = today();
        DateRange recent = new DateRange(today.minusDays(6), today);
        var quotas = userRepository.quotas(recent.from(), recent.to(), account.userId()).stream()
                .collect(Collectors.toMap(AiUsageUserRepository.Quota::date, Function.identity()));
        var todayQuota = quotas.get(today);
        List<AiUsageAdminResponses.AnalysisDay> days = recent.from().datesUntil(today.plusDays(1))
                .map(date -> new AiUsageAdminResponses.AnalysisDay(date.toString(),
                        quotas.containsKey(date) ? quotas.get(date).usedCount() : 0))
                .toList();
        var features = byFeature(repository.findBetween(recent.startInstant(), recent.endInstant(), account.userId()))
                .stream().map(row -> new AiUsageAdminResponses.UserFeatureUsage(row.feature(), row.callCount(), row.costUsd()))
                .toList();
        return new AiUsageAdminResponses.UserDetail(
                ref, account.role(), displayTime(account.joinedAt()),
                todayQuota == null ? 0 : todayQuota.usedCount(),
                todayQuota == null ? dailyLimit : todayQuota.dailyLimit(), days, features
        );
    }

    private AiUsageUserRepository.Account resolveUser(String ref) {
        if (!ref.matches("[0-9a-f]{8}")) {
            throw invalid();
        }
        var matches = userRepository.accounts().stream()
                .filter(account -> ref.equals(userRef(account.userId())))
                .limit(2)
                .toList();
        if (matches.size() > 1) {
            throw new ApiException(ErrorCode.AMBIGUOUS_USER_REF);
        }
        return matches.stream().findFirst().orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND));
    }

    private static String displayTime(Instant instant) {
        return instant.atZone(SERVICE_ZONE).toOffsetDateTime().toString();
    }

    private AiUsageAdminResponses.CallItem item(AiCallLogRow row) {
        return new AiUsageAdminResponses.CallItem(
                row.callId(),
                displayTime(row.createdAt()),
                row.feature(),
                row.modelName(),
                row.promptVersion(),
                row.promptTokens(),
                row.outputTokens(),
                row.thinkingTokens(),
                row.cachedTokens(),
                row.latencyMs(),
                row.status(),
                row.failureCode(),
                row.httpStatus(),
                row.estimatedCostUsd(),
                userRef(row.userId())
        );
    }

    private List<AiUsageAdminResponses.FeatureUsage> byFeature(List<AiCallLogRow> rows) {
        return group(rows, AiCallLogRow::feature).entrySet().stream()
                .map(entry -> new AiUsageAdminResponses.FeatureUsage(
                        entry.getKey(),
                        entry.getValue().size(),
                        sumCost(entry.getValue()),
                        entry.getValue().stream().mapToLong(AiCallLogRow::totalTokens).sum(),
                        Math.round(entry.getValue().stream().mapToInt(AiCallLogRow::latencyMs).average().orElse(0))
                ))
                .sorted(Comparator.comparing(AiUsageAdminResponses.FeatureUsage::costUsd).reversed()
                        .thenComparing(AiUsageAdminResponses.FeatureUsage::feature))
                .toList();
    }

    private List<AiUsageAdminResponses.ModelUsage> byModel(List<AiCallLogRow> rows) {
        return group(rows, AiCallLogRow::modelName).entrySet().stream()
                .map(entry -> new AiUsageAdminResponses.ModelUsage(
                        entry.getKey(), entry.getValue().size(), sumCost(entry.getValue())))
                .sorted(Comparator.comparing(AiUsageAdminResponses.ModelUsage::costUsd).reversed()
                        .thenComparing(AiUsageAdminResponses.ModelUsage::model))
                .toList();
    }

    private static Map<String, List<AiCallLogRow>> group(List<AiCallLogRow> rows, Function<AiCallLogRow, String> key) {
        Map<String, List<AiCallLogRow>> groups = new LinkedHashMap<>();
        rows.forEach(row -> groups.computeIfAbsent(key.apply(row), ignored -> new ArrayList<>()).add(row));
        return groups;
    }

    private static BigDecimal sumCost(List<AiCallLogRow> rows) {
        return rows.stream()
                .map(AiCallLogRow::estimatedCostUsd)
                .filter(cost -> cost != null)
                .reduce(BigDecimal.ZERO, BigDecimal::add)
                .setScale(6, RoundingMode.HALF_UP);
    }

    private LocalDate today() {
        return LocalDate.now(clock.withZone(SERVICE_ZONE));
    }

    private static Instant startOf(LocalDate date) {
        return date.atStartOfDay(SERVICE_ZONE).toInstant();
    }

    private static DateRange range(String fromParam, String toParam, LocalDate defaultFrom, LocalDate defaultTo) {
        LocalDate from = date(fromParam, defaultFrom);
        LocalDate to = date(toParam, defaultTo);
        if (from.isAfter(to) || ChronoUnit.DAYS.between(from, to) + 1 > MAX_RANGE_DAYS) {
            throw invalid();
        }
        return new DateRange(from, to);
    }

    private static LocalDate date(String value, LocalDate fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        if (!value.matches("\\d{4}-\\d{2}-\\d{2}")) {
            throw invalid();
        }
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException exception) {
            throw invalid();
        }
    }

    private static <E extends Enum<E>> String enumName(String value, E[] values) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return Arrays.stream(values)
                .map(Enum::name)
                .filter(name -> name.equals(value))
                .findFirst()
                .orElseThrow(AiUsageAdminService::invalid);
    }

    private static int integer(String value, int fallback, int min, int max) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        try {
            int parsed = Integer.parseInt(value);
            if (parsed < min || parsed > max) {
                throw invalid();
            }
            return parsed;
        } catch (NumberFormatException exception) {
            throw invalid();
        }
    }

    /** user_id SHA-256 앞 8자. 같은 사용자의 호출을 묶어 볼 수 있지만 이메일·이름은 드러나지 않는다. */
    static String userRef(String userId) {
        if (userId == null) {
            return null;
        }
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(userId.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash, 0, 4);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }

    private static ApiException invalid() {
        return new ApiException(ErrorCode.INVALID_ADMIN_QUERY);
    }

    private record DateRange(LocalDate from, LocalDate to) {
        Instant startInstant() {
            return startOf(from);
        }

        Instant endInstant() {
            return startOf(to.plusDays(1));
        }
    }
}
