#!/usr/bin/env python3
"""Run one interactive shell in a real terminal (pty) for NexusHub's CLI windows (piece 3).
Options after the shell replace its "-l" (step 9 starts a program through the login shell).
stdin -> terminal keys, terminal output -> stdout. Resize: "\x00R<cols>x<rows>\n" on fd 3.
Standard library only, so nothing native has to be built (the 419c CI runner can't install tools)."""
import fcntl, os, pty, select, signal, struct, sys, termios, time

shell = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("SHELL", "/bin/zsh")
pid, fd = pty.fork()
if pid == 0:
    os.execvp(shell, [shell, *(sys.argv[2:] or ["-l"])])

def resize(cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
    os.kill(pid, signal.SIGWINCH)

resize(100, 30)
ctl = 3 if os.path.exists("/dev/fd/3") else None
inputs = [0, fd] + ([ctl] if ctl is not None else [])
buf = b""
while True:
    try:
        r, _, _ = select.select(inputs, [], [])
    except InterruptedError:
        continue
    if fd in r:
        try:
            data = os.read(fd, 65536)
        except OSError:
            break
        if not data:
            break
        os.write(1, data)
    if 0 in r:
        data = os.read(0, 65536)
        if not data:
            os.kill(pid, signal.SIGHUP)
            break
        os.write(fd, data)
    if ctl is not None and ctl in r:
        chunk = os.read(ctl, 1024)
        if not chunk:
            inputs.remove(ctl)
            continue
        buf += chunk
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            if line.startswith(b"\x00R") and b"x" in line:
                c, rr = line[2:].split(b"x", 1)
                try:
                    resize(max(20, int(c)), max(5, int(rr)))
                except ValueError:
                    pass
# Closed by NexusHub (or the program ended): let go of the terminal, so a program still drawing isn't stuck on a screen
# nobody reads, then make sure it is gone (a program may ignore the hang-up): ask, then insist.
os.close(fd)
for sig in (None, signal.SIGTERM, signal.SIGKILL):
    try:
        if sig is not None:
            os.kill(pid, sig)
        for _ in range(30):
            if os.waitpid(pid, os.WNOHANG)[0]:
                sys.exit(0)
            time.sleep(0.1)
    except (ChildProcessError, ProcessLookupError):
        break
