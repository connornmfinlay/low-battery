# Low Battery

An electric scooter game for your phone. Ride the seafront, squeeze past traffic and find the next battery before yours runs out.

**[Play it](https://connornmfinlay.github.io/low-battery/play/)** · [Website](https://connornmfinlay.github.io/low-battery/) · [More of my projects](https://connornmfinlay.github.io/)

![Riding past the beach at sunset](public/media/wide.jpg)

- Runs in the browser on phones and computers, upright or sideways
- Installs to the home screen and works with no internet
- Ramps, boost pads, coin magnets, puddles, barriers to hop and gulls to scatter
- Sunset, night and rain, with reflections in the wet road, sun rays, glow and speed blur
- Weekly and all-time leaderboard with just a nickname, no account. Rides made offline are sent later
- Lowers its own graphics on slower phones
- All models, textures, sound and music are made in code. The only downloaded asset is the Rubik font

## Controls

| | Touch | Keyboard |
|---|---|---|
| Steer | Drag anywhere | Left and right |
| Hop | Swipe up | Space |
| Brake, wins back charge | Hold Brake | Down |
| Boost | Hold Boost | Up |

## Run it

    npm install
    npm run dev            # play it at the address shown
    npm run build          # website, game and the single-file version, in dist/
    npm test               # game rules, including 60 rides by a robot rider
    npm run test:browser   # plays the build in Chrome with touch, then with no internet

`node tools/film.mjs` records the website's pictures and video from the game.

## How it is put together

| File | What it does |
|---|---|
| `src/sim.ts` | The rules. No graphics or browser code, so it can be tested alone |
| `src/world.ts` | The street, sea, sky, weather and time of day |
| `src/materials.ts` | Shared surface code: the bending street, street lights, wet road, windows |
| `src/actors.ts` | The scooter, rider, traffic and pickups |
| `src/post.ts` | Glow, sun rays, blur, reflections and quality levels |
| `src/audio.ts` | Sound effects and music |
| `src/bot.ts` | The robot rider seen behind the menu |

## Leaderboard

`server/` is a small Cloudflare Worker with a D1 database. Each phone makes a random code, and the server keeps only a hash of it with the nickname, score, distance and time. It stores no addresses or other personal details, and players can remove themselves. Scores the game could not produce are refused, but the game runs on the player's phone, so a determined cheat can still send a believable one.

    npx wrangler@4 deploy --config server/wrangler.toml
    npx wrangler@4 d1 execute low-battery-scores --remote --config server/wrangler.toml --command "DELETE FROM scores WHERE name = 'Someone'"

`npm run dev` and the tests run the same code with a database in memory.

Built with [three.js](https://threejs.org), TypeScript and Vite. MIT licence.
