# Building Nova's body

**Status:** the sketch compiles for an Arduino Nano and the Pi's side of the serial link is tested against a simulated port. Neither has run on real hardware yet. Do the bench test below before putting anything in a case.

The Raspberry Pi runs the game server and Nova's brain. The Arduino handles movement, lights and touch.

## Parts

| Part | Notes |
|---|---|
| Raspberry Pi 4 or 5, 2 GB or more, with its official power supply | |
| Arduino Nano (ATmega328P, new bootloader) | Many cheap clones have the old bootloader. It can get stuck restarting when the sketch's watchdog resets the board, until USB is unplugged, so replace it with Optiboot first |
| PCA9685 16-channel servo board | |
| 4 × MG90S micro servos | Head turn, head tilt, two arms |
| 16 WS2812B LEDs | Two groups of 4 for the eyes, 8 for the heart, chained in that order |
| 2 × TTP223 touch pads | Work through a thin printed wall |
| 5 V, 3 A USB-C supply for servos and LEDs, safety-marked and short-circuit protected | Separate from the Pi's supply |
| USB-C power-only inlet board (5 V only) | In place of a barrel socket, which would also fit 9, 12 and 19 V adapters |
| Small USB speaker with no battery inside | Pi 5 has no headphone socket. Many small speakers hide a lithium cell: avoid those |
| 470 Ω resistor, 1 kΩ resistor, 1000 µF 16 V capacitor | |
| 2.5 A fuse and 1 A fuse, each in an insulated in-line holder | A 4 A fuse on a 4 A supply would probably never blow |
| 0.5 mm² wire for the servo feed, heat-shrink, braided sleeve for the neck wires | |
| 18 × M12 steel washers (37 × 3 mm) | Ballast in the foot, so Nova is harder to tip |

## Wiring

| From | To |
|---|---|
| Nano USB | Pi USB (power and data) |
| Nano A4 / A5 | PCA9685 SDA / SCL |
| Nano D7 | PCA9685 OE, with 1 kΩ from OE to 5 V so servos stay limp during start-up |
| Nano 5V | PCA9685 VCC |
| Nano D6 | 470 Ω, then first LED data in |
| Nano D2 / D3 | Head / tummy touch pad signal |
| Inlet 5 V, split within 5 cm of the inlet into the two fuse holders | 2.5 A fuse, then 0.5 mm² wire to PCA9685 V+ with the capacitor across it. 1 A fuse, then LED 5 V and touch pad VCC |
| **All grounds** | **Joined together** |
| PCA9685 channels 0, 1, 2, 3 | Head turn, head tilt, left arm, right arm |

Never power servos from the Pi or the Nano.

## The printed body

The printable body is a separate 3D design: <https://claude.ai/artifact/K82xgNaQP2R75de8UXmVJm> (private to the owner unless shared). It has the print files, the list of what to buy and step-by-step assembly. It is about 215 mm tall and 1.2 kg with ballast, printed in PETG with a TPU antenna, and needs a 180 × 180 mm bed.

Nothing has been printed or tested yet. The servo pockets, screw sizes and the inlet board's size are guesses, so print one arm and the neck post first. Have someone who knows electronics check the wiring before first power-up, and someone qualified check the whole design before a child uses it.

## Arduino

```sh
pip install platformio
cd firmware
pio run -t upload
```

## Raspberry Pi

On Raspberry Pi OS 64-bit, with Node 22.12 or newer installed:

```sh
sudo apt install espeak-ng
git clone <this repository> ~/myverse && cd ~/myverse
npm install && npm run build
ls /dev/serial/by-id/          # find the Nano
NOVA_SERIAL=/dev/serial/by-id/<name> NOVA_SPEECH=1 npm start
```

Open the game by the Pi's IP address or its own name, such as `raspberrypi.local`. If your router gives it a different name, also set `MYVERSE_HOST=<that name>`. Other names are refused, so that a website cannot pose as the Pi.

To start on power-up, save this as `/etc/systemd/system/myverse.service`, changing the user and paths, then run `sudo systemctl enable --now myverse`:

```ini
[Unit]
Description=MyVerse
After=network-online.target sound.target

[Service]
User=pi
WorkingDirectory=/home/pi/myverse
Environment=NOVA_SERIAL=/dev/serial/by-id/CHANGE_ME
Environment=NOVA_SPEECH=1
ExecStart=/usr/bin/node server/index.mjs
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

## Bench test, in this order

1. Nano only, inlet unplugged. Open a serial monitor at 9600 baud. It prints `R`.
2. Leave the 2.5 A servo fuse out and plug in the inlet, so only the 1 A branch is live. Touch pads print `T head` and `T tummy`. Send `M love`; the eyes turn pink.
3. Unplug, fit the 2.5 A fuse, plug in. One servo with no arm fitted. Send `M happy`, then `E 1` at least every 5 seconds. It should move gently, then go limp when you stop. Send `M happy`, `E 1`, then `E 0`: it should go limp at once.
4. Send `M happy` once, then keep sending only `E 1`. After 20 seconds it should go limp by itself, and move again after the next `M` command or touch.
5. Fit the arms at 90 degrees. Tighten `LOW_LIMIT` and `HIGH_LIMIT` in `nova.ino` so nothing touches the case.
6. Connect the Pi.

## Serial protocol

9600 baud, one command per line.

| To the Arduino | Meaning |
|---|---|
| `M happy` | Mood: happy, curious, wow, love, think, sleepy |
| `S 1` / `S 0` | Started / stopped talking |
| `E 1` | Movement allowed for the next 5 seconds. The Pi repeats it every 2 seconds |
| `E 0` | Movement off at once. Also repeated, in case a line is lost |

| From the Arduino | Meaning |
|---|---|
| `R` | Ready |
| `T head`, `T tummy` | Touched |

## Safety

- An adult builds it. Small parts, magnets and wires stay inside a screwed case.
- Leave no gap a finger can enter where head or arms move.
- The servos let go 20 seconds after the last mood, speech or touch, so one held still by a hand should not heat up for long. This change has not been compiled or run yet.
- Do not leave Nova powered with nobody around, and keep drinks away from it.
- Use a mains supply at first. Do not add a lithium battery without a protected pack and charger.
- This is a home project. Selling or giving it away as a toy needs safety testing (for example CPSIA and ASTM F963 in the US, EN 71 and CE in Europe).

## Driving and following (new wheeled body, not yet built)

The companion app has a "Drive Nova" pad and a "Follow me" button. Both stay hidden until a grown-up ticks
"Robot may drive around" in the settings, which starts switched off.

- The robot moves only while an arrow is held. The app repeats `{t:'drive', x, y}` five times a second; the Pi turns
  each into `W left right` (-100 to 100, never above 60) for the Arduino.
- Three things stop the wheels by themselves: the Pi after half a second without a drive message, the Arduino after
  half a second without a `W` line, and the Arduino whenever "may move" (`E 1`) is off or five seconds old.
- Following uses a wrist tag and no camera. The Pi's `body.seen(bearing, metres)` steers toward the tag, stops about
  an arm's length away, and stops if the tag is silent for a second. **Nothing reads a tag yet**: until a tag reader
  is chosen and passed to `createBody({ tag })`, the app says following is not set up.
- Not done: the wheel pins in `firmware/nova/nova.ino` are a first guess, the sketch has not been compiled since
  this change, and there is no obstacle or stair-edge stop yet. Do not drive it near stairs.
