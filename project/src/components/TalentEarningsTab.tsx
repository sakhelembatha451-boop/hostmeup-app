import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Wallet, Clock, CheckCircle2, ArrowUpRight, ShieldCheck, DollarSign, Loader2, Landmark, X } from 'lucide-react';
import type { Booking } from '@/types';

interface PayoutRequest {
  id: string;
  user_id: string;
  amount: number;
  bank_name: string;
  account_holder: string;
  account_number: string;
  branch_code: string | null;
  account_type: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  processed_at: string | null;
  created_at: string;
}

function formatCurrency(n: number | null) {
  if (n == null) return 'R0.00';
  return `R${Number(n).toFixed(2)}`;
}

const SA_BANKS = ['FNB', 'Capitec', 'Standard Bank', 'Absa', 'Nedbank', 'TymeBank', 'Discovery Bank', 'Other'];
const ACCOUNT_TYPES = ['cheque', 'savings', 'transmission'];

export const TalentEarningsTab: React.FC = () => {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [payoutsLoading, setPayoutsLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [useSavedBank, setUseSavedBank] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // modal fields
  const [bankName, setBankName] = useState('FNB');
  const [accountHolder, setAccountHolder] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [accountType, setAccountType] = useState('savings');
  const [amount, setAmount] = useState('');

  const loadEarningsData = useCallback(async () => {
    if (!profile?.id) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const authUserId = profile.id;

      const { data: artistProfile } = await supabase
        .from('artist_profiles')
        .select('id')
        .eq('user_id', authUserId)
        .maybeSingle();

      const targetArtistIds = Array.from(
        new Set([authUserId, artistProfile?.id].filter(Boolean))
      );

      const orFilter = targetArtistIds.length > 0
        ? `artist_id.in.(${targetArtistIds.join(',')}),client_id.eq.${authUserId}`
        : `client_id.eq.${authUserId}`;

      let { data, error } = await supabase
        .from('bookings')
        .select('*')
        .or(orFilter)
        .order('created_at', { ascending: false });

      if (error && targetArtistIds.length > 0) {
        const fallback = await supabase
          .from('bookings')
          .select('*')
          .in('artist_id', targetArtistIds)
          .order('created_at', { ascending: false });

        data = fallback.data;
        error = fallback.error;
      }

      if (error) throw error;
      const safeData = Array.isArray(data)
        ? data.filter((b: Booking & { is_deleted?: boolean }) => !b?.is_deleted)
        : [];
      setBookings(safeData);
    } catch (err) {
      console.error('Error loading earnings data:', err);
      setBookings([]);
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  const loadPayouts = useCallback(async () => {
    if (!profile?.id) return;
    setPayoutsLoading(true);
    try {
      const { data, error } = await supabase
        .from('payout_requests')
        .select('*')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      setPayouts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error loading payout requests:', err);
      setPayouts([]);
    } finally {
      setPayoutsLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    loadEarningsData();
    loadPayouts();
  }, [loadEarningsData, loadPayouts]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 text-ink animate-spin" />
      </div>
    );
  }

  const PLATFORM_FEE_RATE = 0.33;
  const safeBookings = Array.isArray(bookings) ? bookings : [];

  const grossEscrow = safeBookings
    .filter((b) => ['confirmed', 'accepted', 'checked_in'].includes(b.status) || b.deposit_paid)
    .reduce((sum, b) => sum + (b.total_price || b.total_amount || 0), 0);
  const netEscrow = Math.round(grossEscrow * (1 - PLATFORM_FEE_RATE) * 100) / 100;

  const grossCompleted = safeBookings
    .filter((b) => b.status === 'completed' || b.balance_paid || !!b.completed_at)
    .reduce((sum, b) => sum + (b.total_price || b.total_amount || 0), 0);
  const unlockedNet = Math.round(grossCompleted * (1 - PLATFORM_FEE_RATE) * 100) / 100;

  const grossLifetime = safeBookings
    .filter((b) => ['confirmed', 'accepted', 'completed', 'fully_paid'].includes(b.status))
    .reduce((sum, b) => sum + (b.total_price || b.total_amount || 0), 0);
  const netLifetime = Math.round(grossLifetime * (1 - PLATFORM_FEE_RATE) * 100) / 100;

  const reservedOrPaid = Math.round(
    payouts
      .filter((p) => ['pending', 'approved', 'paid'].includes(p.status))
      .reduce((sum, p) => sum + (p.amount || 0), 0) * 100
  ) / 100;
  const availableToWithdraw = Math.max(0, Math.round((unlockedNet - reservedOrPaid) * 100) / 100);

  const latestBankDetails = payouts.length > 0 ? payouts[0] : null;

  const openModal = () => {
    setError(null);
    if (latestBankDetails) {
      setUseSavedBank(true);
      setBankName(latestBankDetails.bank_name);
      setAccountHolder(latestBankDetails.account_holder);
      setAccountNumber(latestBankDetails.account_number);
      setBranchCode(latestBankDetails.branch_code || '');
      setAccountType(latestBankDetails.account_type);
    } else {
      setUseSavedBank(false);
      setBankName('FNB');
      setAccountHolder('');
      setAccountNumber('');
      setBranchCode('');
      setAccountType('savings');
    }
    setAmount(availableToWithdraw.toFixed(2));
    setShowModal(true);
  };

  const switchToEdit = () => {
    if (latestBankDetails) {
      setBankName(latestBankDetails.bank_name);
      setAccountHolder(latestBankDetails.account_holder);
      setAccountNumber(latestBankDetails.account_number);
      setBranchCode(latestBankDetails.branch_code || '');
      setAccountType(latestBankDetails.account_type);
    }
    setUseSavedBank(false);
  };

  const handleSubmit = async () => {
    setError(null);
    const parsedAmount = Number(amount);
    if (!parsedAmount || parsedAmount <= 0) {
      setError('Amount must be greater than 0.');
      return;
    }
    const amountInCents = Math.round(parsedAmount * 100);
    const availableInCents = Math.round(availableToWithdraw * 100);
    if (amountInCents > availableInCents) {
      setError(`Amount cannot exceed available balance of ${formatCurrency(availableToWithdraw)}.`);
      return;
    }
    if (!accountHolder.trim() || !accountNumber.trim()) {
      setError('Account holder and account number are required.');
      return;
    }
    setSubmitting(true);
    try {
      const { data, error: insertError } = await supabase
        .from('payout_requests')
        .insert({
          user_id: profile.id,
          amount: amountInCents / 100,
          bank_name: bankName,
          account_holder: accountHolder.trim(),
          account_number: accountNumber.trim(),
          branch_code: branchCode.trim() || null,
          account_type: accountType,
          status: 'pending',
        })
        .select('id');

      if (insertError) throw insertError;
      if (!data || data.length === 0) throw new Error('Payout request was not created. Please try again.');

      await loadPayouts();
      setShowModal(false);
    } catch (err: any) {
      console.error('Error creating payout request:', err);
      setError(err?.message || 'Failed to submit payout request.');
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadge = (status: string) => {
    const colors: Record<string, string> = {
      pending: 'bg-amber-50 text-amber-700 border-amber-200',
      approved: 'bg-blue-50 text-blue-700 border-blue-200',
      paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      rejected: 'bg-red-50 text-red-700 border-red-200',
    };
    return (
      <span className={`inline-block text-[10px] px-2.5 py-0.5 rounded-md uppercase font-bold tracking-wider border ${colors[status] || 'bg-zinc-100 text-zinc-700 border-zinc-200'}`}>
        {status}
      </span>
    );
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">

      {/* Vibe Banner: Commission Policy with Money/Dollar Icon */}
      <div className="bg-gradient-to-r from-emerald-950 via-zinc-900 to-black text-paper rounded-2xl p-6 shadow-md border border-emerald-900/40 relative overflow-hidden flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="absolute -right-10 -bottom-10 w-48 h-48 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />
        <div className="flex items-center gap-4 relative z-10">
          <div className="p-3 bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 rounded-xl">
            <DollarSign className="w-6 h-6" />
          </div>
          <div>
            <h4 className="font-display font-bold text-lg text-white">Secure Escrow & Transparent Payouts</h4>
            <p className="text-xs text-zinc-400 mt-0.5">33% standard platform fee applies to support 24/7 dual-escrow safety and instant bookings.</p>
          </div>
        </div>
        <div className="px-4 py-1.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold uppercase tracking-wider rounded-full relative z-10">
          Transparent 33% Rate
        </div>
      </div>

      {/* Financial Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

        {/* Lifetime Earnings Card */}
        <div className="bg-white rounded-2xl p-6 shadow-xs border border-line hover:border-emerald-500/50 transition-all group">
          <div className="flex items-center justify-between text-ink-400 mb-3">
            <span className="text-xs uppercase tracking-wide-sm font-bold text-zinc-500">Total Lifetime Net</span>
            <div className="p-2 bg-emerald-50 text-emerald-700 rounded-lg group-hover:scale-110 transition-transform">
              <Wallet className="w-5 h-5" />
            </div>
          </div>
          <p className="text-4xl font-display font-bold text-ink tracking-tight">{formatCurrency(netLifetime)}</p>
          <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-semibold mt-3">
            <ArrowUpRight className="w-4 h-4" /> Clean cash after 33% platform split
          </div>
        </div>

        {/* Escrow Card */}
        <div className="bg-white rounded-2xl p-6 shadow-xs border border-line hover:border-amber-500/50 transition-all group">
          <div className="flex items-center justify-between text-ink-400 mb-3">
            <span className="text-xs uppercase tracking-wide-sm font-bold text-zinc-500">Locked in Escrow</span>
            <div className="p-2 bg-amber-50 text-amber-700 rounded-lg group-hover:scale-110 transition-transform">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <p className="text-4xl font-display font-bold text-ink tracking-tight">{formatCurrency(netEscrow)}</p>
          <p className="text-xs text-zinc-500 mt-3">Released automatically upon event sign-off</p>
        </div>

        {/* Available Payout Card */}
        <div className="bg-gradient-to-br from-ink to-zinc-900 text-paper rounded-2xl p-6 shadow-lg border border-ink relative overflow-hidden flex flex-col justify-between">
          <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/20 rounded-full blur-xl pointer-events-none" />
          <div>
            <div className="flex items-center justify-between text-zinc-400 mb-3 relative z-10">
              <span className="text-xs uppercase tracking-wide-sm font-bold text-emerald-400">Ready to Withdraw</span>
              <div className="p-2 bg-emerald-500/20 text-emerald-300 rounded-lg">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>
            <p className="text-4xl font-display font-bold text-white tracking-tight relative z-10">{formatCurrency(availableToWithdraw)}</p>
          </div>
          <button
            onClick={openModal}
            disabled={availableToWithdraw <= 0}
            className="mt-5 w-full bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-700 disabled:text-zinc-400 disabled:cursor-not-allowed text-black text-xs uppercase font-bold tracking-wider py-3 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer relative z-10"
          >
            <Landmark className="w-4 h-4" /> Request Payout to Bank
          </button>
        </div>

      </div>

      {/* Booking Breakdown Table */}
      <div className="bg-white rounded-2xl shadow-xs border border-line overflow-hidden">
        <div className="px-6 py-5 border-b border-line flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 bg-paper-100/30">
          <h3 className="font-display font-bold text-ink text-lg">Gig Earnings & Breakdown</h3>
          <span className="text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-full font-bold uppercase tracking-wider inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> HostMeUp Dual-Escrow Protected
          </span>
        </div>

        {safeBookings.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <Wallet className="w-10 h-10 text-zinc-300 mx-auto animate-pulse" />
            <p className="text-sm font-medium text-ink">No bookings or payouts yet</p>
            <p className="text-xs text-zinc-400 max-w-sm mx-auto">When hosts book your talent services and deposits clear, your earnings and 33% breakdowns will appear right here.</p>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {safeBookings.map((b) => {
              const grossAmount = b.total_price || b.total_amount || 0;
              const platformFee = grossAmount * PLATFORM_FEE_RATE;
              const netAmount = grossAmount - platformFee;

              return (
                <div key={b.id} className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:bg-paper-100/40 transition">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-display font-bold text-ink text-base">{b.event_name || 'Untitled Event'}</p>
                      {b.is_arrival_verified && (
                        <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 font-bold uppercase tracking-wider rounded-md">
                          <ShieldCheck className="w-3 h-3 text-emerald-600" /> Verified Arrival
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400">
                      Event Date: {b.event_date ? new Date(b.event_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'N/A'}
                    </p>
                  </div>

                  <div className="w-full sm:w-auto text-left sm:text-right space-y-1.5 bg-paper-200/50 sm:bg-transparent p-4 sm:p-0 rounded-xl border sm:border-0 border-line">
                    <div className="text-xs text-zinc-500">
                      Gross Total: <span className="font-semibold text-ink">{formatCurrency(grossAmount)}</span>
                    </div>
                    <div className="text-xs text-zinc-500">
                      Platform Split (33%): <span className="font-semibold text-zinc-700">-{formatCurrency(platformFee)}</span>
                    </div>
                    <div className="text-base font-display font-bold text-emerald-700 pt-1 border-t border-line/60">
                      Your Net: {formatCurrency(netAmount)}
                    </div>
                    <div>
                      <span className="inline-block mt-1 text-[10px] px-2.5 py-0.5 rounded-md uppercase font-bold tracking-wider bg-zinc-100 text-zinc-700 border border-zinc-200">
                        {b.status.replace('_', ' ')}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Payout History */}
      <div className="bg-white rounded-2xl shadow-xs border border-line overflow-hidden">
        <div className="px-6 py-5 border-b border-line bg-paper-100/30">
          <h3 className="font-display font-bold text-ink text-lg">Payout History</h3>
        </div>
        {payoutsLoading ? (
          <div className="py-10 flex items-center justify-center">
            <Loader2 className="w-5 h-5 text-ink animate-spin" />
          </div>
        ) : payouts.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm text-zinc-400">No payout requests yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {payouts.map((p) => {
              const last4 = p.account_number.slice(-4);
              return (
                <div key={p.id} className="p-4 flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-ink">{formatCurrency(p.amount)}</p>
                    <p className="text-xs text-zinc-500">
                      {new Date(p.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · {p.bank_name} · ••••{last4}
                    </p>
                  </div>
                  {statusBadge(p.status)}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Payout Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShowModal(false)}>
          <div className="bg-zinc-900 border border-emerald-900/40 text-paper rounded-2xl p-6 max-w-md w-full shadow-2xl relative" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setShowModal(false)} className="absolute top-4 right-4 text-zinc-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
            <h3 className="font-display font-bold text-lg text-white mb-4">Request Payout to Bank</h3>
            {error && (
              <div className="mb-3 text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-2">{error}</div>
            )}
            {useSavedBank && latestBankDetails ? (
              <div className="bg-zinc-800/50 border border-zinc-700 rounded-xl p-3 mb-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">Saved bank account</span>
                </div>
                <div className="space-y-1 text-xs text-zinc-300">
                  <div className="flex justify-between">
                    <span>Bank</span>
                    <span className="text-right font-medium">{latestBankDetails.bank_name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Account holder</span>
                    <span className="text-right font-medium">{latestBankDetails.account_holder}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Account number</span>
                    <span className="text-right font-medium">••••{latestBankDetails.account_number.slice(-4)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Account type</span>
                    <span className="text-right font-medium">{latestBankDetails.account_type}</span>
                  </div>
                  {latestBankDetails.branch_code && (
                    <div className="flex justify-between">
                      <span>Branch code</span>
                      <span className="text-right font-medium">{latestBankDetails.branch_code}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Amount</span>
                    <span className="text-right font-medium text-emerald-400">R{availableToWithdraw.toFixed(2)}</span>
                  </div>
                </div>
                <div className="mt-2">
                  <label className="block font-semibold text-zinc-300 mb-1">Amount (max {formatCurrency(availableToWithdraw)})</label>
                  <input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full border border-zinc-700 bg-zinc-800 text-white p-2 rounded" />
                </div>
                <button
                  onClick={switchToEdit}
                  className="mt-2 w-full text-xs text-emerald-400 hover:text-emerald-300 underline underline-offset-4"
                >
                  Change Bank Details
                </button>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-zinc-300">Bank Name</label>
                  {latestBankDetails && (
                    <button
                      onClick={() => setUseSavedBank(true)}
                      className="text-xs text-emerald-400 hover:text-emerald-300 underline underline-offset-4"
                    >
                      Use Saved Account
                    </button>
                  )}
                </div>
                <select value={bankName} onChange={(e) => setBankName(e.target.value)} className="w-full border border-zinc-700 bg-zinc-800 text-white p-2 rounded">
                  {SA_BANKS.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
                <div>
                  <label className="block font-semibold text-zinc-300 mb-1">Account Holder</label>
                  <input value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} className="w-full border border-zinc-700 bg-zinc-800 text-white p-2 rounded" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-300 mb-1">Account Number</label>
                  <input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className="w-full border border-zinc-700 bg-zinc-800 text-white p-2 rounded" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-300 mb-1">Branch Code (optional)</label>
                  <input value={branchCode} onChange={(e) => setBranchCode(e.target.value)} className="w-full border border-zinc-700 bg-zinc-800 text-white p-2 rounded" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-300 mb-1">Account Type</label>
                  <select value={accountType} onChange={(e) => setAccountType(e.target.value)} className="w-full border border-zinc-700 bg-zinc-800 text-white p-2 rounded">
                    {ACCOUNT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-300 mb-1">Amount (max {formatCurrency(availableToWithdraw)})</label>
                  <input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full border border-zinc-700 bg-zinc-800 text-white p-2 rounded" />
                </div>
              </div>
            )}
            <div className="flex items-center justify-end gap-3 mt-5 pt-3 border-t border-zinc-700">
              <button onClick={() => setShowModal(false)} className="btn-outline px-4 py-2 text-xs uppercase tracking-wide-sm text-zinc-300">Cancel</button>
              <button
                onClick={handleSubmit}
                disabled={submitting}
                className="bg-emerald-500 hover:bg-emerald-400 disabled:bg-emerald-700 text-black px-5 py-2 text-xs uppercase font-semibold rounded tracking-wide-sm flex items-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Submit Request
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
