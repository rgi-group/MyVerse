# MyVerse

A 3D space game for children, with a robot scientist friend called Nova who asks why, guesses, tests and learns alongside them.

- **Explore** a map of 112,390 real stars and 5,027 real planets, then keep going into unmapped space, where stars are imagined and the first person to arrive names them.
- **Land and walk** across each world: fly down in your ship, tap the ground to walk over hills and around lakes, and scan plants, rocks and crystals to learn what they are.
- **Hunt for glow gems**: every world hides six, each under a beam of light. The scanner points to the nearest one.
- **Jump** to feel each world's real gravity: high and slow on Mars, barely off the deck at Jupiter. Below 0.15 of Earth's gravity (Europa and Titan) the jump is held at 0.15, so it does not last all day.
- **Do experiments** with Nova on every world: make a guess about its gravity, heat, size or year, then test it. A wrong guess is cheered too, because finding out is the point.
- **Change your ship's shape**: it turns into a rover for a fast drive, and in the Life Lab it shrinks to fly inside one of your creature's cells and see its DNA.
- **Land on real moons**: the Moon, Io, Europa and Titan, each with its planet hanging in the sky.
- **Take a photo** of any world. It saves a picture to the tablet or computer, nowhere else.
- **Sounds** for flying, landing, gems and building, and a soft hum for each place. They are made by the game itself, and the grown-up can switch them off in the companion app.
- **Fill the logbook**: 38 missions, 62 facts with quizzes, and 22 badges to earn.
- **Make life** in the Life Lab: mix a pond, edit DNA letters, let generations adapt to a world, set creatures free and raise babies from two parents.
- **Build** on any planet with blocks, domes, rockets and telescopes.
- **Grow Nova.** Nova notices what the child enjoys, picks missions to match, teaches facts and asks about them again days later.

Nova lives on screen, on a phone, and in a small rolling robot body you can build together: a creature with a turning head, ears and a tail.

## Try it on a computer

Needs Node 22.12 or newer.

```sh
npm install
npm run build
npm start
```

Open the addresses it prints: the game on a tablet or computer, the companion on a phone on the same Wi-Fi. With no server the game still works and saves in the browser.

## Try it on a phone or tablet

The game and the companion both fit a phone, upright or on its side.

- **Tap** a star, a planet or the ground to choose it or walk there. **Drag** to look around and **pinch** to zoom.
- On a planet and under the sea a **round pad** appears in the corner on touch screens. Hold it and slide to walk, drive or steer.
- **Hide** puts the white panel away so the whole world shows. **Show** brings it back.

To test on a phone today: run the three commands above on a computer, then open the game address it prints on a phone on the same Wi-Fi.

To keep it like an app, open the game in the phone's browser and choose **Add to Home Screen** (Safari: the share button. Chrome: the three-dot menu). It then opens full screen with Nova as its picture.

Phones only let a page keep itself for use with no connection, and only offer **Install**, when the page comes from an `https` address. The base station on your Wi-Fi is plain `http`, so there the home screen picture works but the game still needs the Wi-Fi each time. Put the `dist` folder on any `https` web host and the game keeps itself after the first visit. On a host with no base station it saves on that phone only. The companion page is `companion.html` at the same address and folder as the game. Opened in the same browser, it still shares that adventure and its settings with the game; other phones and tablets do not see it, and there is no robot to drive. On an iPhone or iPad, a game opened from the Home Screen keeps its own separate storage, so the companion in Safari cannot reach it there, and settings changed in Safari do not change the Home Screen game. The game opened in Safari is a separate adventure with its own progress. To use the companion with one adventure on an iPhone or iPad, play that adventure in Safari, or use a base station.

This has been checked in a phone-sized browser on a computer, not yet on a real phone.

## The iPhone, iPad and Android app

`mobile/` is a real app for the App Store and Google Play, made with Expo. It carries the whole game and the grown-up screen inside it, so it plays with no connection, and it adds what a web page cannot do well on a phone:

- **The adventure is kept by the app**, in the app's own storage, not in the browser's. A phone can clear a web page's storage; it does not clear this.
- **Nova speaks with the device's own voice.**
- **The screen stays awake** while the game is open.
- **For grown-ups** is a button in the logbook. It asks a sum first, then opens the grown-up screen. The grown-up PIN still protects the settings.
- **Robot**, on the grown-up screen, takes the base station's address. Only an address on the home network is accepted (such as `192.168.1.20:8080` or `nova.local`). The game and the adventure then come from the base station, as they do in a browser. If the base station does not answer, the app says so and plays the adventure kept on the device.

The adventure kept on the device and the one on a base station are two separate adventures, as on the web.

To work on it you need a Node version Expo accepts, which is a little more than the game asks for: 22.13 or later within Node 22, 24.3 or later within Node 24, or Node 26 or later.

```
npm install
cd mobile
npm install
npm start
```

`npm start` first builds the two pages into `mobile/assets/web/` (`npm run build:app` in the top folder does only that), then starts Expo. Scan the code it shows with the Expo Go app. Store builds are made in the cloud with `npx eas-cli@latest build`; the build makes the pages itself.

The app has not been run on a real iPhone, iPad or Android device yet. What has been checked: the two pages run from single files with a stand-in for the app, the app's code bundles for iOS and Android, and the settings pass Expo's checks. Before the first store build, set your own `bundleIdentifier` and `package` in `mobile/app.json`.

## Put it in the robot

See [docs/robot.md](docs/robot.md) for parts, wiring, the Raspberry Pi set-up, the Arduino sketch and the safety tests to do first. The body has not been built or tested yet. Tie long hair back when playing on the floor near it.

Nova can also follow a tag that the child wears, with three small radio boards and no camera. The part that reads the radios is written and tested against pretend radios only. The radios may turn out too noisy to tell left from right; when the reader notices that, Nova says it cannot find the tag and stays where it is. It cannot notice every bad reading: for some seconds after the radios turn noisy, now and then, or when something steadily blocks one radio, Nova can still steer the wrong way. The guide has a bench test that gives a plain answer before a child tries it.

## What is real and what is imagined

Every place carries a Real or Imagined tag. A full 1:1 copy of our galaxy is not possible for anyone yet: it holds at least 100 billion stars, and most have never been mapped.

| Real | Imagined |
|---|---|
| Star positions, brightness and colour | Stars marked "Unmapped" |
| Known planets, with sizes and orbits where measured (guesses are marked) | Colours and landscapes of planets around other stars |
| Where our own planets are today, and their surface maps | Planets of stars where none are known yet |
| Positions of nearby galaxies and the galactic centre | The drawn shape of the Milky Way's arms |
| The sizes, gravity and coldness of the Moon, Io, Europa and Titan | The shape of the hills on every world, and how big a moon's planet looks from its ground |
| Sky and ground colours on our own rocky planets, roughly | Plants and crystals on other worlds, and the neighbour planets drawn huge in their skies |
| | The coloured mist behind each star system. Real space is black |
| The answers to Nova's experiments on real worlds, taken from each world's own numbers (marked when a number is a scientist's guess). Where the real pull is more than the game's limit of 6 times Earth's, the answer gives the real number and says the game pulls less | The answers on imagined worlds, a ship that changes shape, and shrinking to fit inside a cell |
| The parts of a cell: skin, nucleus, DNA, power stations and builders | The creature the cell belongs to, and DNA short enough to see every letter |
| How strongly each world pulls when you jump (a guess where a planet's mass or size is not yet measured) | Glow gems |

The biology is a simplified teaching model. Codons, mutation, inheritance and selection are real ideas; one gene per body part is not how most real traits work.

## Speed

The game watches how smoothly it is running and adjusts itself: on a slower tablet it first draws fewer pixels, then drops shadows and thins the grass. Far-away trees are drawn more simply and grass is only drawn near the explorer. To hold one setting while testing, add `?quality=0` (best) to `?quality=4` (fastest) to the address.

The base station sends the game compressed and keeps it in memory, and a browser that already has the star map is not sent it again.

## Children's privacy

- No accounts, adverts, tracking, camera or microphone. Nothing is sent to the internet by this code. (Some browsers use an online voice for speech; turn Nova's voice off in the companion if that matters. Without a base station the switch is kept in the browser: while the game warns that it cannot save, the voice is off only until the page is opened again.)
- The robot stays still until a grown-up ticks "Robot may move its head, ears and tail" in the companion's settings, which needs the grown-up PIN. Anyone can switch it off, and that stops the robot at once. The setting shows a dash until the base station has stored it, because before that a restart could undo it. If the stored settings are missing or damaged, the robot stays still. Each time it starts, it also waits for someone to press the small go button on its back.
- Names of stars and creatures come from generated lists. The one thing that can be typed is the explorer's nickname, in the companion's settings. The base station stores it and every device that opens the game at home can see it, so use a nickname, not a real name. Once a start over is saved, the base station also removes any damaged saves it had set aside, as they can hold the old nickname and progress. If it cannot remove them it says so in its log and tries again every few seconds; files named like the save with `.damaged-` and a number after it can also be deleted by hand.
- Settings and "Start over" sit behind a grown-up PIN, see below. Anyone on the home Wi-Fi can open the game and play, so do not expose the server to the internet.

## The grown-up PIN

The first time you open the settings in the companion app, you choose a PIN of 4 numbers and type it twice. Do this soon after setting up: until there is a PIN, whoever opens the settings first can choose it (a small sum keeps the youngest out). There is no account, email or cloud.

- **Needs the PIN:** every setting (nickname, voice, sounds, moving, driving, play time), "Start over", and changing or removing the PIN. The base station checks this itself, for each open page. A page locks again after 5 minutes without a change, and when it is closed or loses its connection.
- **Never needs the PIN:** switching the robot's moving or driving off, and Stop. Any device can do that at any time. Switching them on again needs the PIN. Once a grown-up has allowed driving, anyone at home can use the arrows.
- **Wrong tries:** after 5 in a row, every device waits 30 seconds, then longer each time, up to 15 minutes. Restarting the base station does not skip the wait.
- **From before there was a PIN:** everything keeps working as it was saved, also a robot that was allowed to move. Nothing in the settings can be changed until a PIN is chosen, except switching the robot off.

**Forgotten the PIN?** It cannot be looked up or reset from the app.

- With a base station: stop MyVerse, delete the file `grown-up-pin.json` in its `data` folder (next to `universe.json`), and start it again. The adventure stays. Then choose a new PIN straight away.
- Without a base station, in a browser: clear this site's data in the browser. **This also erases the adventure stored there.**
- Without a base station, in the phone or tablet app: the app keeps the PIN with the adventure, so on an iPhone or iPad remove the app and install it again, and on Android clear the app's storage in the system settings (removing the app is not enough there, because Android may put a backup of it back, PIN included). **This also erases the adventure stored in the app.** Like the rest of the app, this has not been tried on a real device yet.

**How strong is it?** It is made to keep children out, not a determined adult. The base station stores only a salted, slow scramble (scrypt) of the PIN and never sends or logs it. Still, 4 numbers can be guessed by a computer that has that file, and the PIN travels over your home Wi-Fi without encryption when you type it. So do not reuse a bank or phone PIN. Without a base station the PIN is scrambled and checked by the browser itself: on a browser that is shared with a child it only discourages, because anyone who knows the browser's own tools can get around it. A browser can do this only at an `https` address or on `localhost`; elsewhere, without a base station, the settings stay locked.

Opening the universe to other families needs accounts, moderation and legal work first (COPPA in the US, similar laws elsewhere).

## Code map

| Folder | What it does |
|---|---|
| `src/shared` | Rules used everywhere: Nova's brain, DNA, planets, shared universe |
| `src/game` | The 3D game |
| `src/companion` | The companion and grown-up screen |
| `src/app` | What the two pages need inside the iPhone, iPad and Android app: saving through the app, and the star map carried in the page |
| `mobile` | The iPhone, iPad and Android app (Expo) |
| `public` | The star map, planet pictures, the app card and pictures for a phone's home screen, and `sw.js`, which keeps the game for use with no connection |
| `server` | Base station on the Raspberry Pi, the link to the body, and the reader for the follow tag (`tag.mjs`) |
| `firmware` | Arduino sketch: wheels, servos, eyes and the sensors that stop the robot. `firmware/tag` is the sketch for the follow radios |
| `scripts/tag-bench.mjs` | Bench test for the follow radios: can they tell left from right? |
| `scripts/build-app.mjs` | Builds the two pages the app carries (`npm run build:app`) |
| `scripts/build-data.mjs` | Rebuilds the star map from the catalogs (`npm run data`) |

`npm test` runs the tests. `npm run dev` with `npm start` gives live reload.

## Credits

- Stars: [HYG Database](https://github.com/astronexus/HYG-Database), CC BY-SA 4.0. The files in `public/data` are derived from it and carry the same licence.
- Planets: [Open Exoplanet Catalogue](https://github.com/OpenExoplanetCatalogue/open_exoplanet_catalogue).
- Planet maps: [Solar System Scope](https://www.solarsystemscope.com/textures/), CC BY 4.0, resized.
- Font: Baloo 2, SIL Open Font License.
