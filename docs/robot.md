# Building Nova's body

**Status:** the sketch compiles for an Arduino Nano (a little over half its program memory), its stop rules were run on a computer against pretend sensors, and the Pi's side of the serial link is tested against a simulated port. **None of it has run on real hardware.** Do the bench test below before closing the body, and before a child plays with it.

Nova is a small rolling creature: two hidden wheels, a head that turns and nods, two ears and a tail. It has no camera and no microphone.

The Raspberry Pi runs the game server, Nova's brain and Nova's voice. The Arduino handles the wheels, servos, eyes and every safety sensor, so Nova still stops at an edge if the Pi hangs.

**Hard floors only, and never near stairs until the stair sensors have passed the bench test.** Even then, a grown-up stays close and closes off any stairs.

## Parts

The printable body's own list has the screws, filament and printed parts. These are the electronics.

| Part | Notes |
|---|---|
| Raspberry Pi Zero 2 W and microSD card | Also a micro-USB OTG adapter, to plug the Nano in |
| Arduino Nano (ATmega328P, new bootloader) | Many cheap clones have the old bootloader. It can get stuck restarting when the sketch's watchdog resets the board, until USB is unplugged, so replace it with Optiboot first |
| PCA9685 16-channel servo board | |
| 5 × MG90S micro servos | Head turn, head nod, two ears, tail |
| DRV8833 motor driver board **with AISEN and BISEN brought out** | Many small boards join these to ground inside. Then the stuck-wheel stop cannot work |
| 2 × 0.33 Ω, 0.5 W resistors and 2 × 1 kΩ resistors | They measure motor current. They also make the driver hold each motor under about 0.6 A |
| 2 × N20 gear motors, 6 V, 1:100, with 50 mm wheels | |
| 3 × VL53L1X distance sensor boards that accept 5 V, with an XSHUT pin | Two look ahead. One in the back panel looks behind |
| 4 × VL6180X distance sensor boards that accept 5 V, with an XSHUT pin (often marked SHDN, CE or GPIO0) | The stair sensors, for 5 to 100 mm. They look down from about 14 mm above the floor: one at each front corner, and one behind each wheel and further out to the side |
| MPU-6050 tilt sensor board that accepts 5 V | Flat on the tray, chip side up |
| 2 × single WS2812B LED boards | The eyes |
| 28 mm speaker and MAX98357 amplifier board | |
| 2 × UWB radio boards and a wrist tag | For following. **The software that reads them is not written yet** |
| USB power bank with a USB-C port rated **5 V, 3 A or more**, safety-marked | A whole one, as bought. Never loose cells. A 2.4 A port is not enough for both fuses together |
| USB-C power-only lead or inlet board with two 5.1 kΩ resistors (CC1 and CC2 to ground) | A USB-C port gives 5 V only when it sees these |
| Power button, reached from outside | Switches the 5 V from the power bank to both fuses, so it must be rated for more than 3 A |
| 2 A fuse and 1 A fuse, each in an insulated holder | |
| 470 Ω resistor, 1 kΩ resistor, 1000 µF 16 V capacitor | |

## Wiring

| From | To |
|---|---|
| Power bank 5 V | Power button, then split at once into the two fuse holders |
| **2 A fuse** | PCA9685 V+ (with the capacitor across it) and DRV8833 VM |
| **1 A fuse** | Raspberry Pi 5 V, eye LEDs, amplifier |
| **All grounds** | **Joined together** |
| Nano USB | Pi USB data port, through the OTG adapter (power and data) |
| Nano 5V | PCA9685 VCC, the seven distance sensors, the tilt sensor, DRV8833 nSLEEP (often marked EEP or SLP) |
| Nano A4 / A5 | SDA / SCL of the PCA9685, the seven distance sensors and the tilt sensor |

The two fuses add up to 3 A, which is why the power bank's port must be rated for 3 A or more. The fuses protect the wires of their own branch. They do not protect the power bank: a fuse can carry more than its rating for a while before it blows. If too much is drawn in total, the bank's own cut-out switches everything off. The wheels then lose power, and the Pi stops without shutting down. If that happens in normal play, find out why; do not just switch it on again.

Never fit larger fuses, and never power servos or motors from the Pi or the Nano.

Do not join the Pi's own SDA and SCL pins to these. This bus runs at 5 V and would damage the Pi.

| Nano pin | Goes to |
|---|---|
| D9 / D10 | DRV8833 AIN1 / AIN2: **left wheel** |
| D3 / D11 | DRV8833 BIN1 / BIN2: **right wheel** |
| A6 / A7 | AISEN / BISEN, each through 1 kΩ. Each of AISEN and BISEN also goes to ground through its 0.33 Ω resistor |
| D2 / D4 | XSHUT of the front distance sensors, left / right |
| D5 / D8 | XSHUT of the front stair sensors, left / right |
| D12 / A0 | XSHUT of the rear stair sensors, behind and outside the wheels, left / right |
| A1 | XSHUT of the rear distance sensor |
| D6 | 470 Ω, then the first eye LED's data in, then on to the second eye |
| D7 | PCA9685 OE, with 1 kΩ from OE to 5 V so servos stay limp during start-up |
| D0 / D1 | Leave free: they are the USB serial link |
| D13, A2, A3 | Free |

Left and right are Nova's own.

| PCA9685 channel | Servo | Moves |
|---|---|---|
| 0 | Head turn | 40° each way |
| 1 | Head nod | 10° each way |
| 2 | Right ear | 30° each way |
| 3 | Left ear | 30° each way |
| 4 | Tail | 35° each way |

| Pi pin | Amplifier |
|---|---|
| GPIO 18 / 19 / 21 | BCLK / LRC / DIN |

## What each sensor does

All of this happens in the Arduino, with no help from the Pi. If any sensor stops answering for a fifth of a second, the wheels stay off.

| Sensor | What Nova does |
|---|---|
| Four stair sensors | Floor more than 35 mm away under any one, or no clear reading, is an edge. The wheels brake at once and will not turn toward that side. Rolling away from it still works |
| Two front distance sensors | Slows down under 50 cm. No forward motion under 25 cm; it can still turn or back away. They can miss glass, thin chair legs and things below them |
| Rear distance sensor | The same for rolling backwards: slows down under 50 cm, stops under 25 cm. It can still turn or go forward. There is only one, so it can miss things near the back corners |
| Tilt sensor | Leaning about 25° or more for a tenth of a second stops the wheels. So does no floor under all four corners, which means it was picked up |
| Motor current | A motor drawing more than about 0.35 A for half a second is stuck. Both motors rest for 3 seconds. A weakly driven wheel can be stuck without being noticed, but then it barely pushes |

## The printed body

The printable body is a separate 3D design: <https://claude.ai/artifact/K82xgNaQP2R75de8UXmVJm> (private to the owner unless shared). It has the print files, the shopping list and step-by-step assembly, with steps for grown-ups and for children.

Nothing has been printed or tested yet, and the sizes of bought parts are guesses, so do its three test prints first. Have someone who knows electronics check the wiring before first power-up, and someone qualified check the whole design before a child uses it.

## Arduino

```sh
pip install platformio
cd firmware
pio run -t upload
```

## Raspberry Pi

On Raspberry Pi OS Lite 64-bit, with Node 22.12 or newer installed:

```sh
sudo apt install espeak-ng
git clone <this repository> ~/myverse && cd ~/myverse
npm install && npm run build
ls /dev/serial/by-id/          # find the Nano
NOVA_SERIAL=/dev/serial/by-id/<name> NOVA_SPEECH=1 npm start
```

The Zero 2 W has only 512 MB of memory. If `npm run build` stops part-way, build on a computer and copy the `dist` folder over.

For the speaker, add `dtoverlay=max98357a,no-sdmode` to `/boot/firmware/config.txt` and restart.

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

Keep the wheels off the table, on a block, until step 10.

1. Nano only, on a computer's USB, power bank off. Open a serial monitor at 9600 baud. It prints `R`, then `X fault`, because no sensor is connected.
2. Connect the seven distance sensors and the tilt sensor. Hold the tray level, with all four stair sensors 14 mm above a table they can see. Restart the Nano: `X fault` should not come back. If it does, one sensor is not answering.
3. Turn the tray over for a second: `X tilt`, then `X ok` about 2 seconds after you put it back. If it says `X tilt` when level, the tilt sensor is upside down.
4. **Stair sensors, one at a time.** Slide each corner past the table's edge: `X stair` each time. Try the darkest and the shiniest floor you have: a floor it cannot see also counts as an edge, which is safe but stops Nova. Do this above a shiny floor too: a shiny surface 60 cm or more below can fool these sensors into seeing a near floor. If a corner past the edge does not say `X stair` every time, do not drive. Then slide the tray about on the flat table: `X stair` should never come. If it does, check the 14 mm first, then raise `DROP_MM` in `nova.ino` a little, never above 60, and test the edges again.
5. Leave the 2 A fuse out and switch the power bank on. Send `M love`; the eyes turn pink.
6. Switch off, fit the 2 A fuse, switch on. Plug one servo into channel 0 (head turn), with nothing fitted to it. `M happy` moves that channel; it holds the nod on channel 1 still. Send `M happy`, then `E 1` at least every 5 seconds. It should move gently, then go limp when you stop. Send `M happy`, `E 1`, then `E 0`: it should go limp at once. After 20 seconds of only `E 1` it should go limp by itself, until the next `M`.
7. Fit the ears, tail and head at 90 degrees. Servos differ in how far they turn, so check that nothing touches the body and tighten `LOW_LIMIT` and `HIGH_LIMIT` in `nova.ino` if it does. If the ears go down when Nova is curious, or the head nods the wrong way, change the sign in `move()`.
8. Wheels, still in the air but with the stair sensors seeing a surface. Send `E 1` and `W 30 30` together, twice a second. Both wheels should turn forward; if one does not, swap that motor's two wires. Check `W 30 0` turns the left one. Stop sending: they stop within a second. For the next checks **keep sending `E 1` and `W 30 30` twice a second all the way through**, because Nova only reports these while it is trying to move. Put your hand 20 cm in front: they stop, and it prints `X near`. Now put your hand 20 cm behind instead: they keep turning. Swap to `W -30 -30`: your hand behind stops them with `X near`, and a hand in front does not. With nothing behind and `M love` wagging the tail, `X near` should not come; if it does, the rear sensor can see the tail or the floor. Go back to `W 30 30`, and with gloves on hold a tyre still: both stop within about a second and it prints `X stall`. If that never happens lower `STUCK` in `nova.ino`; if it happens on its own, raise it.
9. Connect the Pi, with the body still open and the wheels still in the air. In the companion app, choose a grown-up PIN, tick "Robot may move its head, ears and tail" and "Robot may drive around", and check each arrow turns the wheels the right way, and that letting go stops them.
10. Drive with the app on a hard floor, with your hand ready. It should stop before a wall, forwards and backwards. Then test an edge: a sturdy low platform about 10 cm high, with cushions all round. Drive at the edge forwards, backwards and at a slant from each side. It must stop ten times out of ten, at the fastest the app can drive it. If it is not ten, lower `WHEEL_TOP` and start again.
11. Close the body, then repeat step 10 once more.

## Serial protocol

9600 baud, one command per line, at most 23 characters.

| To the Arduino | Meaning |
|---|---|
| `M happy` | Mood: happy, curious, wow, love, think, sleepy |
| `S 1` / `S 0` | Started / stopped talking |
| `E 1` | Movement allowed for the next 5 seconds. The Pi repeats it every 2 seconds |
| `E 0` | Movement off at once. Also repeated, in case a line is lost |
| `W 40 40` | Left and right wheel, -100 to 100, for the next half second |

| From the Arduino | Meaning |
|---|---|
| `R` | Ready |
| `X stair` | Stopped at an edge |
| `X near` | Something is in the way, ahead when going forward or behind when going back |
| `X tilt` | Tipped over or picked up |
| `X stall` | A wheel is stuck |
| `X fault` | A sensor is not answering |
| `X ok` | All well again for 2 seconds. After `X stall`, only turning wheels count |

An `X` line is repeated every 2 seconds while its cause lasts. The Pi also understands `T head`, for a body with a touch pad. This one has none.

## Driving and following

The companion app has a "Drive Nova" pad and a "Follow me" button. The pad stays hidden until a grown-up ticks "Robot may drive around" in the settings, which starts switched off. Switching moving or driving on needs the grown-up PIN; switching them off, and Stop, work from any device without it. "Switch the robot off" in the companion app is outside the lock for that reason. See [the README](../README.md#the-grown-up-pin), also for a forgotten PIN.

- The robot moves only while an arrow is held. The app repeats `{t:'drive', x, y}` five times a second; the Pi turns each into a `W` line, never above 60, and never more than 25 either side of the middle speed, so it does not spin fast. The Arduino has its own, slightly higher, limit on turning and changes speed gradually.
- Besides the sensors, three things stop the wheels by themselves: the Pi after half a second without a drive message, the Arduino after half a second without a `W` line, and the Arduino whenever "may move" (`E 1`) is off or five seconds old.
- When Nova stops itself, the Pi sends `{t:'roam', stop: 'stair'}` (or another reason, or `null`). The companion shows the reason under the pad and Nova says it, at most once every 15 seconds for the same reason.
- Following uses a wrist tag and no camera. The Pi's `body.seen(bearing, metres)` steers toward the tag, stops about an arm's length away, and stops if the tag is silent for a second. An edge, a tilt, a stuck wheel or a silent sensor ends following until someone presses "Follow me" again. Something in the way only makes it wait.
- **Following does not work yet.** It needs a wrist-tag reader that is not written. Until one is passed to `createBody({ tag })`, the button stays hidden and the app says following is not set up.

## Safety

- An adult builds it. Small parts and wires stay inside a screwed body. The wrist tag has a coin cell, which is very dangerous if swallowed: keep its lid screwed shut.
- Leave no gap a finger can enter at the wheels, neck, ears or tail. Keep long hair and strings away from the wheels.
- Hard floors and thin mats only. Not on tables, and not near stairs or water.
- The servos let go 20 seconds after the last mood or speech, so one held still by a hand should not heat up for long.
- Switch it off with its button when nobody is around. Take the power bank out to charge it.
- This is a home project. Selling or giving it away as a toy needs safety testing (for example CPSIA and ASTM F963 in the US, EN 71 and CE in Europe).
