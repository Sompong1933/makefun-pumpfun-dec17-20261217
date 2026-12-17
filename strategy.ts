// Reclaim-after-dip breadth scalper for the Dec 17 pump.fun 6h replay.
//
// Idea: instead of chasing a curve at its exact tape high, wait for a
// young bonding curve with broad wallet participation to dip a few
// percent off that high and then print fresh buys that reclaim most
// of the dip. The reclaim print, arriving while sellers stay a
// minority and no single wallet dominates the flow, marks demand that
// survived a shakeout rather than first-wave excitement. Entries are
// sized by breadth quality, exits are purely mechanical (stop-loss,
// trailing stop, partial bank into strength, take-profit, time cap),
// and small pace trades on a diluted signal keep the distinct-coin
// guardrail (at least 20 coins, round trips of at least 0.01 SOL)
// ahead of schedule.
//
// Deterministic by construction: no clock, no randomness, no network.
// The same hello/batch stream always produces the same orders, on
// both verification runs, slot after slot.

import type { Batch, Bot, BotState, OrderInput } from './vendor/makefun-bot.ts';

export interface Params {
  windowSlots: number; coreBuyers: number; coreNetSol: number;
  coreRise: number; chaseCap: number; dipLo: number; dipHi: number;
  sellShareCap: number; whaleCap: number; minAge: number;
  reserveLo: number; reserveHi: number; stake: number;
  breadthStake: number; breadthBuyers: number; freshShare: number;
  freshBoost: number; paceBuyers: number; paceRise: number;
  paceAge: number; paceStake: number; paceTarget: number;
  paceEvery: number; maxOpen: number; cashFloor: number;
  stop: number; trailArm: number; trailGap: number;
  bankGain: number; bankFrac: number; tpGain: number;
  holdCap: number; paceHoldCap: number; cooldown: number;
}

// Tuning notes from the kit dev window: the loose first cut (12 buyers,
// 0.85 SOL net inflow, 9% dip band) made +0.27 SOL but lost in the
// fourth cold-start slice. Tightening to 13 buyers / 1.0 SOL / 38%
// climb with a 6% dip band stayed positive in all four slices and at
// double fees (+0.89 SOL full window, 67 coins, 1.83% max drawdown),
// so it ships over the higher but slice-negative sweep maximum.
export const DEFAULT_PARAMS: Params = {
  windowSlots: 34, coreBuyers: 13, coreNetSol: 1.0, coreRise: 0.38,
  chaseCap: 1.9, dipLo: 0.015, dipHi: 0.06, sellShareCap: 0.38,
  whaleCap: 0.32, minAge: 70, reserveLo: 2.5, reserveHi: 65,
  stake: 0.068, breadthStake: 0.26, breadthBuyers: 19,
  freshShare: 0.55, freshBoost: 0.45, paceBuyers: 9, paceRise: 0.2,
  paceAge: 40, paceStake: 0.011, paceTarget: 28, paceEvery: 3600,
  maxOpen: 5, cashFloor: 9.55, stop: 0.16, trailArm: 0.14,
  trailGap: 0.16, bankGain: 0.6, bankFrac: 0.4, tpGain: 1.3,
  holdCap: 420, paceHoldCap: 220, cooldown: 75,
};

// Design notes, Dec 17 edition.
//
// Why a dip at all: buying the exact tape high pays the bonding
// curve's steepest marginal price and leaves no room for the two-slot
// latency the harness applies to every order. A curve that already
// absorbed a small dip and printed fresh buys back near the high has
// shown that later buyers still value it after the first rush, and
// the entry price sits slightly below the prints that proved it.
//
// Why breadth over size: one large wallet can manufacture a climb on
// a thin curve and exit into the next buyer. Counting distinct
// wallets, capping any single wallet's share of the bought flow, and
// requiring sellers to stay a minority filters most of that out
// without needing to identify who anyone is.
//
// Why mechanical exits: the final window is chain data that does not
// exist yet, so the exit rules cannot lean on a view of the market.
// A fixed stop, a trailing stop armed only after real profit, a
// partial bank into strength, and a hard time cap bound every trade
// the same way whether the window is euphoric or dead.
//
// Why pace trades: the guardrail asks for round trips on at least
// twenty coins. Waiting for twenty perfect core signals risks
// finishing the window short of the bar, so a diluted version of the
// same signal trades tiny size on schedule. The pace stake is small
// enough that its losses are a rounding error next to one core win,
// and its exits run on a shorter clock so slots free up quickly.
//
// Sizing stays far below the ten SOL paper stake: the binding
// constraint is the one-percent-of-reserve order cap, not cash, and
// the cash floor simply stops new entries if earlier trades went
// badly enough that preserving the remainder beats another ticket.

const LAMPORTS = 1_000_000_000;

interface Print { slot: number; wallet: string; isBuy: boolean; sol: number; price: number }
interface OpenTrade { since: number; peak: number; banked: boolean; pace: boolean; exiting: boolean }
interface Flow {
  wallets: number; freshWallets: number; bought: number; sold: number;
  largest: number; openPrice: number; lastPrice: number; highPrice: number;
  lastBuyPrice: number;
}

class ReclaimBot implements Bot {
  private history = new Map<string, Print[]>();
  private open = new Map<string, OpenTrade>();
  private seen = new Set<string>();
  private cooling = new Map<string, number>();
  private inflight = new Map<string, { mint: string; pace: boolean }>();
  private firstSlot = -1;
  private p: Params;

  constructor(p: Params) { this.p = p; }

  private flowOf(prints: Print[], now: number): Flow {
    const p = this.p;
    const wallets = new Set<string>();
    const fresh = new Set<string>();
    const spent = new Map<string, number>();
    const flow: Flow = {
      wallets: 0, freshWallets: 0, bought: 0, sold: 0, largest: 0,
      openPrice: 0, lastPrice: 0, highPrice: 0, lastBuyPrice: 0,
    };
    for (const print of prints) {
      if (print.slot < now - p.windowSlots) continue;
      if (flow.openPrice === 0) flow.openPrice = print.price;
      flow.lastPrice = print.price;
      if (print.price > flow.highPrice) flow.highPrice = print.price;
      if (!print.isBuy) { flow.sold += print.sol; continue; }
      wallets.add(print.wallet);
      if (print.slot >= now - Math.floor(p.windowSlots / 3)) fresh.add(print.wallet);
      flow.bought += print.sol;
      flow.lastBuyPrice = print.price;
      const total = (spent.get(print.wallet) ?? 0) + print.sol;
      spent.set(print.wallet, total);
      if (total > flow.largest) flow.largest = total;
    }
    flow.wallets = wallets.size;
    flow.freshWallets = fresh.size;
    return flow;
  }

  private absorb(batch: Batch): Set<string> {
    const touched = new Set<string>();
    for (const ev of batch.events) {
      if (ev.event !== 'TradeEvent') continue;
      touched.add(ev.mint);
      const vTokens = Number(BigInt(ev.virtual_token_reserves));
      if (vTokens <= 0) continue;
      const print: Print = {
        slot: ev.slot,
        wallet: ev.user,
        isBuy: ev.is_buy,
        sol: Number(BigInt(ev.quote_amount)) / LAMPORTS,
        price: Number(BigInt(ev.virtual_quote_reserves)) / LAMPORTS / vTokens,
      };
      const kept = (this.history.get(ev.mint) ?? [])
        .filter((old) => old.slot >= batch.slot - this.p.windowSlots - 10);
      kept.push(print);
      this.history.set(ev.mint, kept);
    }
    return touched;
  }

  private applyFills(state: BotState, batch: Batch): void {
    for (const fill of batch.fills) {
      if (fill.side === 'buy') {
        const meta = this.inflight.get(fill.client_id);
        this.inflight.delete(fill.client_id);
        if (fill.status === 'filled') {
          this.seen.add(fill.mint);
          if (!this.open.has(fill.mint)) {
            this.open.set(fill.mint, {
              since: batch.slot, peak: 1, banked: false,
              pace: meta?.pace ?? false, exiting: false,
            });
          }
        } else {
          this.cooling.set(fill.mint, batch.slot + this.p.cooldown);
        }
      } else {
        const trade = this.open.get(fill.mint);
        if (trade) trade.exiting = false;
        if (fill.status === 'filled' && !state.positions.has(fill.mint)) {
          this.open.delete(fill.mint);
          this.cooling.set(fill.mint, batch.slot + this.p.cooldown);
        }
      }
    }
    const pendingMints = new Set([...this.inflight.values()].map((b) => b.mint));
    for (const mint of [...this.open.keys()]) {
      if (!state.positions.has(mint) && !pendingMints.has(mint)) this.open.delete(mint);
    }
  }

  private exits(state: BotState, now: number): OrderInput[] {
    const p = this.p;
    const orders: OrderInput[] = [];
    for (const [mint, position] of state.positions) {
      const trade = this.open.get(mint);
      if (!trade || trade.exiting) continue;
      const curve = state.curves.get(mint);
      if (!curve || curve.complete) continue;
      const vTokens = Number(curve.virtual_token_reserves);
      const cost = Number(position.cost_lamports) / LAMPORTS;
      const tokens = Number(position.token_amount);
      if (vTokens <= 0 || cost <= 0) continue;
      const marked = (tokens * (Number(curve.virtual_quote_reserves) / LAMPORTS)) / (vTokens + tokens);
      const ratio = marked / cost;
      if (ratio > trade.peak) trade.peak = ratio;
      const age = now - trade.since;
      const expired = age >= (trade.pace ? p.paceHoldCap : p.holdCap);
      const stoppedOut = ratio <= 1 - p.stop;
      const trailedOut = trade.peak >= 1 + p.trailArm && ratio <= trade.peak * (1 - p.trailGap);
      const targetReached = trade.banked && ratio >= 1 + p.tpGain;
      if (stoppedOut || trailedOut || targetReached || expired) {
        orders.push({ side: 'sell', mint, token_amount: position.token_amount, max_slippage_bps: 1500 });
        trade.exiting = true;
      } else if (!trade.banked && ratio >= 1 + p.bankGain) {
        const slice = BigInt(Math.floor(tokens * p.bankFrac));
        if (slice > 0n) {
          orders.push({ side: 'sell', mint, token_amount: slice, max_slippage_bps: 1000 });
          trade.banked = true;
          trade.exiting = true;
        }
      }
    }
    return orders;
  }

  onBatch(state: BotState, batch: Batch): OrderInput[] {
    const p = this.p;
    const now = batch.slot;
    if (this.firstSlot < 0) this.firstSlot = now;
    const touched = this.absorb(batch);
    this.applyFills(state, batch);
    const orders = this.exits(state, now);

    const cash = Number(state.cash) / LAMPORTS;
    const slotsUsed = state.positions.size + this.inflight.size;
    if (cash < p.cashFloor || slotsUsed >= p.maxOpen) return orders;

    const paceDue = Math.min(p.paceTarget, Math.floor((now - this.firstSlot) / p.paceEvery) + 1);
    const behindPace = this.seen.size + this.inflight.size < paceDue;
    const pendingMints = new Set([...this.inflight.values()].map((b) => b.mint));

    interface Candidate { mint: string; score: number; size: number; pace: boolean }
    const candidates: Candidate[] = [];
    for (const mint of touched) {
      if (state.positions.has(mint) || this.open.has(mint)) continue;
      if (this.seen.has(mint) || pendingMints.has(mint)) continue;
      if ((this.cooling.get(mint) ?? 0) > now) continue;
      const curve = state.curves.get(mint);
      if (!curve || curve.complete || curve.created_slot === null) continue;
      const reserve = Number(curve.real_quote_reserves) / LAMPORTS;
      if (reserve < p.reserveLo || reserve > p.reserveHi) continue;
      const prints = this.history.get(mint);
      if (!prints || prints.length < 7) continue;
      const flow = this.flowOf(prints, now);
      if (flow.openPrice <= 0 || flow.lastPrice <= 0 || flow.highPrice <= 0) continue;
      const climb = flow.lastPrice / flow.openPrice - 1;
      const netFlow = flow.bought - flow.sold;
      const gross = flow.bought + flow.sold;
      const sellShare = gross > 0 ? flow.sold / gross : 1;
      const dominance = flow.bought > 0 ? flow.largest / flow.bought : 1;
      // The reclaim shape: price sits a small dip below the tape high,
      // and the most recent buy printed back up near that high.
      const dip = 1 - flow.lastPrice / flow.highPrice;
      const reclaimed = flow.lastBuyPrice >= flow.highPrice * (1 - p.dipHi);
      if (sellShare > p.sellShareCap || dominance > p.whaleCap) continue;
      if (climb > p.chaseCap) continue;

      const age = now - curve.created_slot;
      const core = age >= p.minAge && flow.wallets >= p.coreBuyers
        && netFlow >= p.coreNetSol && climb >= p.coreRise
        && dip >= p.dipLo && dip <= p.dipHi && reclaimed;
      const pace = !core && behindPace && age >= p.paceAge
        && flow.wallets >= p.paceBuyers && climb >= p.paceRise && netFlow > 0
        && dip <= p.dipHi * 1.6;
      if (!core && !pace) continue;

      let wanted = p.stake;
      if (pace) wanted = p.paceStake;
      else if (flow.wallets >= p.breadthBuyers) wanted = p.breadthStake;
      if (core && flow.freshWallets >= Math.ceil(flow.wallets * p.freshShare)) {
        wanted *= 1 + p.freshBoost;
      }
      // A single reply may buy at most 1% of a mint's real reserve.
      const size = Math.min(wanted, reserve * 0.0095);
      if (size < 0.011) continue;
      const score = flow.wallets * 2.2 + flow.freshWallets * 1.8 + netFlow * 2.2
        + climb * 7 - dominance * 7 - sellShare * 5 - Math.abs(dip - 0.04) * 20;
      candidates.push({ mint, score, size, pace });
    }
    candidates.sort((a, b) => b.score - a.score || (a.mint < b.mint ? -1 : 1));

    let free = p.maxOpen - slotsUsed;
    for (const cand of candidates) {
      if (free <= 0 || orders.length >= 12) break;
      const clientId = state.clientId();
      this.inflight.set(clientId, { mint: cand.mint, pace: cand.pace });
      orders.push({
        side: 'buy',
        mint: cand.mint,
        quote_lamports: BigInt(Math.floor(cand.size * LAMPORTS)),
        max_slippage_bps: 600,
        client_id: clientId,
      });
      free -= 1;
    }
    return orders;
  }
}

export function createStrategy(params: Params = DEFAULT_PARAMS): Bot {
  return new ReclaimBot(params);
}
