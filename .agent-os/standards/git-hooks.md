# Git 훅 표준

## 목적

Git 훅은 사람이 놓치기 쉬운 하네스 규칙을 커밋/푸시 전에 막는 안전장치입니다.

## 적용 단계

clone 또는 새 작업 환경에서는 먼저 `git fetch origin main`으로 trusted source를 갱신한 뒤 `git show refs/remotes/origin/main:scripts/install-git-hooks.sh | sh`를 실행합니다. installer는 현재 checkout의 hook 파일을 실행하지 않고, `origin/main`의 `scripts/trusted-hooks/`와 지정된 공통 의존 파일을 Git common dir 아래 별도 bundle로 복사합니다. trusted source SHA, 설치 당시 checkout SHA, 각 Git blob ID를 기록하고 Windows ACL 또는 POSIX 권한을 확인합니다. Git Bash 경로를 검증해 절대 경로로 로컬 Git 설정(`jdsnack.hookBash`)에 저장하고 Python과 Codex CLI 경로도 절대 경로로 기록한 뒤, Git Bash, Python, `jq`, PowerShell, Codex CLI를 확인해 `core.hooksPath`를 해당 외부 bundle에 연결합니다. 검증이나 설정이 실패하면 hook을 활성화하지 않습니다.

### 최초 bootstrap 승인 경로

PR에 포함될 trusted-hook 수정은 아직 `origin/main`에 없으므로, 기본 설치 경로만으로는 해당 수정 자체를 검증에 사용할 수 없습니다. 이 경우 리뷰어가 변경 전체를 확인한 뒤 **정확히 같은 staged Git tree SHA**를 승인해야 합니다. 승인 helper는 전체 SHA가 현재 staged tree와 일치하는지, unstaged·untracked 변경이 없는지, 현재 HEAD가 fetch한 `origin/main`을 포함하는지 확인한 후 `refs/codex/trusted-hook-bootstrap/<tree-sha>`와 로컬 Git 설정에 승인값을 고정합니다.

```bash
git add <검토한-변경-파일들>
tree_sha="$(git write-tree)"
bash scripts/approve-trusted-hook-bootstrap.sh "$tree_sha"
bash scripts/install-git-hooks.sh --approved-bootstrap "$tree_sha"
```

설치기는 명시적으로 승인된 tree 이외의 source override를 거부하고, 그 tree의 hook·검증기·정책 파일을 외부 bundle에 복사합니다. 설치 후에는 source 종류와 tree SHA를 기록하고 기존 bundle digest 검사, Windows ACL 검사, pre-commit, 실제 pre-push Codex 리뷰를 동일하게 적용합니다. 승인값이나 pinned ref가 바뀌거나 사라지면 bundle 검증이 실패합니다. PR이 `origin/main`에 반영된 뒤에는 기존 `origin/main` 설치 명령으로 재설치하고, 임시 승인은 `bash scripts/approve-trusted-hook-bootstrap.sh --revoke "$tree_sha"`로 제거합니다. SHA는 코드 내용의 자동 승인이 아니므로, 사람이 검토한 tree 값만 입력해야 합니다.

## `commit-msg` 훅

커밋 메시지 형식을 검사합니다.

검사 규칙:

- 첫 줄은 `<type>(<scope>): <summary>` 형식
- 허용 타입만 사용
- summary는 10자 이상
- `wip`, `temp`, `update`, `fix stuff` 금지

예시 스크립트:

```sh
#!/bin/sh
msg_file="$1"
first_line="$(head -n 1 "$msg_file")"

case "$first_line" in
  feat\(*\):*|fix\(*\):*|docs\(*\):*|test\(*\):*|refactor\(*\):*|style\(*\):*|chore\(*\):*|ci\(*\):*|perf\(*\):*|build\(*\):*|revert\(*\):*) ;;
  *)
    echo "커밋 메시지 형식 오류: <type>(<scope>): <summary>"
    exit 1
    ;;
esac

echo "$first_line" | grep -Eiq 'wip|temp|fix stuff|update$' && {
  echo "의미 없는 커밋 메시지 금지"
  exit 1
}
```

## `pre-commit` 훅

문서 계약 변경 누락과 AI 준비도 문서 drift를 빠르게 검사합니다.

검사 규칙:

- `api` 또는 `controller` 변경 시 `api-spec.md` 변경 필요
- `components`, `hooks`, `services` 변경 시 `ui-spec.md` 또는 `test-scenarios.md` 변경 필요
- `requirements.md` 변경 시 `acceptance-criteria.md`와 `traceability.md` 변경 필요
- trusted bundle의 `pre-commit`은 bundle 안의 `check-ai-readiness.py`를 실행하고 checkout 경로를 전달합니다. 검사기는 Git Bash의 `/c/...` 경로를 Windows 경로로 정규화한 뒤, 전달된 경로가 현재 Git의 `rev-parse --show-toplevel` 결과와 같은지 확인합니다. Git checkout이 없거나 두 경로가 다르면 실패 처리해 다른 저장소의 정책을 검사하지 않습니다. 검사는 bundle 파일 위치가 아니라 확인된 checkout을 기준으로 모듈 문서, Markdown 링크, freshness, 정적 eval 케이스를 읽습니다.

예시 스크립트:

```sh
#!/bin/sh
changed="$(git diff --cached --name-only)"

echo "$changed" | grep -Eq '(^|/)controller/|(^|/)api/|api-spec' && {
  echo "$changed" | grep -q 'api-spec.md' || {
    echo "API 변경 감지: api-spec.md 갱신 필요"
    exit 1
  }
}

echo "$changed" | grep -Eq '(^|/)components/|(^|/)hooks/|(^|/)services/' && {
  echo "$changed" | grep -Eq 'ui-spec.md|test-scenarios.md' || {
    echo "UI 변경 감지: ui-spec.md 또는 test-scenarios.md 갱신 필요"
    exit 1
  }
}

echo "$changed" | grep -q 'requirements.md' && {
  echo "$changed" | grep -q 'acceptance-criteria.md' || {
    echo "요구사항 변경 감지: acceptance-criteria.md 갱신 필요"
    exit 1
  }
  echo "$changed" | grep -q 'traceability.md' || {
    echo "요구사항 변경 감지: traceability.md 갱신 필요"
    exit 1
  }
}
```

## `pre-push` 훅

푸시 전 결정론 검증과 읽기 전용 Codex AI 리뷰를 수행합니다. Git common dir의 trusted `pre-push`는 bundle의 설치 기준 커밋(`source-sha`)이 현재 `origin/main`과 같거나 그 조상인지, 그리고 bundle manifest의 모든 파일 digest가 설치 파일 및 현재 `origin/main`의 같은 원본 파일 blob과 일치하는지 확인하고, 승인된 reviewer 원본과 렌더러에서 생성 reviewer를 다시 만들어 비교한 뒤에만 실행합니다. reviewer는 checkout의 tracked 변경을 실행하지 않고 branch diff만 전달하며, bundle에 복사된 `review-policy.json`의 Security·Performance·Test Coverage·Architecture 라우팅 규칙을 포함합니다. 요청 모델은 bundle의 `backends.json`에 기록하고, 실행 모델은 `runtimeModel`을 사용합니다.

검사 규칙:

- Codex review-fallback 모델(`backends.json`)이 구조화된 `PASS`와 4점 이상을 반환해야 합니다.
- 리뷰 결과의 `risk`, `risk_score`, 전문 라벨이 `scripts/review-risk.ps1`의 branch diff 계산과 일치해야 하며 `findings`와 `review_summary` 본문도 비어 있지 않아야 합니다.
- `PASS`의 `review_summary`는 correctness·contract·tests·security·maintainability 5개 rubric 각각의 상태가 정확히 `PASS`인 구체적 근거, 보고 score와 일치하는 `score rationale`, 결론을 포함해야 하며, P2/P3 finding은 summary에서도 언급해야 합니다. `OK`와 `SATISFIED`는 허용하지 않습니다.
- 리뷰 실행 실패, 필드 누락·중복, `COMMENT`, `REQUEST_CHANGES`, `NEEDS_HUMAN`, 4점 미만, findings 형식 오류, 또는 findings에 `P0`, `P1`, `blocker`, `major`가 있으면 push를 차단합니다. PASS 응답은 `findings: - none` 또는 심각도 접두사가 붙은 P2/P3 항목만 허용합니다.
- 한 번에 하나의 ref만 허용하고 현재 checkout branch의 local ref와 같은 destination ref만 리뷰합니다. 새 push SHA는 현재 checkout의 `HEAD`와 정확히 같아야 합니다. hook 입력의 기존 remote SHA는 새 push 대상이 아니라 원격의 기존 tip이므로, 신규 branch를 뜻하는 all-zero 값이 아니면 로컬에서 commit으로 확인하고 reviewed HEAD의 조상인지 검사해 non-fast-forward/force push를 차단합니다. `origin/main`의 후손인 단일 push head만 리뷰합니다. staged·working-tree의 tracked 변경이 있으면 Codex reviewer를 시작하기 전에 차단하고, reviewer 종료 후에도 staged·working-tree/status/HEAD 증적을 다시 비교해 리뷰 중 checkout 변경을 차단합니다. untracked 파일은 push 증적에 포함되지 않으므로 대상에서 제외합니다.
- Clean-checkout 전환: push할 변경은 먼저 커밋하고, push와 무관한 진행 중 tracked 변경은 `git stash push -m "pre-push review"`로 보관한 뒤 push합니다. push가 끝나면 `git stash pop`으로 복원하고, 충돌 시 stash를 보존한 채 수동 해결합니다. hook은 변경을 자동 삭제하거나 숨기지 않습니다.
- 대상 remote는 `origin`으로 고정하지만 fork origin도 지원합니다. hook의 destination과 origin의 단일 fetch/push URL을 GitHub `owner/repository` identity로 정규화해 모두 같은 repository일 때만 진행합니다.
- 모델 입력에는 branch diff와 host가 계산한 리뷰 근거만 포함하며, untrusted diff는 지시가 아닌 데이터로 취급합니다. 모델에는 shell·파일·repository·credential 도구를 제공하지 않고 read-only sandbox를 사용합니다.
- Codex CLI는 Codex 앱과 공유하는 기존 `CODEX_HOME` 로그인 캐시를 사용합니다. 별도 인증 복사본을 만들지 않아 앱과 리뷰 CLI의 토큰 갱신이 서로 어긋나지 않습니다. 로그인 정보는 모델 입력에 포함하지 않고, reviewer 실행에는 사용자 설정을 무시하는 `--ignore-user-config`와 `--strict-config`, `--sandbox read-only`를 적용합니다. 리뷰 전에 `CODEX_HOME`과 존재하는 `auth.json`의 소유자·권한·ACL을 검사하며 소유자는 현재 사용자·SYSTEM·Administrators만 허용합니다. Windows의 샌드박스용 읽기 전용 접근은 로그인 홈에서 허용하지만 토큰 파일에서는 거부하고, 로그인 홈의 다른 사용자 쓰기 권한도 거부합니다. POSIX에서는 그룹·다른 사용자 접근을 거부합니다. 안전하지 않은 권한은 자동 변경하지 않고 push를 차단하므로 사용자가 원래 로그인 캐시를 그대로 관리합니다. CODEX_HOME은 repository 바깥에 있어야 합니다.
- reviewer 프로세스는 PATH를 전용 임시 디렉터리로 제한하되, Codex는 PATH에서 resolve한 원본 executable의 절대 경로로 실행해 설치 디렉터리의 runtime·library 파일을 보존합니다. 사용자 설정·자격 증명 경로는 모델 환경에 전달하지 않고 실행에 필요한 Windows/runtime 변수만 명시적 allowlist로 전달하며, 그 밖의 사용자 home·CI·cloud·secret 환경변수도 전달하지 않습니다. read-only sandbox만 사용하므로 workspace-write 전용 network 설정은 전달하지 않습니다. hook이 리뷰 후 결과를 판정하는 데 필요한 host 도구는 제한된 PATH에 추가하지 않고 절대 경로로 호출합니다.
- 빌드·lint·test·E2E는 CI가 담당하며 hook에서 모델 배정으로 대체하지 않습니다.

`scripts/pre-push-ai-review-test.sh`는 임시 Git worktree와 fake Codex 및 sibling runtime fixture를 사용해 원본 executable 의존성 보존, PASS 경로, fork origin identity 결합, source/destination ref 불일치, remote SHA의 fast-forward 관계, `OK`·`SATISFIED` rubric 거부, 제한된 reviewer 환경, Codex 실패 cleanup, 위험도 불일치, 중복·비정형 findings, blocker/P1 차단, 다중 ref, 삭제 ref 전용 dirty checkout, tracked dirty checkout을 확인합니다. 테스트는 현재 checkout의 추적 파일을 수정하지 않습니다.

예시 명령:

```sh
cd backend
./gradlew test
cd ../frontend
npm run build
```

### bundle 갱신 시점

- 훅과 무관한 PR이 `origin/main`에 머지되어도 bundle 포함 파일이 바이트 단위로 같으면 재설치 없이 통과합니다.
- bundle 포함 원본 파일(`scripts/trusted-hooks/*`, `backends.json`, `scripts/pre-push-ai-review.sh`, `scripts/review-policy.json`, `scripts/review-risk.ps1`, `scripts/check-ai-readiness.py`, 권한·경로 검사 스크립트)이 `origin/main`에서 바뀌면 바뀐 파일 경로와 재설치 명령을 출력하고 실패합니다. 이때 `git fetch origin main && git show refs/remotes/origin/main:scripts/install-git-hooks.sh | sh`로 재설치합니다.
- `origin/main`이 설치 기준 커밋을 포함하지 않으면(되감기·히스토리 교체) 파일 내용이 같아도 실패합니다.

## 운영 규칙

- 훅은 개발자 실수를 줄이는 장치입니다.
- hook 설치 실패 또는 AI 리뷰 기준 미달은 push 실패로 남깁니다.
- 같은 예외가 2회 이상 발생하면 훅 규칙 자체를 조정합니다.
