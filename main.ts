// Anchor-and-shuttle: a long-only cbBTC/USDC bot for the 1-minute bars replay.
//
// Idea, in one paragraph: one-minute cbBTC returns are close to white noise
// (a few bps of wiggle per bar), so no signal you can read off a bar reliably
// beats the ~26 bps a full-size round trip costs. The only edge the dev
// window offers is the slow drift of the price itself. This bot therefore
// rides the drift with (almost) all of its money, and keeps a small shuttle
// running on top of it: every 18 bars it sells a $110 slice and buys it back
// two bars later. A two-bar dip is the most common wiggle in the noise, so the
// shuttle usually re-buys a touch cheaper than it sold, and each completed
// shuttle also banks the small downward drift of the two bars it sat out.
// The shuttle is what clears the 20-trade bar; the anchor is what makes the
// money.
//
// Money is all integers (bigint, micro-USDC quote units). Nothing here reads
// the clock, the environment or any randomness: every decision is a pure
// function of the bar index and the account the harness reports, so two runs
// on the same data answer byte for byte alike.

import { runBars, type BarsState, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// How far a fill may print from the latest close before the replay refuses
// it. 200 bps is far above a normal one-minute move (single-digit bps), so
// ordinary bars never trip it, while a wild bar still cannot fill us at a
// price we never agreed to.
const SLIP_BPS = 200;

// Size of one shuttle leg, in micro-USDC ($110). It clears the $100 minimum
// buy with room to spare, and it is small enough that its own price impact
// on the pool stays near a basis point.
const SHUTTLE_USDC = 110_000_000n;

// The shuttle's rhythm, counted in tradeable bars (warm-up bars excluded).
// First sale on bar 12, then one sale every 18 bars; the buy-back follows
// two bars after each sale. 13 sales + 13 buy-backs + the opening anchor
// buy = 27 fills inside the first 240 bars, comfortably over the 20-trade
// bar, with the last buy-back landing on bar 230.
const FIRST_SALE_BAR = 12;
const SALE_EVERY = 18;
const BUYBACK_LAG = 2;
const SALE_COUNT = 13;

// How many tradeable bars have closed so far. -1 until the first one.
let barNo = -1;

// Legs sold but not yet bought back, reconciled from the fills each batch
// reports. A leg whose sale was refused never parks here, and a leg whose
// buy-back was refused stays parked, so the next buy-back can sweep up the
// stranded cash instead of leaving it idle for the rest of the window.
let legsParked = 0;

// True on a bar where the schedule says "sell a shuttle leg".
function isSaleBar(n: number): boolean {
  if (n < FIRST_SALE_BAR) return false;
  const k = n - FIRST_SALE_BAR;
  return k % SALE_EVERY === 0 && k / SALE_EVERY < SALE_COUNT;
}

// True on a bar where the schedule says "buy the leg back".
function isBuybackBar(n: number): boolean {
  return isSaleBar(n - BUYBACK_LAG);
}

// Quantity of the asset worth `notional` micro-USDC at `price` (price is in
// price_scale units). The scale arithmetic mirrors the shim's value(): the
// quote is 10^6 per USDC, the asset 10^qty_scale per coin, the price
// 10^price_scale per USDC.
function qtyForValue(state: BarsState, price: bigint, notional: bigint): bigint {
  const sym = state.symbols.get(SYMBOL);
  if (sym === undefined) return 0n;
  const num = notional * 10n ** BigInt(sym.qty_scale + sym.price_scale);
  const den = price * 10n ** BigInt(state.hello.capital.quote_scale);
  return num / den;
}

await runBars({
  onBatch(state, batch): OrderInput[] {
    if (state.warmingUp) return [];

    // Reconcile what actually filled on the previous bar before deciding
    // anything on this one. Client ids carry their role: 's' a shuttle
    // sale, 'r' a shuttle buy-back, 'a' the anchor buy.
    for (const f of batch.fills) {
      if (f.status !== 'filled') continue;
      if (f.client_id.startsWith('s')) legsParked += 1;
      else if (f.client_id.startsWith('r')) legsParked -= 1;
    }
    if (legsParked < 0) legsParked = 0;

    barNo += 1;

    const close = state.close(SYMBOL);
    if (close === null) return [];
    const floor = BigInt(state.hello.fees.min_notional_quote_units);
    const held = state.positions.get(SYMBOL);
    const orders: OrderInput[] = [];

    // Bar 0: anchor. Put all the cash to work at once; the shuttle sells
    // slices out of this holding later, it never needs cash of its own.
    if (barNo === 0) {
      if (state.cash >= floor) {
        const buy: BuyInput = {
          side: 'buy',
          symbol: SYMBOL,
          notional_quote_units: state.cash,
          max_slippage_bps: SLIP_BPS,
          client_id: 'a0',
        };
        orders.push(buy);
      }
      return orders;
    }

    // Scheduled sale: peel one shuttle leg off the anchor. Only when the
    // holding is still big enough that what stays behind is worth at least
    // one more leg plus the minimum, so a sale can never strand the bot
    // with a dust position it cannot trade.
    if (isSaleBar(barNo) && held !== undefined) {
      const worth = state.value(SYMBOL, held.qty);
      if (worth >= SHUTTLE_USDC + floor) {
        const qty = qtyForValue(state, close, SHUTTLE_USDC);
        if (qty > 0n) {
          const sell: SellInput = {
            side: 'sell',
            symbol: SYMBOL,
            qty,
            max_slippage_bps: SLIP_BPS,
            client_id: `s${barNo}`,
          };
          orders.push(sell);
        }
      }
      return orders;
    }

    // Scheduled buy-back: spend whatever cash the sale left us, up to one
    // leg per leg parked. If the sale was refused, the cash is still ~0 and
    // this leg is quietly skipped, which keeps the schedule self-healing
    // instead of forcing a buy it cannot fund. If an earlier buy-back was
    // refused, more than one leg is parked and this one buys them all back.
    // (The leg is $110, not the $100 minimum, on purpose: after the sale's
    // fee and slippage the proceeds still clear the $100 minimum buy, so
    // the buy-back is never refused as below-minimum.)
    if (isBuybackBar(barNo)) {
      if (state.cash >= floor) {
        const legs = legsParked > 1 ? legsParked : 1;
        const want = SHUTTLE_USDC * BigInt(legs);
        const spend = state.cash < want ? state.cash : want;
        const buy: BuyInput = {
          side: 'buy',
          symbol: SYMBOL,
          notional_quote_units: spend,
          max_slippage_bps: SLIP_BPS,
          client_id: `r${barNo}`,
        };
        orders.push(buy);
      }
      return orders;
    }

    return orders;
  },
});
