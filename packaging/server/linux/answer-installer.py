"""CI's check of install-server.sh as people run it: piped into bash at a terminal, with its questions answered.

answer-installer.py <server archive> [seconds before each answer]
"""
import os
import pty
import select
import subprocess
import sys
import time

here = os.path.dirname(os.path.abspath(__file__))
archive = os.path.abspath(sys.argv[1])
pause = float(sys.argv[2]) if len(sys.argv) > 2 else 1
answers = [(b"Choose [1]:", b"1\n"), (b"Sign in to VRChat now? [Y/n]", b"n\n")]
shown = b""
end = time.monotonic() + 180

pid, terminal = pty.fork()
if pid == 0:
    command = 'cat "$0/install-server.sh" | sudo bash -s -- --archive="$1"'
    os.execvp("bash", ["bash", "-c", command, here, archive])
while True:
    if time.monotonic() > end:
        subprocess.run(["ps", "-eo", "pid,ppid,pgid,sid,tpgid,stat,tty,wchan:20,args", "--forest"], check=False)
        sys.exit("FAILED: the installer waits for something")
    if not select.select([terminal], [], [], 1)[0]:
        continue
    try:
        data = os.read(terminal, 1024)
    except OSError:  # how Linux reports that the other end closed
        break
    if not data:
        break
    shown += data
    sys.stdout.buffer.write(data)
    sys.stdout.flush()
    if answers and answers[0][0] in shown:
        time.sleep(pause)
        os.write(terminal, answers.pop(0)[1])
status = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
if status != 0 or answers:
    sys.exit(f"FAILED: exit status {status}, never asked: {[question for question, _ in answers]}")
