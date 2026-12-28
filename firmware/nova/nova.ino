// Nova's body: Arduino Nano + PCA9685 servo board + DRV8833 motor driver + 2 LED eyes,
// 3 VL53L1X distance sensors (2 ahead, 1 behind), 4 VL6180X looking down and an MPU-6050 tilt sensor.
// Wiring, pins and the serial protocol are in docs/robot.md.
//
// Everything that keeps Nova from falling or pushing is decided here, so it still works
// if the Raspberry Pi hangs. A sensor that stops answering counts as danger. If this sketch itself hangs,
// the watchdog restarts the board, which lets go of the wheels. That needs the new (Optiboot) bootloader.
// A heartbeat on pin A2 also keeps the motor driver and the servo power switched on, through a small pump and
// a tilt switch. When it stops for any reason, both lose their enable signal without help from this sketch.
//
// Nova always starts stopped, whatever started it: switching on, the reset button, the watchdog, a dip in the
// power or the Pi opening the serial port. After that, and after a tip, a stuck wheel or a sensor fault, wheels and
// servos stay off until someone presses the small go button on Nova's back. Nothing else ends such a stop.
//
// The servos hang off a PCA9685 because the LED library switches interrupts off
// while it draws, which makes servos driven by the Arduino itself twitch.
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>
#include <Adafruit_NeoPixel.h>
#include <VL6180X.h>
#include <avr/wdt.h>

const uint8_t PIN_LEDS = 6, PIN_SERVO_OFF = 7, LEDS = 2;
const uint8_t PIN_WHEEL[4] = {9, 10, 3, 11}; // left IN1, IN2, right IN1, IN2: all PWM, and not on the clock's timer
const uint8_t PIN_SENSE[2] = {A6, A7};     // left, right: motor current, as the voltage over 0.33 ohm at AISEN / BISEN
const uint8_t PIN_BEAT = A2, PIN_LINE = A3; // the heartbeat, and the line it keeps up: high means power is allowed
const uint8_t BRIGHTNESS = 60;             // of 255: gentle on eyes, and keeps LED current low
const unsigned long PERMIT_MS = 500;       // each "E 1" allows movement for this long. The Pi sends one every 150 ms
const unsigned long SETTLE_MS = 1000;      // after a start the sensors get this long to begin. Nothing moves until they have
const unsigned long BRAKE_MS = 300;        // wheels that may not turn are braked this long, then get no power at all
// The go button, between 5 V and this pin: high when pressed. Only ever an input, with no pull-up: the bootloader blinks
// the board's own light on this pin before the sketch starts. The 10 k resistor to ground makes "nothing there" low.
const uint8_t PIN_GO = 13;
const uint8_t GO_UP_MS = 250, GO_DOWN_MS = 50; // it must be let go this long, then pressed this long
const unsigned long STILL_MS = 500;        // and Nova must have stood still this long before the press
const int NUDGE = 2000;                    // about 0.12 g. A bigger change on any axis is not standing still
const unsigned long DEAF_MS = 300;         // a mood already on its way when the button was pressed is not a new one
const uint8_t PULSE_MS = 10;               // half of a 20 ms round, so A2 is a 50 Hz square wave: 100 changes a second
const uint8_t PULSE_LEAST = 5;             // the shortest useful pulse: about 3 times what 330 ohm and the capacitors need
const unsigned long LINE_MS = 500;         // the line gets this long to come up once the heartbeat starts
const uint8_t LINE_TICKS = 5;              // low for 0.1 s is down. Shorter gaps are the ball in the tilt switch rattling
const unsigned long REST_MS = 20000;       // then the servos let go, so one held still by a hand cannot heat up for long

// Wheels. Speeds are -100 to 100, as in "W left right".
const unsigned long WHEEL_MS = 500;        // each "W" turns the wheels for this long at most
const uint8_t WHEEL_LOW = 40;              // of 255: just too weak to turn a wheel, so small speeds are not lost
const uint8_t WHEEL_TOP = 230;             // of 255: about 0.3 m/s with 1:100 motors and 50 mm wheels, a little less with the drag of the glides
const uint8_t SPEED_UP = 3, SLOW_DOWN = 6; // most change per 20 ms tick, so it never jerks
const int TURN_TOP = 60;                   // most difference between the wheels: about 100 degrees a second, a little less on the glides
// A stuck wheel is known by its motor current alone: nothing measures whether a wheel really turns.
const int STUCK = 107;                     // about 0.35 A, in steps of 1.07 mV, from speed 60 up. Set it in the bench test
const int STUCK_LOW = 50;                  // about 0.16 A: a weakly driven motor draws less when stuck, so its limit is lower, down to this
const unsigned long STUCK_MS = 300;        // this long over the limit stops everything

// Distances in millimetres.
const uint16_t NEAR_MM = 250, SLOW_MM = 500;
// The front ones look out 34 mm above the floor, 30 mm either side of the middle.
// Floor further away than this is an edge. The stair sensors sit about 14 mm up. Set it in the bench test:
// well above the highest reading on a flat floor, and never above 60.
const uint16_t DROP_MM = 35;
const int SLOW_TOP = 25;                   // most speed toward something closer than SLOW_MM
const unsigned long FRESH_MS = 200;        // older readings are not trusted

enum { PAN, TILT, EAR_R, EAR_L, TAIL, SERVOS }; // in the order of the servo board's channels
// Mechanical limits in degrees: head 40, nod 10, ears 30, tail 35 each way. Check them before the first power-up.
const uint8_t LOW_LIMIT[SERVOS] = {50, 80, 60, 60, 55};
const uint8_t HIGH_LIMIT[SERVOS] = {130, 100, 120, 120, 125};
const float MAX_STEP = 1.6;                // degrees per 20 ms tick (80 degrees/s), so nothing snaps

enum Mood { HAPPY, CURIOUS, WOW, LOVE, THINK, SLEEPY, MOODS };
const char *const NAMES[MOODS] = {"happy", "curious", "wow", "love", "think", "sleepy"};
const uint8_t EYES[MOODS][3] = {{255, 170, 40}, {60, 200, 190}, {255, 230, 120}, {255, 70, 90}, {90, 140, 255}, {40, 25, 10}};

// Why the wheels were stopped. When several are true, the later one is reported.
// From START on, they last until the go button is pressed.
enum Stop { NONE, NEAR, LINK, STAIR, START, POWER, FAULT, STALL, TILTED, STOP_KINDS };
const char *const STOPS[STOP_KINDS] = {"ok", "near", "link", "stair", "start", "power", "fault", "stall", "tilt"};

// The distance sensors all start at the same address, so they are switched on one by one and given their own.
enum { AHEAD_L, AHEAD_R, BEHIND, FRONT_L, FRONT_R, BACK_L, BACK_R, RANGERS };
const uint8_t PIN_WAKE[RANGERS] = {2, 4, A1, 5, 8, 12, A0}; // from FRONT_L on they look down
const uint8_t RANGER = 0x29, RANGER_FIRST = 0x30, TILT_SENSOR = 0x68, SERVO_BOARD = 0x40;
// Start-up values for the VL53L1X, registers 0x2D to 0x87: the maker's defaults, as listed in Adafruit's
// MIT-licensed VL53L1X driver, set here to short range (1.3 m) and 33 ms a reading.
const uint8_t RANGER_SETUP[] PROGMEM = {
  0x00, 0x00, 0x00, 0x01, 0x02, 0x00, 0x02, 0x08, 0x00, 0x08, 0x10, 0x01, 0x01, 0x00, 0x00, 0x00,
  0x00, 0xFF, 0x00, 0x0F, 0x00, 0x00, 0x00, 0x00, 0x00, 0x20, 0x0B, 0x00, 0x00, 0x02, 0x14, 0x21,
  0x00, 0x00, 0x05, 0x00, 0x00, 0x00, 0x00, 0xC8, 0x00, 0x00, 0x38, 0xFF, 0x01, 0x00, 0x08, 0x00,
  0x00, 0x00, 0xD6, 0x07, 0x00, 0x6E, 0x05, 0x01, 0x68, 0x00, 0x80, 0x08, 0x38, 0x00, 0x00, 0x00,
  0x00, 0x0F, 0x89, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x07, 0x05, 0x06, 0x06, 0x00,
  0x00, 0x02, 0xC7, 0xFF, 0x9B, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00};

Adafruit_PWMServoDriver servos(SERVO_BOARD);
Adafruit_NeoPixel leds(LEDS, PIN_LEDS, NEO_GRB + NEO_KHZ800);

Mood mood = HAPPY;
bool enabled = false, speaking = false, relaxed = true;
float now_deg[SERVOS] = {90, 90, 90, 90, 90};
unsigned long allowed = 0, tick = 0, stirred = 0, rolled = 0;
int8_t want_l = 0, want_r = 0, now_l = 0, now_r = 0;
uint16_t range[RANGERS];
unsigned long heard[RANGERS], levelled = 0;
uint8_t drop[RANGERS], tipped = 0;
unsigned long started = 0, moved = 0, freed = 0; // set up; last nudged; last released
Stop latched = START;                      // only release() clears it
bool hold = true;                          // the wheels wait until the command from before the press has ended
bool waiting = true;                       // the servos wait for a mood or speech sent after the press
bool trouble = false;                      // something on the sensor wires failed in this round
bool alive = false, owed = false;          // the heartbeat may beat, and its pulse is still high
uint8_t low = LINE_TICKS;                  // rounds in a row in which the line was low
unsigned long rose = 0;                    // when the heartbeat pin last went high
unsigned long still = 0;                   // when the heartbeat last did not beat
char line[24];
uint8_t len = 0;
bool overflow = false;

// Runs before everything else. After a watchdog restart the watchdog may still be on, and set very short.
void early() __attribute__((naked, used, section(".init3")));
void early() { MCUSR = 0; wdt_disable(); }

void relax() {
  digitalWrite(PIN_SERVO_OFF, HIGH);       // PCA9685 OE is active low
  relaxed = true;
}

void drive(uint8_t i, float target) {
  target = constrain(target, (float)LOW_LIMIT[i], (float)HIGH_LIMIT[i]);
  now_deg[i] += constrain(target - now_deg[i], -MAX_STEP, MAX_STEP);
  servos.writeMicroseconds(i, 1000 + (int)(now_deg[i] * (1000.0 / 180.0)));
}

// --- Sensors ---

bool put(uint8_t at, uint16_t reg, uint8_t v) {
  Wire.beginTransmission(at);
  Wire.write(reg >> 8); Wire.write(reg & 255); Wire.write(v);
  const bool ok = Wire.endTransmission() == 0;
  if (!ok) trouble = true;
  return ok;
}
bool take(uint8_t at, uint8_t n, uint8_t *into) {
  if (Wire.endTransmission() || Wire.requestFrom(at, n) != n) { trouble = true; return false; }
  for (uint8_t i = 0; i < n; i++) into[i] = Wire.read();
  return true;
}
bool get(uint8_t at, uint16_t reg, uint8_t n, uint8_t *into) {
  Wire.beginTransmission(at);
  Wire.write(reg >> 8); Wire.write(reg & 255);
  return take(at, n, into);
}

void wakeStair(uint8_t at) {
  VL6180X s;                               // only needed to set it up: look() reads without waiting
  s.setAddress(at);
  if (s.last_status) return;               // not there: it never reads fresh, so the wheels stay off
  s.init();
  s.configureDefault();
  s.writeReg(VL6180X::SYSRANGE__MAX_CONVERGENCE_TIME, 15); // ms: plenty for a floor this close, and fits the 30 below
  s.startRangeContinuous(30);
}

void wakeRanger(uint8_t i) {
  const uint8_t at = RANGER_FIRST + i;
  pinMode(PIN_WAKE[i], INPUT);             // let go: the sensor's own board pulls it up
  delay(5);
  if (i >= FRONT_L) { wakeStair(at); return; }
  if (!put(RANGER, 0x0001, at)) return;    // not there: it never reads fresh, so the wheels stay off
  for (uint8_t k = 0; k < sizeof RANGER_SETUP; k += 16) {
    Wire.beginTransmission(at);
    Wire.write(0); Wire.write(0x2D + k);
    for (uint8_t b = k; b < k + 16 && b < sizeof RANGER_SETUP; b++) Wire.write(pgm_read_byte(&RANGER_SETUP[b]));
    Wire.endTransmission();
  }
  // One throw-away reading, which the sensor uses to tune itself.
  put(at, 0x87, 0x40);
  uint8_t ready = 0;
  for (uint8_t n = 0; n < 100 && !(ready & 1); n++) { delay(2); if (!get(at, 0x31, 1, &ready)) return; }
  put(at, 0x86, 1); put(at, 0x87, 0);
  put(at, 0x08, 0x09); put(at, 0x0B, 0);
  put(at, 0x87, 0x40);
}

// Holds everything still until the go button is pressed.
void latch(Stop why) {
  if (why > latched) latched = why;
}

void look(unsigned long t) {
  uint8_t b[15];
  trouble = Wire.getWireTimeoutFlag();     // the servo board shares these wires
  Wire.clearWireTimeoutFlag();
  Wire.beginTransmission(SERVO_BOARD);     // only asks whether it is there
  if (Wire.endTransmission()) trouble = true;
  for (uint8_t i = 0; i < RANGERS; i++) {
    const uint8_t at = RANGER_FIRST + i;
    if (i >= FRONT_L) {
      if (!get(at, VL6180X::RESULT__INTERRUPT_STATUS_GPIO, 1, b) || (b[0] & 7) != 4) continue;
      if (!get(at, VL6180X::RESULT__RANGE_STATUS, 1, b) || !get(at, VL6180X::RESULT__RANGE_VAL, 1, b + 1)) continue;
      put(at, VL6180X::SYSTEM__INTERRUPT_CLEAR, 1);
      range[i] = b[0] >> 4 == VL6180X_ERROR_NONE ? b[1] : 9999; // any doubt counts as no floor
      heard[i] = t;
      // One bad look is enough to stop. Five good ones in a row are needed to go on.
      if (range[i] > DROP_MM) drop[i] = 5; else if (drop[i]) drop[i]--;
      continue;
    }
    if (!get(at, 0x31, 1, b) || !(b[0] & 1) || !get(at, 0x89, 15, b)) continue;
    put(at, 0x86, 1);
    const uint8_t how = b[0] & 31;         // 9 is good, 8 is very close, 6 is unsure, the rest saw nothing
    range[i] = how == 9 || how == 8 || how == 6 ? (uint16_t)b[13] << 8 | b[14] : 9999;
    heard[i] = t;
  }
  // The tilt sensor lies flat near the front edge. Only how far "up" has moved is used,
  // so neither where it sits nor which way its arrows point along the floor matters.
  Wire.beginTransmission(TILT_SENSOR);
  Wire.write(0x3B);
  bool over = false;
  if (take(TILT_SENSOR, 6, b)) {
    const float x = (int16_t)(b[0] << 8 | b[1]), y = (int16_t)(b[2] << 8 | b[3]), z = (int16_t)(b[4] << 8 | b[5]);
    over = z <= 0 || z * z < 0.82 * (x * x + y * y + z * z); // leaning about 25 degrees or more
    levelled = t;
    static float was[3];
    if (fabs(x - was[0]) > NUDGE || fabs(y - was[1]) > NUDGE || fabs(z - was[2]) > NUDGE) {
      was[0] = x; was[1] = y; was[2] = z; moved = t;
    }
  }
  // No floor under any corner means it was picked up.
  if (over || (drop[FRONT_L] && drop[FRONT_R] && drop[BACK_L] && drop[BACK_R])) tipped = min(tipped + 5, 25);
  else if (tipped) tipped--;
  if (tipped == 25) latch(TILTED);         // 0.1 s, so a bump does not count
}

bool blind(unsigned long t) {
  for (uint8_t i = 0; i < RANGERS; i++) if (!heard[i] || t - heard[i] > FRESH_MS) return true;
  return !levelled || t - levelled > FRESH_MS;
}

// Standing on the floor with every sensor answering.
bool sound(unsigned long t) {
  return !(tipped || drop[FRONT_L] || drop[FRONT_R] || drop[BACK_L] || drop[BACK_R] || trouble || blind(t));
}

// A stop ends only with a fresh press: let go first, then pressed, so a jammed or shorted button does nothing.
// It works only while Nova stands still on the floor and every sensor answers. A press at any other time is lost.
// Whether the power line is up can only be seen once the heartbeat beats again: if it is not, Nova stops again.
void release(unsigned long t) {
  static unsigned long since = 0;
  static bool was = true, ready = false;   // counts as pressed until it was seen up
  const bool down = digitalRead(PIN_GO) == HIGH;
  if (down != was) {
    // Judged as the press begins, as the finger itself may rock Nova.
    ready = down && t - since >= GO_UP_MS && t - moved >= STILL_MS && sound(t);
    was = down;
    since = t;
  }
  if (latched == NONE) ready = false;      // a press from before the stop does not count
  if (!ready || t - since < GO_DOWN_MS) return;
  ready = false;
  if (!sound(t)) return;                   // checked again as the press ends
  latched = NONE;
  hold = waiting = true;
  freed = t;
}

// --- Wheels ---

int strength(int v) { return v ? WHEEL_LOW + (long)(WHEEL_TOP - WHEEL_LOW) * abs(v) / 100 : 0; }

// All four inputs low: no power and no brake.
void wheelsOff() { for (uint8_t i = 0; i < 4; i++) digitalWrite(PIN_WHEEL[i], LOW); }

// Slow decay: one input stays high and the other is pulsed. Both high is a brake.
void wheel(uint8_t i, int v) {
  const int duty = strength(v);
  analogWrite(PIN_WHEEL[i * 2 + (v < 0)], 255);
  analogWrite(PIN_WHEEL[i * 2 + (v >= 0)], 255 - duty);
}

// A stuck motor draws far more current. The current flows through the resistor only while the
// pulse is on, so this takes the highest of many quick looks over one whole pulse (2 ms).
void feelWheels(unsigned long t) {
  static unsigned long since[2];
  static bool over[2];
  int most[2] = {0, 0};
  if (now_l || now_r) {
    const unsigned long start = micros();
    while (micros() - start < 2200) for (uint8_t i = 0; i < 2; i++) {
      const int now = analogRead(PIN_SENSE[i]);
      if (now > most[i]) most[i] = now;
    }
  }
  for (uint8_t i = 0; i < 2; i++) {
    const int limit = constrain((int)((long)STUCK * strength(i ? now_r : now_l) / strength(60)), STUCK_LOW, STUCK);
    if (most[i] <= limit) { over[i] = false; continue; }
    if (!over[i]) { over[i] = true; since[i] = t; }
    if (t - since[i] >= STUCK_MS) { latch(STALL); over[i] = false; }
  }
}

int8_t ease(int now, int want) {
  const bool same = now == 0 || (now > 0) == (want > 0);
  if (same && abs(want) >= abs(now)) return now + constrain(want - now, -SPEED_UP, SPEED_UP);
  const int least = same ? abs(want) : 0, slower = abs(now) - SLOW_DOWN, size = max(least, slower);
  return now > 0 ? size : -size;
}

// Takes away every part of a movement that is not safe. Moving away from the danger is left alone.
void guard(int &l, int &r, bool off, bool close, bool behind) {
  if (off) { l = r = 0; return; }
  const int mid = (l + r) / 2;
  if ((close && mid > 0) || (behind && mid < 0)) { l -= mid; r -= mid; } // turning on the spot is still allowed
  // An edge: no wheel may turn toward it, and the body may not swing that corner over it.
  if (drop[FRONT_L] || drop[FRONT_R]) {
    l = min(l, 0); r = min(r, 0);
    if ((drop[FRONT_L] && r > l) || (drop[FRONT_R] && l > r)) l = r = max(l, r);
  }
  if (drop[BACK_L] || drop[BACK_R]) {
    l = max(l, 0); r = max(r, 0);
    if ((drop[BACK_L] && l > r) || (drop[BACK_R] && r > l)) l = r = min(l, r);
  }
  // An edge on one side and something in the way on the other: stay put.
  if ((close && l + r > 1) || (behind && l + r < -1)) l = r = 0;
}

// Works out what the wheels may do, does it, and returns why they were held back.
Stop roll(unsigned long t) {
  static unsigned long turned = 0;
  const bool heardPi = t - allowed < PERMIT_MS, lost = trouble || blind(t);
  if (lost && t - started > SETTLE_MS) latch(FAULT);
  // The line can only be up while the heartbeat beats. Down all the same: the tilt switch is open, or a wire is off.
  if (digitalRead(PIN_LINE) == HIGH) low = 0; else if (low < LINE_TICKS) low++;
  if (alive && t - still > LINE_MS && low >= LINE_TICKS) latch(POWER);
  // The heartbeat beats only while moving is allowed. With moving off, wheels and servos have no power at all.
  alive = enabled && heardPi && latched == NONE && !lost;
  if (!alive) still = t;
  const bool may = alive && low < LINE_TICKS;
  const bool cut = enabled && !heardPi && (now_l || now_r); // the Pi went quiet while driving
  int l = 0, r = 0;
  if (t - rolled >= WHEEL_MS) hold = false;
  else if (may && !hold) { l = want_l; r = want_r; }

  const int mid = (l + r) / 2, half = constrain((l - r) / 2, -TURN_TOP / 2, TURN_TOP / 2);
  const uint16_t ahead = min(range[AHEAD_L], range[AHEAD_R]);
  const bool close = ahead < NEAR_MM, behind = range[BEHIND] < NEAR_MM;
  const bool off = !may;
  int go = mid;
  if (ahead < SLOW_MM) go = min(go, SLOW_TOP);
  if (range[BEHIND] < SLOW_MM) go = max(go, -SLOW_TOP);
  l = go + half; r = go - half;
  guard(l, r, off, close, behind);

  // The speeds the wheels have now go through the same guard, so whatever still carries
  // Nova toward a danger is braked at once, even if the wish is to stop or go the other way.
  const int was = (now_l + now_r) / 2; // the same measure guard() brakes on, so turning on the spot is not a stop
  const bool was_fwd = was > 0, was_back = was < 0;
  int a = ease(now_l, l), b = ease(now_r, r);
  guard(a, b, off, close, behind);
  if (now_l || now_r) turned = t;
  now_l = a; now_r = b;
  // A stuck wheel gets no brake either, so whatever caught in it can be pulled out.
  if (latched == STALL || (off && t - turned > BRAKE_MS)) wheelsOff();
  else { wheel(0, now_l); wheel(1, now_r); }

  if (latched != NONE) return latched;
  if (lost) return NONE;                   // still starting, and off
  if (drop[FRONT_L] || drop[FRONT_R] || drop[BACK_L] || drop[BACK_R]) return STAIR;
  if (cut) return LINK;
  // Something in the way counts whether it blocks the wish or brakes wheels that were still turning.
  return (close && (mid > 0 || was_fwd)) || (behind && (mid < 0 || was_back)) ? NEAR : NONE;
}

void tell(Stop why) { Serial.print(F("X ")); Serial.println(STOPS[why]); }

// Tells the Pi why it stopped, again every 2 seconds in case a line is lost, and "ok" once it has been
// fine for 2 seconds.
void report(Stop why) {
  static Stop told = NONE, last = NONE, due = NONE;
  static uint8_t wait = 0, again = 0, quiet = 0;
  if (again) again--;
  // Each new stop is kept until it is sent, even if it is over by then.
  if (why != NONE && (why != last || !again)) {
    if (due == NONE) wait = 10;            // a lifted robot sees an edge under one corner first
    if (why > due) due = why;
  }
  last = why;
  if (due != NONE && !--wait) { tell(due); told = due; due = NONE; again = 100; }
  if (why != NONE || due != NONE) quiet = 0;
  else if (told != NONE && ++quiet >= 100) { tell(NONE); told = NONE; quiet = 0; }
}

// A mood, or the start of speech. The Pi sends each once and never repeats it, so one that arrives after the
// press is new. "E 1" and "S 0" are no wish to move, so they wake nothing.
void stir() {
  stirred = millis();
  if (latched == NONE && stirred - freed >= DEAF_MS) waiting = false;
}

void command(char *s) {
  if (s[0] == 'M' && s[1] == ' ') {
    for (uint8_t i = 0; i < MOODS; i++) if (!strcmp(s + 2, NAMES[i])) { mood = (Mood)i; stir(); }
  } else if (s[0] == 'S' && s[1] == ' ') { speaking = s[2] == '1'; if (speaking) stir(); else stirred = millis(); }
  // want_l and want_r are only wishes: roll() decides what the wheels really do.
  else if (s[0] == 'W' && s[1] == ' ') {
    char *end;
    long l = strtol(s + 2, &end, 10), r = strtol(end, NULL, 10);
    want_l = constrain(l, -100, 100); want_r = constrain(r, -100, 100);
    rolled = millis();
    if (!want_l && !want_r) hold = false;
  }
  else if (s[0] == 'E' && s[1] == ' ') {
    enabled = !strcmp(s + 2, "1");         // anything else, also half a line, means off
    allowed = millis();
  }
}

void readSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') {
      if (!overflow) { line[len] = 0; command(line); }
      len = 0; overflow = false;
    } else if (c != '\r') {
      if (len < sizeof line - 1) line[len++] = c;
      else overflow = true;                // drop the whole line rather than act on half of it
    }
  }
}

void move(unsigned long t) {
  if (!alive || waiting || low >= LINE_TICKS || t - stirred > REST_MS) {
    if (!relaxed) relax();
    return;
  }
  if (relaxed) { digitalWrite(PIN_SERVO_OFF, LOW); relaxed = false; }
  // Ears: more is up and forward. Tail: side to side.
  float s = t / 1000.0, pan = 90, tilt = 90, ear_l = 0, ear_r = 0, tail = 90;
  switch (mood) {
    case HAPPY:   pan += 10 * sin(s * 0.8); ear_l = ear_r = 8 * sin(s * 1.5); tail += 18 * sin(s * 2.5); break;
    case CURIOUS: pan += 25 * sin(s * 0.6); tilt += 8; ear_l = ear_r = 20; tail += 10; break;
    case WOW:     tilt += 10; ear_l = ear_r = 28; tail += 15 * sin(s * 4); break;
    case LOVE:    pan += 14 * sin(s * 2); ear_l = ear_r = 10 + 6 * sin(s * 2); tail += 28 * sin(s * 2.8); break;
    case THINK:   pan += 20; tilt += 6 + 3 * sin(s); ear_l = 20; ear_r = -5; tail += 8 * sin(s); break;
    case SLEEPY:  tilt -= 8 - 2 * sin(s * 0.7); ear_l = ear_r = -28; break;
    default: break;
  }
  if (speaking) tilt += 3 * sin(s * 9);
  drive(PAN, pan);
  drive(TILT, tilt);
  drive(EAR_R, 90 + ear_r);
  drive(EAR_L, 90 - ear_l);                // mirrored
  drive(TAIL, tail);
}

void light(unsigned long t) {
  const uint8_t *c = EYES[mood];
  const bool blink = mood != SLEEPY && t % 4300 < 140;
  // The eyes glow softly up and down while Nova talks. Never strobes.
  const float glow = blink ? 0 : speaking ? 0.8 + 0.2 * sin(t / 1000.0 * 6) : 1;
  leds.fill(leds.Color(c[0] * glow, c[1] * glow, c[2] * glow));
  leds.show();
}

void setup() {
  wheelsOff();                             // first of all, and low before they are outputs
  for (uint8_t i = 0; i < 4; i++) pinMode(PIN_WHEEL[i], OUTPUT);
  relax();                                 // servos stay limp until the Pi says otherwise
  pinMode(PIN_SERVO_OFF, OUTPUT);
  digitalWrite(PIN_BEAT, LOW);
  pinMode(PIN_BEAT, OUTPUT);
  pinMode(PIN_LINE, INPUT);
  pinMode(PIN_GO, INPUT);
  analogReference(INTERNAL);               // 1.1 V, because the current readings are small
  for (uint8_t i = 0; i < RANGERS; i++) { pinMode(PIN_WAKE[i], OUTPUT); digitalWrite(PIN_WAKE[i], LOW); }
  Serial.begin(9600);
  Wire.begin();
  Wire.setWireTimeout(3000, true);         // a loose or stuck wire must not freeze the sketch
  servos.begin();
  Wire.setClock(400000);                   // after servos.begin(), which starts the bus again at its slow speed
  servos.setOscillatorFrequency(25000000);
  servos.setPWMFreq(50);
  for (uint8_t i = 0; i < RANGERS; i++) wakeRanger(i);
  Wire.beginTransmission(TILT_SENSOR);     // it starts asleep
  Wire.write(0x6B); Wire.write(0);
  Wire.endTransmission();
  leds.begin();
  leds.setBrightness(BRIGHTNESS);
  Serial.println(F("R"));
  started = still = millis();
  wdt_enable(WDTO_250MS);
}

void loop() {
  readSerial();
  unsigned long t = millis();
  // The pulse is timed from when the pin rose, not from the start of the round, so a slow round cannot cut it short.
  // A new round ends it, so the pin is low while the round works and each round gives one clear rise. When rounds take
  // over 20 ms the next one is already due, so it waits until the pulse was long enough to fill the pump.
  const bool turn = t - tick >= 20 && (!owed || t - rose >= PULSE_LEAST);
  if (owed && (turn || t - rose >= PULSE_MS)) { digitalWrite(PIN_BEAT, LOW); owed = false; }
  if (!turn) return;
  tick = t;
  look(t);
  feelWheels(t);
  release(t);
  report(roll(t));
  move(t);
  static uint8_t frame = 0;
  if (++frame % 3 == 0) light(t);          // about 17 frames a second
  // Only a whole round counts as alive, so a stopped clock is caught too.
  // Each healthy round earns one pulse, so a sketch that hangs anywhere leaves the pin still.
  // Never move this to a timer or PWM: those go on when the sketch does not.
  owed = alive;
  digitalWrite(PIN_BEAT, alive ? HIGH : LOW);
  rose = millis();
  wdt_reset();
}
