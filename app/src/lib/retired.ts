import { MarketKind, type Market } from '../data/types';

/**
 * Testnet markets created with close times their source could not meet, closed with no bets and replaced (Dec 30,
 * 2026). Left out of the lists; their own pages still open. createdAt keeps another chain's same ids visible.
 */
const IDS = new Set(['2', '3', '5', '6', '7', '8', '9']);
export const isRetired = (m: Market) => m.kind === MarketKind.Imported && IDS.has(String(m.id)) && m.createdAt < Date.parse('2026-12-30T00:00:00Z') / 1000;
