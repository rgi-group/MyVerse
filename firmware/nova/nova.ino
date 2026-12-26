// Nova's body: Arduino Nano + PCA9685 servo board + 16 NeoPixels + 2 TTP223 touch pads.
// Wiring and the serial protocol are in docs/robot.md.
//
// The servos hang off a PCA9685 because the NeoPixel library switches interrupts off
// while it draws, which makes servos driven by the Arduino itself twitch.
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>
#include <Adafruit_NeoPixel.h>
#include <avr/wdt.h>

const uint8_t PIN_LEDS = 6, PIN_SERVO_OFF = 7, PIN_TOUCH_HEAD = 2, PIN_TOUCH_TUMMY = 3;
const uint8_t EYE_L = 0, EYE_R = 4, EYE_LEDS = 4, HEART = 8, HEART_LEDS = 8, LEDS = 16;
// Wheels: a TB6612 or DRV8833 style driver. These pins are a first guess for the wheeled body: check docs/robot.md.
const uint8_t PIN_L_PWM = 9, PIN_L_A = 4, PIN_L_B = 5, PIN_R_PWM = 10, PIN_R_A = 8, PIN_R_B = 11;
const unsigned long WHEEL_MS = 500;        // each "W" turns the wheels for this long at most
const uint8_t WHEEL_TOP = 150;             // of 255: a slow walk. Lower it if your robot is quicker
const uint8_t BRIGHTNESS = 60;             // of 255: gentle on eyes, and keeps LED current low
const unsigned long PERMIT_MS = 5000;      // each "E 1" allows movement for this long
const unsigned long REST_MS = 20000;       // then the servos let go, so one held still by a hand cannot heat up for long

enum { PAN, TILT, ARM_L, ARM_R, SERVOS };
// Mechanical limits in degrees. Tighten these to suit your print before the first power-up.
const uint8_t LOW_LIMIT[SERVOS] = {50, 70, 40, 40};
const uint8_t HIGH_LIMIT[SERVOS] = {130, 110, 140, 140};
const float MAX_STEP = 1.6;                // degrees per 20 ms tick (80 degrees/s), so nothing snaps

enum Mood { HAPPY, CURIOUS, WOW, LOVE, THINK, SLEEPY, MOODS };
const char *const NAMES[MOODS] = {"happy", "curious", "wow", "love", "think", "sleepy"};
const uint8_t EYES[MOODS][3] = {{255, 170, 40}, {60, 200, 190}, {255, 230, 120}, {255, 70, 90}, {90, 140, 255}, {40, 25, 10}};

Adafruit_PWMServoDriver servos(0x40);
Adafruit_NeoPixel leds(LEDS, PIN_LEDS, NEO_GRB + NEO_KHZ800);

Mood mood = HAPPY;
bool enabled = false, speaking = false, relaxed = true;
float now_deg[SERVOS] = {90, 90, 90, 90};
unsigned long allowed = 0, tick = 0, stirred = 0, rolled = 0;
int8_t want_l = 0, want_r = 0;
char line[24];
uint8_t len = 0;
bool overflow = false;

void relax() {
  digitalWrite(PIN_SERVO_OFF, HIGH);       // PCA9685 OE is active low
  relaxed = true;
}

void drive(uint8_t i, float target) {
  target = constrain(target, (float)LOW_LIMIT[i], (float)HIGH_LIMIT[i]);
  now_deg[i] += constrain(target - now_deg[i], -MAX_STEP, MAX_STEP);
  servos.writeMicroseconds(i, 1000 + (int)(now_deg[i] * (1000.0 / 180.0)));
}

void wheel(uint8_t pwm, uint8_t a, uint8_t b, int8_t v) {
  digitalWrite(a, v > 0);
  digitalWrite(b, v < 0);
  analogWrite(pwm, (uint16_t)abs(v) * WHEEL_TOP / 100);
}
void roll(unsigned long t) {
  bool go = enabled && t - allowed < PERMIT_MS && t - rolled < WHEEL_MS;
  wheel(PIN_L_PWM, PIN_L_A, PIN_L_B, go ? want_l : 0);
  wheel(PIN_R_PWM, PIN_R_A, PIN_R_B, go ? want_r : 0);
}

void command(char *s) {
  if (s[0] == 'M' && s[1] == ' ') {
    for (uint8_t i = 0; i < MOODS; i++) if (!strcmp(s + 2, NAMES[i])) { mood = (Mood)i; stirred = millis(); }
  } else if (s[0] == 'S' && s[1] == ' ') { speaking = s[2] == '1'; stirred = millis(); }
  else if (s[0] == 'W' && s[1] == ' ') {
    char *end;
    long l = strtol(s + 2, &end, 10), r = strtol(end, NULL, 10);
    want_l = constrain(l, -100, 100); want_r = constrain(r, -100, 100);
    rolled = millis();
  }
  else if (s[0] == 'E' && s[1] == ' ') {
    enabled = s[2] == '1';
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

void readTouch(unsigned long t) {
  static const uint8_t pins[2] = {PIN_TOUCH_HEAD, PIN_TOUCH_TUMMY};
  static bool was[2] = {false, false};
  static unsigned long last[2] = {0, 0};
  for (uint8_t i = 0; i < 2; i++) {
    bool is = digitalRead(pins[i]);
    if (is && !was[i] && t - last[i] > 800) {
      Serial.println(i ? F("T tummy") : F("T head"));
      last[i] = t;
      stirred = t;
    }
    was[i] = is;
  }
}

void move(unsigned long t) {
  if (!enabled || t - allowed > PERMIT_MS || t - stirred > REST_MS) {
    if (!relaxed) relax();
    return;
  }
  if (relaxed) { digitalWrite(PIN_SERVO_OFF, LOW); relaxed = false; }
  float s = t / 1000.0, pan = 90, tilt = 90, arms = 0;
  switch (mood) {
    case HAPPY:   pan += 10 * sin(s * 0.8); arms = 12 * sin(s * 1.5); break;
    case CURIOUS: pan += 25 * sin(s * 0.6); tilt += 8; break;
    case WOW:     tilt += 14; arms = 40 + 8 * sin(s * 5); break;
    case LOVE:    pan += 14 * sin(s * 2); arms = 22 + 8 * sin(s * 2); break;
    case THINK:   pan += 20; tilt += 10 + 3 * sin(s); break;
    case SLEEPY:  tilt -= 18 - 3 * sin(s * 0.7); arms = -20; break;
    default: break;
  }
  if (speaking) tilt += 4 * sin(s * 9);
  drive(PAN, pan);
  drive(TILT, tilt);
  drive(ARM_L, 90 + arms);
  drive(ARM_R, 90 - arms);                 // mirrored
}

void light(unsigned long t) {
  const uint8_t *c = EYES[mood];
  bool blink = mood != SLEEPY && t % 4300 < 140;
  for (uint8_t i = 0; i < EYE_LEDS; i++) {
    uint32_t eye = blink ? 0 : leds.Color(c[0], c[1], c[2]);
    leds.setPixelColor(EYE_L + i, eye);
    leds.setPixelColor(EYE_R + i, eye);
  }
  // The heart breathes slowly, and quickens a little while Nova talks. Never strobes.
  float beat = 0.55 + 0.45 * sin(t / 1000.0 * (speaking ? 6 : 2));
  for (uint8_t i = 0; i < HEART_LEDS; i++) leds.setPixelColor(HEART + i, leds.Color(255 * beat, 70 * beat, 40 * beat));
  leds.show();
}

void setup() {
  wdt_disable();
  pinMode(PIN_SERVO_OFF, OUTPUT);
  relax();                                 // servos stay limp until the Pi says otherwise
  for (uint8_t p : {PIN_L_PWM, PIN_L_A, PIN_L_B, PIN_R_PWM, PIN_R_A, PIN_R_B}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  pinMode(PIN_TOUCH_HEAD, INPUT);
  pinMode(PIN_TOUCH_TUMMY, INPUT);
  Serial.begin(9600);
  Wire.begin();
  Wire.setWireTimeout(3000, true);         // a loose wire must not freeze the sketch
  servos.begin();
  servos.setOscillatorFrequency(25000000);
  servos.setPWMFreq(50);
  leds.begin();
  leds.setBrightness(BRIGHTNESS);
  wdt_enable(WDTO_1S);
  Serial.println(F("R"));
}

void loop() {
  wdt_reset();
  readSerial();
  unsigned long t = millis();
  if (t - tick < 20) return;
  tick = t;
  readTouch(t);
  roll(t);
  move(t);
  static uint8_t frame = 0;
  if (++frame % 3 == 0) light(t);          // about 17 frames a second
}
