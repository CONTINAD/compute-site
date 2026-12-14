# Compute: Railway variables

Set these on the Compute service in Railway. Empty is fine before launch: the site shows "CA drops at launch" and simulated numbers.

| Variable | What it is | If empty |
|---|---|---|
| `COIN_CA` | The coin's contract address. Setting it flips the site live: preview labels go, real trades and fees show, Buy and Chart links point at the coin | Pre-launch mode |
| `BUY_URL` | Where Buy goes | `https://pump.fun/coin/<COIN_CA>` |
| `CHART_URL` | Chart link | DexScreener page for the coin |
| `X_URL` | X link (https only) | Hidden |
| `TELEGRAM_URL` | Telegram link | Hidden |
| `DISCORD_URL` | Discord invite | Hidden |
| `FEE_WALLET` | The wallet that receives the creator fees. Shown in the FAQ with a Solscan link, as the site promises | FAQ says it drops with the contract |
| `APP_URL` | Where "open the app" goes. Set it to `/app` (the credits app is built into this service) | Button hidden |
| `DEX_API_URL` | Advanced, leave empty | `https://api.dexscreener.com` |

Railway sets `PORT` itself.

## Credits app (`/app`) and database

Add a **Postgres** service to the Compute project first. The app creates its own tables on start.

| Variable | What it is | If empty |
|---|---|---|
| `DATABASE_URL` | Reference the Postgres service: `${{Postgres.DATABASE_URL}}` | Falls back to a file that is wiped on every redeploy. Do not launch without it |
| `ADMIN_TOKEN` | A random string, 16+ characters. Lets you pause the app, force a split or log a fee claim | Admin routes off |
| `SOLANA_RPC_URL` | A paid RPC (Helius etc.). Used for the hourly holder snapshot | Public RPC, which rate-limits holder scans |
| `EXCLUDED_WALLETS` | Comma-separated wallets that get no credits (your dev wallet, team, LP). Bonding curve and pool accounts are excluded automatically | None excluded |
| `ENGINE_LIVE` | Leave unset. Test mode: 200 test credits a day, stand-in outputs, no AI spend. Set `true` only after the keys below are in | Test mode |
| `FAL_KEY` | Image/video provider key (fal.ai). Only read when live | Image/video off when live |
| `VIDEO_MODEL` | fal video model id. Only read when live | Video off when live |
| `CHAT_API_KEY` | Chat provider key (OpenRouter by default). Only read when live | Chat off when live |
| `CHAT_MODEL` | Chat model id. Only read when live | Chat off when live |
| `MAX_HOURLY_BUDGET_USD` | Hard cap on AI spend per hour | No extra cap |
| `SPEND_SHARE` | Share of logged fee claims that becomes credits (0 to 1). Set lower to keep some fees | `1` (all of it) |

Optional tuning: `TEST_CREDITS` (200), `COST_IMAGE` (4), `COST_VIDEO` (150), `COST_CHAT` (1), `LIMIT_IMAGE_PER_HOUR` (30), `LIMIT_VIDEO_PER_HOUR` (3), `LIMIT_CHAT_PER_HOUR` (60), `GRANT_TTL_HOURS` (24).

After launch, check: `/config.js` shows the CA, `/api/live` returns `"ok":true`, `/health` says `ok`, the Railway log says `storage: postgres`, and `/app` loads and signs in.
