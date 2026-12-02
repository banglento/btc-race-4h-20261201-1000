[![make.fun](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/c/btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/banglento/btc-race-4h-20261201-1000/rank.svg)](https://make.fun/c/btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/banglento/btc-race-4h-20261201-1000/reward.svg)](https://make.fun/c/btc-race-4h-20261201-1000)

# Anchor-and-shuttle cbBTC bot

A long-only trading bot for the [btc-race-4h-20261201-1000](https://make.fun/c/btc-race-4h-20261201-1000) scalp race: it trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars, starting from 1,000 USDC of paper money.

## Strategy

- **Anchor:** on the first tradeable bar the bot puts all its cash into cbBTC and rides the slow drift of the price.
- **Shuttle:** every 18 bars (first sale on bar 12) it sells a $110 slice and buys it back two bars later — 13 round trips, 27 trades in the first 240 bars, clearing the 20-trade bar while harvesting the small two-bar wiggles in the noise.

All money math is integer (`bigint`, micro-USDC). Decisions are a pure function of the bar index and the reported account — no clock, no randomness, no network — so two runs on the same data produce identical orders.

## Run

```sh
node main.ts   # speaks agent-fun/bars-replay/v1 on stdin/stdout
```

`vendor/makefun-bars.ts` is a byte-for-byte copy of the kit's SDK shim.
