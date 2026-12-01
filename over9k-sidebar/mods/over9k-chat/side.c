// side.py's check, compiled (a quick tap can be over before Python starts):
//   side <keycode>   prints 1 if that exact modifier (54: right Cmd) is down, else 0.
// Built on first use by the Chat view: cc side.c -framework ApplicationServices.
#include <ApplicationServices/ApplicationServices.h>
#include <stdio.h>
#include <stdlib.h>
int main(int argc, char **argv) {
  int code = argc > 1 ? atoi(argv[1]) : 0;
  unsigned long long bit = code == 54 ? 0x10 : code == 55 ? 0x08 : code == 61 ? 0x40 : code == 58 ? 0x20
    : code == 62 ? 0x2000 : code == 59 ? 0x01 : code == 60 ? 0x04 : code == 56 ? 0x02 : 0;
  printf("%d\n", bit && (CGEventSourceFlagsState(kCGEventSourceStateHIDSystemState) & bit) ? 1 : 0);
  return 0;
}
