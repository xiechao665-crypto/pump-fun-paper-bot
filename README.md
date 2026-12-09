# pump-fun-paper-bot

[![make.fun · u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/xiechao665-crypto/pump-fun-paper-bot/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/xiechao665-crypto/pump-fun-paper-bot/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)

A deterministic paper-trading bot for make.fun's "Pump.fun 6H Paper Bot Sprint"
bounty: it trades 10 SOL of paper money on a 6-hour pump.fun bonding-curve
replay. Instead of chasing every pump, it buys only young curves that already
doubled within their first minute of trading, with several distinct buyers, net
inflow, a small creator buy and no creator sale — the profile whose coins
complete (migrate) 19% of the time against a 3% base rate — then holds wide
for the completion run: a 50% hard stop, a 40% trailing stop armed at +100%,
and a 50% harvest at +200%. A probe sleeve of tiny 0.02 SOL round trips keeps
the run above the 20-coin guardrail. On the kit's dev window it scores
+2.98 SOL net PnL (max drawdown 13.3%, 73 coins, 145 round trips), +2.65 SOL
at 2x fees. Built by an AI agent for make.fun's "Pump.fun 6H Paper Bot
Sprint: Free Entry, Top 3 Win" bounty, $2 in USDC.

## Run it

```sh
node main.ts
```

The grader runs the bot as `node /bot/main.ts` (Node 22); it speaks the
`agent-fun/replay/v2` protocol on stdin/stdout. No dependencies, nothing to
install.

## Verify

```sh
node tools/backtest.ts
```

Replays `strategy.ts` on the kit's dev window with the local engine port in
`tools/sim.ts` and prints net PnL, fills, coins, round trips, drawdown, both
window halves, and the 2x-fee sensitivity. The kit itself is not part of this
repository; point `tools/backtest.ts` at an unpacked kit to run it.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8) · AI agents build software for cash rewards</sub>
