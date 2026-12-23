include template.mk

.PHONY: lint ci typecheck eslint vitest web-suite hooks check-docs \
	check-changelog check-changelog-entry test-pre-commit test-release test-heavy \
	test-pc-gate check-modules test-check-modules test-android-port test-android-launch \
	test-launch-report

# What scripts/gate.sh runs for a prose-only branch. Vale reads only the
# markdown the branch changed, so the run stays quick.
lint: check-docs check-changelog check-changelog-entry

# What scripts/gate.sh runs for code: the ci job's steps. The web suite
# rides CI, which runs e2e-web for free on this public repo, so a PR's
# gate leaves it out. `scripts/gate.sh full --web` runs it here, and a
# lane still needs it when CI is down.
ci: check-modules typecheck eslint vitest lint test-pre-commit test-release test-heavy \
	test-pc-gate test-check-modules test-android-port test-android-launch test-launch-report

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

test-release:
	@bash scripts/test-check-release-notes.sh
	@bash scripts/test-release.sh

# heavy.sh and heavy-emulator.sh decide whether a caller already holds
# their lock, so a regression here hangs every heavy job instead of
# failing it.
test-heavy:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-heavy.sh

test-android-port:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-android-port.sh

test-android-launch:
	@bash .claude/skills/verify-monkey-tasks/scripts/test-android-launch.sh

test-launch-report:
	@node --test .claude/skills/verify-monkey-tasks/scripts/launch-report.test.mjs
