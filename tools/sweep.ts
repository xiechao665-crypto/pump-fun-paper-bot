// Coarse coordinate sweep over strategy params on the dev window (local only).
// Loads the dataset once, then runs each variant and prints one compact row:
// net PnL, halves, win rate, avg win/loss per trip, coins, dd, top-3 share.
// Usage: node tools/sweep.ts '<json array of param overrides>' [--top N]

import { createStrategy, DEFAULT_PARAMS, type Params } from '../strategy.ts';
import { loadDataset, makeHello, phaseSeed, simulate } from './sim.ts';

const kit = `${import.meta.dirname}/../../makefun-pump-bot-kit/kit`;
const variants = JSON.parse(process.argv[2] ?? '[]') as Partial<Params>[];
const top = Number(process.argv[3] === '--top' ? process.argv[4] : '1000');
const ds = loadDataset(kit);
const hello = makeHello(phaseSeed('pilot-pumpfun-replay', 'dev', ds.sha256));
const midSlot = ds.batches[Math.floor(ds.batches.length / 2)]!.slot;
const sol = (x: bigint) => Number(x) / 1e9;

const rows: { label: string; net: number; h0: number; h1: number; wr: number; aw: number; al: number; coins: number; dd: number; top3: number }[] = [];
for (const v of variants) {
  const params = { ...DEFAULT_PARAMS, ...v };
  const r = simulate(ds, hello, createStrategy(params));
  const wins = r.trips.filter((t) => t.pnl > 0n);
  const losses = r.trips.filter((t) => t.pnl <= 0n);
  const sorted = [...r.perMint.values()].sort((a, b) => (a > b ? -1 : 1));
  const top3 = sorted.slice(0, 3).reduce((a, b) => a + b, 0n);
  rows.push({
    label: JSON.stringify(v),
    net: sol(r.netPnl),
    h0: sol(r.trips.filter((t) => t.open < midSlot).reduce((a, t) => a + t.pnl, 0n)),
    h1: sol(r.trips.filter((t) => t.open >= midSlot).reduce((a, t) => a + t.pnl, 0n)),
    wr: r.trips.length ? wins.length / r.trips.length : 0,
    aw: wins.length ? sol(wins.reduce((a, t) => a + t.pnl, 0n)) / wins.length : 0,
    al: losses.length ? sol(losses.reduce((a, t) => a + t.pnl, 0n)) / losses.length : 0,
    coins: r.mints,
    dd: r.maxDrawdown,
    top3: sol(top3),
  });
}
rows.sort((a, b) => b.net - a.net);
for (const r of rows.slice(0, top)) {
  console.log(
    `net ${r.net.toFixed(3).padStart(7)} [${r.h0.toFixed(3)} ${r.h1.toFixed(3)}] wr ${(r.wr * 100).toFixed(0).padStart(3)}% ` +
      `avgW ${r.aw.toFixed(4)} avgL ${r.al.toFixed(4)} coins ${String(r.coins).padStart(3)} dd ${r.dd.toFixed(3)} top3 ${r.top3.toFixed(3)}  ${r.label}`,
  );
}
console.log(`${variants.length} variants`);
