package com.jdsnack.analysis;

import com.jdsnack.sentence.SentencePreviewResponse;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 분석 1회의 일일 한도 안에서 문장 첨삭을 나중에 부르기 위한 연결 고리.
 *
 * <p>분석이 끝나면 사용자별로 이력서·공고 입력의 지문을 30분간 등록한다. 그 안에 같은 입력으로
 * 문장 첨삭을 요청하면 일일 한도를 다시 쓰지 않고, 이미 만든 결과가 있으면 AI를 부르지 않고 돌려준다.
 * 지문이 다르거나 만료됐으면 평소처럼 한도를 한 번 예약한다.
 *
 * <p>서버 메모리에만 두는 짧은 상태다. 서버가 재시작되면 연결이 사라져 문장 첨삭 요청이 한도를
 * 한 번 쓰고 정상 동작하며, 저장소에는 아무것도 남기지 않는다.
 */
@Component
class SentenceContinuationRegistry {

    static final Duration TTL = Duration.ofMinutes(30);
    private static final int MAX_ENTRIES = 500;

    private final Map<String, Entry> entries = new ConcurrentHashMap<>();
    private final Map<String, Object> locks = new ConcurrentHashMap<>();
    private final Clock clock;

    SentenceContinuationRegistry() {
        this(Clock.systemUTC());
    }

    SentenceContinuationRegistry(Clock clock) {
        this.clock = clock;
    }

    /** 분석이 한도를 예약한 뒤 같은 입력의 문장 첨삭을 이어 쓸 수 있게 등록한다. */
    void register(String userId, String resumeText, String jdText) {
        prune();
        entries.put(userId, new Entry(fingerprint(resumeText, jdText), clock.instant().plus(TTL), new AtomicReference<>()));
    }

    /** 같은 사용자의 요청을 하나씩 처리하기 위한 잠금. 사용자마다 다르고 오래 남지 않는다. */
    Object lockFor(String userId) {
        return locks.computeIfAbsent(userId, key -> new Object());
    }

    /** 이어 쓰기 자격이 살아 있으면 true. 한도 예약을 건너뛰는 근거다. */
    boolean hasEntitlement(String userId, String resumeText, String jdText) {
        Entry entry = validEntry(userId, fingerprint(resumeText, jdText));
        return entry != null;
    }

    /** 같은 입력으로 만든 결과가 TTL 안에 있으면 AI를 다시 부르지 않고 돌려준다. */
    SentencePreviewResponse cachedResult(String userId, String resumeText, String jdText) {
        Entry entry = validEntry(userId, fingerprint(resumeText, jdText));
        return entry == null ? null : entry.cached().get();
    }

    /** 만든 결과를 TTL 동안 보관한다. 새 분석이 이미 등록됐으면 그 자격을 덮어쓰지 않는다. */
    void cache(String userId, String resumeText, String jdText, SentencePreviewResponse result) {
        prune();
        String fingerprint = fingerprint(resumeText, jdText);
        Instant now = clock.instant();
        Entry current = entries.get(userId);
        boolean superseded = current != null
                && now.isBefore(current.expiresAt())
                && !current.fingerprint().equals(fingerprint);
        if (superseded) {
            return;
        }
        entries.put(userId, new Entry(fingerprint, now.plus(TTL), new AtomicReference<>(result)));
    }

    void clear(String userId) {
        entries.remove(userId);
    }

    private Entry validEntry(String userId, String fingerprint) {
        Entry entry = entries.get(userId);
        if (entry == null || !entry.fingerprint().equals(fingerprint)) {
            return null;
        }
        if (!clock.instant().isBefore(entry.expiresAt())) {
            entries.remove(userId, entry);
            return null;
        }
        return entry;
    }

    private void prune() {
        Instant now = clock.instant();
        entries.entrySet().removeIf(entry -> !now.isBefore(entry.getValue().expiresAt()));
        if (entries.size() <= MAX_ENTRIES) {
            return;
        }
        Instant cutoff = entries.values().stream()
                .map(Entry::expiresAt)
                .sorted()
                .limit(entries.size() - MAX_ENTRIES)
                .reduce((first, second) -> second)
                .orElse(now);
        entries.entrySet().removeIf(entry -> !entry.getValue().expiresAt().isAfter(cutoff));
        locks.keySet().retainAll(entries.keySet());
    }

    /** 이력서와 공고 본문만으로 지문을 만든다. JD URL은 첨삭 프롬프트에서 참고 정보일 뿐이라 뺀다. */
    static String fingerprint(String resumeText, String jdText) {
        String source = nullToEmpty(resumeText) + '\u0001' + nullToEmpty(jdText);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(source.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is required for analysis fingerprints", exception);
        }
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }

    private record Entry(String fingerprint, Instant expiresAt, AtomicReference<SentencePreviewResponse> cached) {
    }
}
