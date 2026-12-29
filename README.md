# STOLEN WORLD

A vibrant 3D arcade First-Person Shooter (**Humans vs. Aliens**) built with pure WebGL, procedural Web Audio SFX, Call of Duty gameplay mechanics, throwable gas can fire blasts, Level 100 boss Maul the Unending, visceral blood/gore splatters, **iPhone Home Screen PWA touch controls**, and a **launchable authoritative WebSocket multiplayer server** ready for future expansion.

## Play on iPhone Home Screen (Fullscreen PWA)
1. Open **[https://jiffylube2.github.io/xenobreak-fps/](https://jiffylube2.github.io/xenobreak-fps/)** in **Safari** on your iPhone.
2. Tap the **Share** button (square with upward arrow) at the bottom of Safari.
3. Scroll down and tap **Add to Home Screen** → **Add**.
4. Launch **STOLEN WORLD** directly from your iPhone Home Screen — rotate sideways (Landscape) for the full Call of Duty Mobile dual-thumb FPS experience!

## Features
- **Walkable 3D Arena (`OUTPOST NEON-9`)**: Multi-level neon combat plaza with walkable ramps up to the Overwatch Deck, jumpable crates & central reactor pedestal, cover barriers, flanking corridors, Alien Breach Portals, and an interactive Armory Kiosk.
- **Vicious, Ugly, Scary Alien Classes**:
  - **Skitterfiend**: Erratic 5-eyed insectoid stalker with split dripping mandible jaws.
  - **Gore-Mauler**: Bloated meat-hulk with exposed ribcage, pustules, and circular toothed lamprey maw.
  - **Bile-Spitter**: Floating tentacled horror with a glowing translucent acid sac & ranged acid plasma orbs.
  - **Apex Xeno-Tyrant (Boss)**: Towering 4-armed horned nightmare with a furnace chest maw (every 3rd wave).
- **Call of Duty Gameplay Mechanics (Desktop & iPhone Touch)**:
  - **iPhone Touch Controls**: Floating left virtual joystick with outer-edge auto-sprint, right-thumb swipe aim, CoD Mobile **drag-to-aim FIRE button**, ADS toggle, Power Slide, Jump, Reload, Knife, Frag, Weapon Swap, and Killstreak trigger + subtle touch aim assist.
  - **Desktop Controls**: `WASD` move, `Shift` sprint, `C` crouch / **tactical power slide**, `Space` jump, `LMB` fire, `RMB` ADS, `R` reload, `V` quick knife, `G` plasma frag, `Q` killstreak, `B` Armory, `1-4` weapons.
  - Dynamic crosshair, crisp white/red/gold **Hitmarkers**, directional damage arcs, floating **Score Popups** (`+100 KILL`, `+150 HEADSHOT`, `DOUBLE/TRIPLE/MEGA KILL`), Kill Feed, Tactical Minimap Radar, and **Killstreaks**: UAV Radar Sweep (wallhack glow), Neon Overdrive, and Orbital Plasma Strike.
- **Visceral Blood & Gore**: Arterial crimson 3D blood fountains, alien neon-ichor bursts, persistent floor & wall blood decals, and close-range visor blood splatters.
- **Upgrades with Distinct Sound Effects (`ARMORY` / `[B]` / `[E]`)**:
  - **Weapons**: VX-47 Pulse Rifle, M880 Riot Breacher Shotgun, KR-9 Neon Vector SMG, X-99 Plasma Rail Marksman.
  - **Perks & Overclock**: Overclock Tiers I–III, Jugger-Core Armor, Sleight of Hand, Double Tap, Deadshot Optics, Stamin-Up Thrusters, and Max Ammo + Frags — each with its own synthesized Web Audio signature SFX.
- **Launchable Multiplayer Architecture**:
  - Authoritative Node.js + `ws` server (`server/index.js`, `server/room.js`) with 20Hz state sync, 4-character room codes, room discovery API (`/api/rooms`, `/api/health`), **Co-Op Horde**, and **Humans vs. Aliens Versus PvP** lobby support.

## Quick Start (Multiplayer Server)
```bash
npm install
npm start
```
Then open `http://localhost:8080` in multiple browser tabs or across machines on your network/cloud host to create or join multiplayer rooms.

## Scripts
- `npm start` — Launch HTTP + WebSocket multiplayer server (default port `8080`, override with `PORT=3000 npm start`).
- `npm test` — Run end-to-end automated multiplayer integration tests.
- `npm run build:standalone` — Rebuild `dist/xenobreak-standalone.html` and the `docs/` GitHub Pages iPhone PWA bundle.
