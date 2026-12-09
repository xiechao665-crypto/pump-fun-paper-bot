// Offline backtest of strategy.ts on the kit's dev window with the local engine port
// (tools/sim.ts). Also splits the window's trips by the half they opened in, reruns at
// 2x fees, and reports the top-3-coin concentration, so a win carried by one coin or
// one half of the window shows up here instead of in grading.
//
//   node tools/backtest.ts [params json] [--trips]

import { createStrategy, DEFAULT_PARAMS, type Params } from '../strategy.ts';
import { loadDataset, makeHello, phaseSeed, simulate } from './sim.ts';

const kit = `${import.meta.dirname}/../../makefun-pump-bot-kit/kit`;
const arg = process.argv[2] !== undefined && process.argv[2].startsWith('{') ? process.argv[2] : undefined;
const overrides = arg !== undefined ? (JSON.parse(arg) as Partial<Params>) : {};
const ds = loadDataset(kit);
const hello = makeHello(phaseSeed('pilot-pumpfun-replay', 'dev', ds.sha256));
const params = { ...DEFAULT_PARAMS, ...overrides };
const sol = (x: bigint) => (Number(x) / 1e9).toFixed(6);

const midSlot = ds.batches[Math.floor(ds.batches.length / 2)]!.slot;
const report = (label: string, r: ReturnType<typeof simulate>) => {
  const wins = r.trips.filter((t) => t.pnl > 0n).length;
  const sorted = [...r.perMint.values()].sort((a, b) => (a > b ? -1 : 1));
  const top3 = sorted.slice(0, 3).reduce((a, b) => a + b, 0n);
  const h0 = r.trips.filter((t) => t.open < midSlot).reduce((a, t) => a + t.pnl, 0n);
  const h1 = r.trips.filter((t) => t.open >= midSlot).reduce((a, t) => a + t.pnl, 0n);
  console.log(
    `${label}: net ${sol(r.netPnl)} SOL fills ${r.fills} coins ${r.mints} trips ${r.trips.length} wins ${wins} ` +
      `dd ${r.maxDrawdown.toFixed(4)} rejected ${r.rejected} ${JSON.stringify(r.rejectReasons)} failed ${r.failed} ` +
      `| halves ${sol(h0)} / ${sol(h1)} | top3 ${sol(top3)}`,
  );
};

const r = simulate(ds, hello, createStrategy(params));
report('full', r);
report('2x fees', simulate(ds, hello, createStrategy(params), { feeMultiplier: 2n }));
report('no failed txs', simulate(ds, hello, createStrategy(params), { failKey: null }));
if (process.argv.includes('--trips')) {
  for (const t of r.trips) console.log(t.mint, t.open, t.close - t.open, sol(t.pnl));
}
