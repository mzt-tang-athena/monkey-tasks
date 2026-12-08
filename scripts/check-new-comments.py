#!/usr/bin/env python3
import fnmatch
import os
import re
import subprocess
import sys

ACK_VAR = "NO_COMMENTS_ACK"
EXIT_COMMENTS = 3
LIST_CAP = 20

HASH = ("#",)
SLASH = ("//", "/*", "{/*")
HTML = ("<!--",)

STYLE_BY_EXT = {
    ".py": HASH, ".sh": HASH, ".bash": HASH, ".zsh": HASH, ".rb": HASH,
    ".rake": HASH, ".mk": HASH, ".yml": HASH, ".yaml": HASH, ".toml": HASH,
    ".dockerfile": HASH,
    ".js": SLASH, ".jsx": SLASH, ".ts": SLASH, ".tsx": SLASH, ".mjs": SLASH,
    ".cjs": SLASH, ".go": SLASH, ".rs": SLASH, ".java": SLASH, ".kt": SLASH,
    ".swift": SLASH, ".c": SLASH, ".h": SLASH, ".cc": SLASH, ".cpp": SLASH,
    ".css": SLASH, ".scss": SLASH,
    ".html": HTML,
}
STYLE_BY_NAME = {
    "makefile": HASH, "gnumakefile": HASH,
    "dockerfile": HASH, "containerfile": HASH,
}
STYLE_BY_INTERPRETER = {
    "sh": HASH, "bash": HASH, "zsh": HASH, "dash": HASH, "ksh": HASH,
    "ruby": HASH, "node": SLASH, "nodejs": SLASH,
}

SKIP_DIRS = {"vendor", "node_modules", "dist", "build", "docs"}
SKIP_EXTS = {".md", ".mdx", ".markdown", ".txt", ".rst", ".adoc"}
SKIP_NAMES = ("*.min.*", "pnpm-lock.yaml")

DIRECTIVES = re.compile(
    r"(?:"
    r"-\*-|(?:en)?coding\s*[:=]|shellcheck\s|eslint-(?:disable|enable)"
    r"|@ts-(?:expect-error|ignore|nocheck|check)|prettier-ignore"
    r"|biome-ignore|(?:istanbul|c8|v8)\s+ignore|noqa|type:\s*ignore"
    r"|pylint:\s*disable|nolint|[#@]\s*sourceMappingURL|@vite-ignore"
    r"|syntax=|frozen_string_literal|go:|\+build|/\s*<reference"
    r"|swiftlint:|deno-lint-ignore|@(?:vitest|jest)-environment"
    r")",
    re.IGNORECASE,
)

RANGE_HEADER = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")


class GuardError(Exception):
    pass


def git(*args):
    result = subprocess.run(
        ["git", *args], capture_output=True, text=True, errors="replace"
    )
    if result.returncode != 0:
        raise GuardError("git %s: %s" % (args[0], result.stderr.strip()))
    return result.stdout


def git_ok(*args):
    return subprocess.run(
        ["git", *args], capture_output=True, text=True
    ).returncode == 0


def is_zero(sha):
    return not sha.strip("0")


def default_branch(remotes):
    for remote in remotes:
        head = subprocess.run(
            ["git", "symbolic-ref", "-q", "refs/remotes/%s/HEAD" % remote],
            capture_output=True, text=True,
        )
        if head.returncode == 0 and head.stdout.strip():
            return head.stdout.strip()
        for name in ("main", "master"):
            ref = "refs/remotes/%s/%s" % (remote, name)
            if git_ok("rev-parse", "--verify", "-q", ref):
                return ref
    raise GuardError("no default branch to compare a new branch with")


def base_for(remotes, local_sha, remote_sha):
    if not is_zero(remote_sha) and git_ok(
        "cat-file", "-e", remote_sha + "^{commit}"
    ):
        return remote_sha
    return git("merge-base", default_branch(remotes), local_sha).strip()


def is_skipped(path):
    parts = path.split("/")
    if any(part in SKIP_DIRS for part in parts[:-1]):
        return True
    name = parts[-1]
    if os.path.splitext(name)[1].lower() in SKIP_EXTS:
        return True
    return any(fnmatch.fnmatch(name, pattern) for pattern in SKIP_NAMES)


def shebang_style(local_sha, path):
    blob = subprocess.run(
        ["git", "cat-file", "blob", "%s:%s" % (local_sha, path)],
        capture_output=True,
    )
    if blob.returncode != 0:
        return None
    first = blob.stdout.split(b"\n", 1)[0].decode("utf-8", "replace")
    if not first.startswith("#!"):
        return None
    tokens = first[2:].split()
    if not tokens:
        return None
    interpreter = os.path.basename(tokens[0])
    if interpreter == "env":
        rest = [t for t in tokens[1:] if not t.startswith("-") and "=" not in t]
        if not rest:
            return None
        interpreter = os.path.basename(rest[0])
    if re.match(r"python[\d.]*$", interpreter):
        return HASH
    return STYLE_BY_INTERPRETER.get(interpreter)


def style_for(local_sha, path):
    name = os.path.basename(path).lower()
    if name in STYLE_BY_NAME or name.startswith("dockerfile."):
        return HASH
    ext = os.path.splitext(name)[1]
    if ext in STYLE_BY_EXT:
        return STYLE_BY_EXT[ext]
    if ext == "":
        return shebang_style(local_sha, path)
    return None


def is_comment(text, markers):
    stripped = text.strip()
    for marker in markers:
        if not stripped.startswith(marker):
            continue
        if markers is HASH:
            if stripped.startswith("#{"):
                return False
            if stripped.startswith("#!"):
                return False
        return not DIRECTIVES.match(stripped[len(marker):].strip())
    return False


def scan(diff, style_of):
    found = []
    path = None
    markers = None
    in_hunk = False
    line_no = 0
    added = []
    removed = 0

    def close_hunk():
        nonlocal added, removed
        found.extend(added[removed:])
        added = []
        removed = 0

    for line in diff.splitlines():
        if line.startswith("diff --git "):
            close_hunk()
            in_hunk = False
            path = None
            markers = None
            continue
        if not in_hunk:
            if line.startswith("+++ "):
                target = line[4:].split("\t")[0]
                if target.startswith("b/") and not target.startswith('b/"'):
                    path = target[2:]
                    markers = None if is_skipped(path) else style_of(path)
            elif line.startswith("@@"):
                in_hunk = True
        if line.startswith("@@"):
            close_hunk()
            header = RANGE_HEADER.match(line)
            line_no = int(header.group(1)) if header else 0
            continue
        if not in_hunk or markers is None:
            continue
        if line.startswith("+"):
            if is_comment(line[1:], markers):
                added.append((path, line_no, line[1:].strip()))
            line_no += 1
        elif line.startswith("-"):
            if is_comment(line[1:], markers):
                removed += 1
    close_hunk()
    return found


def diff_comments(remotes, local_sha, remote_sha):
    base = base_for(remotes, local_sha, remote_sha)
    diff = git(
        "-c", "core.quotePath=false", "-c", "diff.renames=true",
        "diff", "-U0", "--no-color",
        "--no-ext-diff", "--diff-filter=AMR",
        "--src-prefix=a/", "--dst-prefix=b/", base, local_sha,
    )
    return scan(diff, lambda path: style_for(local_sha, path))


def parse_pushes(stream):
    for raw in stream:
        fields = raw.split()
        if len(fields) != 4:
            continue
        local_ref, local_sha, remote_ref, remote_sha = fields
        if is_zero(local_sha) or local_ref.startswith("refs/tags/"):
            continue
        if remote_ref.startswith("refs/tags/"):
            continue
        yield local_sha, remote_sha


def run(argv, stream):
    remotes = []
    if argv:
        remotes.append(argv[0])
    remotes.append("origin")
    flagged = []
    seen = set()
    for local_sha, remote_sha in parse_pushes(stream):
        for item in diff_comments(remotes, local_sha, remote_sha):
            if item not in seen:
                seen.add(item)
                flagged.append(item)
    if not flagged:
        return 0
    if os.environ.get(ACK_VAR) == "1":
        sys.stderr.write(
            "no-comments: %s=1, letting %d comment line(s) through\n"
            % (ACK_VAR, len(flagged))
        )
        return 0
    out = ["no-comments: this push adds %d comment line(s):" % len(flagged)]
    for path, number, text in flagged[:LIST_CAP]:
        out.append("%s:%d: %s" % (path, number, text))
    if len(flagged) > LIST_CAP:
        out.append("...and %d more" % (len(flagged) - LIST_CAP))
    out.append("Delete them. Put the reason in a name, the README,")
    out.append("or the PR body.")
    out.append("To keep one on purpose, push again with:")
    out.append("  %s=1 git push" % ACK_VAR)
    sys.stderr.write("\n".join(out) + "\n")
    return EXIT_COMMENTS


def main():
    try:
        return run(sys.argv[1:], sys.stdin)
    except Exception as error:
        message = " ".join(str(error).split())
        sys.stderr.write(
            "no-comments: warning: guard skipped (%s)\n" % message
        )
        return 0


if __name__ == "__main__":
    sys.exit(main())
