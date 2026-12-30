# Building Nova's body

**Status:** the sketch compiles for an Arduino Nano (about 60% of its program memory), its stop rules were run on a computer against pretend sensors, and the Pi's side of the serial link is tested against a simulated port. **None of it has been tested on real hardware: not the watchdog, not the heartbeat circuit, not the go button, not the stuck-wheel stop.** Do the bench test below before closing the body, and before a child plays with it.

**Following a tag:** the tag built here is not a wrist tag. It is a radio board with a power bank, in a pouch at the waist. The app calls it "your tag". See [the parts](#the-parts). The reader is written and tested against pretend radios, and the radios' sketch compiles. **No radio has been bought, flashed or measured.** By the sums [below](#the-follow-radios), the radios chosen may well be too noisy to tell left from right. Then Nova does not follow: it says it cannot find the tag, and waits. The radios' own bench test gives the answer.

> **Tie long hair back** before playing on the floor with Nova, and keep laces, strings and fringed rugs away from the wheels. The stuck-wheel stop acts only after something is already caught, and it can miss a weak pull.
>
> **Watch your feet.** Nova is low, quiet and may be right behind you, above all when it follows someone. A person can trip over it. Everyone at home should know when it is on, and it should not run on stairs, in a doorway or kitchen in use, or near anyone unsteady on their feet.

Nova is a small rolling creature: two hidden wheels, a head that turns and nods, two ears and a tail. It has no camera and no microphone.

The Raspberry Pi runs the game server, Nova's brain and Nova's voice. The Arduino handles the wheels, servos, eyes and every safety sensor, so Nova still stops at an edge if the Pi hangs. If the Arduino itself hangs, its watchdog restarts it within about a quarter of a second, and a restarting Arduino gives the wheels no power. A separate heartbeat circuit cuts the wheels and servos within about half a second if the Arduino stops for any reason.

**Hard floors only, and never near stairs until the stair sensors have passed the bench test.** Even then, a grown-up stays close and closes off any stairs.

## Parts

The printable body's own list has the screws, filament and printed parts. These are the electronics.

| Part | Notes |
|---|---|
| Raspberry Pi Zero 2 W and microSD card | Also a micro-USB OTG adapter, to plug the Nano in |
| Arduino Nano (ATmega328P, new bootloader) | **The newer (Optiboot) bootloader is required.** Many cheap clones have the old one, which can get stuck restarting after the sketch's watchdog resets the board, until the power is cut. Replace it with Optiboot first. If uploading works only with PlatformIO's `nanoatmega328` board and not `nanoatmega328new`, it is the old one |
| PCA9685 16-channel servo board | |
| 5 × MG90S micro servos | Head turn, head nod, two ears, tail |
| DRV8833 motor driver board **with AISEN and BISEN brought out** | Many small boards join these to ground inside. Then the stuck-wheel stop cannot work |
| 2 × 0.33 Ω, 0.5 W resistors and 2 × 1 kΩ resistors | They measure motor current. They also make the driver hold each motor under about 0.6 A |
| 2 × N20 gear motors, 6 V, 1:100, with 50 mm wheels | Two fixed glides carry the front, in place of ball casters |
| 3 × VL53L1X distance sensor boards that accept 5 V, with an XSHUT pin | Two look ahead. One in the back panel looks behind |
| 4 × VL6180X distance sensor boards that accept 5 V, with an XSHUT pin (often marked SHDN, CE or GPIO0) | The stair sensors, for 5 to 100 mm. They look down from about 14 mm above the floor: one at each front corner, and one behind each wheel and further out to the side |
| MPU-6050 tilt sensor board that accepts 5 V | Flat on the tray, chip side up |
| 2 × single WS2812B LED boards | The eyes |
| 28 mm speaker and MAX98357 amplifier board | |
| 3 × Makerfabs ESP32 UWB boards (the plain one, with a DW1000), 3 micro-USB data leads (two with side-angled plugs for the body), and a small bare USB hub board | For following: two in the body, one is the tag. Optional: Nova works without them. **They may not be able to tell left from right**, so read [the follow radios](#the-follow-radios) before buying. The hub is needed because the Pi has one USB data port, and the Nano has it. There is no room for a boxed hub: a grown-up who solders wires a bare hub board, then wraps it fully in two layers of insulation |
| A small safety-marked USB power bank and a closed pouch or case for the tag | The tag board cannot run from a coin cell |
| USB power bank with a USB-C port rated **5 V, 3 A or more**, safety-marked | A whole one, as bought. Never loose cells. A 2.4 A port is not enough. The port should be near the middle of a short end, and a right-angle plug may stick out 12 mm at most. **The bank is at most 58 mm wide, 92 mm long and 20 mm thick**, because it slides into a walled tunnel that keeps it away from the motors. Banks that narrow are mostly 3,000 to 4,000 mAh, so expect shorter play between charges. Never trim the walls to fit a wider one |
| USB-C power-only lead or inlet board with two 5.1 kΩ resistors (CC1 and CC2 to ground) | A USB-C port gives 5 V only when it sees these |
| Power button, reached from outside | It latches: in is on, out is off. It switches everything, so it must be rated for 3 A or more |
| **Go button**: a small push button that springs back (momentary), with 330 Ω and 10 kΩ resistors | On the back. Nova moves only after it is pressed, at every start and after every stop below. Choose one that looks and feels different from the power button |
| 3.15 A fast micro fuse and an electronic fuse (eFuse) set to 2.5 A, together on one small board (17 × 20 mm at most) | For everything. The electronic one acts fast, the glass one is its back-up |
| 2 × 1 A fast fuses in holders | One for the motors, one for the Pi's branch. If the Pi's start-up blows its fuse, use 1.25 A there and no more |
| 0.8 A fast fuse in a holder | Only with the follow radios: for the hub's own branch |
| Current-limit switch board set to 1.0 A, and 5 × 0.25 A resettable fuses | For the servos: the board for all of them, and one small fuse in the red wire of each |
| Servo power switch: logic-level P-channel MOSFET (3 A or more), 2N7000, 2 × 10 kΩ | Or a ready-made 5 V high-side switch that is on while its input is high |
| Tilt ball switch, such as SW-520D, and a 22 kΩ resistor | Upright on the tray, so it conducts only while Nova stands |
| Heartbeat circuit: 2 × 10 µF capacitors (16 V or more), 2 × small Schottky diodes (BAT43 or 1N5817), 330 Ω | See [below](#the-heartbeat-circuit) |
| 100 kΩ and 4.7 Ω resistors | Keep the speaker quiet enough for ears close by |
| 470 Ω resistor, 1 kΩ resistor, 1000 µF 16 V capacitor | |

## Wiring

| From | To |
|---|---|
| Power bank 5 V | The fuse board (3.15 A fuse, then the 2.5 A electronic fuse), fixed behind its fence on the right bay wall, about 50 mm from the plug. Only the plug and its short tail move when the bank comes out. Then the power button, then the four branches |
| **Motors:** 1 A fuse | DRV8833 VM |
| **Brains:** 1 A fuse | Raspberry Pi 5 V, eye LEDs, amplifier. Without follow radios, the Nano and the sensors get theirs from the Pi's USB |
| **Radios** (only with follow radios): 0.8 A fuse | The hub's 5 V pad. The red wire in the lead from the Pi to the hub is cut, so nothing on the hub draws through the Pi. The Nano plugs into the hub, so it and its sensors are on this branch too |
| **Servos:** 1.0 A current-limit board | The servo power switch, then PCA9685 V+ (with the 1000 µF capacitor across it), then a 0.25 A resettable fuse in each servo's red wire |
| **All grounds** | **Joined together** |
| Nano USB | Pi USB data port, through the OTG adapter (power and data). With follow radios: the OTG adapter goes to the hub, and the Nano and both body radios go into the hub |
| Follow radios, left and right | Each by its own USB lead, soldered to the hub board. Nothing else is wired to them |
| Nano 5V | PCA9685 VCC, the seven distance sensors, the tilt sensor. **Not** the motor driver's sleep pin |
| Nano A4 / A5 | SDA / SCL of the PCA9685, the seven distance sensors and the tilt sensor |
| Nano A2 | The heartbeat circuit, then the tilt ball switch, then the **power line**: DRV8833 nSLEEP (often marked EEP or SLP), the gate of the 2N7000 in the servo power switch, and Nano A3. 22 kΩ from this line to ground |

If the motor driver board has its own pull-up on the sleep pin, cut it, or the heartbeat cannot switch the driver off.

**The follow radios have their own 0.8 A branch, and none of these currents has been measured on real parts.** By sums only, the hub and two radios draw about 0.45 A in play and 0.6 A at most. The Nano and its sensors are on the same branch and are not in that sum; they may add around 0.1 A, which leaves little room under 0.8 A. Everything together comes to about 1.7 A in play and 2.4 A at most. That is why the main electronic fuse is 2.5 A. Measure each branch before trusting it. If a fuse blows, do not fit a larger one: leave the radios out until someone who knows electronics has looked at the power.

Never fit larger fuses, and never power servos or motors from the Pi or the Nano. If something trips in normal play, find out why; do not just switch it on again. When the main fuse, the electronic fuse or the bank's own cut-out acts, the Pi stops without shutting down.

### The heartbeat circuit

A small pump that gives a voltage only while pin A2 keeps changing:

1. A2, through 330 Ω, to the + leg of the first 10 µF capacitor.
2. From that capacitor's other leg, one diode to ground, with its stripe toward the capacitor, and one diode onward, with its stripe away from the capacitor.
3. The second diode's stripe goes to the + leg of the second 10 µF capacitor. Its other leg goes to ground. The + leg is the output, to the tilt ball switch.

The sketch earns one pulse for each complete, healthy round of 20 ms: A2 is high for about 10 ms and low for 10 ms, so it changes 100 times a second. It comes from the main loop alone, never from a timer. The pin stays low at the start until every sensor and the servo board have answered, whenever moving is not allowed (`E 0`, or no heartbeat from the Pi), and at every start and after a stop that needs the go button, until it is pressed. So **with moving switched off, the wheels and servos have no power at all.**

A3 tells the sketch if the line is really up. If it stays low for a tenth of a second while the heartbeat beats (and half a second has passed since it began), the tilt switch is open or a wire is off, and Nova stops with `X power`.

**These values are sums, not measurements.** On a computer the line sat at about 3.6 V and fell under 0.5 V about 0.4 seconds after the pulses stopped. The driver's sleep and wake levels, the 2N7000's switching level, the diodes' losses and the level A3 needs all vary between parts and have not been checked. Measure the line in the bench test: it should stay above 3 V while the heartbeat beats.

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
| A2 | The heartbeat, an output, to the heartbeat circuit |
| A3 | Senses the power line, an input: high means power is allowed |
| D13 | The go button, an input: high means pressed. The button joins 5 V, through 330 Ω, to this pin. **10 kΩ from the pin to ground** |

Left and right are Nova's own.

**Do not leave out the 10 kΩ at D13.** Without it nothing holds the pin low when the button is up. On some boards the Nano's own light pulls it part of the way, on others not at all. The pin can then stay high after a press, so the button stops working, or pick up noise that looks like a press and clears a stop nobody cleared. A broken button wire is safe: it reads as not pressed. The 330 Ω protects the pin while the bootloader blinks the light on D13 at each start. The Nano's own light also comes on while the button is pressed.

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

For the lowest volume, join the amplifier's GAIN pin to its power pin through 100 kΩ (check your board's own sheet), and put 4.7 Ω in series with one speaker wire.

## What each sensor does

All of this happens in the Arduino, with no help from the Pi. If any sensor gives a read error, the sensor wires lock up, or a sensor has no news for a fifth of a second, the wheels stop and stay off until [the go button](#the-go-button) is pressed.

| Sensor | What Nova does |
|---|---|
| Four stair sensors | Floor more than 35 mm away under any one, or no clear reading, is an edge. The wheels brake at once and will not turn toward that side. Rolling away from it still works |
| Two front distance sensors | Slows down under 50 cm. No forward motion under 25 cm; it can still turn or back away. They can miss glass, thin chair legs and things below them |
| Rear distance sensor | The same for rolling backwards: slows down under 50 cm, stops under 25 cm. It can still turn or go forward. There is only one, so it can miss things near the back corners |
| Tilt sensor | Leaning about 25° or more for a tenth of a second turns the wheels and servos off. So does no floor under all four corners, which means it was picked up. They stay off until the go button is pressed. The tilt ball switch cuts both as well, without the sketch |
| Motor current | A motor drawing more than about 0.35 A for 0.3 seconds is stuck. The limit is lower, down to about 0.16 A, for a weakly driven one. Both wheels lose power, without a brake, until the go button is pressed |

**What the stuck-wheel stop cannot do.** Motor current is the only sign it has. There are no encoders, so nothing measures whether a wheel really turns. It can miss a slowly driven wheel, and it cannot tell if a wire to A6 or A7 has come off. The current limits are estimates until they are set in the bench test. The driver chip's own limit of about 0.6 A is a second protection that needs no software.

### The go button

**Nova always starts stopped.** The wheels and servos get no power until someone presses the small go button on Nova's back:

- after every start or restart of the Arduino, whatever the cause: switching on, its reset button, the watchdog, a dip in the power, or the base station starting, which restarts the Arduino when it opens the USB port
- after a tip or being picked up, a stuck wheel, a sensor fault or a dropped power line. Standing Nova up again is not enough.

There is no other way. Switching off and on does not replace the press. **If the go button is broken, or its wire is off, Nova stays stopped until it is repaired.**

- A press counts only if the button was let go for at least 250 ms and is then held for at least 50 ms. A jammed or held button does nothing.
- Nova must stand on the floor, not leaning, have stood still for half a second, and all its sensors must answer. A press at any other time is lost, so press again.
- **The press by itself moves nothing.** The wheels wait for a new command: the old one must first have ended, with `W 0 0` or half a second without a `W` line. The app also lets go of an arrow that was held when Nova stopped, and following has to be switched on again. The head, ears and tail wait for the next mood or the next time Nova starts to talk. The Pi sends those once and never repeats them, so one that arrives more than 0.3 seconds after the press is new. The heartbeat `E 1`, which is repeated all the time, wakes nothing.
- One gap is left: if someone keeps an arrow held through the press and the Wi-Fi drops out for more than half a second just then, the wheels take what follows for a new command. Let go of the arrows before pressing.
- When servo power comes back, the servos stay limp, as they get no signal. Some servos twitch when they get power; that is not checked. At the next mood they start from the place they were last sent to, and move from there at most 80° a second. If a hand or a fall has moved one meanwhile, or the Arduino has restarted, which makes it start from the middle, that servo first makes **one quick move** to that place. The sketch cannot see where a servo really is, so it cannot prevent this. Keep fingers off the head, ears and tail after the press.
- After `X power` the sketch can see only after the press whether the line is back. If it is not, Nova stops again about half a second later.
- Sensors are set up only at the start. If one lost its own power, switch Nova off and on, and then press the go button.
- Before anyone touches a stuck wheel, switch Nova off with the power button.

The power button also cuts off the Pi inside Nova without shutting it down. The game stops, and comes back about a minute after Nova is on again. MyVerse saves in a way that survives this, but a cut can still damage a memory card. If you can, run `sudo poweroff` first and wait until the Pi's light stops.

## Where things sit

In millimetres from the middle of the body, seen from Nova: x to its right, y toward its back, z up from the floor.

| Part | Place |
|---|---|
| Front distance sensors | x ±30, z 34, looking ahead through the chest |
| Stair sensors | Front (±71, -62), rear (±73.5, 74.5) |
| Tilt sensor | (0, -58), flat on the tray |
| Follow radios | Flat on the radio shelf in the rear hump, centred at x ±35 (so 70 apart), y 12 to 81, underside at z 65.5. The bare hub board sits between them, lower down |
| Speaker | z 29 |
| Head-turn servo | Lying front to back under the shoulders, seat at z 39 |
| Tail servo | Axis at y 56 |
| Nano | (47, -16) |
| Servo board | (-49, -29), turned |
| Motor and fuse board | (20, 43) |
| Raspberry Pi | On a deck, x -37 to -7, y 15 to 80, z 44 |
| Power bank | On the tray, y -8 to 84, in a tunnel with a 2 mm wall on each side between it and the motors. Nothing passes through the deck above it |

- None of these are numbers in the sketch. The tilt check uses only how far "up" has moved, so it works anywhere on the tray and turned any way, as long as the board lies flat with its chips up. The stair sensors stop the wheels the moment they see an edge, with no distance worked out.
- The front sensors look out lower than before, so the edge of their view meets the floor about 14 cm ahead. On an open floor they must not report anything in the way: bench test step 11 checks this.
- The glides drag a little. Where 180° is commanded, expect about 175°. The sketch and the app never turn by a set angle, only for as long as an arrow is held, so nothing had to be recalibrated. The drag also raises the motor current a little, which is one more reason to set `STUCK` in the bench test.

## The printed body

The printable body is a separate 3D design: <https://claude.ai/artifact/K82xgNaQP2R75de8UXmVJm> (private to the owner unless shared). It has the print files, the shopping list and step-by-step assembly, with steps for grown-ups and for children.

Nova's look is the child's choice. The ears, tail and snout are soft printed pieces that click on and pull off: round or long ears, a long or short tail, and a cone snout or a flat cover. All are too big to swallow, and all come off in a fall instead of breaking.

The follow tag has a printed case with a screwed lid and a soft clip. It is about 105 mm long, so it is worn on a belt or waistband at the hip, not on a wrist.

Nothing has been printed or tested yet, and the sizes of bought parts are guesses, so do its three test prints first. Have someone who knows electronics check the wiring before first power-up, and someone qualified check the whole design before a child uses it.

## Arduino

```sh
pip install platformio
cd firmware
pio run -t upload
```

The follow radios have their own sketch, in `firmware/tag`. See [the follow radios](#the-follow-radios).

## Raspberry Pi

On Raspberry Pi OS Lite 64-bit, with Node 22.12 or newer installed:

```sh
sudo apt install espeak-ng
git clone <this repository> ~/myverse && cd ~/myverse
npm install && npm run build
ls /dev/serial/by-id/          # find the Nano
NOVA_SERIAL=/dev/serial/by-id/<name> NOVA_SPEECH=1 npm start
```

With follow radios, also give their two ports, with a comma between, and the offset their bench test found: `NOVA_TAG=/dev/serial/by-id/<left>,/dev/serial/by-id/<right> NOVA_TAG_TRIM=<mm>`. Each radio says which side it is, so the order does not matter. Without `NOVA_TAG`, following stays off and the button stays hidden.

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
# Only with follow radios that passed their bench test:
# Environment=NOVA_TAG=/dev/serial/by-id/CHANGE_ME,/dev/serial/by-id/CHANGE_ME
# Environment=NOVA_TAG_TRIM=0
ExecStart=/usr/bin/node server/index.mjs
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

## Bench test, in this order

Keep the wheels off the table, on a block, until step 11. "Press go" means the go button on the back, not the power button.

**In every step, press go after the Nano has started, or nothing moves.** Opening the serial port restarts it, so each start of the loop below needs a press too, and then the loop has to be paused for a second, as a command from before the press does not count: press Ctrl-C, wait a second, and start only the last line again. Servos also need a new `M` line after the press, from a second terminal, with your own port in place of this one: `echo 'M happy' > /dev/ttyUSB0`.

Everything that moves stops half a second after the last `E 1`, which is too fast to type. On Linux or a Mac, this sends lines five times a second and shows the answers. Change the first line to your port, and what is between the quotes to what a step asks for. Ctrl-C stops the sending, and the port stays open.

```sh
P=/dev/ttyUSB0
stty -F $P 9600 raw -echo -hupcl      # on a Mac: stty -f
exec 3<>$P                            # opens the port, which restarts the Nano
cat <&3 &                             # shows the answers
sleep 3
while :; do printf 'E 1\nW 30 30\n' >&3; sleep 0.2; done
```

1. Nano only, on a computer's USB, power bank off. Open a serial monitor at 9600 baud. It prints `R` and `X start`, then about a second later `X fault`, because no sensor is connected.
2. Connect the seven distance sensors, the tilt sensor, the go button with its two resistors, and the servo board's VCC, SDA and SCL. Hold the tray level, with all four stair sensors 14 mm above a table they can see. Pull the USB lead out for ten seconds and plug it in again: only `X start` should come, and no `X fault`. If it does, one sensor or the servo board is not answering.
3. Press go: `X ok` about 2 seconds later. Turn the tray over for a second: `X tilt`. Put it back: `X tilt` keeps coming every 2 seconds. Hold it still and press go: `X ok` again. If it says `X tilt` when level, the tilt sensor is upside down. The Nano's own light should come on while the button is down and go out when it is up.
4. **Stair sensors, one at a time.** Slide each corner past the table's edge: `X stair` each time. Try the darkest and the shiniest floor you have: a floor it cannot see also counts as an edge, which is safe but stops Nova. Do this above a shiny floor too: a shiny surface 60 cm or more below can fool these sensors into seeing a near floor. If a corner past the edge does not say `X stair` every time, do not drive. Tipping the tray here also gives `X tilt`: press go and carry on. Then slide the tray about on the flat table: `X stair` should never come. If it does, check the 14 mm first, then raise `DROP_MM` in `nova.ino` a little, never above 60, and test the edges again.
5. Leave the motors' fuse out and the servos' branch unplugged, and switch the power bank on. Send `M love`; the eyes turn pink. Then measure the power line (A3) while sending `E 1` with the loop above: above 3 V. Stop the loop: under 0.5 V within a second. Lean the tilt ball switch over: under 0.5 V at once, and after a moment `X power`. If the line never comes up, check which way the diodes face.
6. Switch off, fit the fuse and connect the servos' branch, switch on. Plug one servo into channel 0 (head turn), with nothing fitted to it. `M happy` moves that channel; it holds the nod on channel 1 still. Send `M happy` once, then keep sending `E 1` with the loop above. It should move gently, then go limp within a second when you stop. After 20 seconds of only `E 1` it should go limp by itself, until the next `M`.
7. Fit the ears, tail and head at 90 degrees. Servos differ in how far they turn, so check that nothing touches the body and tighten `LOW_LIMIT` and `HIGH_LIMIT` in `nova.ino` if it does. If the ears go down when Nova is curious, or the head nods the wrong way, change the sign in `move()`.
8. Wheels, still in the air but with the stair sensors seeing a surface. Keep sending `E 1` and `W 30 30` with the loop above **all the way through**, because Nova only reports these while it is trying to move. Both wheels should turn forward; if one does not, swap that motor's two wires. Check `W 30 0` turns the left one. Stop sending: they stop within a second. Send `W 30 30` again and put your hand 20 cm in front: they stop, and it prints `X near`. Now put your hand 20 cm behind instead: they keep turning. Swap to `W -30 -30`: your hand behind stops them with `X near`, and a hand in front does not. With nothing behind and `M love` wagging the tail, `X near` should not come; if it does, the rear sensor can see the tail or the floor.
9. **The safety tests.** Stand Nova on a box with both wheels off the ground, and nobody's hair, sleeves or fingers near them. Connect the Pi as in step 10 and drive with the app, wagging, each time. Do each one three times. If one fails even once, do not go on, and do not let a child use it.
   1. **Pull the I2C data wire** off Nano A4. The wheels must stop within one second, and `X fault` comes. Plug it back in: nothing may move until you press go.
   2. **Pull the Pi's USB lead** out of the Nano. The wheels must stop within one second. That also takes the Nano's power away, so test the Pi's heartbeat by itself too: drive, and freeze the program on the Pi with `sudo systemctl kill -s STOP myverse` (`-s CONT` wakes it). The wheels must stop within one second.
   3. **Hold the Nano's reset button down.** The wheels must stop within one second, and the head, ears and tail go limp, for as long as it is held. Let go: nothing moves until you press go, and the app says that Nova got mixed up. Here no program is running at all.
   4. **Pull the wire off A2.** The same must happen, with `X power`.
   5. **Tip it and stand it back up.** Lean it past halfway onto its side. The wheels stop, and the head, ears and tail go limp at once. Stand it up again and wait half a minute, still holding an arrow: nothing may move until you press go. Pressing it while Nova is tipped must do nothing. Keep holding the arrow while you press: the wheels must wait until it is let go and pressed again.
   6. **Switch on with one stair sensor unplugged.** The wheels must not turn at all.
   7. **Hold a wheel.** With gloves on, hold a tyre still at `W 60 60`, sent with the loop above. Both wheels must lose power in under a second and `X stall` comes. Let go: nothing may move until you press go. Do it for each wheel, forwards and backwards, and again at `W 25 -25`, the speed of a turn on the spot. If it does not stop, lower `STUCK` (or `STUCK_LOW` for the slow turn) in `nova.ino` and start this test again. If `X stall` comes by itself while driving on the floor in step 11, raise it a little and repeat this test.
   8. **Hold the go button.** Hold it down first, then tip Nova over, stand it up and keep holding for ten seconds: nothing may move. Let go and press again: now the stop is over. Then pull the button's wire off, leaving the 10 kΩ on D13, and repeat the tip: nothing may move, however long you wait. Do this with the motors running nearby too, as noise must never look like a press.
   9. **Tap the Nano's reset button** and let go at once, while an arrow is held. The wheels stop, and nothing moves until you press go, let go of the arrow and press it again.
   10. **Restart the program on the Pi** while driving, with `sudo systemctl restart myverse`. Once following works, do it while Nova follows too. The app then says that Nova is awake and waits for the go button. Nothing moves until you press go, and Nova does not go on following by itself.
   11. **Switch off and on** with the power button, after a tip and also after normal play. Wait two minutes for the game to come back, then hold an arrow: nothing may move until you press go.

   To see the heartbeat circuit catch a frozen program, add `if (millis() > 20000) { wdt_disable(); for (;;); }` as the first line of `loop()` for one test, and drive. After 20 seconds the wheels must stop within a second. Without the `wdt_disable();` it tests the watchdog: `R` and `X start` must come too, and nothing moves until you press go. If the Nano instead goes dead or its light keeps blinking fast, it has the old bootloader. Take the line out again afterwards.
10. Connect the Pi, with the body still open and the wheels still in the air. In the companion app, choose a grown-up PIN, tick "Robot may move its head, ears and tail" and "Robot may drive around", and press the go button. Then check each arrow turns the wheels the right way, and that letting go stops them.
11. Drive with the app on a hard floor, with your hand ready. On an open floor it should not say that something is in the way. It should stop before a wall, forwards and backwards. Then test an edge: a sturdy low platform about 10 cm high, with cushions all round. Drive at the edge forwards, backwards and at a slant from each side. It must stop ten times out of ten, at the fastest the app can drive it. If it is not ten, lower `WHEEL_TOP` and start again.
    **Wool test at each wheel, before any child plays.** Long hair is tied back near Nova, always. With the body closed, feed a strand of wool onto a turning tyre, then feed one in behind the wheel, at its inner face. Hold the wool with a luggage scale: the pull must stay under 10 N, and the wool must not reach the motor's shaft. The collar behind each wheel is there to keep hair on a wide turn. It is not tested.
12. **Drop test, once, before the real power bank ever goes in.** Close the body with a wood block in the bank's place, cut to its size and weighted to its weight, about 120 g. With eye protection and no child nearby, drop it five times from 0.9 m onto a hard floor: on its face, its back, a side, upright and upside down. Nothing may open, crack to a sharp edge or come loose, and the block must not have moved. Then open the body and look at every side of the block, the two bay walls, the deck above and the floor below: any dent, scratch or mark on the block means something reached it, and the real bank must not go in. Ears, tail and muzzle may come off. Never drop the real power bank.
13. Fit the power bank, close the body, then repeat steps 9.5 and 11 once more.

## Serial protocol

9600 baud, one command per line, at most 23 characters.

| To the Arduino | Meaning |
|---|---|
| `M happy` | Mood: happy, curious, wow, love, think, sleepy |
| `S 1` / `S 0` | Started / stopped talking |
| `E 1` | The heartbeat: movement allowed for the next half second. The Pi repeats it every 150 ms. Without it the wheels and servos switch off |
| `E 0` | Movement off at once. Repeated every 2 seconds, in case a line is lost |
| `W 40 40` | Left and right wheel, -100 to 100, for the next half second |

| From the Arduino | Meaning |
|---|---|
| `R` | Ready. Sent once at each start |
| `X stair` | Stopped at an edge |
| `X near` | Something is in the way, ahead when going forward or behind when going back |
| `X link` | The heartbeat stopped while the wheels were turning |
| `X tilt` | Tipped over or picked up. Needs the go button |
| `X stall` | A wheel is stuck. Needs the go button |
| `X fault` | A sensor or its wires gave an error. Needs the go button |
| `X start` | It has started and waits. Sent after every start, whatever the cause. Needs the go button |
| `X power` | The power line is down though the heartbeat beats: the tilt switch is open, or a wire is off. Needs the go button |
| `X ok` | All well again for 2 seconds. After those that need the go button, only once it was pressed |

The Pi turns `X start` into words. If it has just opened the port, Nova says "I am awake!". If the Arduino started again without that, Nova says it got mixed up. If a stop from before is still waiting for the go button, such as a stuck wheel, the Pi keeps showing that one.

An `X` line is repeated every 2 seconds while its cause lasts. The Pi also understands `T head`, for a body with a touch pad. This one has none.

## Driving and following

The companion app has a "Drive Nova" pad and a "Follow me" button. The pad stays hidden until a grown-up ticks "Robot may drive around" in the settings, which starts switched off. Switching moving or driving on needs the grown-up PIN; switching them off, and Stop, work from any device without it. "Switch the robot off" in the companion app is outside the lock for that reason. See [the README](../README.md#the-grown-up-pin), also for a forgotten PIN.

- The robot moves only while an arrow is held. The app repeats `{t:'drive', x, y}` five times a second; the Pi turns each into a `W` line, never above 60, and never more than 25 either side of the middle speed, so it does not spin fast. The Arduino has its own, slightly higher, limit on turning and changes speed gradually.
- Besides the sensors, three things stop the wheels by themselves: the Pi after half a second without a drive message, the Arduino after half a second without a `W` line, and the Arduino whenever "may move" (`E 1`) is off or half a second old.
- When Nova stops itself, the Pi sends `{t:'roam', stop: 'stair'}` (or another reason, or `null`). The companion shows the reason under the pad and Nova says it, at most once every 15 seconds for the same reason. With driving off, it does so only for stops that need the go button, as those also keep the head, ears and tail still.
- Following uses a tag the child wears, and no camera. The tag in this guide is worn at the waist. The reader in `server/tag.mjs` tells the body where the tag is, about ten times a second. The Pi's `body.seen(bearing, metres, age)` steers toward the tag, slows inside 2 m, stops 1.3 m from the tag, and stops half a second after the last tag reading was measured. It then says it cannot find the tag, and waits. If the tag stays away for about 20 seconds more, following ends, so Nova does not set off much later when someone walks past. The Arduino never sees the tag itself: each reading gives one `W` line, which also runs out after half a second. An edge, a tilt, a stuck wheel, a sensor fault, a dropped power line, a restart or a lost heartbeat ends following until someone presses "Follow me" again. Something in the way only makes it wait.
- The "Follow me" button shows only while the reader hears both radios and is sure of the tag's direction. With no radios, with one missing, or with radios too noisy to tell left from right, it stays hidden and the app says that following is not set up. While Nova follows, the button stays, to switch following off.
- **Following has never been tried on a real Nova.** See [the follow radios](#the-follow-radios) for what the reader does, and for the bench test that says whether your radios can tell left from right at all.

## The follow radios

**Nothing in this part has run on a real radio.** The board was chosen from its maker's pages. The sketch compiles. The reader was tested against made-up distances. Read it all before buying anything.

### The parts

Three [Makerfabs ESP32 UWB](https://wiki.makerfabs.com/ESP32_UWB.html) boards, the plain version with a DW1000 radio chip. Each has an ESP32 and a micro-USB socket, and is programmed like an Arduino. Two sit in Nova's rear hump, 70 mm apart. The third is the tag.

- **The tag is not a coin-cell tag.** This board needs far more power than a coin cell gives. It runs from its USB socket, so the tag is a board in a closed case with a small power bank, in a pouch on a belt or in a pocket. That is bulkier than a wrist band, and a lead is one more thing to keep short and tucked away. A true wrist tag needs other hardware, which is not designed.
- Nova says "I cannot find your tag", and the companion app says "the tag". Tell the child that this means the pouch. Holding a hand toward Nova does nothing.
- Wear the tag on the hip, toward the back but never over the spine: a hard case there hurts in a fall backward. On the hip it is still in Nova's view while the child walks ahead of it. A tag on a wrist swings, and the child's body is often in the way.

### The sketch

One sketch, loaded three ways. It uses the DW1000 library by Thomas Trojer at a fixed version, the same one the board's maker starts from.

```sh
cd firmware/tag
pio run -e left -t upload     # the radio on Nova's left
pio run -e right -t upload    # the radio on Nova's right
pio run -e wrist -t upload    # the tag
```

The tag asks both body radios for their distance. By the library's own timing that should be about eight times a second, which has not been measured. Each body radio prints one line for each answer, at 115200 baud:

```
U L 513 120344 1532 2B
```

| Field | Meaning |
|---|---|
| `U` | A distance |
| `L` or `R` | Which radio: Nova's left or right |
| `513` | A count, 0 to 65535, one more each time, then from 0 again. A gap means a reading was lost |
| `120344` | The radio's own clock, in milliseconds since it started |
| `1532` | The distance to the tag, in millimetres |
| `2B` | A check: every character before its space, XORed together, as two capital hex digits |

Each body radio also prints one line when it starts: `S`, then `L` or `R`, its own clock in milliseconds, and the same kind of check. That tells the Pi the radio's count and clock begin again, and the Pi ties the new clock to its own by that line, so distances that come late afterwards still show their real age. If that line is lost, the Pi goes on treating the radio as the old one and may throw its readings away as too old. It gets right again when the port is opened anew, or by itself very slowly, which can take far longer than the clocks were apart. That errs on the side of standing still. One thing the Pi cannot see: if the start line and everything after it are held back by the same time, the readings look newer than they are, as they would after a port is opened.

A line that is not exactly this, or whose check does not fit, is thrown away. The check is a small one. It catches a line that was cut off or run together with the next, not every possible error.

### Can two radios 70 mm apart tell left from right?

The direction comes from the difference between the two distances. With the tag 30 degrees to one side that difference is 35 mm, and it is never more than 70 mm. The distance to the tag does not come into it.

| One reading is off by about | The reader's direction is unsure by about | What the reader does (made-up radios, tag 30 degrees to one side) |
|---|---|---|
| 10 mm | 6 degrees | Gives a direction in every look, never the wrong side, about 10 degrees off |
| 20 mm | 12 degrees | Gives a direction in about 1 look out of 2, so Nova would stop and start |
| 30 mm | 18 degrees | Says nothing, or almost nothing |
| 50 mm | 30 degrees | Says nothing |
| 100 mm | No idea at all | Says nothing |

- "Off by" means one standard deviation, with errors that change from reading to reading. The middle column is for four pairs of readings averaged, which is what half a second gives.
- **The author of a well-known guide to these boards gives 100 mm for one reading.** If that holds for the difference between two radios side by side, following will not work with them. Part of that error may be the same for both radios and cancel out. Nobody has measured this here.
- An error that stays the same for a while, such as a body or a door frame in the way of one radio, does not average away, and the reader cannot see it. It can make Nova turn the wrong way with full confidence. The sums above do not cover that.
- Two radios cannot tell front from back. A tag behind Nova looks like one in front. Nova then turns the right way round, but in a curve, and may roll away from the child first.
- A child walking toward or away from Nova moves about 1.4 mm each millisecond. If the two radios do not measure at the same moment, that adds a false difference: 5 ms apart is 7 mm, which is 6 degrees.

### What the reader does

- It pairs a left and a right reading only if they were measured within 40 ms of each other.
- It uses pairs from the last half second, needs three at least, and the newest must be under a quarter second old. A pair far from the others is left out.
- It measures how much the pairs jump about, over the last 8 seconds, and over each half second of the last second as well. The worst figure counts, so radios that turn noisy are not trusted for long. If the averaged difference is unsure by more than 18 mm, which is 15 degrees, **it says nothing**, and the body's own rule stops the wheels half a second after the last reading. Nova then says it cannot find the tag. It does not drive on a figure it knows to be a guess.
- **It cannot see noise that has not shown yet.** For about half a second after quiet radios turn noisy, as when the child turns and their body comes between, it still averages readings from before and can give a direction. With made-up radios that went from 8 mm to 50 mm it did so in about 4 of the next 50 looks, 3 of them in the first half second, and in about 1 try out of 6 one of those was more than 30 degrees off. With 30 mm it was about 13 of 50 looks. Each such look can turn the wheels for up to half a second.
- The distance it gives is the middle one of its pairs, not their average. So one exchange in which both radios read far too long does not make the tag look further away. Two such in half a second still can.
- The direction it gives is pulled toward straight ahead by as much as it is unsure. So it turns a little less than it should, and never because of noise alone.
- It tells the body how old the readings really are, from each radio's own clock. A line that waited in a buffer counts as old. After a port opens or a radio restarts, its first 0.3 seconds are not used.
- A lost port is tried again after 3 seconds, then 6, 12, 24 and every 30. Rubbish on the line, one radio alone, or two radios that both say "left" all end in no reading.
- It only ever calls `body.seen()`. Every stop, the go button, the settings and the grown-up lock work as before.

### Bench test for the radios

Do this before the body is closed, and again after. MyVerse must not be running. Find the ports with `ls /dev/serial/by-id/`.

1. **Set the distances.** Each board has its own antenna delay, and with the start value the distance can be wrong by a metre. Run `NOVA_TAG=<left>,<right> node scripts/tag-bench.mjs --watch`, and hold the tag exactly 2 m from the hump. If a radio shows more than 2 m, raise its `ANTENNA_DELAY` in `firmware/tag/platformio.ini`, and lower it for less: one step is about 5 mm. Load the sketch again. Leave the tag's own figure as it is. Repeat until both show 2 m to within 5 cm. Then check at 1 m and 4 m.
2. **Left from right at 1 m.** Run `NOVA_TAG=<left>,<right> node scripts/tag-bench.mjs --metres 1` and follow its three steps: tag straight ahead, then half a metre to Nova's left, then to its right. It shows the distances, the noise it measures, and ends with `VERDICT: can tell left from right at 1 metres` or `VERDICT: cannot tell left from right at 1 metres`.
3. **And at 3 m:** `--metres 3`.
4. If it says the radios are in each other's place, put each radio in the other's place, or load each with the other's sketch, and start again. Swapping their USB leads changes nothing, because each radio says which side it is.
5. **If either verdict is "cannot", stop here.** Leave `NOVA_TAG` out. Nova still plays, drives and talks.
6. If both say "can", they also print an offset. The two offsets must be within 10 mm of each other. Start MyVerse with `NOVA_TAG_TRIM` set to it.
7. Wheels in the air, a grown-up wearing the tag: press "Follow me". The wheels should turn toward the tag's side, and stop within a second when the tag is switched off.
8. On the floor, a grown-up first, in a clear room: walk slowly, turn, stop. Nova must stop about 1 m behind your heels (1.3 m from the tag, which is higher up than Nova), and stop when you cover the tag. If it comes closer than a long step, end the test: a robot at the heels is something to trip over. The distance it keeps comes from the radios, so a wrong distance lets it come closer. The front sensors still stop it 25 cm from anything they can see.
9. Do bench test step 9.10 of the main list while Nova follows.

## Safety

- An adult builds it. Small parts and wires stay inside a screwed body. The tag described here has no coin cell. If you ever use one that has, a coin cell is very dangerous if swallowed: keep its lid screwed shut.
- The tag's case stays closed, and its lead short and inside the pouch. A lead or strap must never go round a child's neck.
- Leave no gap a finger can enter at the wheels, neck, ears or tail.
- **Tie long hair back** when playing on the floor with Nova, and keep strings, laces and fringed rugs away from the wheels. If hair is caught, switch the power off first, then roll the wheel back by hand.
- Hard floors and thin mats only. Not on tables, and not near stairs or water.
- The servos let go 20 seconds after the last mood or speech, so one held still by a hand should not heat up for long.
- Switch it off with its power button when nobody is around. Take the power bank out to charge it.
- This is a home project. Selling or giving it away as a toy needs safety testing (for example CPSIA and ASTM F963 in the US, EN 71 and CE in Europe).
