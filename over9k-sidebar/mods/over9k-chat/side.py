#!/usr/bin/env python3
# Which side's modifier is down right now (macOS), for the Chat view's mic: Herdr
# says Cmd is held but not which one, and Superwhisper's key may be right Cmd only.
#   side.py <keycode>   prints 1 if that exact key (e.g. 54, right Cmd) is down, else 0.
# The system's keyboard state keeps left and right apart (device-dependent flags);
# read with ctypes, nothing to install.
import ctypes, ctypes.util, sys

# macOS keycode of a modifier -> its device-dependent flag bit.
BITS = {54: 0x10, 55: 0x08, 61: 0x40, 58: 0x20, 62: 0x2000, 59: 0x01, 60: 0x04, 56: 0x02}


def main():
    code = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 0
    path = ctypes.util.find_library("ApplicationServices") or ctypes.util.find_library("CoreGraphics")
    if not path or code not in BITS:
        print(0)
        return
    cg = ctypes.cdll.LoadLibrary(path)
    cg.CGEventSourceFlagsState.argtypes = [ctypes.c_int32]
    cg.CGEventSourceFlagsState.restype = ctypes.c_uint64
    flags = cg.CGEventSourceFlagsState(1)  # the hardware's state, not one app's
    print(1 if flags & BITS[code] else 0)


main()
