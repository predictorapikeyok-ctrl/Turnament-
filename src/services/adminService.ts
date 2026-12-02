import { ref, get, set, update, remove, onValue, push } from 'firebase/database';
import { rtdb } from '../lib/firebase';
import type {
  AdminDepositRecord,
  AdminWithdrawalRecord,
  AnnouncementConfig,
  DepositQrConfig,
  HistoryEntry,
  MatchMode,
  MatchPlayerRecord,
  ReferEarnConfig,
  TournamentMatch,
  UserProfile,
} from '../types/tournament';
import { getMatchCode } from '../utils/matchAssets';
import {
  DEFAULT_ANNOUNCEMENT_CONFIG,
  DEFAULT_REFER_EARN_CONFIG,
  normalizeReferUrl,
} from './tournamentService';

export function subscribeAllUsers(
  onUpdate: (users: Record<string, UserProfile>) => void
): () => void {
  const usersRef = ref(rtdb, 'users');
  return onValue(
    usersRef,
    (snapshot) => {
      if (snapshot.exists()) {
        onUpdate(snapshot.val() as Record<string, UserProfile>);
      } else {
        onUpdate({});
      }
    },
    () => onUpdate({})
  );
}

export function subscribeAllDeposits(
  onUpdate: (items: AdminDepositRecord[]) => void
): () => void {
  const depositsRef = ref(rtdb, 'deposits');
  return onValue(
    depositsRef,
    (snapshot) => {
      const list: AdminDepositRecord[] = [];
      if (snapshot.exists()) {
        const byUser = snapshot.val() as Record<
          string,
          Record<
            string,
            {
              amount?: number;
              utr?: string;
              qrUsed?: 'qr1' | 'qr2';
              timestamp?: number;
              status?: string;
              credited?: boolean;
            }
          >
        >;
        for (const [regKey, entries] of Object.entries(byUser)) {
          if (!entries || typeof entries !== 'object') continue;
          for (const [id, entry] of Object.entries(entries)) {
            if (!entry) continue;
            list.push({
              id,
              regKey,
              amount: Number(entry.amount) || 0,
              utr: entry.utr || '',
              qrUsed: entry.qrUsed === 'qr2' ? 'qr2' : 'qr1',
              timestamp: Number(entry.timestamp) || Date.now(),
              status: entry.status || 'Processing',
              credited: entry.credited,
            });
          }
        }
      }
      list.sort((a, b) => b.timestamp - a.timestamp);
      onUpdate(list);
    },
    () => onUpdate([])
  );
}

export function subscribeAllWithdrawals(
  onUpdate: (items: AdminWithdrawalRecord[]) => void
): () => void {
  const withdrawalsRef = ref(rtdb, 'withdrawals');
  return onValue(
    withdrawalsRef,
    (snapshot) => {
      const list: AdminWithdrawalRecord[] = [];
      if (snapshot.exists()) {
        const byUser = snapshot.val() as Record<
          string,
          Record<
            string,
            {
              amount?: number;
              upiId?: string;
              timestamp?: number;
              status?: string;
              refunded?: boolean;
            }
          >
        >;
        for (const [regKey, entries] of Object.entries(byUser)) {
          if (!entries || typeof entries !== 'object') continue;
          for (const [id, entry] of Object.entries(entries)) {
            if (!entry) continue;
            list.push({
              id,
              regKey,
              amount: Number(entry.amount) || 0,
              upiId: entry.upiId || '',
              timestamp: Number(entry.timestamp) || Date.now(),
              status: entry.status || 'Processing',
              refunded: entry.refunded,
            });
          }
        }
      }
      list.sort((a, b) => b.timestamp - a.timestamp);
      onUpdate(list);
    },
    () => onUpdate([])
  );
}

export function subscribeMatchPlayers(
  matchId: string,
  onUpdate: (players: MatchPlayerRecord[]) => void
): () => void {
  const playersRef = ref(rtdb, `matches/${matchId}/players`);
  return onValue(
    playersRef,
    (snapshot) => {
      const list: MatchPlayerRecord[] = [];
      if (snapshot.exists()) {
        const val = snapshot.val() as Record<string, Omit<MatchPlayerRecord, 'regKey'>>;
        for (const [regKey, p] of Object.entries(val)) {
          if (!p) continue;
          list.push({
            regKey,
            registrationNumber: p.registrationNumber || '',
            whatsappNumber: p.whatsappNumber || '',
            ign: p.ign || '',
            ffUid: p.ffUid || '',
            slotNumber: Number(p.slotNumber) || 0,
            joinedAt: Number(p.joinedAt) || 0,
          });
        }
      }
      list.sort((a, b) => a.slotNumber - b.slotNumber);
      onUpdate(list);
    },
    () => onUpdate([])
  );
}

export async function createAdminMatch(params: {
  title: string;
  map: string;
  mode: MatchMode;
  entryFee: number;
  prizePool: number;
  perKill: number;
  scheduleLabel: string;
  startTimeIso?: string;
  endTimeIso?: string;
  totalSlots: number;
  roomId?: string;
  roomPass?: string;
  matchCode?: string;
  rules: string[];
}): Promise<TournamentMatch> {
  const now = Date.now();
  const modeSlug = params.mode.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const id = `ff-${modeSlug}-${now}`;
  const generatedCode = String(Math.floor(10000 + (now % 90000)));
  const cleanCode = params.matchCode?.replace(/^#/, '').trim() || generatedCode;

  const newMatch: TournamentMatch = {
    id,
    matchCode: cleanCode,
    title: params.title.trim(),
    game: 'Free Fire',
    map: params.map.trim(),
    mode: params.mode,
    entryFee: Math.max(0, Math.round(Number(params.entryFee) || 0)),
    prizePool: Math.max(0, Math.round(Number(params.prizePool) || 0)),
    perKill: Math.max(0, Math.round(Number(params.perKill) || 0)),
    scheduleLabel: params.scheduleLabel.trim() || 'Today · 9:00 PM IST',
    startTimeIso: params.startTimeIso?.trim() || new Date(now + 3600 * 1000).toISOString(),
    endTimeIso: params.endTimeIso?.trim() || '',
    totalSlots: Math.max(2, Math.round(Number(params.totalSlots) || 48)),
    joinedCount: 0,
    status: 'Open',
    roomId: params.roomId?.trim() || '',
    roomPass: params.roomPass?.trim() || '',
    rules: params.rules.filter((r) => r.trim().length > 0),
  };

  await set(ref(rtdb, `matches/${id}`), newMatch);
  return newMatch;
}

export async function updateAdminMatch(
  match: TournamentMatch,
  updates: Partial<TournamentMatch>
): Promise<void> {
  const payload: Record<string, unknown> = { ...updates };
  if (typeof updates.matchCode === 'string') {
    payload.matchCode = updates.matchCode.replace(/^#/, '').trim() || getMatchCode(match);
  }

  await update(ref(rtdb, `matches/${match.id}`), payload);

  // Sync Room ID, Room Password, schedule, and prizes to all joined players' My Match records
  const playerSyncFields: Record<string, unknown> = {};
  if (updates.roomId !== undefined) playerSyncFields.roomId = updates.roomId;
  if (updates.roomPass !== undefined) playerSyncFields.roomPass = updates.roomPass;
  if (updates.scheduleLabel !== undefined) playerSyncFields.scheduleLabel = updates.scheduleLabel;
  if (updates.startTimeIso !== undefined) playerSyncFields.startTimeIso = updates.startTimeIso;
  if (updates.endTimeIso !== undefined) playerSyncFields.endTimeIso = updates.endTimeIso;
  if (updates.title !== undefined) playerSyncFields.title = updates.title;
  if (updates.prizePool !== undefined) playerSyncFields.prizePool = updates.prizePool;
  if (updates.entryFee !== undefined) playerSyncFields.entryFee = updates.entryFee;
  if (updates.status !== undefined) {
    playerSyncFields.status =
      updates.status === 'Open' ? 'Upcoming' : updates.status;
  }

  if (Object.keys(playerSyncFields).length > 0) {
    const playersSnap = await get(ref(rtdb, `matches/${match.id}/players`));
    if (playersSnap.exists()) {
      const players = playersSnap.val() as Record<string, unknown>;
      await Promise.all(
        Object.keys(players).map((regKey) =>
          update(ref(rtdb, `userMatches/${regKey}/${match.id}`), playerSyncFields).catch(() => {})
        )
      );
    }
  }
}

export async function deleteAdminMatch(matchId: string): Promise<void> {
  await remove(ref(rtdb, `matches/${matchId}`));
}

export async function confirmDepositRequest(item: AdminDepositRecord): Promise<void> {
  const depRef = ref(rtdb, `deposits/${item.regKey}/${item.id}`);
  const depSnap = await get(depRef);
  const current = depSnap.exists()
    ? (depSnap.val() as { credited?: boolean; amount?: number })
    : null;

  const alreadyCredited = current?.credited === true;
  const amount = Number(current?.amount ?? item.amount) || 0;

  if (!alreadyCredited && amount > 0) {
    const userRef = ref(rtdb, `users/${item.regKey}`);
    const userSnap = await get(userRef);
    if (userSnap.exists()) {
      const u = userSnap.val() as UserProfile;
      const nextDep = (u.depositBalance ?? 0) + amount;
      const nextBal = nextDep + (u.withdrawBalance ?? 0);
      await update(userRef, {
        depositBalance: nextDep,
        balance: nextBal,
      });
    }

    const histItem: HistoryEntry = {
      id: `dep-ok-${Date.now()}`,
      title: 'Deposit Success',
      subtitle: item.utr ? `UTR: ${item.utr} · Confirmed` : 'Wallet Deposit Confirmed',
      type: 'deposit',
      timestamp: Date.now(),
      amountLabel: `+₹${amount}`,
    };
    const newHistRef = push(ref(rtdb, `history/${item.regKey}`));
    await set(newHistRef, histItem);
  }

  await update(depRef, {
    status: 'Confirmed',
    credited: true,
    confirmedAt: Date.now(),
  });
}

export async function rejectDepositRequest(item: AdminDepositRecord): Promise<void> {
  await update(ref(rtdb, `deposits/${item.regKey}/${item.id}`), {
    status: 'Rejected',
    rejectedAt: Date.now(),
  });
}

export async function confirmWithdrawalRequest(item: AdminWithdrawalRecord): Promise<void> {
  await update(ref(rtdb, `withdrawals/${item.regKey}/${item.id}`), {
    status: 'Confirmed',
    confirmedAt: Date.now(),
  });

  const histItem: HistoryEntry = {
    id: `wd-ok-${Date.now()}`,
    title: 'Withdrawal Confirmed',
    subtitle: `UPI: ${item.upiId} · Paid`,
    type: 'withdraw',
    timestamp: Date.now(),
    amountLabel: `-₹${item.amount}`,
  };
  const newHistRef = push(ref(rtdb, `history/${item.regKey}`));
  await set(newHistRef, histItem);
}

export async function rejectWithdrawalRequest(item: AdminWithdrawalRecord): Promise<void> {
  const wdRef = ref(rtdb, `withdrawals/${item.regKey}/${item.id}`);
  const wdSnap = await get(wdRef);
  const current = wdSnap.exists()
    ? (wdSnap.val() as { refunded?: boolean; amount?: number })
    : null;

  const alreadyRefunded = current?.refunded === true;
  const amount = Number(current?.amount ?? item.amount) || 0;

  if (!alreadyRefunded && amount > 0) {
    const userRef = ref(rtdb, `users/${item.regKey}`);
    const userSnap = await get(userRef);
    if (userSnap.exists()) {
      const u = userSnap.val() as UserProfile;
      const nextWd = (u.withdrawBalance ?? 0) + amount;
      const nextBal = (u.depositBalance ?? 0) + nextWd;
      await update(userRef, {
        withdrawBalance: nextWd,
        balance: nextBal,
      });
    }

    const histItem: HistoryEntry = {
      id: `wd-ref-${Date.now()}`,
      title: 'Withdrawal Refunded',
      subtitle: `UPI: ${item.upiId} · Rejected & Refunded`,
      type: 'deposit',
      timestamp: Date.now(),
      amountLabel: `+₹${amount}`,
    };
    const newHistRef = push(ref(rtdb, `history/${item.regKey}`));
    await set(newHistRef, histItem);
  }

  await update(wdRef, {
    status: 'Rejected',
    refunded: true,
    rejectedAt: Date.now(),
  });
}

export async function updateDepositQrConfig(
  updates: Partial<DepositQrConfig>
): Promise<void> {
  await update(ref(rtdb, 'settings/depositQr'), {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function updateReferEarnConfig(
  updates: Partial<ReferEarnConfig>
): Promise<ReferEarnConfig> {
  const rawUrl = (updates.url ?? '').trim();
  const cleanUrl = rawUrl ? normalizeReferUrl(rawUrl) : '';
  if (rawUrl && !cleanUrl) {
    throw new Error('Enter a valid link URL (e.g. https://example.com/refer).');
  }

  const payload: ReferEarnConfig = {
    url: cleanUrl,
    title: (updates.title ?? '').trim() || DEFAULT_REFER_EARN_CONFIG.title,
    subtitle: (updates.subtitle ?? '').trim() || DEFAULT_REFER_EARN_CONFIG.subtitle,
    updatedAt: Date.now(),
  };

  await update(ref(rtdb, 'settings/referEarn'), payload);
  return payload;
}

export async function updateAnnouncementConfig(
  updates: Partial<AnnouncementConfig>
): Promise<AnnouncementConfig> {
  const rawActionUrl = (updates.actionUrl ?? '').trim();
  const cleanActionUrl = rawActionUrl ? normalizeReferUrl(rawActionUrl) : '';
  if (rawActionUrl && !cleanActionUrl) {
    throw new Error('Enter a valid action link URL (e.g. https://t.me/channel).');
  }

  const payload: AnnouncementConfig = {
    enabled: Boolean(updates.enabled),
    title: (updates.title ?? '').trim() || DEFAULT_ANNOUNCEMENT_CONFIG.title,
    message: (updates.message ?? '').trim() || DEFAULT_ANNOUNCEMENT_CONFIG.message,
    imageUrl: (updates.imageUrl ?? '').trim(),
    actionLabel: (updates.actionLabel ?? '').trim() || DEFAULT_ANNOUNCEMENT_CONFIG.actionLabel,
    actionUrl: cleanActionUrl,
    updatedAt: Date.now(),
  };

  await update(ref(rtdb, 'settings/announcement'), payload);
  return payload;
}

export async function creditPlayerWinnings(
  regKey: string,
  amount: number,
  note?: string
): Promise<void> {
  const cleanAmt = Math.round(Number(amount));
  if (!Number.isFinite(cleanAmt) || cleanAmt <= 0) {
    throw new Error('Enter a valid winning amount greater than ₹0.');
  }

  const userRef = ref(rtdb, `users/${regKey}`);
  const userSnap = await get(userRef);
  if (!userSnap.exists()) {
    throw new Error('Player account not found.');
  }

  const u = userSnap.val() as UserProfile;
  const nextWd = (u.withdrawBalance ?? 0) + cleanAmt;
  const nextBal = (u.depositBalance ?? 0) + nextWd;

  await update(userRef, {
    withdrawBalance: nextWd,
    balance: nextBal,
    totalWins: (u.totalWins || 0) + 1,
  });

  const histItem: HistoryEntry = {
    id: `win-${Date.now()}`,
    title: note?.trim() || 'Match Winning Credited',
    subtitle: 'Added to Withdrawable Balance',
    type: 'deposit',
    timestamp: Date.now(),
    amountLabel: `+₹${cleanAmt}`,
  };
  const newHistRef = push(ref(rtdb, `history/${regKey}`));
  await set(newHistRef, histItem);
}
