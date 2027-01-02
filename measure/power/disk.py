"""The disk of a power cut (#798): a device that can stop answering at any moment.

What a program wrote and the disk did not have yet stays in the memory of the system, and is lost with it. It
talks to the device mapper of Linux by itself, because its usual program is not in the image of Node.js.
"""
import fcntl
import os
import struct
import sys

NAME = b"wl-power"
CONTROL = "/dev/mapper/control"
NODE = "/dev/mapper/wl-power"
SIZE = 312
CREATE, REMOVE, SUSPEND, LOAD = 3, 4, 6, 9
SUSPENDED, WITHOUT_THE_FILE_SYSTEM, WITHOUT_WAITING = 1 << 1, 1 << 10, 1 << 11


def ask(command, flags=0, target=None):
    """One request to the device mapper. Returns the number of the device."""
    kind, sectors, options = target or ("", 0, "")
    body = b""
    if target:
        text = options.encode() + b"\0"
        text += b"\0" * (-len(text) % 8)
        body = struct.pack("=QQiI16s", 0, sectors, 0, 40 + len(text), kind.encode()) + text
    total = SIZE + max(len(body), 4096)
    head = struct.pack(
        "=3IIIIiIIIQ128s129s7x",
        4, 0, 0, total, SIZE, 1 if target else 0, 0, flags, 0, 0, 0, NAME, b"",
    )
    data = bytearray(head + body + b"\0" * (total - SIZE - len(body)))
    control = os.open(CONTROL, os.O_RDWR)
    try:
        fcntl.ioctl(control, (3 << 30) | (SIZE << 16) | (0xFD << 8) | command, data)
    finally:
        os.close(control)
    return struct.unpack_from("=Q", data, 40)[0]


def table(loop):
    number = os.stat(loop).st_rdev
    with open(f"/sys/block/{os.path.basename(loop)}/size", encoding="ascii") as size:
        return int(size.read()), f"{os.major(number)}:{os.minor(number)} 0"


def main(action, loop):
    sectors, place = table(loop)
    if action == "make":
        number = ask(CREATE)
        ask(LOAD, target=("linear", sectors, place))
        ask(SUSPEND)
        major, minor = (number >> 8) & 0xFFF, (number & 0xFF) | ((number >> 12) & 0xFFF00)
        if not os.path.exists(NODE):
            os.mknod(NODE, 0o600 | 0o060000, os.makedev(major, minor))
    elif action == "cut":
        ask(LOAD, target=("error", sectors, ""))
        ask(SUSPEND, SUSPENDED | WITHOUT_THE_FILE_SYSTEM | WITHOUT_WAITING)
        ask(SUSPEND)
    elif action == "back":
        ask(LOAD, target=("linear", sectors, place))
        ask(SUSPEND, SUSPENDED | WITHOUT_THE_FILE_SYSTEM | WITHOUT_WAITING)
        ask(SUSPEND)
    else:
        ask(REMOVE)


main(*sys.argv[1:3])
