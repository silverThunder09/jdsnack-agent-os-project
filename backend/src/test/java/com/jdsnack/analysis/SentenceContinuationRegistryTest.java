package com.jdsnack.analysis;

import com.jdsnack.sentence.SentenceEdit;
import com.jdsnack.sentence.SentencePreviewResponse;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class SentenceContinuationRegistryTest {

    private static final String RESUME = "Spring Boot로 주문 API를 운영한 백엔드 개발자입니다.";
    private static final String JD = "주요업무\n- REST API 개발\n자격요건\n- Java 3년 이상";

    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-17T00:00:00Z"));
    private final SentenceContinuationRegistry registry = new SentenceContinuationRegistry(clock);

    @Test
    void keepsTheAnalysisAllowanceForTheSameResumeAndJd() {
        registry.register("user-1", RESUME, JD);

        assertThat(registry.hasEntitlement("user-1", RESUME, JD)).isTrue();
        assertThat(registry.cachedResult("user-1", RESUME, JD)).isNull();
    }

    @Test
    void rejectsDifferentInputsOrAnotherUser() {
        registry.register("user-1", RESUME, JD);

        assertThat(registry.hasEntitlement("user-1", RESUME + " 추가", JD)).isFalse();
        assertThat(registry.hasEntitlement("user-1", RESUME, JD + "\n- Kafka")).isFalse();
        assertThat(registry.hasEntitlement("user-2", RESUME, JD)).isFalse();
    }

    @Test
    void returnsTheCachedEditsInsteadOfCallingTheModelAgain() {
        registry.register("user-1", RESUME, JD);
        SentencePreviewResponse edits = new SentencePreviewResponse(
                List.of(new SentenceEdit("원문", "고친 문장", "이유")));

        registry.cache("user-1", RESUME, JD, edits);

        assertThat(registry.cachedResult("user-1", RESUME, JD)).isEqualTo(edits);
        assertThat(registry.hasEntitlement("user-1", RESUME, JD)).isTrue();
    }

    @Test
    void expiresTheContinuationAfterThirtyMinutes() {
        registry.register("user-1", RESUME, JD);
        clock.advance(SentenceContinuationRegistry.TTL.minusSeconds(1));

        assertThat(registry.hasEntitlement("user-1", RESUME, JD)).isTrue();

        clock.advance(Duration.ofSeconds(2));

        assertThat(registry.hasEntitlement("user-1", RESUME, JD)).isFalse();
        assertThat(registry.cachedResult("user-1", RESUME, JD)).isNull();
    }

    @Test
    void keepsTheLatestAnalysisForTheSameUserAndClearsItOnRequest() {
        registry.register("user-1", RESUME, JD);
        registry.register("user-1", RESUME + " 새 분석", JD);

        assertThat(registry.hasEntitlement("user-1", RESUME, JD)).isFalse();
        assertThat(registry.hasEntitlement("user-1", RESUME + " 새 분석", JD)).isTrue();

        registry.clear("user-1");

        assertThat(registry.hasEntitlement("user-1", RESUME + " 새 분석", JD)).isFalse();
    }

    @Test
    void doesNotLetASlowSentenceResultOverwriteTheNextAnalysis() {
        registry.register("user-1", RESUME, JD);
        registry.register("user-1", RESUME + " 새 분석", JD);

        registry.cache("user-1", RESUME, JD, new SentencePreviewResponse(List.of()));

        assertThat(registry.hasEntitlement("user-1", RESUME + " 새 분석", JD)).isTrue();
        assertThat(registry.cachedResult("user-1", RESUME, JD)).isNull();
    }

    @Test
    void treatsMissingTextAsEmptyInTheFingerprint() {
        assertThat(SentenceContinuationRegistry.fingerprint(null, JD))
                .isEqualTo(SentenceContinuationRegistry.fingerprint("", JD));
        assertThat(SentenceContinuationRegistry.fingerprint(RESUME, null))
                .isNotEqualTo(SentenceContinuationRegistry.fingerprint(RESUME, JD));
    }

    private static final class MutableClock extends Clock {
        private Instant now;

        private MutableClock(Instant now) {
            this.now = now;
        }

        private void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
