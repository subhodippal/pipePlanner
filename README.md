# Pipe Path 3D

A 3D plumbing puzzle that runs in the browser and installs as a PWA. Built with [three.js](https://threejs.org/).
It's a static site with no build step, so it can be hosted on GitHub Pages as-is.

Each level has a **pump** and one or two **taps**. Join pipe pieces from your tray to carry water from the pump
to every tap, using as **few pipes as possible**. The shortest route earns ★★★.

The board sits on a floating island in an animated sea. You can **rotate, tilt, zoom and pan** the view.
Everything on the board is a 3D model with real shadows.

## Features

- **40 levels that get bigger and tougher:** boards grow from **8×8 to 11×12**. Later levels have more obstacles, more fixed pipes, smaller trays and longer routes.
- **Obstacles:** rocks, stacked crates, oil drums, bushes and **⚡ live electric boxes**. The electric boxes have hazard floors, warning signs, a humming glow and random sparks. If water leaks next to one, you get a **short circuit** with a big spark burst.
- **Two-tap levels** (every third level from level 7, and every other level later on): split the flow so both taps fill.
- **Six pieces:** straight, bend, 3-way joint, 4-way joint, **water lock** (open or close it by tapping) and crossover.
- **Every level is checked.** Levels are generated from fixed seeds, the solution is verified by running the water simulation, and the solver's route length sets the ★★★ target.
- **Animations:**
  - Pipes drop in with a spin, squash on landing and kick up a dust ring with sparkles. They spin smoothly when turned.
  - The pump spins up: the hand wheel and fan turn, the body vibrates, the gauge needle rises and the lamp goes green.
  - Water flows along the glass pipes with a glowing front.
  - Taps open, pour into their basins, splash, ripple and fill up.
  - Leaks spray and puddle. Clicking Start pump on a complete route ends in confetti.
- **Sound** (all synthesised with Web Audio, no audio files):
  - Effects: a metal clank when a pipe is set, ratchet clicks when it turns, valve squeaks, the pump motor spinning up and down, and a bubbly water flow.
  - Water: per-tile gurgles, a tap pour, a leak hiss and electric crackles.
  - Background: an ocean ambience and soft generated music with birdsong. Music and sound can be turned off separately.
- **Mobile-first:** made for touch in portrait and landscape. Controls are within thumb reach and there's a toolbar for the selected pipe, plus intro cards for each new piece.
- **PWA:** installable and fully offline.

## Controls

| Action | Touch | Mouse / keyboard |
| --- | --- | --- |
| Pick a pipe | tap it in the tray | click, or keys 1–6 |
| Place | tap an empty tile, or drag from the tray | click, or drag from the tray |
| Turn | tap a placed pipe, or ⟲ ⟳ in the toolbar | click, scroll over it, or R (Shift+R turns the other way) |
| Open / close a water lock | tap it | click it, or Space |
| Move | drag a placed pipe | drag |
| Remove | hold, the bin button, or drag off the board | right-click, X or Delete |
| **Rotate / tilt the view** | drag empty space | drag empty space or right-drag; arrows or Q E W S |
| **Zoom** | pinch | wheel; + − |
| **Turn / pan the view** | twist / move two fingers | Shift-drag or middle-drag to pan |
| Reset the view | the eye button | 0 |
| Start the pump | Start pump button | Enter |
| Undo / hint / pause | bottom buttons / menu | Ctrl+Z / H / Esc |

## Scoring

- ★★★ uses the target number of pipes (or fewer).
- ★★ is within 2 pipes of the target.
- ★ is any working route with no leaks.

## Run locally (computer + phone on the same Wi-Fi)

ES modules and the service worker need an HTTP server. Opening `index.html` directly won't work.
The included server has no dependencies, so you don't need `npm install`:

```bash
node server.js              # port 8090
node server.js -p 8005      # choose a port  (also: --port 8005, --port=8005, PORT=8005)
npm start -- -p 8005        # same thing through npm
node server.js --host 127.0.0.1   # this computer only, phones can't connect
node server.js --help
```

It prints two addresses:

```
  This computer:  http://localhost:8005
  Phone (Wi-Fi):  http://192.168.x.x:8005
```

Open the second one on your phone while it's on the **same Wi-Fi**. If the phone can't connect:

- Make sure the phone isn't on mobile data or a guest network that isolates devices.
- Allow the port through the firewall. On Linux: `sudo ufw allow 8005/tcp`. On Windows, click "Allow" when Node asks.
- If the port is already in use, the server says so. Pick another port with `-p`.

Installing as an app and offline mode need `localhost` or HTTPS. Over `http://192.168…` the game plays normally,
but the browser won't offer to install it. To test installing on a phone, use the GitHub Pages URL (HTTPS).

## Deploy to GitHub Pages

```bash
git init && git add . && git commit -m "Pipe Path 3D"
git branch -M main
git remote add origin https://github.com/<you>/plumber3D.git
git push -u origin main
```

Then, on GitHub, go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, and pick `main` / `(root)`.
All paths are relative, so it works from any sub-path. When you deploy changes, bump `VERSION` in `sw.js` so installed copies pick up the update.

## Project layout

```
index.html            UI markup (menus, HUD, tray)
css/style.css         Mobile-first styles
js/main.js            Game controller: input, level state, scoring, progress, PWA
js/icons.js           SVG artwork for the pipe pieces
js/scene.js           three.js world: orbit camera, island and sea, pump, taps, obstacles, hazards, pipes, water, effects
js/levels.js          Seeded level generator (checks every level by running the water)
js/logic.js           Water-flow simulation, shortest-route and two-tap solvers
js/pipes.js           Piece shapes, rotations, directions
js/audio.js           Web Audio effects, water and motor loops, ocean ambience, generative music
sw.js                 Offline cache (service worker)
manifest.webmanifest  PWA manifest
vendor/               three.js r170 + addons (MIT)
```
