# Guess The Song — Neon Music Battle

A responsive real-time multiplayer music guessing game starter. Each room supports up to 10 players. Includes room codes, host handoff, four modes, scoring, a track library with audio uploads, and mobile/desktop layouts.

## Requirements
- Node.js 18+
- npm

## Run locally
```bash
npm install
npm start
```
Open http://localhost:3000. For friends on the same Wi-Fi, use the host computer's LAN IP and port 3000. For friends outside the network, deploy the app to a Node.js host with WebSocket support (Render, Railway, Fly.io, etc.) and share the public HTTPS URL.

## How to play
1. Open **Manage songs** and upload audio clips you own or are licensed to use. Fill in title, artist and language. MP3/WAV/OGG/M4A/AAC/WEBM; max 20 MB per file.
2. Create a room, select a mode and number of rounds.
3. Share the four-character room code. Players join with a nickname.
4. Host starts the game.

## Modes
- Classic: type the song title.
- Buzzer: first player to buzz gets the answer opportunity.
- Four choices: choose the correct title.
- Party mix: short, fast rounds with typing and buzzer-style scoring.

## Important notes
- Audio uploads are stored in `uploads/`; track metadata is stored in `data/tracks.json`. Persist these folders on your deployment platform or uploaded tracks will be lost on ephemeral hosts after redeploy/restart.
- This MVP stores room state in memory. It is intended for a single server instance; do not enable multi-instance autoscaling without adding a shared state adapter/store.
- For public deployment, add authentication/moderation, rate limits, upload scanning, storage quotas, and HTTPS. Use only music you own or have permission to stream to players. Do not upload copyrighted commercial recordings without the required rights.
- Browser autoplay restrictions may require a player to interact with the page before audio can play. Players should tap/click once after joining if prompted.
- The current buzzer mode grants the answer to the first player to buzz; the player then submits a typed answer.


## Reconnection and recovery
- Players who lose their connection or refresh the page can rejoin the same room automatically for up to 60 seconds, using the browser's saved player ID and room code.
- Scores and the current round remain in the live server process during this reconnect window. If the server process restarts or the deployment sleeps/recycles the process, in-memory rooms are not persisted and players must create or join a new room.
- A disconnected player is marked offline during the grace period. The room removes them after 60 seconds; if the host does not return, host privileges are transferred to an online player.
