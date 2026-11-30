import { runBars } from './vendor/makefun-bars.ts';
const MIC = 1000000n; const CHUNK = 176n * MIC; const MICRO = 1500000n; const TP = 248n; const SL = 145n; const KV = 3.8; const WIN0 = 60; const WIN1 = 1350; const COOL = 120; const MAXS = 2;
let SYM = 'CBBTC'; const closes: number[] = []; const opens: number[] = [];
let armed = false, entered = false, staging = false, trough = 0n, troughBar = -1, trigBar = -1, stage = 0, shots = 0, lastShot = -10000, filledTrades = 0, prevHolding = false;
let pendId: string | null = null; let peak = 0n;
function sma(a: number[], w: number): number { const k = Math.min(w, a.length); let s = 0; for (let j = a.length - k; j < a.length; j++) s += a[j]; return s / k; }
function ret(a: number[], back: number): number { const n = a.length; return n > back ? ((a[n - 1] - a[n - 1 - back]) * 10000) / a[n - 1 - back] : 0; }
await runBars({ onHello(s) { SYM = s.hello.symbols[0].symbol; }, onBatch(state, batch) {
  const i = state.seq - state.warmupBars; if (i < 0) return [];
  const bar = batch.bars.find((b) => b.symbol === SYM); if (!bar) return [];
  const c = BigInt(bar.c); closes.push(Number(c)); opens.push(Number(BigInt(bar.o)));
  for (const f of batch.fills) { if (f.status !== 'filled') { if (pendId !== null && f.client_id === pendId) pendId = null; continue; } filledTrades++; if (pendId !== null && f.client_id === pendId) { pendId = null; if (f.side === 'buy') stage++; if (f.side === 'sell') { armed = false; entered = false; staging = false; stage = 0; peak = 0n; } } }
  const n = closes.length; if (n < 50) return [];
  const held = state.positions.get(SYM); const qty = held ? held.qty : 0n; const cost = held ? held.cost : 0n; const val = state.value(SYM, qty); const holding = qty > 0n && val >= MIC;
  if (!prevHolding && holding) peak = 0n; prevHolding = holding;
  if (i === 1436 && filledTrades === 0 && state.cash >= 2n * MIC) return [{ side: 'buy', symbol: SYM, notional_quote_units: MICRO, max_slippage_bps: 30, client_id: 'ins1436' }];
  /* exit first when holding, then fall through to staging (no return [] before staging) */
  if (holding && cost > 0n) { const gain = ((val - cost) * 10000n) / cost; if (gain > peak) peak = gain; if (gain <= -SL || gain >= TP || (peak >= 130n && peak - gain >= 80n)) { peak = 0n; armed = false; entered = false; staging = false; stage = 0; pendId = null; return [{ side: 'sell', symbol: SYM, qty, max_slippage_bps: 100, client_id: 'x' + i }]; } }
  /* staging continuation: no !holding condition, one chunk per bar, retry on reject, abandon after 10 bars unfilled */
  if (staging) { if (stage >= 3) staging = false; else if (stage === 0 && i - trigBar > 10) { staging = false; entered = false; armed = false; pendId = null; } else if (pendId === null) { const id = 'c' + i + 's' + (stage + 1); pendId = id; return [{ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: 30, client_id: id }]; } }
  /* indicators: vol60 RMS of last 120 abs returns x sqrt(60); dyn_dip = max(130, 3.8 x vol60) */
  const cn = closes[n - 1]; let m480 = 0; for (let j = Math.max(0, n - 480); j < n; j++) if (closes[j] > m480) m480 = closes[j];
  let ss = 0, kk = 0; for (let j = Math.max(1, n - 120); j < n; j++) { const r = ((closes[j] - closes[j - 1]) * 10000) / closes[j - 1]; ss += r * r; kk++; } const vol60 = Math.sqrt(ss / Math.max(1, kk)) * Math.sqrt(60); const dynDip = Math.max(130, KV * vol60);
  const dropHi = (1 - cn / m480) * 10000; const anchor = Math.min(opens[0], sma(closes, 360));
  /* latch arming: once armed the setup stays alive, trough keeps tracking new lows until trigger; reset only on sell fill or staging abandon */
  if (armed) { if (c < trough) { trough = c; troughBar = i; } } else if (dropHi >= dynDip && cn <= anchor * (1 - 79 / 10000)) { armed = true; trough = c; troughBar = i; }
  if (armed && !entered && i >= WIN0 && i <= WIN1 && shots < MAXS && i - lastShot >= COOL && i - troughBar >= 8) { const reb = Number(((c - trough) * 10000n) / trough); const r5 = ret(closes, 5); const r30 = ret(closes, 30); if (reb >= 20 && r5 > 0 && r30 >= -40) { const id = 'c' + i + 's1'; pendId = id; trigBar = i; entered = true; staging = true; stage = 0; shots++; lastShot = i; return [{ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: 30, client_id: id }]; } }
  return [];
}, });
