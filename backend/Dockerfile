FROM gradle:9.4.1-jdk17 AS build

WORKDIR /workspace

# Resolve every dependency in its own layer before copying the sources, so a
# source change reuses the cached layer instead of downloading from Maven
# Central again (CI saves this layer in the GitHub Actions cache).
COPY settings.gradle build.gradle ./
RUN printf '%s\n' \
        'allprojects {' \
        '    tasks.register("jdsnackResolveDependencies") {' \
        '        doLast { project.configurations.findAll { it.canBeResolved }.each { it.resolve() } }' \
        '    }' \
        '}' > /tmp/resolve-dependencies.gradle \
    && gradle --no-daemon -q -I /tmp/resolve-dependencies.gradle jdsnackResolveDependencies

COPY src ./src

RUN gradle --no-daemon clean bootJar

FROM eclipse-temurin:17-jre

WORKDIR /app

COPY --from=build /workspace/build/libs/*.jar app.jar

EXPOSE 8080

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
