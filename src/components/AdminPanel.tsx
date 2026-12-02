import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Gamepad2,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Megaphone,
  Plus,
  QrCode,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AdminDepositRecord,
  AdminWithdrawalRecord,
  AnnouncementConfig,
  DepositQrConfig,
  MatchMode,
  MatchPlayerRecord,
  ReferEarnConfig,
  TournamentMatch,
  UserProfile,
} from '../types/tournament';
import {
  confirmDepositRequest,
  confirmWithdrawalRequest,
  createAdminMatch,
  creditPlayerWinnings,
  deleteAdminMatch,
  rejectDepositRequest,
  rejectWithdrawalRequest,
  subscribeAllDeposits,
  subscribeAllUsers,
  subscribeAllWithdrawals,
  subscribeMatchPlayers,
  updateAdminMatch,
  updateAnnouncementConfig,
  updateDepositQrConfig,
  updateReferEarnConfig,
} from '../services/adminService';
import {
  DEFAULT_ANNOUNCEMENT_CONFIG,
  DEFAULT_REFER_EARN_CONFIG,
  derive5DigitUserId,
  normalizeReferUrl,
  subscribeMatches,
} from '../services/tournamentService';
import { getMatchCode } from '../utils/matchAssets';
import { playErrorSound, playNavSound, playSuccessSound, playTapSound } from '../utils/sound';
import { ReferEarnBanner } from './ReferEarnBanner';
import { AnnouncementModal } from './AnnouncementModal';

const ADMIN_AUTH_KEY = '12pro_ff_admin_session';
const ADMIN_USERNAME = 'manoj123';
const ADMIN_PASSWORD = 'saroj123';

type AdminTab = 'matches' | 'deposits' | 'withdrawals' | 'qr' | 'refer' | 'announcement' | 'players';

interface AdminPanelProps {
  depositQrConfig: DepositQrConfig;
  referEarnConfig: ReferEarnConfig;
  announcementConfig: AnnouncementConfig;
  onExitAdmin: () => void;
}

const MATCH_MODES: MatchMode[] = ['Solo', 'Duo', 'Squad', 'Clash Squad 4v4'];
const MAP_OPTIONS = [
  'Bermuda',
  'Bermuda Remastered',
  'Purgatory',
  'Kalahari',
  'Alpine',
  'Bermuda CS',
];

const DEFAULT_RULES = [
  'Mobile gameplay only — PC/Emulators strictly banned.',
  'Room ID and Password unlock 15 minutes before match start.',
  'No hacks, mod menu, panel, or teaming allowed — instant ban.',
  'Minimum Level 30+ Free Fire account required.',
];

function formatTs(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return 'Recent';
  }
}

function normalizeStatus(raw: string): 'processing' | 'confirmed' | 'rejected' {
  const s = (raw || '').toLowerCase();
  if (s === 'confirmed' || s === 'credited' || s === 'completed' || s === 'approved') {
    return 'confirmed';
  }
  if (s === 'rejected' || s === 'cancelled' || s === 'failed') {
    return 'rejected';
  }
  return 'processing';
}

function toDateTimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const dt = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  depositQrConfig,
  referEarnConfig,
  announcementConfig,
  onExitAdmin,
}) => {
  const [authenticated, setAuthenticated] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(ADMIN_AUTH_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);

  const [activeTab, setActiveTab] = useState<AdminTab>('matches');
  const [matches, setMatches] = useState<TournamentMatch[]>([]);
  const [usersMap, setUsersMap] = useState<Record<string, UserProfile>>({});
  const [deposits, setDeposits] = useState<AdminDepositRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<AdminWithdrawalRecord[]>([]);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  // Filters
  const [matchModeFilter, setMatchModeFilter] = useState<'All' | MatchMode>('All');
  const [depositFilter, setDepositFilter] = useState<'all' | 'processing' | 'confirmed' | 'rejected'>('all');
  const [withdrawFilter, setWithdrawFilter] = useState<'all' | 'processing' | 'confirmed' | 'rejected'>('all');
  const [playerSearch, setPlayerSearch] = useState('');
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Create / Edit Match Modal
  const [showMatchForm, setShowMatchForm] = useState(false);
  const [editingMatch, setEditingMatch] = useState<TournamentMatch | null>(null);
  const [mTitle, setMTitle] = useState('');
  const [mCode, setMCode] = useState('');
  const [mMode, setMMode] = useState<MatchMode>('Solo');
  const [mMap, setMMap] = useState('Bermuda');
  const [mSchedule, setMSchedule] = useState('Today · 9:00 PM IST');
  const [mStartTimeIso, setMStartTimeIso] = useState('');
  const [mEndTimeIso, setMEndTimeIso] = useState('');
  const [mEntryFee, setMEntryFee] = useState('0');
  const [mPrizePool, setMPrizePool] = useState('500');
  const [mPerKill, setMPerKill] = useState('10');
  const [mTotalSlots, setMTotalSlots] = useState('48');
  const [mStatus, setMStatus] = useState<'Open' | 'Live' | 'Completed'>('Open');
  const [mRoomId, setMRoomId] = useState('');
  const [mRoomPass, setMRoomPass] = useState('');
  const [mRules, setMRules] = useState<string[]>(DEFAULT_RULES);
  const [newRuleText, setNewRuleText] = useState('');
  const [savingMatch, setSavingMatch] = useState(false);

  // Quick Room ID/Pass Modal
  const [roomModalMatch, setRoomModalMatch] = useState<TournamentMatch | null>(null);
  const [quickRoomId, setQuickRoomId] = useState('');
  const [quickRoomPass, setQuickRoomPass] = useState('');
  const [quickEndTimeLocal, setQuickEndTimeLocal] = useState('');

  // Match Players Modal
  const [playersModalMatch, setPlayersModalMatch] = useState<TournamentMatch | null>(null);
  const [matchPlayers, setMatchPlayers] = useState<MatchPlayerRecord[]>([]);

  // Credit Winning Modal
  const [winningTargetUser, setWinningTargetUser] = useState<UserProfile | null>(null);
  const [winningAmount, setWinningAmount] = useState('');
  const [winningNote, setWinningNote] = useState('Match Winning Prize');

  // QR custom labels/URLs
  const [qr1InputUrl, setQr1InputUrl] = useState(depositQrConfig.qr1Url);
  const [qr2InputUrl, setQr2InputUrl] = useState(depositQrConfig.qr2Url);

  // Refer & Earn Link settings
  const [referUrlInput, setReferUrlInput] = useState(referEarnConfig.url || '');
  const [referTitleInput, setReferTitleInput] = useState(
    referEarnConfig.title || DEFAULT_REFER_EARN_CONFIG.title || 'REFER & EARN'
  );
  const [referSubtitleInput, setReferSubtitleInput] = useState(
    referEarnConfig.subtitle || DEFAULT_REFER_EARN_CONFIG.subtitle || 'Invite & Win'
  );

  useEffect(() => {
    setQr1InputUrl(depositQrConfig.qr1Url);
    setQr2InputUrl(depositQrConfig.qr2Url);
  }, [depositQrConfig.qr1Url, depositQrConfig.qr2Url]);

  useEffect(() => {
    setReferUrlInput(referEarnConfig.url || '');
    setReferTitleInput(referEarnConfig.title || DEFAULT_REFER_EARN_CONFIG.title || 'REFER & EARN');
    setReferSubtitleInput(
      referEarnConfig.subtitle || DEFAULT_REFER_EARN_CONFIG.subtitle || 'Invite & Win'
    );
  }, [referEarnConfig.url, referEarnConfig.title, referEarnConfig.subtitle]);

  // Website Open Announcement Popup settings
  const [annEnabled, setAnnEnabled] = useState<boolean>(Boolean(announcementConfig.enabled));
  const [annTitleInput, setAnnTitleInput] = useState(
    announcementConfig.title || DEFAULT_ANNOUNCEMENT_CONFIG.title
  );
  const [annMessageInput, setAnnMessageInput] = useState(
    announcementConfig.message || DEFAULT_ANNOUNCEMENT_CONFIG.message
  );
  const [annImageUrlInput, setAnnImageUrlInput] = useState(
    announcementConfig.imageUrl || ''
  );
  const [annActionLabelInput, setAnnActionLabelInput] = useState(
    announcementConfig.actionLabel || DEFAULT_ANNOUNCEMENT_CONFIG.actionLabel || 'Got It'
  );
  const [annActionUrlInput, setAnnActionUrlInput] = useState(
    announcementConfig.actionUrl || ''
  );

  useEffect(() => {
    setAnnEnabled(Boolean(announcementConfig.enabled));
    setAnnTitleInput(announcementConfig.title || DEFAULT_ANNOUNCEMENT_CONFIG.title);
    setAnnMessageInput(announcementConfig.message || DEFAULT_ANNOUNCEMENT_CONFIG.message);
    setAnnImageUrlInput(announcementConfig.imageUrl || '');
    setAnnActionLabelInput(
      announcementConfig.actionLabel || DEFAULT_ANNOUNCEMENT_CONFIG.actionLabel || 'Got It'
    );
    setAnnActionUrlInput(announcementConfig.actionUrl || '');
  }, [
    announcementConfig.enabled,
    announcementConfig.title,
    announcementConfig.message,
    announcementConfig.imageUrl,
    announcementConfig.actionLabel,
    announcementConfig.actionUrl,
  ]);

  const showNotice = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3000);
  };

  useEffect(() => {
    if (!authenticated) return;
    const u1 = subscribeMatches(setMatches);
    const u2 = subscribeAllUsers(setUsersMap);
    const u3 = subscribeAllDeposits(setDeposits);
    const u4 = subscribeAllWithdrawals(setWithdrawals);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [authenticated]);

  useEffect(() => {
    if (!playersModalMatch) {
      setMatchPlayers([]);
      return;
    }
    const unsub = subscribeMatchPlayers(playersModalMatch.id, setMatchPlayers);
    return () => unsub();
  }, [playersModalMatch?.id]);

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    playTapSound();
    if (username.trim() === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
      playSuccessSound();
      try {
        sessionStorage.setItem(ADMIN_AUTH_KEY, '1');
      } catch {
        // ignore
      }
      setAuthError(null);
      setAuthenticated(true);
    } else {
      playErrorSound();
      setAuthError('Invalid admin username or password.');
      setShakeKey((k) => k + 1);
    }
  };

  const handleAdminLogout = () => {
    playTapSound();
    try {
      sessionStorage.removeItem(ADMIN_AUTH_KEY);
    } catch {
      // ignore
    }
    setAuthenticated(false);
    setUsername('');
    setPassword('');
  };

  const copyValue = async (val: string) => {
    playTapSound();
    try {
      await navigator.clipboard.writeText(val);
      playSuccessSound();
      setCopiedText(val);
      setTimeout(() => setCopiedText(null), 1600);
    } catch {
      // clipboard blocked
    }
  };

  const pendingDeposits = useMemo(
    () => deposits.filter((d) => normalizeStatus(d.status) === 'processing'),
    [deposits]
  );

  const pendingWithdrawals = useMemo(
    () => withdrawals.filter((w) => normalizeStatus(w.status) === 'processing'),
    [withdrawals]
  );

  const filteredMatches = useMemo(() => {
    if (matchModeFilter === 'All') return matches;
    return matches.filter((m) => m.mode === matchModeFilter);
  }, [matches, matchModeFilter]);

  const filteredDeposits = useMemo(() => {
    if (depositFilter === 'all') return deposits;
    return deposits.filter((d) => normalizeStatus(d.status) === depositFilter);
  }, [deposits, depositFilter]);

  const filteredWithdrawals = useMemo(() => {
    if (withdrawFilter === 'all') return withdrawals;
    return withdrawals.filter((w) => normalizeStatus(w.status) === withdrawFilter);
  }, [withdrawals, withdrawFilter]);

  const playersList = useMemo(() => {
    const arr = Object.values(usersMap);
    const q = playerSearch.trim().toLowerCase();
    const sorted = arr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (!q) return sorted;
    return sorted.filter((u) => {
      const uid5 = u.userId || derive5DigitUserId(u.regKey);
      return (
        uid5.includes(q) ||
        (u.ign || '').toLowerCase().includes(q) ||
        (u.ffUid || '').toLowerCase().includes(q) ||
        (u.registrationNumber || '').toLowerCase().includes(q) ||
        (u.whatsappNumber || '').toLowerCase().includes(q)
      );
    });
  }, [usersMap, playerSearch]);

  const openCreateMatch = () => {
    playTapSound();
    const defaultStart = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    setEditingMatch(null);
    setMTitle('');
    setMCode(String(Math.floor(10000 + Math.random() * 89999)));
    setMMode('Solo');
    setMMap('Bermuda');
    setMSchedule('Today · 9:00 PM IST');
    setMStartTimeIso(defaultStart);
    setMEndTimeIso('');
    setMEntryFee('0');
    setMPrizePool('500');
    setMPerKill('10');
    setMTotalSlots('48');
    setMStatus('Open');
    setMRoomId('');
    setMRoomPass('');
    setMRules([...DEFAULT_RULES]);
    setNewRuleText('');
    setShowMatchForm(true);
  };

  const openEditMatch = (match: TournamentMatch) => {
    playTapSound();
    setEditingMatch(match);
    setMTitle(match.title);
    setMCode(getMatchCode(match));
    setMMode(match.mode);
    setMMap(match.map);
    setMSchedule(match.scheduleLabel);
    setMStartTimeIso(match.startTimeIso || '');
    setMEndTimeIso(match.endTimeIso || '');
    setMEntryFee(String(match.entryFee));
    setMPrizePool(String(match.prizePool));
    setMPerKill(String(match.perKill));
    setMTotalSlots(String(match.totalSlots));
    setMStatus(match.status);
    setMRoomId(match.roomId || '');
    setMRoomPass(match.roomPass || '');
    setMRules(match.rules?.length ? [...match.rules] : [...DEFAULT_RULES]);
    setNewRuleText('');
    setShowMatchForm(true);
  };

  const applyDateTimePreset = (localVal: string) => {
    if (!localVal) return;
    try {
      const dt = new Date(localVal);
      if (Number.isNaN(dt.getTime())) return;
      setMStartTimeIso(dt.toISOString());
      const formatted = new Intl.DateTimeFormat('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(dt);
      setMSchedule(`${formatted} IST`);
    } catch {
      // ignore
    }
  };

  const openQuickRoomModal = (match: TournamentMatch) => {
    playTapSound();
    setQuickRoomId(match.roomId || '');
    setQuickRoomPass(match.roomPass || '');
    const existingMs = Date.parse(match.endTimeIso || match.startTimeIso || '');
    if (Number.isFinite(existingMs) && existingMs > Date.now() + 60_000) {
      setQuickEndTimeLocal(toDateTimeLocalValue(new Date(existingMs).toISOString()));
    } else {
      setQuickEndTimeLocal(toDateTimeLocalValue(new Date(Date.now() + 30 * 60 * 1000).toISOString()));
    }
    setRoomModalMatch(match);
  };

  const handleMatchFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    playTapSound();
    if (!mTitle.trim()) {
      playErrorSound();
      showNotice('error', 'Enter a match title.');
      return;
    }
    setSavingMatch(true);
    try {
      const cleanRules = mRules.map((r) => r.trim()).filter(Boolean);
      if (editingMatch) {
        await updateAdminMatch(editingMatch, {
          title: mTitle.trim(),
          matchCode: mCode.replace(/^#/, '').trim(),
          mode: mMode,
          map: mMap.trim(),
          scheduleLabel: mSchedule.trim(),
          startTimeIso: mStartTimeIso || editingMatch.startTimeIso,
          endTimeIso: mEndTimeIso,
          entryFee: Math.max(0, Number(mEntryFee) || 0),
          prizePool: Math.max(0, Number(mPrizePool) || 0),
          perKill: Math.max(0, Number(mPerKill) || 0),
          totalSlots: Math.max(2, Number(mTotalSlots) || 48),
          status: mStatus,
          roomId: mRoomId.trim(),
          roomPass: mRoomPass.trim(),
          rules: cleanRules,
        });
        playSuccessSound();
        showNotice('success', 'Match updated & synced to Firebase.');
      } else {
        await createAdminMatch({
          title: mTitle.trim(),
          matchCode: mCode.replace(/^#/, '').trim(),
          mode: mMode,
          map: mMap.trim(),
          scheduleLabel: mSchedule.trim(),
          startTimeIso: mStartTimeIso || undefined,
          endTimeIso: mEndTimeIso || undefined,
          entryFee: Math.max(0, Number(mEntryFee) || 0),
          prizePool: Math.max(0, Number(mPrizePool) || 0),
          perKill: Math.max(0, Number(mPerKill) || 0),
          totalSlots: Math.max(2, Number(mTotalSlots) || 48),
          roomId: mRoomId.trim(),
          roomPass: mRoomPass.trim(),
          rules: cleanRules,
        });
        playSuccessSound();
        showNotice('success', 'New match created live!');
      }
      setShowMatchForm(false);
    } catch (err) {
      playErrorSound();
      showNotice('error', err instanceof Error ? err.message : 'Unable to save match.');
    } finally {
      setSavingMatch(false);
    }
  };

  const handleQuickRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomModalMatch) return;
    playTapSound();
    const endDate = quickEndTimeLocal ? new Date(quickEndTimeLocal) : null;
    const endTimeIso =
      endDate && !Number.isNaN(endDate.getTime()) ? endDate.toISOString() : '';

    if (endDate && endDate.getTime() <= Date.now()) {
      playErrorSound();
      showNotice('error', 'Choose a future game end time so players can view the Room ID.');
      return;
    }

    setSavingMatch(true);
    try {
      await updateAdminMatch(roomModalMatch, {
        roomId: quickRoomId.trim(),
        roomPass: quickRoomPass.trim(),
        endTimeIso,
        status: roomModalMatch.status === 'Completed' ? 'Live' : roomModalMatch.status,
      });
      playSuccessSound();
      showNotice('success', 'Room ID & Password sent! Will auto-hide after game time ends.');
      setRoomModalMatch(null);
    } catch {
      playErrorSound();
      showNotice('error', 'Failed to send Room ID & Password.');
    } finally {
      setSavingMatch(false);
    }
  };

  const handleClearRoomCredentials = async () => {
    if (!roomModalMatch) return;
    playTapSound();
    setSavingMatch(true);
    try {
      await updateAdminMatch(roomModalMatch, {
        roomId: '',
        roomPass: '',
      });
      playSuccessSound();
      showNotice('success', 'Room ID & Password hidden from all players.');
      setRoomModalMatch(null);
    } catch {
      playErrorSound();
      showNotice('error', 'Failed to hide Room ID & Password.');
    } finally {
      setSavingMatch(false);
    }
  };

  const handleDeleteMatch = async (matchId: string) => {
    playTapSound();
    setBusyId(matchId);
    try {
      await deleteAdminMatch(matchId);
      playSuccessSound();
      setDeleteConfirmId(null);
      showNotice('success', 'Match removed.');
    } catch {
      playErrorSound();
      showNotice('error', 'Unable to delete match.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDepositAction = async (item: AdminDepositRecord, action: 'confirm' | 'reject') => {
    playTapSound();
    setBusyId(item.id);
    try {
      if (action === 'confirm') {
        await confirmDepositRequest(item);
        playSuccessSound();
        showNotice('success', `Deposit ₹${item.amount} confirmed & credited!`);
      } else {
        await rejectDepositRequest(item);
        playSuccessSound();
        showNotice('success', `Deposit ₹${item.amount} rejected.`);
      }
    } catch {
      playErrorSound();
      showNotice('error', 'Failed to update deposit status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleWithdrawalAction = async (
    item: AdminWithdrawalRecord,
    action: 'confirm' | 'reject'
  ) => {
    playTapSound();
    setBusyId(item.id);
    try {
      if (action === 'confirm') {
        await confirmWithdrawalRequest(item);
        playSuccessSound();
        showNotice('success', `Withdrawal ₹${item.amount} marked Paid!`);
      } else {
        await rejectWithdrawalRequest(item);
        playSuccessSound();
        showNotice('success', `Withdrawal ₹${item.amount} rejected & refunded.`);
      }
    } catch {
      playErrorSound();
      showNotice('error', 'Failed to update withdrawal status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleQrSelect = async (activeQr: 'qr1' | 'qr2') => {
    playTapSound();
    setBusyId(`qr-${activeQr}`);
    try {
      await updateDepositQrConfig({
        activeQr,
        qr1Url: qr1InputUrl.trim() || depositQrConfig.qr1Url,
        qr2Url: qr2InputUrl.trim() || depositQrConfig.qr2Url,
      });
      playSuccessSound();
      showNotice(
        'success',
        `${activeQr === 'qr1' ? 'QR 1' : 'QR 2'} is now active in Deposit modal!`
      );
    } catch {
      playErrorSound();
      showNotice('error', 'Unable to update QR setting.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReferSave = async (e: React.FormEvent) => {
    e.preventDefault();
    playTapSound();
    setBusyId('refer-save');
    try {
      const saved = await updateReferEarnConfig({
        url: referUrlInput,
        title: referTitleInput,
        subtitle: referSubtitleInput,
      });
      setReferUrlInput(saved.url);
      playSuccessSound();
      showNotice(
        'success',
        saved.url
          ? 'Refer & Earn link updated live in app!'
          : 'Refer & Earn link cleared.'
      );
    } catch (err) {
      playErrorSound();
      showNotice('error', err instanceof Error ? err.message : 'Unable to save Refer & Earn link.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReferClear = async () => {
    playTapSound();
    setBusyId('refer-clear');
    try {
      await updateReferEarnConfig({
        url: '',
        title: referTitleInput,
        subtitle: referSubtitleInput,
      });
      setReferUrlInput('');
      playSuccessSound();
      showNotice('success', 'Refer & Earn link removed.');
    } catch {
      playErrorSound();
      showNotice('error', 'Unable to clear Refer & Earn link.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAnnouncementSave = async (
    e: React.FormEvent,
    overrideEnabled?: boolean
  ) => {
    e.preventDefault();
    playTapSound();
    const nextEnabled =
      typeof overrideEnabled === 'boolean' ? overrideEnabled : annEnabled;
    setBusyId('ann-save');
    try {
      const saved = await updateAnnouncementConfig({
        enabled: nextEnabled,
        title: annTitleInput,
        message: annMessageInput,
        imageUrl: annImageUrlInput,
        actionLabel: annActionLabelInput,
        actionUrl: annActionUrlInput,
      });
      setAnnEnabled(saved.enabled);
      setAnnActionUrlInput(saved.actionUrl || '');
      playSuccessSound();
      showNotice(
        'success',
        saved.enabled
          ? 'Announcement Popup is now LIVE for all visitors opening the app!'
          : 'Announcement Popup turned OFF.'
      );
    } catch (err) {
      playErrorSound();
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Unable to save announcement.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleWinningSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!winningTargetUser) return;
    playTapSound();
    setBusyId(`win-${winningTargetUser.regKey}`);
    try {
      await creditPlayerWinnings(
        winningTargetUser.regKey,
        Number(winningAmount),
        winningNote
      );
      playSuccessSound();
      showNotice(
        'success',
        `₹${winningAmount} winning credited to ${winningTargetUser.ign || winningTargetUser.regKey}!`
      );
      setWinningTargetUser(null);
      setWinningAmount('');
    } catch (err) {
      playErrorSound();
      showNotice('error', err instanceof Error ? err.message : 'Unable to credit winnings.');
    } finally {
      setBusyId(null);
    }
  };

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-[#0A0B0F] flex items-center justify-center p-4">
        <motion.div
          key={shakeKey}
          initial={{ opacity: 0, y: 18, scale: 0.97 }}
          animate={{
            opacity: 1,
            y: 0,
            scale: 1,
            x: authError ? [0, -8, 8, -5, 5, 0] : 0,
          }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white text-[#0A0B0F] shadow-2xl overflow-hidden"
        >
          <div className="bg-[#0A0B0F] px-6 py-5 text-white flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#DC2626] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-white" />
              </div>
              <div>
                <p className="text-xs font-medium text-neutral-400">OP ESPORTS</p>
                <h1 className="font-brand text-lg font-extrabold tracking-wide text-white">
                  Admin Control Panel
                </h1>
              </div>
            </div>
            <Lock className="w-5 h-5 text-emerald-400 shrink-0" />
          </div>

          <form onSubmit={handleLoginSubmit} className="p-6 space-y-4">
            {authError && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]"
              >
                {authError}
              </motion.div>
            )}

            <div>
              <label
                htmlFor="admin-username"
                className="block text-xs font-semibold text-neutral-700 mb-1.5"
              >
                Admin Username
              </label>
              <input
                id="admin-username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter admin username"
                className="w-full min-h-[46px] rounded-xl border border-neutral-300 bg-white px-3.5 text-sm text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-xs font-semibold text-neutral-700 mb-1.5"
              >
                Admin Password
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPass ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full min-h-[46px] rounded-xl border border-neutral-300 bg-white pl-3.5 pr-11 text-sm text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setShowPass((v) => !v);
                  }}
                  aria-label={showPass ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#0A0B0F] cursor-pointer"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="pt-2 flex flex-col gap-2.5">
              <motion.button
                whileTap={{ scale: 0.98 }}
                type="submit"
                className="w-full min-h-[46px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-sm font-bold text-white shadow-md transition-colors cursor-pointer"
              >
                Login to Admin Panel
              </motion.button>

              <motion.button
                whileTap={{ scale: 0.98 }}
                type="button"
                onClick={() => {
                  playTapSound();
                  onExitAdmin();
                }}
                className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-white hover:bg-neutral-100 text-xs font-bold text-[#0A0B0F] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Tournament App</span>
              </motion.button>
            </div>
          </form>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F4F6] text-[#0A0B0F]">
      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            role="status"
            className={`fixed top-16 right-4 left-4 sm:left-auto sm:max-w-sm z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-bold shadow-xl ${
              toast.type === 'success'
                ? 'border-[#16A34A] bg-[#16A34A] text-white'
                : 'border-[#DC2626] bg-[#DC2626] text-white'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Bar (Black surface with White & Red/Green controls) */}
      <header className="sticky top-0 z-30 h-14 bg-[#0A0B0F] border-b border-neutral-800 text-white">
        <div className="mx-auto max-w-7xl h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <div className="h-8 w-8 rounded-lg bg-[#16A34A] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <span className="font-brand text-sm sm:text-base font-extrabold tracking-wide">
              OP ESPORTS Admin Panel
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => {
                playTapSound();
                onExitAdmin();
              }}
              className="min-h-[36px] px-3 rounded-lg bg-white text-[#0A0B0F] hover:bg-neutral-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>App</span>
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={handleAdminLogout}
              className="min-h-[36px] px-3 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </motion.button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 sm:px-6 py-6 space-y-6">
        {/* 4 Summary Metric Cards (White & Black crisp contrast) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <p className="text-xs font-medium text-neutral-500">Live Matches</p>
            <p className="font-mono-num text-2xl font-bold text-[#0A0B0F] mt-1">
              {matches.length}
            </p>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <p className="text-xs font-medium text-neutral-500">Pending Deposits</p>
            <p className="font-mono-num text-2xl font-bold text-[#16A34A] mt-1">
              {pendingDeposits.length}
            </p>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <p className="text-xs font-medium text-neutral-500">Pending Withdrawals</p>
            <p className="font-mono-num text-2xl font-bold text-[#DC2626] mt-1">
              {pendingWithdrawals.length}
            </p>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <p className="text-xs font-medium text-neutral-500">Registered Players</p>
            <p className="font-mono-num text-2xl font-bold text-[#0A0B0F] mt-1">
              {Object.keys(usersMap).length}
            </p>
          </div>
        </section>

        {/* Animated Segmented Navigation */}
        <nav
          aria-label="Admin sections"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-neutral-200 bg-white p-1.5"
        >
          {(
            [
              { id: 'matches', label: 'Matches', icon: Gamepad2 },
              {
                id: 'deposits',
                label: `Deposits (${pendingDeposits.length})`,
                icon: ArrowDownLeft,
              },
              {
                id: 'withdrawals',
                label: `Withdrawals (${pendingWithdrawals.length})`,
                icon: ArrowUpRight,
              },
              { id: 'qr', label: 'QR Settings', icon: QrCode },
              { id: 'refer', label: 'Refer Link', icon: Link2 },
              {
                id: 'announcement',
                label: announcementConfig.enabled ? 'Announcement (ON)' : 'Announcement',
                icon: Megaphone,
              },
              { id: 'players', label: 'Players', icon: Users },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playNavSound();
                  setActiveTab(tab.id);
                }}
                className={`relative min-h-[40px] px-4 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active ? 'text-white' : 'text-[#0A0B0F] hover:bg-neutral-100'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="admin-tab-bg"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-[#0A0B0F]"
                  />
                )}
                <Icon className="w-4 h-4 relative z-10 shrink-0" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main Content Viewport */}
        <AnimatePresence mode="wait">
          {activeTab === 'matches' && (
            <motion.section
              key="tab-matches"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-white p-1 rounded-xl border border-neutral-200">
                  {(['All', ...MATCH_MODES] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        playNavSound();
                        setMatchModeFilter(mode);
                      }}
                      className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        matchModeFilter === mode
                          ? 'bg-[#0A0B0F] text-white'
                          : 'bg-white text-neutral-700 hover:bg-neutral-100'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>

                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={openCreateMatch}
                  className="min-h-[42px] px-5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold shadow-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Match</span>
                </motion.button>
              </div>

              {filteredMatches.length === 0 ? (
                <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center">
                  <Gamepad2 className="w-10 h-10 text-neutral-400 mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#0A0B0F]">No matches found</p>
                  <p className="text-xs text-neutral-500 mt-1">
                    Click Create Match to launch a new Solo, Duo, Squad, or 4v4 lobby.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredMatches.map((match) => (
                    <motion.article
                      layout
                      key={match.id}
                      className="rounded-xl border border-neutral-200 bg-white p-5 flex flex-col justify-between space-y-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                          <span className="truncate font-medium">
                            {match.map} · {match.mode} · {match.status}
                          </span>
                          <span className="font-mono-num font-bold text-[#0A0B0F]">
                            #{getMatchCode(match)}
                          </span>
                        </div>

                        <h3 className="font-display text-xl font-bold text-[#0A0B0F] mt-1">
                          {match.title}
                        </h3>
                        <p className="text-xs text-neutral-600 mt-0.5 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-neutral-400" />
                          <span>{match.scheduleLabel}</span>
                        </p>

                        <div className="mt-3 grid grid-cols-4 gap-2 py-2.5 border-y border-neutral-200 text-xs">
                          <div>
                            <p className="text-[11px] text-neutral-500">Entry</p>
                            <p className="font-mono-num font-bold text-[#0A0B0F]">
                              ₹{match.entryFee}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-neutral-500">Prize</p>
                            <p className="font-mono-num font-bold text-[#16A34A]">
                              ₹{match.prizePool}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-neutral-500">Per Kill</p>
                            <p className="font-mono-num font-bold text-[#0A0B0F]">
                              ₹{match.perKill}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-neutral-500">Slots</p>
                            <p className="font-mono-num font-bold text-[#0A0B0F]">
                              {match.joinedCount}/{match.totalSlots}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-neutral-600">
                          <span className="truncate">
                            Room ID:{' '}
                            <strong className="font-mono-num text-[#0A0B0F]">
                              {match.roomId || 'Not set'}
                            </strong>
                          </span>
                          <span className="truncate">
                            Pass:{' '}
                            <strong className="font-mono-num text-[#0A0B0F]">
                              {match.roomPass || 'Not set'}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <motion.button
                          whileTap={{ scale: 0.96 }}
                          type="button"
                          onClick={() => openQuickRoomModal(match)}
                          className="min-h-[38px] px-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Send Room ID/Pass</span>
                        </motion.button>

                        <motion.button
                          whileTap={{ scale: 0.96 }}
                          type="button"
                          onClick={() => openEditMatch(match)}
                          className="min-h-[38px] px-3 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-100 text-[#0A0B0F] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit & Rules</span>
                        </motion.button>

                        <motion.button
                          whileTap={{ scale: 0.96 }}
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setPlayersModalMatch(match);
                          }}
                          className="min-h-[38px] px-3 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-100 text-[#0A0B0F] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Players ({match.joinedCount})</span>
                        </motion.button>

                        {deleteConfirmId === match.id ? (
                          <div className="flex items-center gap-1.5 ml-auto">
                            <button
                              type="button"
                              disabled={busyId === match.id}
                              onClick={() => handleDeleteMatch(match.id)}
                              className="min-h-[38px] px-3 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold cursor-pointer"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(null)}
                              className="min-h-[38px] px-2.5 rounded-lg border border-neutral-300 bg-white text-[#0A0B0F] text-xs font-bold cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <motion.button
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            onClick={() => {
                              playTapSound();
                              setDeleteConfirmId(match.id);
                            }}
                            aria-label="Delete match"
                            className="min-h-[38px] px-3 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-1 ml-auto cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </motion.button>
                        )}
                      </div>
                    </motion.article>
                  ))}
                </div>
              )}
            </motion.section>
          )}

          {activeTab === 'deposits' && (
            <motion.section
              key="tab-deposits"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4"
            >
              <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-neutral-200 self-start w-fit">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'processing', label: 'Processing' },
                    { id: 'confirmed', label: 'Confirmed' },
                    { id: 'rejected', label: 'Rejected' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      playNavSound();
                      setDepositFilter(f.id);
                    }}
                    className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      depositFilter === f.id
                        ? 'bg-[#0A0B0F] text-white'
                        : 'bg-white text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredDeposits.length === 0 ? (
                <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center">
                  <ArrowDownLeft className="w-10 h-10 text-neutral-400 mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#0A0B0F]">No deposit requests</p>
                  <p className="text-xs text-neutral-500 mt-1">
                    Player deposit submissions will appear here for confirmation.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredDeposits.map((item) => {
                    const st = normalizeStatus(item.status);
                    const u = usersMap[item.regKey];
                    const uid5 = u?.userId || derive5DigitUserId(item.regKey);
                    const isBusy = busyId === item.id;
                    return (
                      <motion.div
                        layout
                        key={`${item.regKey}-${item.id}`}
                        className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                            <span className="font-bold text-[#0A0B0F]">
                              {u?.ign || item.regKey}
                            </span>
                            <span>·</span>
                            <span className="font-mono-num">User ID {uid5}</span>
                            <span>·</span>
                            <span>{item.qrUsed === 'qr2' ? 'QR 2' : 'QR 1'}</span>
                            <span>·</span>
                            <span>{formatTs(item.timestamp)}</span>
                          </div>
                          <p className="text-xs text-neutral-600">
                            UTR:{' '}
                            <strong className="font-mono-num text-[#0A0B0F]">
                              {item.utr || 'Not entered'}
                            </strong>
                            {u?.whatsappNumber ? ` · +91 ${u.whatsappNumber}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                          <div className="text-right mr-1">
                            <p className="font-mono-num text-base font-bold text-[#16A34A]">
                              +₹{item.amount}
                            </p>
                            <p
                              className={`text-[11px] font-bold ${
                                st === 'confirmed'
                                  ? 'text-[#16A34A]'
                                  : st === 'rejected'
                                    ? 'text-[#DC2626]'
                                    : 'text-amber-600'
                              }`}
                            >
                              {st === 'confirmed'
                                ? 'Deposit Success'
                                : st === 'rejected'
                                  ? 'Rejected'
                                  : 'Processing Request'}
                            </p>
                          </div>

                          {st === 'processing' && (
                            <div className="flex items-center gap-2">
                              <motion.button
                                whileTap={{ scale: 0.96 }}
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDepositAction(item, 'confirm')}
                                className="min-h-[38px] px-3.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{isBusy ? 'Saving...' : 'Deposit Success'}</span>
                              </motion.button>
                              <motion.button
                                whileTap={{ scale: 0.96 }}
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDepositAction(item, 'reject')}
                                className="min-h-[38px] px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </motion.button>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </motion.section>
          )}

          {activeTab === 'withdrawals' && (
            <motion.section
              key="tab-withdrawals"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4"
            >
              <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-neutral-200 self-start w-fit">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'processing', label: 'Processing' },
                    { id: 'confirmed', label: 'Paid' },
                    { id: 'rejected', label: 'Rejected' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      playNavSound();
                      setWithdrawFilter(f.id);
                    }}
                    className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      withdrawFilter === f.id
                        ? 'bg-[#0A0B0F] text-white'
                        : 'bg-white text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredWithdrawals.length === 0 ? (
                <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center">
                  <ArrowUpRight className="w-10 h-10 text-neutral-400 mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#0A0B0F]">No withdrawal requests</p>
                  <p className="text-xs text-neutral-500 mt-1">
                    Player withdrawal requests and their UPI IDs will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredWithdrawals.map((item) => {
                    const st = normalizeStatus(item.status);
                    const u = usersMap[item.regKey];
                    const uid5 = u?.userId || derive5DigitUserId(item.regKey);
                    const isBusy = busyId === item.id;
                    return (
                      <motion.div
                        layout
                        key={`${item.regKey}-${item.id}`}
                        className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                            <span className="font-bold text-[#0A0B0F]">
                              {u?.ign || item.regKey}
                            </span>
                            <span>·</span>
                            <span className="font-mono-num">User ID {uid5}</span>
                            <span>·</span>
                            <span>{formatTs(item.timestamp)}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs text-neutral-600">
                              UPI ID:{' '}
                              <strong className="font-mono-num text-[#0A0B0F]">
                                {item.upiId}
                              </strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => copyValue(item.upiId)}
                              className="px-2 py-1 rounded-md border border-neutral-300 bg-white hover:bg-neutral-100 text-[11px] font-bold text-[#0A0B0F] inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedText === item.upiId ? (
                                <>
                                  <Check className="w-3 h-3 text-[#16A34A]" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy UPI</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                          <div className="text-right mr-1">
                            <p className="font-mono-num text-base font-bold text-[#DC2626]">
                              -₹{item.amount}
                            </p>
                            <p
                              className={`text-[11px] font-bold ${
                                st === 'confirmed'
                                  ? 'text-[#16A34A]'
                                  : st === 'rejected'
                                    ? 'text-[#DC2626]'
                                    : 'text-amber-600'
                              }`}
                            >
                              {st === 'confirmed'
                                ? 'Paid / Confirmed'
                                : st === 'rejected'
                                  ? 'Rejected & Refunded'
                                  : 'Processing Request'}
                            </p>
                          </div>

                          {st === 'processing' && (
                            <div className="flex items-center gap-2">
                              <motion.button
                                whileTap={{ scale: 0.96 }}
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleWithdrawalAction(item, 'confirm')}
                                className="min-h-[38px] px-3.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{isBusy ? 'Saving...' : 'Confirm Paid'}</span>
                              </motion.button>
                              <motion.button
                                whileTap={{ scale: 0.96 }}
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleWithdrawalAction(item, 'reject')}
                                className="min-h-[38px] px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject & Refund</span>
                              </motion.button>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </motion.section>
          )}

          {activeTab === 'qr' && (
            <motion.section
              key="tab-qr"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="grid grid-cols-1 md:grid-cols-2 gap-5"
            >
              {(
                [
                  {
                    key: 'qr1' as const,
                    title: 'Payment QR 1',
                    url: qr1InputUrl,
                    setUrl: setQr1InputUrl,
                  },
                  {
                    key: 'qr2' as const,
                    title: 'Payment QR 2',
                    url: qr2InputUrl,
                    setUrl: setQr2InputUrl,
                  },
                ] as const
              ).map((slot) => {
                const isActive = depositQrConfig.activeQr === slot.key;
                return (
                  <div
                    key={slot.key}
                    className={`rounded-xl border bg-white p-5 space-y-4 ${
                      isActive ? 'border-[#16A34A] ring-2 ring-[#16A34A]/20' : 'border-neutral-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-[#0A0B0F]">
                        {slot.title}
                      </h3>
                      <span
                        className={`text-xs font-bold ${
                          isActive ? 'text-[#16A34A]' : 'text-neutral-400'
                        }`}
                      >
                        {isActive ? 'Active in App' : 'Standby'}
                      </span>
                    </div>

                    <div className="flex justify-center rounded-xl border border-neutral-200 bg-neutral-50 p-4">
                      <img
                        src={slot.url}
                        alt={slot.title}
                        className="h-48 w-48 object-contain rounded-lg bg-white p-2 border border-neutral-200"
                        referrerPolicy="no-referrer"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-neutral-600 mb-1">
                        QR Image URL
                      </label>
                      <input
                        type="text"
                        value={slot.url}
                        onChange={(e) => slot.setUrl(e.target.value)}
                        className="w-full min-h-[40px] rounded-lg border border-neutral-300 bg-white px-3 text-xs font-mono-num text-[#0A0B0F] focus:border-[#0A0B0F] focus:outline-none"
                      />
                    </div>

                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      disabled={busyId === `qr-${slot.key}`}
                      onClick={() => handleQrSelect(slot.key)}
                      className={`w-full min-h-[42px] rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#0A0B0F] text-white'
                          : 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                      }`}
                    >
                      {busyId === `qr-${slot.key}`
                        ? 'Updating...'
                        : isActive
                          ? `${slot.title} Active (Save URL)`
                          : `Activate ${slot.title}`}
                    </motion.button>
                  </div>
                );
              })}
            </motion.section>
          )}

          {activeTab === 'refer' && (
            <motion.section
              key="tab-refer"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="grid grid-cols-1 lg:grid-cols-2 gap-5"
            >
              {/* Live Banner Preview */}
              <div className="rounded-xl border border-neutral-200 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#0A0B0F]">
                      Home Banner Live Preview
                    </h3>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Shown directly below #10 in Today&apos;s Winners on the Home screen.
                    </p>
                  </div>
                  <span
                    className={`text-xs font-bold whitespace-nowrap ${
                      normalizeReferUrl(referUrlInput) ? 'text-[#16A34A]' : 'text-amber-600'
                    }`}
                  >
                    {normalizeReferUrl(referUrlInput) ? 'Link Active' : 'No Link Set'}
                  </span>
                </div>

                <div className="rounded-2xl bg-[#050816] border border-neutral-800 px-3 py-4">
                  <ReferEarnBanner
                    previewOnly
                    config={{
                      url: referUrlInput,
                      title: referTitleInput,
                      subtitle: referSubtitleInput,
                    }}
                  />
                </div>

                {normalizeReferUrl(referEarnConfig.url) && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs">
                    <span className="truncate font-mono-num text-neutral-700">
                      Current Live URL: <strong className="text-[#0A0B0F]">{referEarnConfig.url}</strong>
                    </span>
                    <a
                      href={normalizeReferUrl(referEarnConfig.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => playTapSound()}
                      className="inline-flex items-center gap-1 font-bold text-[#16A34A] hover:underline whitespace-nowrap shrink-0"
                    >
                      <span>Test</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>

              {/* Edit Form */}
              <form
                onSubmit={handleReferSave}
                className="rounded-xl border border-neutral-200 bg-white p-5 space-y-4"
              >
                <div>
                  <h3 className="font-display text-lg font-bold text-[#0A0B0F]">
                    Refer &amp; Earn Link Settings
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Paste your Refer &amp; Earn URL (WhatsApp, Telegram, Website, or App Link).
                    Changes update immediately for all players.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="admin-refer-url"
                    className="block text-xs font-semibold text-neutral-700 mb-1.5"
                  >
                    Refer &amp; Earn Link URL
                  </label>
                  <input
                    id="admin-refer-url"
                    type="text"
                    value={referUrlInput}
                    onChange={(e) => setReferUrlInput(e.target.value)}
                    placeholder="https://t.me/yourchannel or https://your-refer-link.com"
                    className="w-full min-h-[44px] rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-mono-num text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="admin-refer-title"
                      className="block text-xs font-semibold text-neutral-700 mb-1.5"
                    >
                      Banner Title
                    </label>
                    <input
                      id="admin-refer-title"
                      type="text"
                      maxLength={24}
                      value={referTitleInput}
                      onChange={(e) => setReferTitleInput(e.target.value)}
                      placeholder="REFER & EARN"
                      className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-semibold text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="admin-refer-subtitle"
                      className="block text-xs font-semibold text-neutral-700 mb-1.5"
                    >
                      Banner Subtitle
                    </label>
                    <input
                      id="admin-refer-subtitle"
                      type="text"
                      maxLength={28}
                      value={referSubtitleInput}
                      onChange={(e) => setReferSubtitleInput(e.target.value)}
                      placeholder="Invite & Win"
                      className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-semibold text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="submit"
                    disabled={busyId === 'refer-save' || busyId === 'refer-clear'}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {busyId === 'refer-save' ? 'Saving...' : 'Save Refer & Earn Link'}
                  </motion.button>

                  {referEarnConfig.url && (
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      disabled={busyId === 'refer-save' || busyId === 'refer-clear'}
                      onClick={handleReferClear}
                      className="min-h-[44px] px-4 rounded-xl border border-[#DC2626]/35 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-bold disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {busyId === 'refer-clear' ? 'Clearing...' : 'Clear Link'}
                    </motion.button>
                  )}
                </div>
              </form>
            </motion.section>
          )}

          {activeTab === 'announcement' && (
            <motion.section
              key="tab-announcement"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start"
            >
              {/* Live Popup Preview */}
              <div className="rounded-xl border border-neutral-200 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#0A0B0F]">
                      Website Open Popup Preview
                    </h3>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Players see this notification modal immediately when they open the app.
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                      annEnabled
                        ? 'bg-[#16A34A]/15 text-[#16A34A]'
                        : 'bg-neutral-200 text-neutral-600'
                    }`}
                  >
                    {annEnabled ? 'Popup ON (Live)' : 'Popup OFF'}
                  </span>
                </div>

                <div className="rounded-2xl bg-[#050816] border border-neutral-800 p-4">
                  <AnnouncementModal
                    previewOnly
                    config={{
                      enabled: annEnabled,
                      title: annTitleInput,
                      message: annMessageInput,
                      imageUrl: annImageUrlInput,
                      actionLabel: annActionLabelInput,
                      actionUrl: annActionUrlInput,
                    }}
                  />
                </div>
              </div>

              {/* Announcement Configuration Form */}
              <form
                onSubmit={(e) => handleAnnouncementSave(e)}
                className="rounded-xl border border-neutral-200 bg-white p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#0A0B0F]">
                      Announcement &amp; Notice Settings
                    </h3>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      Send an instant popup notice, tournament schedule alert, or promo link to all users.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setAnnEnabled((prev) => !prev);
                    }}
                    className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold transition-colors shrink-0 cursor-pointer ${
                      annEnabled
                        ? 'bg-[#16A34A] text-white'
                        : 'bg-neutral-200 text-neutral-700 hover:bg-neutral-300'
                    }`}
                  >
                    {annEnabled ? 'Active: ON' : 'Status: OFF'}
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="admin-ann-title"
                    className="block text-xs font-semibold text-neutral-700 mb-1.5"
                  >
                    Announcement Heading
                  </label>
                  <input
                    id="admin-ann-title"
                    type="text"
                    required
                    maxLength={48}
                    value={annTitleInput}
                    onChange={(e) => setAnnTitleInput(e.target.value)}
                    placeholder="OP ESPORTS OFFICIAL NOTICE"
                    className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-bold text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-ann-message"
                    className="block text-xs font-semibold text-neutral-700 mb-1.5"
                  >
                    Announcement Message
                  </label>
                  <textarea
                    id="admin-ann-message"
                    rows={4}
                    required
                    maxLength={500}
                    value={annMessageInput}
                    onChange={(e) => setAnnMessageInput(e.target.value)}
                    placeholder="Write your announcement message for all players..."
                    className="w-full rounded-xl border border-neutral-300 bg-white p-3.5 text-xs text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-ann-image"
                    className="block text-xs font-semibold text-neutral-700 mb-1.5"
                  >
                    Banner Image URL (Optional)
                  </label>
                  <input
                    id="admin-ann-image"
                    type="text"
                    value={annImageUrlInput}
                    onChange={(e) => setAnnImageUrlInput(e.target.value)}
                    placeholder="https://... or /assets/..."
                    className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-mono-num text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="admin-ann-btn-label"
                      className="block text-xs font-semibold text-neutral-700 mb-1.5"
                    >
                      Button Text
                    </label>
                    <input
                      id="admin-ann-btn-label"
                      type="text"
                      maxLength={24}
                      value={annActionLabelInput}
                      onChange={(e) => setAnnActionLabelInput(e.target.value)}
                      placeholder="Got It / Join Telegram"
                      className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-semibold text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="admin-ann-btn-url"
                      className="block text-xs font-semibold text-neutral-700 mb-1.5"
                    >
                      Button Link URL (Optional)
                    </label>
                    <input
                      id="admin-ann-btn-url"
                      type="text"
                      value={annActionUrlInput}
                      onChange={(e) => setAnnActionUrlInput(e.target.value)}
                      placeholder="https://t.me/yourchannel"
                      className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-white px-3.5 text-xs font-mono-num text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="button"
                    disabled={busyId === 'ann-save'}
                    onClick={(e) => handleAnnouncementSave(e, true)}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {busyId === 'ann-save'
                      ? 'Publishing...'
                      : 'Publish & Turn ON Popup'}
                  </motion.button>

                  {announcementConfig.enabled && (
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      disabled={busyId === 'ann-save'}
                      onClick={(e) => handleAnnouncementSave(e, false)}
                      className="min-h-[44px] px-4 rounded-xl border border-[#DC2626]/35 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-bold disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      Turn OFF Popup
                    </motion.button>
                  )}
                </div>
              </form>
            </motion.section>
          )}

          {activeTab === 'players' && (
            <motion.section
              key="tab-players"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4"
            >
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={playerSearch}
                  onChange={(e) => setPlayerSearch(e.target.value)}
                  placeholder="Search by 5-digit ID, IGN, UID, or Phone"
                  className="w-full min-h-[42px] rounded-xl border border-neutral-300 bg-white pl-10 pr-4 text-xs text-[#0A0B0F] placeholder-neutral-400 focus:border-[#0A0B0F] focus:outline-none"
                />
              </div>

              {playersList.length === 0 ? (
                <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center">
                  <Users className="w-10 h-10 text-neutral-400 mx-auto mb-2" />
                  <p className="text-sm font-bold text-[#0A0B0F]">No players matched</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {playersList.map((p) => {
                    const uid5 = p.userId || derive5DigitUserId(p.regKey);
                    return (
                      <div
                        key={p.regKey}
                        className="rounded-xl border border-neutral-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#0A0B0F]">
                              {p.ign || 'OP ESPORTS Player'}
                            </span>
                            <span className="text-xs font-mono-num text-neutral-500">
                              ID {uid5}
                            </span>
                          </div>
                          <p className="text-xs text-neutral-600">
                            FF UID:{' '}
                            <strong className="font-mono-num text-[#0A0B0F]">
                              {p.ffUid || 'Not set'}
                            </strong>{' '}
                            · Phone: <span className="font-mono-num">{p.registrationNumber}</span>{' '}
                            · WA: <span className="font-mono-num">+91 {p.whatsappNumber}</span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                          <div className="text-right text-xs">
                            <p className="font-mono-num font-bold text-[#0A0B0F]">
                              Total: ₹{p.balance ?? 0}
                            </p>
                            <p className="font-mono-num text-neutral-500">
                              Dep ₹{p.depositBalance ?? 0} · Win ₹{p.withdrawBalance ?? 0}
                            </p>
                          </div>
                          <motion.button
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            onClick={() => {
                              playTapSound();
                              setWinningTargetUser(p);
                              setWinningAmount('');
                              setWinningNote('Match Winning Prize');
                            }}
                            className="min-h-[38px] px-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trophy className="w-3.5 h-3.5" />
                            <span>Add Winning</span>
                          </motion.button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      {/* Create / Edit Match Modal */}
      <AnimatePresence>
        {showMatchForm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setShowMatchForm(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white text-[#0A0B0F] shadow-2xl border border-neutral-200"
            >
              <div className="sticky top-0 z-10 bg-[#0A0B0F] text-white px-6 py-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-neutral-400">Tournament Builder</p>
                  <h2 className="font-display text-xl font-bold">
                    {editingMatch ? 'Edit Match & Rules' : 'Create New Match'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMatchForm(false)}
                  className="h-9 w-9 flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleMatchFormSubmit} className="p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Match Title
                    </label>
                    <input
                      type="text"
                      required
                      value={mTitle}
                      onChange={(e) => setMTitle(e.target.value)}
                      placeholder="e.g. Bermuda Pro Solo Rush"
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-sm focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Match Code (#)
                    </label>
                    <input
                      type="text"
                      maxLength={8}
                      value={mCode}
                      onChange={(e) => setMCode(e.target.value.replace(/[^0-9A-Za-z]/g, ''))}
                      placeholder="83848"
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Mode (Solo / Squad)
                    </label>
                    <select
                      value={mMode}
                      onChange={(e) => setMMode(e.target.value as MatchMode)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 text-sm focus:border-[#0A0B0F] focus:outline-none"
                    >
                      {MATCH_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Map
                    </label>
                    <select
                      value={mMap}
                      onChange={(e) => setMMap(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 text-sm focus:border-[#0A0B0F] focus:outline-none"
                    >
                      {MAP_OPTIONS.map((mp) => (
                        <option key={mp} value={mp}>
                          {mp}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Time / Schedule Label
                    </label>
                    <input
                      type="text"
                      required
                      value={mSchedule}
                      onChange={(e) => setMSchedule(e.target.value)}
                      placeholder="Today · 9:00 PM IST"
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-sm focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Pick Match Time (Auto-Hide After)
                    </label>
                    <input
                      type="datetime-local"
                      value={toDateTimeLocalValue(mStartTimeIso)}
                      onChange={(e) => applyDateTimePreset(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-xs focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Entry Price (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={mEntryFee}
                      onChange={(e) => setMEntryFee(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Prize Pool (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={mPrizePool}
                      onChange={(e) => setMPrizePool(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Per Kill (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={mPerKill}
                      onChange={(e) => setMPerKill(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Total Slots
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={100}
                      value={mTotalSlots}
                      onChange={(e) => setMTotalSlots(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Room ID (Optional)
                    </label>
                    <input
                      type="text"
                      value={mRoomId}
                      onChange={(e) => setMRoomId(e.target.value)}
                      placeholder="e.g. 9482716"
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Room Password (Optional)
                    </label>
                    <input
                      type="text"
                      value={mRoomPass}
                      onChange={(e) => setMRoomPass(e.target.value)}
                      placeholder="e.g. 1234"
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 px-3 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                    />
                  </div>
                </div>

                {editingMatch && (
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">
                      Match Status
                    </label>
                    <select
                      value={mStatus}
                      onChange={(e) =>
                        setMStatus(e.target.value as 'Open' | 'Live' | 'Completed')
                      }
                      className="w-full min-h-[42px] rounded-lg border border-neutral-300 bg-white px-3 text-sm focus:border-[#0A0B0F] focus:outline-none"
                    >
                      <option value="Open">Open</option>
                      <option value="Live">Live</option>
                      <option value="Completed">Completed</option>
                    </select>
                  </div>
                )}

                {/* Editable Rules Section */}
                <div className="space-y-2 pt-1">
                  <label className="block text-xs font-semibold text-neutral-700">
                    Match Rules (Editable)
                  </label>
                  <div className="space-y-2">
                    {mRules.map((rule, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={rule}
                          onChange={(e) => {
                            const next = [...mRules];
                            next[idx] = e.target.value;
                            setMRules(next);
                          }}
                          className="flex-1 min-h-[38px] rounded-lg border border-neutral-300 px-3 text-xs focus:border-[#0A0B0F] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setMRules(mRules.filter((_, i) => i !== idx));
                          }}
                          aria-label="Remove rule"
                          className="h-9 w-9 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newRuleText}
                      onChange={(e) => setNewRuleText(e.target.value)}
                      placeholder="Add new rule line..."
                      className="flex-1 min-h-[38px] rounded-lg border border-neutral-300 px-3 text-xs focus:border-[#0A0B0F] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newRuleText.trim()) return;
                        playTapSound();
                        setMRules([...mRules, newRuleText.trim()]);
                        setNewRuleText('');
                      }}
                      className="min-h-[38px] px-3 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-100 text-xs font-bold text-[#0A0B0F] shrink-0 cursor-pointer"
                    >
                      + Add Rule
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowMatchForm(false)}
                    className="min-h-[44px] px-4 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-100 text-xs font-bold text-[#0A0B0F] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingMatch}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-xs font-bold text-white disabled:opacity-60 cursor-pointer"
                  >
                    {savingMatch
                      ? 'Saving...'
                      : editingMatch
                        ? 'Save Match Changes'
                        : 'Publish Match Live'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick Send Room ID & Password Modal */}
      <AnimatePresence>
        {roomModalMatch && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setRoomModalMatch(null)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white text-[#0A0B0F] shadow-2xl border border-neutral-200 overflow-hidden"
            >
              <div className="bg-[#0A0B0F] text-white px-6 py-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-neutral-400">
                    #{getMatchCode(roomModalMatch)} · {roomModalMatch.title}
                  </p>
                  <h3 className="font-display text-xl font-bold">
                    Send Room ID & Password
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setRoomModalMatch(null)}
                  className="h-9 w-9 flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleQuickRoomSubmit} className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">
                    Room ID
                  </label>
                  <input
                    type="text"
                    required
                    value={quickRoomId}
                    onChange={(e) => setQuickRoomId(e.target.value)}
                    placeholder="Enter Free Fire Custom Room ID"
                    className="w-full min-h-[44px] rounded-xl border border-neutral-300 px-3.5 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">
                    Room Password
                  </label>
                  <input
                    type="text"
                    required
                    value={quickRoomPass}
                    onChange={(e) => setQuickRoomPass(e.target.value)}
                    placeholder="Enter Room Password"
                    className="w-full min-h-[44px] rounded-xl border border-neutral-300 px-3.5 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">
                    Game End Time (Auto-Hide Room ID &amp; Pass)
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={quickEndTimeLocal}
                    onChange={(e) => setQuickEndTimeLocal(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-neutral-300 px-3.5 text-xs font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {[
                      { label: '+15 min', mins: 15 },
                      { label: '+30 min', mins: 30 },
                      { label: '+1 hour', mins: 60 },
                      { label: '+2 hours', mins: 120 },
                    ].map((preset) => (
                      <button
                        key={preset.mins}
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setQuickEndTimeLocal(
                            toDateTimeLocalValue(
                              new Date(Date.now() + preset.mins * 60 * 1000).toISOString()
                            )
                          );
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-100 text-[11px] font-bold text-[#0A0B0F] cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setRoomModalMatch(null)}
                    className="min-h-[44px] px-4 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-100 text-xs font-bold text-[#0A0B0F] cursor-pointer"
                  >
                    Cancel
                  </button>
                  {(roomModalMatch.roomId || roomModalMatch.roomPass) && (
                    <button
                      type="button"
                      disabled={savingMatch}
                      onClick={handleClearRoomCredentials}
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-xs font-bold text-white cursor-pointer"
                    >
                      Hide Now
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={savingMatch}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-xs font-bold text-white cursor-pointer"
                  >
                    {savingMatch ? 'Sending...' : 'Send to All Joined Players'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Joined Match Players Modal */}
      <AnimatePresence>
        {playersModalMatch && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setPlayersModalMatch(null)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white text-[#0A0B0F] shadow-2xl border border-neutral-200"
            >
              <div className="sticky top-0 bg-[#0A0B0F] text-white px-6 py-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-neutral-400">
                    #{getMatchCode(playersModalMatch)} · {playersModalMatch.mode}
                  </p>
                  <h3 className="font-display text-xl font-bold">
                    Joined Players ({matchPlayers.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPlayersModalMatch(null)}
                  className="h-9 w-9 flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-2.5">
                {matchPlayers.length === 0 ? (
                  <p className="text-xs text-neutral-500 text-center py-6">
                    No players have joined this match yet.
                  </p>
                ) : (
                  matchPlayers.map((pl) => (
                    <div
                      key={pl.regKey}
                      className="rounded-xl border border-neutral-200 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0A0B0F] truncate">
                          Slot #{pl.slotNumber} · {pl.ign || pl.regKey}
                        </p>
                        <p className="text-[11px] text-neutral-500 font-mono-num">
                          FF UID: {pl.ffUid || 'Not set'} · WA: +91 {pl.whatsappNumber}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono-num text-neutral-400 shrink-0">
                        {formatTs(pl.joinedAt)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Credit Winning Modal */}
      <AnimatePresence>
        {winningTargetUser && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setWinningTargetUser(null)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white text-[#0A0B0F] shadow-2xl border border-neutral-200 overflow-hidden"
            >
              <div className="bg-[#0A0B0F] text-white px-6 py-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-neutral-400">
                    {winningTargetUser.ign || winningTargetUser.regKey}
                  </p>
                  <h3 className="font-display text-xl font-bold">Credit Match Winnings</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setWinningTargetUser(null)}
                  className="h-9 w-9 flex items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleWinningSubmit} className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">
                    Winning Amount (₹)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={winningAmount}
                    onChange={(e) => setWinningAmount(e.target.value)}
                    placeholder="Enter prize amount"
                    className="w-full min-h-[44px] rounded-xl border border-neutral-300 px-3.5 text-sm font-mono-num focus:border-[#0A0B0F] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">
                    Reason / Match Note
                  </label>
                  <input
                    type="text"
                    value={winningNote}
                    onChange={(e) => setWinningNote(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-neutral-300 px-3.5 text-sm focus:border-[#0A0B0F] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setWinningTargetUser(null)}
                    className="min-h-[44px] px-4 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-100 text-xs font-bold text-[#0A0B0F] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busyId === `win-${winningTargetUser.regKey}`}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-xs font-bold text-white cursor-pointer"
                  >
                    {busyId === `win-${winningTargetUser.regKey}`
                      ? 'Crediting...'
                      : 'Add to Withdrawable Balance'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
