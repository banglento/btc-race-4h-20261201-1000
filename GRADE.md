# Local dev-window grade (kit btc-race-4h-20261201-1000, dev 1440 bars)

Graded with `node cli/makefun.mjs grade-local --kit . --bot <repo> --driver process --worktree`
from the kit directory. Two runs, action logs match (deterministic).

- Net PnL (dev): **+$23.785062**
- Trades: **27** (1 anchor buy + 13 shuttle sales + 13 buy-backs, all inside the
  first 240 bars; 0 rejected)
- Max drawdown: **3.33%** (limit 25%)
- Return: +2.38%, Sharpe 0.0221
- Fees paid: $1.953124
- Net PnL at 2x fees: **+$21.800390** (still comfortably positive)
- Guardrails: compliant (trades_ok, drawdown_ok)

Reference on the same window: buy-and-hold +$25.32 (1 trade, fails the
20-trade bar), momentum +$19.38 (1 trade). The shuttle costs ~$1.53 vs
pure hold on this window but is what clears the 20-trade bar.

Dev gate: PASS (net PnL > 0 with a wide margin).
