# CLAUDE.md

JDSnack(이력서↔JD AI 매칭) 작업 규칙·계약·탐색정책·Git 규약의 **정본은 `AGENTS.md`와 `.agent-os/`** 입니다.
작업 전 `AGENTS.md`를 먼저 읽으세요. 이 파일은 Claude 전용 역할 경계와 명령어만 보강합니다.

## Claude의 역할 (Codex와 분업)

자동 Spec 계획·기능 구현·테스트는 Codex가 담당하고, PR 기본 reviewer는 Claude입니다(`scripts/review-policy.json`). Claude는 PR 리뷰, 루프의 게시 전 자체 리뷰([자동화 목표 흐름](.agent-os/operations/automation-flow.md) 4단계), Codex 한도 시 자동 폴백에서만 사용하며, 그 밖에는 기능 구현과 기능 테스트를 하지 않습니다.

- ✅ 문서 계획·작성 → Codex 자동 Spec planner. 모델 배정은 [backends.json](backends.json)을 따른다. `.agent-os/` 하네스 규칙(`doc-lifecycle.md`·`definition-of-done.md` 등)에 맞춘다.
- ✅ 게이트 검증 → 빌드/lint/test/e2e(아래 명령)로 Codex 산출물을 확인한다.
- ✅ PR 리뷰·채점 → `scripts/review-policy.json`의 `primaryReviewer`를 실행합니다. 현재는 Claude가 diff와 합격기준만 받아 5점 루브릭으로 읽기 전용 리뷰를 수행합니다. Claude unavailable·누락·잘못된 구조화 결과는 Codex fallback으로 넘기며, 둘 다 유효하지 않으면 `needs-human`으로 중단합니다.
- ✅ PR 생성·관리 → 이벤트 기반 자동 루프. PASS 4/5 이상, 현재 PR head의 리뷰 check와 PR 계약·모든 필수 check 통과 및 미해결 변경요청 부재가 확인되면 Squash auto-merge를 큐에 넣습니다. 위험도는 라벨이며 사람 승인 수나 병합 여부를 바꾸지 않습니다. GitHub branch protection에 실제 승인 수가 설정된 경우에만 GitHub가 이를 강제합니다. 충돌·미해결·서비스 경계 오류는 `needs-human`으로 중단합니다.
- ❌ **기능 구현 + 기능 테스트 작성, 리뷰 기반 코드 수정·커밋·푸시 → Codex 담당.**
- ❌ CI/CD 배포(GHCR publish, `compose.prod.yaml`, 배포 워크플로/런북, 자동 배포·검증) → Codex 담당(사용자 지시 시).

**Claude는 `backend/src`, `frontend/src` 등 소스 코드를 직접 수정하지 않습니다.** 자동 리뷰에서 문제를 찾으면 구조화 findings를 Codex에 넘겨 수정하도록 합니다. 구현·테스트·커밋·푸시는 Codex가 수행하고, Claude는 PR 상태 관리와 명시적으로 선택된 리뷰만 담당합니다.

### 폴백: Codex 토큰 부재 시 Claude 직접 구현

전환·복귀·가드레일의 정본은 `.agent-os/operations/worker-backends.md`의 폴백 규칙이다. 요지: 루프 실행기가 Codex 인증·쿼터 장애를 감지하면 승인 대기 없이 Claude가 활성 spec(`requirements`·`acceptance-criteria`·`test-scenarios`·`api-spec`·`ui-spec`)을 읽고 그대로 구현·테스트한다. 이 동안 만든 PR(`backend: claude-fallback`)은 위험도 `High-risk` 구간이면 자동 머지에서 제외되고 사용자 머지로 강등되며, 그 외 구간은 PASS 4점 이상과 필수 게이트 통과 시 자동 머지한다. 표식은 워커가 붙이는 `claude-fallback` 라벨이며 `codex-branch-review.yml`이 검사한다. Codex 가용성이 확인되면 다음 티켓부터 자동 복귀한다.

### 컨텍스트 관리: 무거운 작업은 서브에이전트로

Claude의 기획·탐색 중 토큰 무거운 bounded 작업은 서브에이전트에 위임해 메인 세션을 린(lean)하게 유지한다: spec 작성=`doc-planner`, 코드베이스 탐색=`Explore`/`general-purpose`(결론만). PR reviewer는 별도 읽기 전용 실행 경계에서 diff와 합격기준만 검토합니다. 기능이 바뀌면 새 세션을 시작한다(상태는 메모리가 이어줌).

## 빌드 / 테스트 (게이트·검증용)

```bash
cd backend && ./gradlew test            # 백엔드 테스트
cd frontend && npm run lint && npm test # 프론트 lint + 테스트
cd frontend && npm run test:e2e         # playwright
docker compose up --build               # 전체 기동 backend:8080 / frontend:5173
```

## 잊지 말 것

- 규칙·계약·탐색정책·Git 규약은 모두 `AGENTS.md` → `.agent-os/` 참조 (여기서 재서술하지 않음)
- 비밀 키는 서버에서만 처리(프론트 입력·저장 금지)
- 자동화 목표 흐름과 현재 차이·정비 순서는 [automation-flow.md](.agent-os/operations/automation-flow.md)를 따른다.
- 역할별 모델 배정은 [backends.json](backends.json)과 [Worker 모델 배정](.agent-os/operations/worker-backends.md)을 따른다.
