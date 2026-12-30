// Nova's follow radios: two in the body, one in the tag the child wears. Makerfabs ESP32 UWB boards (DW1000).
// A body radio prints one line for each distance it measures to the tag:
//   U <L|R> <count> <ms since it started> <distance in mm> <check>
// and one line each time it starts, so the Pi knows its count and clock begin again:
//   S <L|R> <ms since it started> <check>
// The check is every character before its space, XORed together, as two capital hex digits.
// The Raspberry Pi works out the direction: server/tag.mjs. Nothing here has run on a real board.
#include <Arduino.h>
#include <SPI.h>
#include <DW1000Ranging.h>

// Pins of the Makerfabs ESP32 UWB board.
const uint8_t PIN_SCK = 18, PIN_MISO = 19, PIN_MOSI = 23, PIN_SS = 4, PIN_RST = 27, PIN_IRQ = 34;

// Each board's own antenna delay, found once on the bench (docs/robot.md). 16384 is the library's start value.
#ifndef ANTENNA_DELAY
#define ANTENNA_DELAY 16384
#endif

#ifdef ROLE_BODY
#ifdef SIDE_LEFT
static const char SIDE = 'L';
static char ADDRESS[] = "4C:00:5B:D5:A9:9A:E2:9C";
#else
static const char SIDE = 'R';
static char ADDRESS[] = "52:00:5B:D5:A9:9A:E2:9C";
#endif
static uint16_t count = 0;

static void say(const char *text, int n) {
  uint8_t x = 0;
  for (int i = 0; i < n; i++) x ^= (uint8_t)text[i];
  Serial.printf("%s %02X\n", text, x);
}

static void newRange() {
  const float metres = DW1000Ranging.getDistantDevice()->getRange();
  // Not a distance: say nothing, and the Pi counts the gap.
  if (!(metres > 0.0f && metres < 60.0f)) { count++; return; }
  char text[40];
  const int n = snprintf(text, sizeof text, "U %c %u %lu %u", SIDE, (unsigned)count++, (unsigned long)millis(), (unsigned)(metres * 1000.0f + 0.5f));
  say(text, n);
}
#else
static char ADDRESS[] = "7D:00:22:EA:82:60:3B:9C";
static void newRange() {}
#endif

void setup() {
  Serial.begin(115200);
  delay(500);
#ifdef ROLE_BODY
  // A new line first, so what the chip itself printed while starting does not spoil this one.
  Serial.println();
  char hello[20];
  say(hello, snprintf(hello, sizeof hello, "S %c %lu", SIDE, (unsigned long)millis()));
#endif
  SPI.begin(PIN_SCK, PIN_MISO, PIN_MOSI);
  DW1000Ranging.initCommunication(PIN_RST, PIN_SS, PIN_IRQ);
  DW1000.setAntennaDelay(ANTENNA_DELAY);
  DW1000Ranging.attachNewRange(newRange);
  // No smoothing here: the Pi must see every reading as it was measured.
  DW1000Ranging.useRangeFilter(false);
#ifdef ROLE_BODY
  DW1000Ranging.startAsAnchor(ADDRESS, DW1000.MODE_LONGDATA_RANGE_LOWPOWER, false);
#else
  DW1000Ranging.startAsTag(ADDRESS, DW1000.MODE_LONGDATA_RANGE_LOWPOWER, false);
#endif
}

void loop() {
  DW1000Ranging.loop();
}
