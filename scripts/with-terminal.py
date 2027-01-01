"""Run a command with a terminal of its own. Type the next line of a file each
time the command says "Password". What the terminal shows goes to stderr.

usage: with-terminal.py <file to type> <command> [args]
"""
import os
import sys


def main(typed, command):
    with open(typed, "rb") as file:
        answers = file.read().splitlines(keepends=True)
    out, err = os.dup(1), os.dup(2)
    pid, terminal = os.forkpty()
    if pid == 0:
        os.dup2(out, 1)
        os.dup2(err, 2)
        os.execvp(command[0], command)
    unanswered = b""
    while True:
        try:
            said = os.read(terminal, 4096)
        except OSError:
            break
        if not said:
            break
        os.write(err, said)
        unanswered += said
        if b"Password" in unanswered and unanswered.endswith(b": "):
            unanswered = b""
            os.write(terminal, answers.pop(0) if answers else b"\x04")
    sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2:])
