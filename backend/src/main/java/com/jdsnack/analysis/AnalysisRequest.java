package com.jdsnack.analysis;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties("options")
public record AnalysisRequest(String resumeText, String jdText, String jdUrl) {}
