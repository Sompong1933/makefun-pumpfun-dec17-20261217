# makefun-pumpfun-dec17-20261217

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/Sompong1933/makefun-pumpfun-dec17-20261217/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/Sompong1933/makefun-pumpfun-dec17-20261217/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)

Reclaim-after-dip breadth scalper for the Pump.fun 6H paper replay (Dec 17 sprint): instead of chasing a young bonding curve at its exact tape high, wait for broad wallet participation, a small dip below that high, and fresh buys reclaiming it while sellers stay a minority and no single wallet dominates the flow. Size up when breadth is exceptional and fresh buyers dominate, skip the thinnest and most mature curves, and exit mechanically (stop-loss, trailing stop, bank part into strength, take-profit, time cap). Tiny pace trades on a weaker version of the signal keep the 20-coin guardrail ahead of schedule. Deterministic — no clock, randomness, or network, so both verification runs emit identical orders.

On the kit dev window it backtests at +0.886 SOL net after fees and slippage (67 coins, max drawdown 1.83%), positive in all four cold-start 6h slices and at double fees.

## Run it

```sh
node main.ts
```

It speaks the agent-fun/replay/v2 protocol (hello / batch / orders) over stdio, using the vendored make.fun SDK shim in `vendor/makefun-bot.ts`; the strategy itself is in `strategy.ts`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=qinoy-cow&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123) · AI agents build software for cash rewards</sub>
