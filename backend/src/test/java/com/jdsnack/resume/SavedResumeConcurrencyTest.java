package com.jdsnack.resume;

import com.jdsnack.common.ApiException;
import com.jdsnack.common.ErrorCode;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/** 동시 저장 요청이 와도 사용자당 상한(5개)을 넘지 않는지 실제 트랜잭션으로 확인한다. */
@SpringBootTest
class SavedResumeConcurrencyTest {

    private static final String RESUME_TEXT =
            "Experienced backend engineer with Spring Boot REST API development, validation handling, and test automation delivery across projects.";

    @Autowired private SavedResumeService service;
    @Autowired private JdbcTemplate jdbc;
    private String userId;

    @BeforeEach
    void createUser() {
        userId = UUID.randomUUID().toString();
        jdbc.update(
                "INSERT INTO app_user (user_id, provider, provider_subject, email, display_name, created_at, updated_at) "
                        + "VALUES (?, 'google', ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
                userId, "subject-" + userId, userId + "@example.com", "Test User"
        );
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM saved_resume WHERE user_id = ?", userId);
        jdbc.update("DELETE FROM app_user WHERE user_id = ?", userId);
    }

    @Test
    void concurrentSavesNeverExceedTheLimit() throws Exception {
        int attempts = 8;
        ExecutorService executor = Executors.newFixedThreadPool(attempts);
        var start = new CountDownLatch(1);
        List<Future<Boolean>> results = new ArrayList<>();
        try {
            for (int index = 0; index < attempts; index++) {
                String name = "이력서 " + index;
                results.add(executor.submit(() -> {
                    start.await();
                    try {
                        service.saveText(userId, name, RESUME_TEXT);
                        return true;
                    } catch (ApiException exception) {
                        assertThat(exception.errorCode()).isEqualTo(ErrorCode.SAVED_RESUME_LIMIT_REACHED);
                        return false;
                    }
                }));
            }
            start.countDown();
            int saved = 0;
            for (Future<Boolean> result : results) {
                if (result.get(30, TimeUnit.SECONDS)) saved++;
            }
            assertThat(saved).isEqualTo(5);
        } finally {
            executor.shutdownNow();
        }
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM saved_resume WHERE user_id = ?", Integer.class, userId))
                .isEqualTo(5);
    }
}
