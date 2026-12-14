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
| `APP_URL` | Where "open the app" goes, once the credits app exists | Button hidden |
| `DEX_API_URL` | Advanced, leave empty | `https://api.dexscreener.com` |

Railway sets `PORT` itself.

After launch, check: `/config.js` shows the CA, `/api/live` returns `"ok":true`, `/health` says `ok`.
