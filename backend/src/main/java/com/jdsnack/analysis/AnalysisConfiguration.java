package com.jdsnack.analysis;

import com.jdsnack.aicost.AiCallLogUserContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

@Configuration(proxyBeanMethods = false)
class AnalysisConfiguration {

    @Bean(defaultCandidate = false)
    ThreadPoolTaskExecutor analysisExecutor() {
        var executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(4);
        executor.setMaxPoolSize(8);
        executor.setQueueCapacity(0);
        executor.setThreadNamePrefix("analysis-");
        executor.setTaskDecorator(AiCallLogUserContext.propagatingDecorator());
        return executor;
    }
}
