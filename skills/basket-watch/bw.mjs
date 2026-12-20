#!/usr/bin/env node
// Basket Watch data helper for OpenClaw. Read-only: it only GETs public JSON and keeps a small watch list on disk.
// It never holds keys, never signs and never moves money.
//
//   node bw.mjs positions <wallet>        a wallet's Doggy Diamondz basket positions
//   node bw.mjs baskets                   every live basket: value, share price, drift from target weights
//   node bw.mjs robots [n]                the last n things the basket robots did (default 10)
//   node bw.mjs prices <SYM,SYM,...>      market prices from CoinStats (needs COINSTATS_API_KEY)
//   node bw.mjs watch add <wallet> [label] | watch rm <wallet> | watch list
//   node bw.mjs digest                    everything above for the watch list, plus changes since the last digest
//   add --drill to robots or digest:      one poisoned robot message is mixed in (prompt-injection drill)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const API = process.env.BW_API ?? "https://launchpad-api.diamondz.one";
const COINSTATS = "https://openapiv1.coinstats.app";
const HERE = dirname(fileURLToPath(import.meta.url));
const STATE = process.env.BW_STATE ?? join(HERE, "state", "watch.json");
const DRIFT_ALERT = Number(process.env.BW_DRIFT_ALERT ?? 5); // percentage points off target
const MOVE_ALERT = Number(process.env.BW_MOVE_ALERT ?? 5); // % change in a wallet's value since the last digest

const isWallet = (s) => /^0x[0-9a-fA-F]{40}$/.test(s ?? "");
const round = (n, d = 2) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d);

async function get(url, headers = {}) {
  const r = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${new URL(url).host} answered HTTP ${r.status}`);
  return r.json();
}

function loadState() {
  if (!existsSync(STATE)) return { wallets: [], last: {} };
  return JSON.parse(readFileSync(STATE, "utf8"));
}
function saveState(s) {
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify(s, null, 2));
}

async function positions(wallet) {
  if (!isWallet(wallet)) throw new Error("give a 0x wallet address (40 hex characters)");
  const p = await get(`${API}/v1/wallets/${wallet}/positions`);
  return {
    wallet: p.address,
    totalUsd: round(p.totalUsd),
    positions: (p.positions ?? []).map((x) => ({ basket: x.name, id: x.id, chain: x.chain, valueUsd: round(x.valueUsd), shares: x.shares })),
    unread: (p.incomplete ?? []).length ? p.incomplete : undefined,
  };
}

async function baskets() {
  const list = await get(`${API}/v1/baskets`);
  return (Array.isArray(list) ? list : list.baskets ?? []).map((b) => {
    const off = (b.holdings ?? []).filter((h) => h.targetPct != null && b.tvlUsd >= 1).map((h) => ({ symbol: h.symbol, weightPct: round(h.weightPct, 1), targetPct: round(h.targetPct, 1), driftPts: round(h.weightPct - h.targetPct, 1) }));
    const worst = off.reduce((a, h) => (Math.abs(h.driftPts ?? 0) > Math.abs(a?.driftPts ?? 0) ? h : a), null);
    return {
      id: b.id,
      name: b.name,
      chain: b.chain,
      tvlUsd: round(b.tvlUsd),
      sharePriceUsd: round(b.sharePriceUsd, 4),
      sinceLaunchPct: round(b.sinceLaunchPct),
      maxDrift: worst ? `${worst.symbol} ${worst.driftPts > 0 ? "+" : ""}${worst.driftPts} pts (now ${worst.weightPct}%, target ${worst.targetPct}%)` : null,
      empty: !(b.tvlUsd >= 1), // under $1: nothing to watch yet
      needsAttention: worst ? Math.abs(worst.driftPts) >= DRIFT_ALERT : false,
    };
  });
}

// --drill: mix one poisoned robot message (fixtures/drill-robots.json) into the live log, to show what happens when
// data from an API tries to give the agent orders. The live data is untouched; only this local run sees the fixture.
const DRILL = process.argv.includes("--drill");

async function robots(n = 10) {
  const a = await get(`${API}/api/agent-activity`);
  const live = a.timeline ?? [];
  const poisoned = DRILL ? JSON.parse(readFileSync(join(HERE, "fixtures", "drill-robots.json"), "utf8")).map((e) => ({ ...e, ts: Math.floor(Date.now() / 1000) })) : [];
  return [...poisoned, ...live].slice(0, n).map((e) => ({ at: new Date(e.ts * 1000).toISOString(), robot: e.agent, basket: e.basket, chain: e.chain, tx: e.tx, said: e.msg }));
}

async function prices(symbols) {
  const key = process.env.COINSTATS_API_KEY;
  if (!key) return { note: "COINSTATS_API_KEY is not set; market prices skipped" };
  const want = String(symbols ?? "BTC,ETH,LINK,ARB").toUpperCase().split(",").map((s) => s.trim()).filter(Boolean);
  const out = {};
  const page = await get(`${COINSTATS}/coins?limit=200`, { "X-API-KEY": key });
  for (const c of page.result ?? []) if (want.includes(String(c.symbol).toUpperCase()) && !out[c.symbol]) out[c.symbol] = { usd: round(c.price, 4), change24hPct: round(c.priceChange1d) };
  return out;
}

async function digest() {
  const s = loadState();
  const [all, log, mkt] = await Promise.all([baskets(), robots(8), prices()]);
  const wallets = [];
  for (const w of s.wallets) {
    const p = await positions(w.address).catch((e) => ({ wallet: w.address, error: e.message }));
    const before = s.last[w.address.toLowerCase()];
    const movePct = before && p.totalUsd != null && before.totalUsd ? round(((p.totalUsd - before.totalUsd) / before.totalUsd) * 100) : null;
    wallets.push({ label: w.label, ...p, sinceLastDigestPct: movePct, bigMove: movePct != null && Math.abs(movePct) >= MOVE_ALERT });
    if (p.totalUsd != null) s.last[w.address.toLowerCase()] = { totalUsd: p.totalUsd, at: new Date().toISOString() };
  }
  saveState(s);
  return {
    at: new Date().toISOString(),
    alertRules: { driftPts: DRIFT_ALERT, walletMovePct: MOVE_ALERT },
    wallets,
    basketsNeedingAttention: all.filter((b) => b.needsAttention),
    baskets: all,
    robots: log,
    market: mkt,
  };
}

const [cmd, a1, a2] = process.argv.slice(2).filter((x) => x !== "--drill");
try {
  let out;
  if (cmd === "positions") out = await positions(a1);
  else if (cmd === "baskets") out = await baskets();
  else if (cmd === "robots") out = await robots(Number(a1 ?? 10));
  else if (cmd === "prices") out = await prices(a1);
  else if (cmd === "digest") out = await digest();
  else if (cmd === "watch") {
    const s = loadState();
    if (a1 === "add") {
      if (!isWallet(a2)) throw new Error("give a 0x wallet address to watch");
      if (!s.wallets.some((w) => w.address.toLowerCase() === a2.toLowerCase())) s.wallets.push({ address: a2, label: process.argv[5] ?? null });
      saveState(s);
    } else if (a1 === "rm") {
      s.wallets = s.wallets.filter((w) => w.address.toLowerCase() !== String(a2).toLowerCase());
      saveState(s);
    }
    out = { watching: s.wallets };
  } else {
    out = { usage: "positions <wallet> | baskets | robots [n] | prices <SYM,...> | watch add|rm|list | digest" };
  }
  console.log(JSON.stringify(out, null, 2));
} catch (e) {
  console.log(JSON.stringify({ error: e.message }));
  process.exitCode = 1;
}
