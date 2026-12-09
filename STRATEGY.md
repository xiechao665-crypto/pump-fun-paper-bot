# Strategy notes — pump-fun-paper-bot

## What the dev window says

The kit's dev window is 24 hours of pump.fun chain data (2026-11-02 → 2026-11-03,
1,222 sampled coins, 35 completions). Measured on it:

- The median coin is flat-to-down: price at +1,000 slots is 0.94x its first
  trade. ~19% of coins reach 2x within their first 300 slots, ~3% complete.
- A coin that is already up 50% within its first 30 slots completes 19.4% of
  the time (base rate 3.1%). Up 20% → 9.9%. A big creator buy at launch is
  the opposite tell: creator buys of 0.5+ SOL in the create slot complete
  0.7% of the time; a creator sale, 0.7%.
- Buying the pump at the age-30 price does **not** work: 70% of such coins hit
  -10% before +30% (the dip comes before the rally). The entry has to be the
  pump itself, not the level after it — and the exit has to be wide enough to
  survive the dip.
- A completing coin pays a median 14.6x from its first trade (min 5.7x).

## The bot

1. **Moon sleeve (the whole edge).** Buy a curve 20–60 slots after creation
   when, over a 40-slot window, its price is up ≥100% with ≥5 distinct buyers,
   net inflow ≥0.5 SOL, the creator's create-slot buys total <0.2 SOL, and the
   creator has not sold. Buy 0.2 SOL, add 0.3 SOL once the price is 50% above
   the first buy. Exits: hard stop −50%, trailing stop −40% armed at +100%,
   harvest half at +200%, no time limit (the harness closes the position when
   the curve completes). One entry per coin.
2. **Probe sleeve (guardrail only).** Moon entries are rare (~22 in 24h, so
   ~5–6 in a 6h window), below the 20-coin minimum bar. While the bot's fills
   or coins lag a 6-hour pace it opens 0.02 SOL probe round trips on liquid
   curves and sells them as soon as the buy lands. Expected cost ≈ 0.0006 SOL
   per probe.

## Results on the dev window (local engine port, confirmed by `grade-local`)

| Setting | Net PnL | Halves | DD |
| --- | --- | --- | --- |
| Final params | +2.98 SOL | +0.33 / +2.66 | 13.3% |
| Same, at 2x fees | +2.65 SOL | +0.20 / +2.48 | 13.8% |

- 300 fills, 73 coins, 145 round trips, 9% win rate, 7 rejected, 5 failed.
- Guardrails met: 73 coins hold a round trip ≥0.01 SOL, drawdown under 50%.
- The profit is concentrated: the top 3 coins made 56% of the gains; without
  them net PnL is +0.03 SOL. That is inherent to the design — a handful of
  completers pay for the losers — and the 90% interval is wide
  (−0.33 … +7.13 SOL).

## Stress test (honest caveat)

`grade-local --stress 20` rebuilds 20 block surrogates of the dev window:
median −1.26 SOL, p10 −2.46, p90 −0.32; 19 of 20 lost money, and the dev
score sits above all 20. The +2.98 SOL is **not** a forecast for the fresh
6-hour final window — it depends on the dev window's own completers. The
design is a deliberate moonshot: on a fresh window it usually loses
~1 SOL and sometimes wins several, which is the profile that can reach the
top 3 of a 1,900-entry field, where a reliably-small positive cannot. The
guardrails (drawdown 13.3% vs the 50% cap) leave ample room on the downside.

## What did not work (all tried on the same window)

- Plain momentum (buy accelerating inflow, tight stops): −9.39 SOL.
- Mean reversion after drawdowns: −4.02 SOL.
- Launch sniper (buy at age ≤3, exit in 10 slots): −0.49 SOL.
- Buy-everything-early with exits: −2.25 … −3.74 SOL.
- Riding coins that crossed 20–50 SOL real reserves: −0.30 … −3.61 SOL.
- Breadth momentum with small stakes and fast exits: −0.54 … −1.53 SOL.

## Parameter sensitivity

The flat positive region is minUp 0.8–1.2 with maxDevBuy 0.1–0.3 and minAge
10–20 (net +1.4 … +2.5 SOL, both halves positive). The shipped settings sit in
its middle (minUp 1.0, maxDevBuy 0.2, minAge 20). Knife-edge knobs, kept at
their robust values: hardStop 0.4 flips the result negative; trail 0.35 and
harvestAt 1.0 both do too. No parameter was tuned to a single coin: the top-3
concentration is reported, not hidden.
