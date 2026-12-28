"""CI's check of install-server.sh as people run it: piped into bash at a terminal, with its questions answered.

answer-installer.py <server archive>
"""
import os
import pty
import sys

here = os.path.dirname(os.path.abspath(__file__))
archive = os.path.abspath(sys.argv[1])
answers = [(b"Choose [1]:", b"1\n"), (b"Sign in to VRChat now? [Y/n]", b"n\n")]
shown = b""


def read(fd):
    global shown
    data = os.read(fd, 1024)
    shown += data
    if answers and answers[0][0] in shown:
        os.write(fd, answers.pop(0)[1])
    return data


status = pty.spawn(["bash", "-c", 'cat "$0/install-server.sh" | sudo bash -s -- --archive="$1"', here, archive], read)
if status != 0 or answers:
    sys.exit(f"FAILED: exit status {status}, never asked: {[question for question, _ in answers]}")
