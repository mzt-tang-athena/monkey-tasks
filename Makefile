include template.mk

.PHONY: lint lint-docs ci typecheck eslint vitest web-suite hooks check-docs \
	check-changelog check-changelog-entry test-pre-commit test-release test-heavy \
	test-pc-gate check-modules test-check-modules test-android-port test-android-apk \
	test-lock-holder test-android-cleanup test-android-ready test-android-launch-ready \
	check-sync-model test-smoke-wait test-worktree-setup check-pipes test-check-pipes \
	test-android-release-smoke test-android-idle-watch check-journey-notes \
	test-check-journey-notes

# What scripts/gate.sh runs for a prose-only branch. Vale reads only the
# markdown the branch changed, so the run stays quick.
lint: check-docs check-changelog check-changelog-entry check-pipes check-journey-notes

lint-docs:
	@scripts/check-docs.sh $(DOCS_MD)

# What scripts/gate.sh runs for code: the ci job's steps. The web suite
# rides CI, which runs e2e-web for free on this public repo, so a PR's
# gate leaves it out. `scripts/gate.sh full --web` runs it here, and a
# lane still needs it when CI is down.
ci: check-modules typecheck eslint vitest lint test-pre-commit test-release test-heavy \
	test-pc-gate test-check-modules test-android-port test-android-apk test-lock-holder \
	test-android-cleanup test-android-ready test-android-launch-ready \
	test-smoke-wait test-worktree-setup test-check-pipes \
	test-android-release-smoke test-android-idle-watch test-check-journey-notes

check-modules:
	@node scripts/check-modules.mjs app

typecheck:
	cd app && npx tsc --noEmit

eslint:
	cd app && npx eslint src scripts e2e --max-warnings 0

vitest:
	cd app && npx vitest run

web-suite:
	.claude/skills/verify-monkey-tasks/scripts/web-suite.sh . "$$(git rev-parse --short=12 HEAD)" "$${GATE_E2E_PORT:-8094}"

hooks:
	git config core.hooksPath .githooks
	@echo "pre-commit hook installed for this clone"

check-docs:
	@scripts/check-docs.sh

check-changelog:
	@scripts/check-changelog.sh

check-changelog-entry:
	@scripts/check-changelog-entry.sh

test-pre-commit:
	@bash scripts/test-pre-commit.sh

test-pc-gate:
	@bash scripts/test-pc-gate.sh

test-check-modules:
	@bash scripts/test-check-modules.sh

test-worktree-setup:
	@bash scripts/test-worktree-setup.sh

check-pipes:
	@node scripts/check-pipes.mjs

test-check-pipes:
	@bash scripts/test-check-pipes.sh

check-journey-notes:
	@node scripts/check-journey-notes.mjs

test-check-journey-notes:
	@bash scripts/test-check-journey-notes.sh

test-release:
	@bash scripts/test-check-release-notes.sh
	@bash scripts/test-release-signing.sh
	@bash scripts/test-release.sh

test-smoke-wait:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-smoke-wait.sh

# heavy.sh and heavy-emulator.sh decide whether a caller already holds
# their lock, so a regression here hangs every heavy job instead of
# failing it.
test-heavy:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-heavy.sh

test-android-port:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-android-port.sh

test-android-apk:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-android-apk.sh

test-lock-holder:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-lock-holder.sh

test-android-cleanup:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-android-cleanup.sh

test-android-ready:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-android-ready.sh

test-android-launch-ready:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-android-launch-ready.sh

test-android-release-smoke:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-android-release-smoke.sh

test-android-idle-watch:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-android-idle-watch.sh

check-sync-model:
	.claude/skills/check-sync-model/scripts/check.sh
	cd app && npx vitest run --config ../.claude/skills/check-sync-model/replays/vitest.config.mts
