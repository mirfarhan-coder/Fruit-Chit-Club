# Fruit Chits Club (own server)

This is the whole game on its own web link, outside Claude. The server keeps every
chit and sends each player only what they may see: your own hand, and the fruit
of a pass only to the passer and the receiver.

## Run on your computer
1. Install Node.js 18 or newer.
2. In this folder run: `npm install` then `npm start`
3. Open http://localhost:3000

## Put it online (free options: Render, Railway, Fly.io)
Example with Render:
1. Put this folder in a GitHub repository.
2. On render.com choose New > Web Service and pick the repository.
3. Build command: `npm install`   Start command: `npm start`
4. When it finishes you get a link like https://your-name.onrender.com
5. Send that link to friends. Create a room, share the room code, start the game.

Notes
- The page and the game server run from the same link, so there is nothing else to set up.
- Free hosting plans may sleep when idle, so the first open can take about a minute.
- Rooms live in the server's memory. If the server restarts, open rooms end.
- Players who lose signal can tap Rejoin on the friends screen to return to their seat.

## Install as an app
Open your game link on a phone. On Android tap Install app (menu) or the browser menu > Install app. On iPhone tap Share > Add to Home Screen. It then opens full screen like an app, with its own icon.
