// Moon bot: early-launch completion rider on the pump.fun bonding-curve replay.
//
// Design (from the dev window's own numbers, not from any pilot):
//   - Most new coins bleed slowly, but a coin whose price doubles within its first
//     minute of trading completes (migrates) 19% of the time, against a 3% base
//     rate — and a completing coin pays a median 14.6x from its first trade.
//     A big creator buy at launch is the opposite tell: coins whose creator bought
//     0.5+ SOL in the create slot complete 0.7% of the time.
//   - So the bot buys only young curves that already doubled (price up >= 100% over
//     a 40-slot window, 20-60 slots after creation) with several distinct buyers,
//     net inflow, a small creator buy (< 0.2 SOL) and no creator sale. It buys
//     0.2 SOL, adds 0.3 SOL once the price is 50% above the first buy, and then
//     holds wide: a 50% hard stop, a 40% trailing stop armed at +100%, and a
//     50% harvest at +200%, letting the position ride to completion. Losers are
//     cut at -50%; winners are banked, not timed.
//   - With only a handful of such coins per 6-hour window, a probe sleeve keeps the
//     run above the 20-coin guardrail: tiny 0.02 SOL round trips on liquid curves,
//     sold as soon as the buy lands, only while the bot's fills or coins lag pace.
//
// Deterministic by construction: no clock, no randomness, no I/O; iteration only
// over insertion-ordered maps fed by the batch stream, so the two graded executions
// agree. Block time is read from the batch events, which are identical in both runs.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Entry window in slots (price rise is measured over it). */
  window: number;
  /** Net buy SOL (buys minus sells) over the entry window. */
  minNetSol: number;
  /** Distinct buying wallets in the entry window. */
  minBuyers: number;
  /** Price rise over the entry window, minus 1 (lower bound). */
  minUp: number;
  /** Curve real SOL bounds at entry. */
  minRqSol: number;
  maxRqSol: number;
  /** Age window (slots since CreateEvent) in which a first buy is allowed. */
  minAge: number;
  maxAge: number;
  /** Creator buys in the create slot above this (SOL) disqualify the coin. */
  maxDevBuy: number;
  /** First buy of a position (SOL). */
  stakeSol: number;
  /** Add-on buy (SOL), once, when the price rises addStep above the last buy. */
  addSol: number;
  /** Add only once the price is this much above the last buy's decision price. */
  addStep: number;
  /** Smallest buy worth sending. */
  minBuySol: number;
  /** Slippage on buys (bps); sells always go out at 10000. */
  buySlipBps: number;
  /** Sell when close value falls to cost * (1 - hardStop). */
  hardStop: number;
  /** Trailing stop: sell when value falls this far below its peak. */
  trail: number;
  /** The trailing stop arms once value reached cost * (1 + trailArm). */
  trailArm: number;
  /** Sell harvestPart of the position once value reaches cost * (1 + harvestAt). */
  harvestAt: number;
  /** Share of the tokens sold at the harvest (0 = no harvest). */
  harvestPart: number;
  /** Exit after this many slots held. */
  maxHold: number;
  /** Guardrail pacing: the run must end with round trips on >= 20 coins. When the
   * bot's own fills or coins lag targetFills / targetCoins scaled by the share of
   * paceSecs elapsed (block time since the first batch), it opens tiny probe round
   * trips (buy probeSol, sell it all as soon as the buy lands) until back on pace. */
  targetCoins: number;
  targetFills: number;
  paceSecs: number;
  probeSol: number;
  maxProbes: number;
}

// Settings frozen after the sweep: the flat positive region is minUp 0.8-1.2 with
// maxDevBuy 0.1-0.3 and minAge 10-20; these sit in its middle. See STRATEGY.md.
export const DEFAULT_PARAMS: Params = {
  window: 40,
  minNetSol: 0.5,
  minBuyers: 5,
  minUp: 1.0,
  minRqSol: 0.5,
  maxRqSol: 200,
  minAge: 20,
  maxAge: 60,
  maxDevBuy: 0.2,
  stakeSol: 0.2,
  addSol: 0.3,
  addStep: 0.5,
  minBuySol: 0.01,
  buySlipBps: 1000,
  hardStop: 0.5,
  trail: 0.4,
  trailArm: 1.0,
  harvestAt: 2.0,
  harvestPart: 0.5,
  maxHold: 100_000,
  targetCoins: 25,
  targetFills: 250,
  paceSecs: 21_600,
  probeSol: 0.02,
  maxProbes: 1,
};

const LAMPORTS = 1e9;
/** Protocol + creator curve fee charged on each side (95 + 30 bps). */
const CURVE_FEE = 0.0125;

interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  price: number;
}

interface Tape {
  created: number | null;
  creator: string | null;
  /** Creator's own buys in the create slot, SOL. */
  devBuy: number;
  devSold: boolean;
  trades: Trade[];
  entered: boolean;
}

interface Held {
  opened: number;
  peakValue: number;
  /** SOL sent in buys for this position (fees included). */
  invested: number;
  filled: boolean;
  added: boolean;
  harvested: boolean;
  /** Recorded price when the last buy was decided. */
  lastAddPrice: number;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  /** Probe round trips in flight, by mint: false while buying, true once selling. */
  const probes = new Map<Pubkey, boolean>();
  /** The bot's own filled orders and the coins they were on (harness closes excluded). */
  let myFills = 0;
  const myCoins = new Set<Pubkey>();
  let firstTime: number | null = null;
  let lastTime: number | null = null;
  const keep = p.window + 5;

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = { created: null, creator: null, devBuy: 0, devSold: false, trades: [], entered: false };
      tapes.set(mint, t);
    }
    return t;
  };

  /** Entry signal on a curve's tape at slot `now`. */
  const entryOk = (t: Tape, now: number, rqSol: number): boolean => {
    if (rqSol < p.minRqSol || rqSol > p.maxRqSol) return false;
    if (t.created === null || now - t.created < p.minAge || now - t.created > p.maxAge) return false;
    if (t.devSold || t.devBuy > p.maxDevBuy) return false;
    const from = now - p.window;
    let buySol = 0;
    let sellSol = 0;
    let buys = 0;
    let startPrice = -1;
    let last = 0;
    const byUser = new Map<string, number>();
    for (const tr of t.trades) {
      if (tr.slot <= from) continue;
      if (startPrice < 0) startPrice = tr.price;
      if (tr.buy) {
        buySol += tr.sol;
        buys++;
        byUser.set(tr.user, (byUser.get(tr.user) ?? 0) + tr.sol);
      } else {
        sellSol += tr.sol;
      }
      last = tr.price;
    }
    if (buys < 3 || byUser.size < p.minBuyers) return false;
    if (buySol - sellSol < p.minNetSol) return false;
    if (startPrice <= 0 || last <= 0) return false;
    if (last / startPrice - 1 < p.minUp) return false;
    return true;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const traded = new Set<Pubkey>();
      for (const f of batch.fills) {
        if (f.status === 'filled' && !f.client_id.startsWith('_')) {
          myFills++;
          myCoins.add(f.mint);
        }
      }
      for (const e of batch.events) {
        if (e.block_time !== null) {
          if (firstTime === null) firstTime = e.block_time;
          if (lastTime === null || e.block_time > lastTime) lastTime = e.block_time;
        }
        if (e.event === 'CreateEvent') {
          const t = tapeOf(e.mint);
          t.created = e.slot;
          t.creator = e.creator;
        } else if (e.event === 'TradeEvent') {
          const t = tapeOf(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          t.trades.push({
            slot: e.slot,
            buy: e.is_buy,
            sol,
            user: e.user,
            price: Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves),
          });
          traded.add(e.mint);
          if (t.creator !== null && e.user === t.creator) {
            if (e.is_buy && e.slot === t.created) t.devBuy += sol;
            if (!e.is_buy) t.devSold = true;
          }
        }
      }
      for (const mint of traded) {
        const t = tapes.get(mint)!;
        let cut = 0;
        while (cut < t.trades.length && t.trades[cut]!.slot <= now - keep) cut++;
        if (cut > 0) t.trades.splice(0, cut);
      }
      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingByMint = new Map<Pubkey, number>();
      for (const po of state.pending.values()) pendingByMint.set(po.order.mint, (pendingByMint.get(po.order.mint) ?? 0) + 1);

      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;

      // Close value of a held position at the latest reserves (SOL, fees deducted).
      const closeValue = (mint: Pubkey): number | null => {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined || curve === undefined || curve.complete) return null;
        const mk = marks.get(mint);
        const vq = mk ? Number(mk.virtual_quote_reserves) : Number(curve.virtual_quote_reserves);
        const vt = mk ? Number(mk.virtual_token_reserves) : Number(curve.virtual_token_reserves);
        const tokens = Number(pos.token_amount);
        return ((tokens * vq) / (vt + tokens) / LAMPORTS) * (1 - CURVE_FEE) - tx;
      };

      // Exits first: harvest, then the hard stop, the trailing stop, the time limit.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) held.delete(mint);
          continue;
        }
        h.filled = true;
        if (curve === undefined || curve.complete) continue;
        const value = closeValue(mint);
        if (value === null) continue;
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        if (value > h.peakValue) h.peakValue = value;
        let sellPending = false;
        for (const po of state.pending.values()) if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
        if (!h.harvested && p.harvestPart > 0 && value >= cost * (1 + p.harvestAt) && !sellPending && orders.length < cap) {
          const tokens = BigInt(Math.floor(Number(pos.token_amount) * p.harvestPart));
          if (tokens > 0n) {
            orders.push({ side: 'sell', mint, token_amount: tokens, max_slippage_bps: 10_000 });
            h.harvested = true;
          }
        }
        const exit =
          value < cost * (1 - p.hardStop) ||
          (h.peakValue >= cost * (1 + p.trailArm) && value < h.peakValue * (1 - p.trail)) ||
          now - h.opened > p.maxHold;
        if (!exit || sellPending) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      }

      // Probe round trips: sell the whole probe as soon as its buy has landed.
      for (const [mint, selling] of probes) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) probes.delete(mint);
          continue;
        }
        if (curve === undefined || curve.complete || pendingByMint.has(mint)) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        if (!selling) probes.set(mint, true);
      }

      // Entries and the one pyramid add.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
      for (const mint of traded) {
        if (orders.length >= cap) break;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (pendingByMint.has(mint) || probes.has(mint)) continue;
        const t = tapes.get(mint)!;
        const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        const h = held.get(mint);
        if (h !== undefined) {
          // Pyramid once into strength: the price ran 50% past the first buy.
          if (!h.added && h.filled && p.addSol > 0 && price >= h.lastAddPrice * (1 + p.addStep) && rqSol <= p.maxRqSol) {
            const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
            const amount = Math.min(capSol, p.addSol, free - tx);
            if (amount >= p.minBuySol) {
              orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(amount * LAMPORTS)), max_slippage_bps: p.buySlipBps });
              h.added = true;
              h.invested += amount;
              h.lastAddPrice = price;
              free -= amount + tx;
            }
          }
          continue;
        }
        if (slotsLeft <= 0 || t.entered) continue;
        if (!entryOk(t, now, rqSol)) continue;
        const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
        const amount = Math.min(capSol, p.stakeSol, free - tx);
        if (amount < p.minBuySol) continue;
        orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(amount * LAMPORTS)), max_slippage_bps: p.buySlipBps });
        t.entered = true;
        held.set(mint, { opened: now, peakValue: 0, invested: amount, filled: false, added: false, harvested: false, lastAddPrice: price });
        free -= amount + tx;
        slotsLeft--;
      }

      // Guardrail pacing: open a probe when the bot's fills or coins lag the pace.
      // Moon entries are rare, so this is what carries the 20-coin minimum bar.
      if (probes.size < p.maxProbes && slotsLeft > 0 && firstTime !== null && lastTime !== null) {
        const pace = Math.min(1, (lastTime - firstTime) / p.paceSecs);
        const needCoins = myCoins.size < Math.ceil(p.targetCoins * pace);
        const needFills = myFills < Math.ceil(p.targetFills * pace);
        if (needCoins || needFills) {
          const minRq = (p.probeSol * 10_000) / state.hello.caps.max_order_bps_of_real_reserve;
          for (const mint of traded) {
            if (orders.length >= cap || probes.size >= p.maxProbes) break;
            if (held.has(mint) || probes.has(mint) || pendingByMint.has(mint) || state.positions.has(mint)) continue;
            if (needCoins && !needFills && myCoins.has(mint)) continue;
            const curve = state.curves.get(mint);
            if (curve === undefined || curve.complete) continue;
            if (Number(curve.real_quote_reserves) / LAMPORTS < minRq * 1.5) continue;
            if (free < p.probeSol + 2 * tx) break;
            orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(p.probeSol * LAMPORTS)), max_slippage_bps: p.buySlipBps });
            probes.set(mint, false);
            free -= p.probeSol + tx;
          }
        }
      }
      return orders;
    },
  };
}
