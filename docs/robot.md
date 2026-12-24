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
| 5 V, 4 A regulated supply for servos and LEDs | Separate from the Pi's supply |
| Small USB or HDMI speaker | Pi 5 has no headphone socket |
| 470 Ω resistor, 1 kΩ resistor, 1000 µF 10 V capacitor, 4 A fuse | |

## Wiring

| From | To |
|---|---|
| Nano USB | Pi USB (power and data) |
| Nano A4 / A5 | PCA9685 SDA / SCL |
| Nano D7 | PCA9685 OE, with 1 kΩ from OE to 5 V so servos stay limp during start-up |
| Nano 5V | PCA9685 VCC, touch pad VCC |
| Nano D6 | 470 Ω, then first LED data in |
| Nano D2 / D3 | Head / tummy touch pad signal |
| Servo supply 5 V, through the fuse | PCA9685 V+ and LED 5 V, with the capacitor across them |
| **All grounds** | **Joined together** |
| PCA9685 channels 0, 1, 2, 3 | Head turn, head tilt, left arm, right arm |

Never power servos from the Pi or the Nano.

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

1. Nano only, servo supply off. Open a serial monitor at 9600 baud. It prints `R`. Touch pads print `T head` and `T tummy`.
2. LEDs. Send `M love`; the eyes turn pink.
3. One servo with no arm fitted. Send `E 1` at least every 5 seconds. It should move gently, then go limp when you stop. Send `E 1`, then `E 0`: it should go limp at once.
4. Fit the arms at 90 degrees. Tighten `LOW_LIMIT` and `HIGH_LIMIT` in `nova.ino` so nothing touches the case.
5. Connect the Pi.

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
- Use a mains supply at first. Do not add a lithium battery without a protected pack and charger.
- This is a home project. Selling or giving it away as a toy needs safety testing (for example CPSIA and ASTM F963 in the US, EN 71 and CE in Europe).
