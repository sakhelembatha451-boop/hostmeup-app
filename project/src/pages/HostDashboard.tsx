import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { createNotification } from '@/lib/messaging';
import {
  Calendar,
  MapPin,
  Clock,
  Loader2,
  CalendarPlus,
  ShieldAlert,
  AlertCircle,
  Trash2,
  CheckSquare,
  Square,
  X,
  KeyRound,
  CheckCircle2,
  ExternalLink,
  Clock3,
  MapPinCheck,
  PartyPopper,
  LogOut,
  Star,
  Plus,
  Radio,
  Sparkles,
  FileText,
  Check,
  FileAudio,
  FileVideo,
  Image as ImageIcon
} from 'lucide-react';
import type { Booking } from '@/types';
import { StatusBadge, EmptyState } from '@/components/UI';
import HostStatusBadge from '@/components/HostStatusBadge';
import ReviewModal from '@/components/ReviewModal';

type BookingWithArtist = Booking & {
  balance_paid?: boolean;
  deposit_paid?: boolean;
  verification_pin?: string;
  verification_token?: string;
  is_arrival_verified?: boolean;
  arrival_verified_at?: string;
  completed_at?: string;
  has_reviewed?: boolean;
  artist?: { id: string; full_name: string; avatar_url: string | null; location: string };
};

interface HostReviewItem {
  id: string;
  rating: number;
  comment?: string;
  created_at: string;
  reviewer_id?: string;
  reviewer?: {
    full_name?: string;
    avatar_url?: string;
  };
}

interface GigPitchWithDetails {
  id: string;
  gig_id: string;
  artist_id: string;
  proposed_rate: number;
  available_time_slot?: string;
  equipment_offered?: string;
  pitch_message?: string;
  media_urls?: string[];
  status: 'pending' | 'shortlisted' | 'accepted' | 'declined';
  created_at: string;
  gig?: {
    id: string;
    title: string;
    budget: number;
    event_date: string;
    location: string;
    start_time: string;
    duration: number;
  };
  artist?: {
    id: string;
    full_name: string;
    avatar_url: string | null;
    location: string;
  };
}

function formatCurrency(n: number | null | undefined) {
  if (n == null) return '—';
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);
}

function formatTimeOnly(dateString: string | null | undefined) {
  if (!dateString) return null;
  try {
    return new Date(dateString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return null;
  }
}

const YOCO_PAYMENT_PAGE_URL = 'https://pay.yoco.com/hostmeup';

export default function HostDashboard() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [bookings, setBookings] = useState<BookingWithArtist[]>([]);
  const [gigPitches, setGigPitches] = useState<GigPitchWithDetails[]>([]);
  const [selectedPitchForModal, setSelectedPitchForModal] = useState<GigPitchWithDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');
  const [pitchFilter, setPitchFilter] = useState<string>('all');
  const [selectedBooking, setSelectedBooking] = useState<BookingWithArtist | null>(null);

  // Review Modal State (For rating artists)
  const [reviewBookingTarget, setReviewBookingTarget] = useState<BookingWithArtist | null>(null);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);

  // Host Reviews State (Feedback received from artists)
  const [hostReviews, setHostReviews] = useState<HostReviewItem[]>([]);

  // Host Event Recaps State
  const [hostRecaps, setHostRecaps] = useState<Record<string, { id: string; photo_urls: string[]; published: boolean; event_title: string; area_label: string; summary: string; talent_category_label: string | null }>>({});
  const [recapBookingTarget, setRecapBookingTarget] = useState<BookingWithArtist | null>(null);
  const [isRecapModalOpen, setIsRecapModalOpen] = useState(false);
  const [recapEventTitle, setRecapEventTitle] = useState('');
  const [recapAreaLabel, setRecapAreaLabel] = useState('');
  const [recapSummary, setRecapSummary] = useState('');
  const [recapTalentLabel, setRecapTalentLabel] = useState('');
  const [recapPublished, setRecapPublished] = useState(false);
  const [recapPhotos, setRecapPhotos] = useState<string[]>([]);
  const [recapUploading, setRecapUploading] = useState(false);
  const [recapSubmitting, setRecapSubmitting] = useState(false);
  const [recapDeleting, setRecapDeleting] = useState(false);
  const [recapError, setRecapError] = useState<string | null>(null);

  const [selectedBookingIds, setSelectedBookingIds] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [approvingBookingId, setApprovingBookingId] = useState<string | null>(null);
  const [submittingRefId, setSubmittingRefId] = useState<string | null>(null);
  const [refInput, setRefInput] = useState('');

  const [hostVerification, setHostVerification] = useState<{
    is_identity_verified: boolean;
    verification_status: 'pending' | 'approved' | 'rejected' | null;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!profile?.id) {
      setLoading(false);
      return;
    }

    try {
      let rawBookings: any[] = [];

      const { data, error } = await supabase
        .from('bookings')
        .select('*')
        .or(`host_id.eq.${profile.id},client_id.eq.${profile.id}`)
        .eq('deleted_by_host', false)
        .order('created_at', { ascending: false });

      if (!error && data) {
        rawBookings = data;
      }

      if (rawBookings.length > 0) {
        const artistIds = Array.from(new Set(rawBookings.map((b) => b?.artist_id || b?.client_id).filter(Boolean)));
        const bookingIds = rawBookings.map((b) => b.id);
        
        let profileMap = new Map();
        if (artistIds.length > 0) {
          const { data: artistProfiles } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url, location')
            .in('id', artistIds);

          profileMap = new Map((artistProfiles || []).map((p) => [p.id, p]));
        }

        let reviewedBookingIds = new Set<string>();
        if (bookingIds.length > 0) {
          const { data: existingReviews } = await supabase
            .from('reviews')
            .select('booking_id')
            .in('booking_id', bookingIds);

          if (existingReviews) {
            reviewedBookingIds = new Set(existingReviews.map((r) => r.booking_id));
          }
        }

        rawBookings = rawBookings.map((b) => ({
          ...b,
          artist: profileMap.get(b?.artist_id) || profileMap.get(b?.client_id) || null,
          has_reviewed: reviewedBookingIds.has(b.id),
        }));
      }

      setBookings(rawBookings as BookingWithArtist[]);

      // Load existing host_event_recaps for this host
      try {
        const { data: recapData } = await supabase
          .from('host_event_recaps')
          .select('id, booking_id, photo_urls, published, event_title, area_label, summary, talent_category_label')
          .eq('host_id', profile.id);
        if (recapData) {
          const map: Record<string, any> = {};
          for (const r of recapData) map[r.booking_id] = r;
          setHostRecaps(map);
        }
      } catch (e) {
        console.error('Error loading host event recaps:', e);
      }

      if (selectedBooking) {
        const updatedSelected = rawBookings.find((b) => b?.id === selectedBooking.id);
        if (updatedSelected) setSelectedBooking(updatedSelected);
      }

      const { data: hostData } = await supabase
        .from('host_profiles')
        .select('is_identity_verified, verification_status')
        .eq('id', profile.id)
        .maybeSingle();

      if (hostData) {
        setHostVerification(hostData);
      }

      // Fetch reviews targeting this host
      const { data: reviewData, error: reviewErr } = await supabase
        .from('reviews')
        .select(`
          id,
          rating,
          comment,
          created_at,
          reviewer_id,
          reviewer:reviewer_id (full_name, avatar_url)
        `)
        .eq('target_host_id', profile.id)
        .order('created_at', { ascending: false });

      if (!reviewErr && reviewData) {
        setHostReviews(reviewData as HostReviewItem[]);
      }

      // Fetch Gigs posted by this host to find incoming pitches
      const { data: hostGigs } = await supabase
        .from('gigs')
        .select('id, title, budget, event_date, location, start_time, duration')
        .eq('host_id', profile.id);

      if (hostGigs && hostGigs.length > 0) {
        const gigIds = hostGigs.map((g) => g.id);
        const gigMap = new Map(hostGigs.map((g) => [g.id, g]));

        const { data: pitchData } = await supabase
          .from('gig_pitches')
          .select('*')
          .in('gig_id', gigIds)
          .order('created_at', { ascending: false });

        if (pitchData && pitchData.length > 0) {
          const artistIds = Array.from(new Set(pitchData.map((p) => p.artist_id)));
          const { data: artistProfiles } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url, location')
            .in('id', artistIds);

          const artistMap = new Map((artistProfiles || []).map((a) => [a.id, a]));

          const formattedPitches: GigPitchWithDetails[] = pitchData.map((p) => ({
            ...p,
            gig: gigMap.get(p.gig_id),
            artist: artistMap.get(p.artist_id),
          }));

          setGigPitches(formattedPitches);
        } else {
          setGigPitches([]);
        }
      } else {
        setGigPitches([]);
      }
    } catch (err) {
      console.error('Error loading host dashboard data:', err);
      setBookings([]);
      setGigPitches([]);
    } finally {
      setLoading(false);
    }
  }, [profile?.id, selectedBooking]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleUpdatePitchStatus = async (
    pitch: GigPitchWithDetails, 
    newStatus: 'shortlisted' | 'accepted' | 'declined'
  ) => {
    try {
      const { error } = await supabase
        .from('gig_pitches')
        .update({ status: newStatus })
        .eq('id', pitch.id);

      if (error) throw error;

      if (newStatus === 'accepted' && profile?.id && pitch.artist_id) {
        const gigInfo = pitch.gig;
        const totalBudget = pitch.proposed_rate || gigInfo?.budget || 0;

        const { data: bookingData, error: bookingErr } = await supabase
          .from('bookings')
          .insert({
            host_id: profile.id,
            artist_id: pitch.artist_id,
            gig_id: pitch.gig_id,
            total_price: totalBudget,
            event_date: gigInfo?.event_date || new Date().toISOString(),
            event_name: gigInfo?.title || 'Gig Booking',
            location: gigInfo?.location || '',
            start_time: gigInfo?.start_time || '18:00',
            gig_duration: gigInfo?.duration ? `${gigInfo.duration} hrs` : '2 hrs',
            status: 'pending_deposit',
            deposit_amount: totalBudget * 0.4, // Updated to 40% deposit calculation
          })
          .select()
          .single();

        if (bookingErr) {
          console.error('Error auto-creating booking upon pitch acceptance:', bookingErr);
          throw bookingErr;
        }

        if (bookingData?.id) {
          navigate(`/book/${bookingData.id}`);
          return;
        }
      }

      await loadData();
      alert(`Pitch successfully ${newStatus}!`);
    } catch (err: any) {
      console.error('Error updating pitch status:', err);
      alert(`Could not update pitch: ${err?.message || 'Please try again.'}`);
    }
  };

  const handleApproveCheckout = async (
    bookingId: string, 
    artistId: string, 
    eventName: string, 
    balancePaid: boolean, 
    remainingAmount: number
  ) => {
    setApprovingBookingId(bookingId);
    try {
      // 1. Update booking status to completed
      const { error: updateError } = await supabase
        .from('bookings')
        .update({
          status: 'completed',
          completed_at: new Date().toISOString(),
          notes: `[Checkout approved by host at ${new Date().toLocaleTimeString()}]`,
        })
        .eq('id', bookingId);

      if (updateError) throw updateError;

      // 2. Notify the artist
      if (artistId) {
        await createNotification(
          artistId,
          'checkout_approved',
          'Checkout Approved! 🎉',
          `Your check-out for "${eventName}" has been approved by the host. Gig completed successfully!`,
          '/artist-dashboard',
          bookingId
        );
      }

      // 3. Escrow & Balance Verification: If balance is unpaid, notify host to clear remaining balance
      if (!balancePaid && profile?.id) {
        await createNotification(
          profile.id,
          'remaining_balance_reminder',
          'Final Payment Required 💳',
          `Checkout approved for "${eventName}", but your remaining balance of R ${remainingAmount.toLocaleString()} is still due. Please settle via Yoco.`,
          '/host-dashboard',
          bookingId
        );
        alert(`Checkout approved successfully! Note: You still have a remaining balance of R ${remainingAmount.toLocaleString()} due for this event.`);
      } else {
        alert('Checkout approved successfully! Booking marked as completed.');
      }

      await loadData();
    } catch (err: any) {
      console.error('Error approving checkout:', err);
      alert('Failed to approve checkout. Please try again.');
    } finally {
      setApprovingBookingId(null);
    }
  };

  const handleDeleteBookings = async (idsToDelete: string[]) => {
    if (idsToDelete.length === 0) return;

    const confirmMsg = idsToDelete.length === 1 
      ? "Are you sure you want to delete this booking card?"
      : `Are you sure you want to delete ${idsToDelete.length} booking cards?`;

    if (!window.confirm(confirmMsg)) return;

    setIsDeleting(true);
    try {
      const { error } = await supabase
        .from('bookings')
        .update({ deleted_by_host: true })
        .in('id', idsToDelete);

      if (error) {
        console.error('Error soft-deleting bookings:', error);
        throw error;
      }

      setSelectedBookingIds((prev) => prev.filter((id) => !idsToDelete.includes(id)));
      if (selectedBooking && idsToDelete.includes(selectedBooking.id)) {
        setSelectedBooking(null);
      }
      loadData();
    } catch (err) {
      console.error('Error deleting bookings:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  const renderCustomStatusBadge = (booking: BookingWithArtist) => {
    const isCompleted = booking.status === 'completed' || !!booking.completed_at;
    const isPendingCheckoutApproval = booking.status === 'pending_checkout_approval' || booking.notes?.includes('Awaiting Host Approval');
    const isCheckedIn = booking.is_arrival_verified || booking.status === 'checked_in';
    const isFullyPaid = booking.balance_paid || booking.status === 'fully_paid';
    const isDepositPaid = booking.deposit_paid || booking.status?.toLowerCase() === 'confirmed';
    const isPendingVerification = booking.status?.toLowerCase() === 'pending_verification';

    if (isCompleted) {
      return (
        <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-purple-50 text-purple-800 border border-purple-200 rounded-sm inline-flex items-center gap-1">
          <PartyPopper className="w-3.5 h-3.5 text-purple-600" /> Event Completed
        </span>
      );
    }

    if (isPendingCheckoutApproval) {
      return (
        <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-purple-50 text-purple-900 border border-purple-300 rounded-sm inline-flex items-center gap-1 animate-pulse">
          <LogOut className="w-3.5 h-3.5 text-purple-700" /> Checkout Pending Approval
        </span>
      );
    }

    if (isCheckedIn) {
      return (
        <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-sm inline-flex items-center gap-1">
          <MapPinCheck className="w-3.5 h-3.5 text-emerald-600" /> Checked In
        </span>
      );
    }

    if (isFullyPaid) {
      return (
        <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-sm inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Balance Paid
        </span>
      );
    }

    if (isDepositPaid) {
      return (
        <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-teal-50 text-teal-800 border border-teal-200 rounded-sm inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" /> Deposit Paid
        </span>
      );
    }

    if (isPendingVerification) {
      return (
        <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200 rounded-sm inline-flex items-center gap-1">
          <Clock3 className="w-3.5 h-3.5 text-amber-600 animate-pulse" /> Pending Verification
        </span>
      );
    }

    return <StatusBadge status={booking.status} />;
  };

  const renderPitchStatusBadge = (status: string) => {
    switch (status) {
      case 'accepted':
        return <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-sm inline-flex items-center gap-1"><Check className="w-3.5 h-3.5 text-emerald-600" /> Accepted</span>;
      case 'shortlisted':
        return <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-blue-50 text-blue-800 border border-blue-300 rounded-sm inline-flex items-center gap-1"><Sparkles className="w-3.5 h-3.5 text-blue-600" /> Shortlisted</span>;
      case 'declined':
        return <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-red-50 text-red-800 border border-red-300 rounded-sm inline-flex items-center gap-1"><X className="w-3.5 h-3.5 text-red-600" /> Declined</span>;
      default:
        return <span className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-purple-50 text-purple-900 border border-purple-200 rounded-sm inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-purple-700 animate-pulse" /> Pending Review</span>;
    }
  };

  const toggleSelectBooking = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedBookingIds((prev) => 
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    const visibleIds = filtered.map((b) => b.id);
    if (selectedBookingIds.length === visibleIds.length) {
      setSelectedBookingIds([]);
    } else {
      setSelectedBookingIds(visibleIds);
    }
  };

  const updateBookingStatus = async (id: string, status: string) => {
    await supabase.from('bookings').update({ status }).eq('id', id);
    loadData();
  };

  // ---- Host Event Recap handlers ----
  const openRecapModal = async (booking: BookingWithArtist) => {
    setRecapError(null);
    setRecapBookingTarget(booking);
    setRecapPhotos([]);
    setRecapPublished(false);
    setRecapSubmitting(false);

    const existing = hostRecaps[booking.id];
    if (existing) {
      setRecapEventTitle(existing.event_title || '');
      setRecapAreaLabel(existing.area_label || '');
      setRecapSummary(existing.summary || '');
      setRecapTalentLabel(existing.talent_category_label || '');
      setRecapPublished(existing.published);
      setRecapPhotos(existing.photo_urls || []);
    } else {
      setRecapEventTitle(booking.event_name || '');
      setRecapAreaLabel('');
      setRecapSummary('');
      setRecapTalentLabel('');
      setRecapPublished(false);
    }

    setIsRecapModalOpen(true);
  };

  const handleRecapPhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 4);
    const readerPromises = files.map((f) => new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => reject(new Error('Failed to read image file.'));
      r.readAsDataURL(f);
    }));
    Promise.all(readerPromises).then((urls) => {
      setRecapPhotos(prev => [...prev, ...urls]);
    }).catch((err) => {
      setRecapError(err.message);
    });
  };

  const removeRecapPhoto = (idx: number) => {
    setRecapPhotos(prev => prev.filter((_, i) => i !== idx));
  };

  const handleRemoveUploadedPhoto = async (photoUrl: string) => {
    try {
      const path = decodeURIComponent(photoUrl.split('/media/')[1] || '');
      const { error: removeErr } = await supabase.storage.from('media').remove([path]);
      if (removeErr) throw removeErr;
      setRecapPhotos(prev => prev.filter((p) => p !== photoUrl));
    } catch (err: any) {
      setRecapError(err.message || 'Failed to remove photo.');
    }
  };

  const handleDeleteRecap = async () => {
    const existing = recapBookingTarget ? hostRecaps[recapBookingTarget.id] : null;
    if (!existing) return;

    if (!window.confirm('Delete this event recap and its uploaded photos? This action cannot be undone.')) return;

    setRecapDeleting(true);
    setRecapError(null);
    try {
      const { data: deletedRows, error: deleteErr } = await supabase
        .from('host_event_recaps')
        .delete()
        .eq('id', existing.id)
        .eq('host_id', profile?.id || '')
        .select('id');

      if (deleteErr) throw deleteErr;
      if (!deletedRows || deletedRows.length === 0) {
        throw new Error('Failed to delete recap — Supabase returned 0 rows (RLS may be blocking the delete).');
      }

      if (existing.photo_urls && existing.photo_urls.length > 0) {
        for (const url of existing.photo_urls) {
          const path = decodeURIComponent(url.split('/media/')[1] || '');
          if (path) {
            await supabase.storage.from('media').remove([path]);
          }
        }
      }

      setHostRecaps(prev => {
        const next = { ...prev };
        delete next[recapBookingTarget?.id || ''];
        return next;
      });
      await loadData();
      setIsRecapModalOpen(false);
    } catch (err: any) {
      setRecapError(err.message || 'Failed to delete recap. Please try again.');
    } finally {
      setRecapDeleting(false);
    }
  };

  const handleRecapSubmit = async () => {
    if (!recapBookingTarget) return;
    setRecapError(null);
    setRecapSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('You must be logged in to post an event recap.');
      if (recapPhotos.length > 4) throw new Error('Maximum of 4 photos allowed.');
      if (!recapSummary.trim()) throw new Error('Please enter a short event recap summary.');

      // Upload any local data-URL photos to the media bucket under host-recaps/${hostId}/${bookingId}/
      const uploadedPhotoUrls: string[] = [];
      const localPhotos = recapPhotos.filter((p) => p.startsWith('data:'));
      const keepRemote = recapPhotos.filter((p) => !p.startsWith('data:'));
      for (const photo of localPhotos) {
        const mime = photo.split(';')[0].split(':')[1] || 'image/png';
        const b64 = photo.split(',')[1];
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const file = new File([bytes], `recap_${Date.now()}.${mime.split('/')[1] || 'png'}`, { type: mime });
        const filePath = `host-recaps/${user.id}/${recapBookingTarget.id}/recap_${Date.now()}.${file.name.split('.').pop()}`;
        const { error: uploadErr } = await supabase.storage.from('media').upload(filePath, file, { upsert: true });
        if (uploadErr) throw uploadErr;
        const { data: pub } = supabase.storage.from('media').getPublicUrl(filePath);
        if (pub?.publicUrl) uploadedPhotoUrls.push(pub.publicUrl);
      }

      const payload: any = {
        booking_id: recapBookingTarget.id,
        host_id: user.id,
        event_title: recapEventTitle.trim() || recapBookingTarget.event_name || 'Event Recap',
        area_label: recapAreaLabel.trim(),
        summary: recapSummary.trim(),
        talent_category_label: recapTalentLabel.trim() || null,
        photo_urls: [...keepRemote, ...uploadedPhotoUrls],
        published: recapPublished,
      };

      const { data: upserted, error: upsertErr } = await supabase
        .from('host_event_recaps')
        .upsert(payload, { onConflict: 'booking_id' })
        .select('id');

      if (upsertErr) throw upsertErr;
      if (!upserted || upserted.length === 0) {
        throw new Error('Event recap save failed — Supabase returned 0 rows (RLS may be blocking the save).');
      }

      setHostRecaps(prev => ({ ...prev, [recapBookingTarget.id]: { id: upserted[0].id, photo_urls: payload.photo_urls, published: recapPublished, event_title: payload.event_title, area_label: payload.area_label, summary: payload.summary, talent_category_label: payload.talent_category_label } }));
      await loadData();
      setIsRecapModalOpen(false);
    } catch (err: any) {
      setRecapError(err.message || 'Failed to save event recap. Please try again.');
    } finally {
      setRecapSubmitting(false);
    }
  };

  const handlePaymentRedirect = (booking: BookingWithArtist, type: 'deposit' | 'remaining') => {
    // Dynamic calculation: Deposit is calculated as 40% if not stored directly
    const computedDeposit = booking.deposit_amount ?? ((booking.total_price || 0) * 0.4);
    const amountToPay = type === 'deposit' 
      ? computedDeposit 
      : ((booking.total_price || 0) - computedDeposit);

    const successUrl = `${window.location.origin}/success?booking_id=${booking.id}`;
    const yocoCheckoutUrl = `${YOCO_PAYMENT_PAGE_URL}?amount=${amountToPay}&success_url=${encodeURIComponent(successUrl)}`;
    
    window.open(yocoCheckoutUrl, '_blank', 'noopener,noreferrer');
  };

  const submitPaymentReference = async (booking: BookingWithArtist) => {
    if (!refInput.trim()) {
      alert('Please enter your Yoco payment reference or transaction ID.');
      return;
    }

    try {
      const { data, error } = await supabase.functions.invoke('verify-yoco-payment', {
        body: {
          booking_id: booking.id,
          yoco_reference: refInput.trim(),
        },
      });

      if (error) {
        alert(`Verification Failed: ${error.message || 'Could not verify payment with server.'}`);
        return;
      }

      if (data && data.success === true) {
        // Automatically notify the artist to review and approve the Yoco reference
        const artistTargetId = booking.artist_id || booking.client_id;
        if (artistTargetId) {
          await createNotification(
            artistTargetId,
            'payment_verification_required',
            'Remaining Payment Submitted 💳',
            `The host has submitted Yoco reference "${refInput.trim()}" for the remaining balance. Please review and approve it on your dashboard.`,
            '/artist-dashboard',
            booking.id
          );
        }

        alert('Reference submitted successfully! The artist has been notified to verify and approve the payment.');
        setSubmittingRefId(null);
        setRefInput('');
        await loadData();
      } else {
        alert(`Verification Failed: ${data?.error || 'Invalid Yoco payment reference.'}`);
      }
    } catch (err: any) {
      alert(`Verification Error: ${err?.message || 'Could not verify payment'}`);
    }
  };

  const filtered = filter === 'all' ? bookings : bookings.filter((b) => b?.status === filter);
  const filteredPitches = pitchFilter === 'all' ? gigPitches : gigPitches.filter((p) => p.status === pitchFilter);
  
  const counts = {
    all: bookings.length,
    pending: bookings.filter((b) => b?.status === 'pending').length,
    pending_verification: bookings.filter((b) => b?.status === 'pending_verification').length,
    confirmed: bookings.filter((b) => b?.status === 'confirmed' || b?.deposit_paid).length,
    accepted: bookings.filter((b) => b?.status === 'accepted').length,
    declined: bookings.filter((b) => b?.status === 'declined').length,
  };

  const pitchCounts = {
    all: gigPitches.length,
    pending: gigPitches.filter((p) => p.status === 'pending').length,
    shortlisted: gigPitches.filter((p) => p.status === 'shortlisted').length,
    accepted: gigPitches.filter((p) => p.status === 'accepted').length,
    declined: gigPitches.filter((p) => p.status === 'declined').length,
  };

  const isHostVerified = hostVerification?.is_identity_verified || hostVerification?.verification_status === 'approved';

  if (loading) return <div className="flex items-center justify-center min-h-screen"><Loader2 className="w-6 h-6 text-ink animate-spin" /></div>;

  return (
    <div className="min-h-screen bg-paper">
      <div className="max-w-5xl mx-auto px-6 lg:px-12 py-12 space-y-12">
        
        {!isHostVerified && (
          <div className="flex items-start justify-between gap-3 p-4 border border-amber-200 bg-amber-50 text-amber-900 text-xs">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 mt-0.5 text-amber-700 flex-shrink-0" />
              <div>
                <strong className="font-semibold block mb-0.5">Identity Verification Recommended</strong>
                <span>
                  {hostVerification?.verification_status === 'pending'
                    ? 'Your host verification is currently under review.'
                    : 'Get verified to increase trust and booking acceptance rates from top talent.'}
                </span>
              </div>
            </div>
            <Link to="/host-settings" className="font-semibold underline whitespace-nowrap text-amber-900 hover:text-amber-700">
              Verify Identity
            </Link>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wide-sm text-ink-400 mb-3">— Host Dashboard</p>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="font-display text-4xl font-bold text-ink tracking-tight">Host Management Hub</h1>
              <HostStatusBadge 
                isVerified={hostVerification?.is_identity_verified}
                verificationStatus={hostVerification?.verification_status}
              />
            </div>
            <p className="text-ink-400">Track incoming talent gig pitches, manage direct bookings, and monitor escrow safety.</p>
          </div>
          
          <div className="flex items-center gap-3">
            <Link 
              to="/gigs" 
              aria-label="Post an open gig call" 
              className="px-4 py-3 bg-purple-900 text-white text-xs uppercase font-semibold tracking-wide-sm hover:bg-purple-950 transition-colors shadow-xs flex items-center gap-1.5 rounded-none"
            >
              <Plus className="w-4 h-4" /> Post a Gig
            </Link>

            <Link 
              to="/artists" 
              aria-label="Browse and book talent" 
              className="btn-primary inline-flex items-center gap-2 px-5 py-3 text-xs uppercase tracking-wide-sm"
            >
              <CalendarPlus className="w-3.5 h-3.5" /> Book Talent
            </Link>
          </div>
        </div>

        {/* Incoming Gig Pitches & Talent Proposals Section */}
        <div className="border border-line bg-purple-50/30 p-6 space-y-6 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-line">
            <div className="flex items-center gap-2.5">
              <Radio className="w-5 h-5 text-purple-800 animate-pulse" />
              <div>
                <h3 className="font-display text-xl font-bold text-ink">Incoming Gig Pitches & Talent Proposals</h3>
                <p className="text-xs text-ink-500">Review rate quotes, gear specs, and showcase media submitted by talent for your posted gigs</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {['all', 'pending', 'shortlisted', 'accepted', 'declined'].map((f) => (
                <button
                  key={f}
                  onClick={() => setPitchFilter(f)}
                  className={`filter-chip capitalize text-[11px] ${pitchFilter === f ? 'filter-chip-active' : 'filter-chip-inactive'}`}
                >
                  {f} {pitchCounts[f as keyof typeof pitchCounts] > 0 && `(${pitchCounts[f as keyof typeof pitchCounts]})`}
                </button>
              ))}
            </div>
          </div>

          {filteredPitches.length === 0 ? (
            <div className="border border-dashed border-line bg-paper p-8 text-center text-xs text-ink-400">
              No gig pitches found under this filter. Post an open gig call to start receiving talent proposals!
            </div>
          ) : (
            <div className="space-y-4">
              {filteredPitches.map((pitch) => (
                <div key={pitch.id} className="border border-line bg-paper p-5 space-y-4 shadow-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Link to={`/artists/${pitch.artist_id}`} className="group">
                        {pitch.artist?.avatar_url ? (
                          <img src={pitch.artist.avatar_url} alt="" className="w-12 h-12 rounded-full object-cover border border-line group-hover:opacity-90" />
                        ) : (
                          <div className="w-12 h-12 rounded-full bg-ink text-paper flex items-center justify-center font-bold text-sm">
                            {pitch.artist?.full_name?.[0]?.toUpperCase() || 'A'}
                          </div>
                        )}
                      </Link>
                      <div>
                        <div className="flex items-center gap-2">
                          <Link to={`/artists/${pitch.artist_id}`} className="font-display font-bold text-ink hover:underline text-sm">
                            {pitch.artist?.full_name || 'Talent'}
                          </Link>
                          {pitch.artist?.location && (
                            <span className="text-[11px] text-ink-400 flex items-center gap-1">
                              <MapPin className="w-3 h-3" /> {pitch.artist.location}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-purple-900 font-medium mt-0.5">
                          Gig Call: <strong className="text-ink">{pitch.gig?.title || 'Untitled Gig'}</strong> (Budget: {formatCurrency(pitch.gig?.budget)})
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <span className="text-[10px] uppercase font-bold text-ink-400 block">Proposed Rate</span>
                        <span className="font-display font-bold text-emerald-800 text-base">{formatCurrency(pitch.proposed_rate)}</span>
                      </div>
                      <div>{renderPitchStatusBadge(pitch.status)}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-paper-100 p-3.5 border border-line">
                    <div>
                      <span className="font-bold text-ink uppercase tracking-wider text-[10px] block mb-0.5">Availability / Call-Time</span>
                      <span className="text-ink-600">{pitch.available_time_slot || 'Flexible'}</span>
                    </div>
                    <div>
                      <span className="font-bold text-ink uppercase tracking-wider text-[10px] block mb-0.5">Equipment Offered</span>
                      <span className="text-ink-600">{pitch.equipment_offered || 'None specified'}</span>
                    </div>
                  </div>

                  {pitch.pitch_message && (
                    <div className="bg-white p-3 border border-line text-xs italic text-ink-700">
                      "{pitch.pitch_message}"
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line text-xs">
                    <div className="flex items-center gap-2">
                      {pitch.media_urls && pitch.media_urls.length > 0 && (
                        <button
                          onClick={() => setSelectedPitchForModal(pitch)}
                          className="px-3 py-1.5 bg-purple-100 text-purple-900 border border-purple-200 font-bold uppercase tracking-wider text-[10px] hover:bg-purple-200 transition-colors inline-flex items-center gap-1.5"
                        >
                          <FileText className="w-3.5 h-3.5 text-purple-700" /> View Attached Media ({pitch.media_urls.length})
                        </button>
                      )}
                      <span className="text-[11px] text-ink-400">
                        Submitted on {new Date(pitch.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {pitch.status === 'pending' ? (
                        <>
                          <button
                            onClick={() => handleUpdatePitchStatus(pitch, 'declined')}
                            className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide-sm text-red-600 border border-red-200 hover:bg-red-50 rounded-xs transition-colors"
                          >
                            Decline
                          </button>
                          <button
                            onClick={() => handleUpdatePitchStatus(pitch, 'shortlisted')}
                            className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide-sm text-blue-800 border border-blue-300 hover:bg-blue-50 rounded-xs transition-colors"
                          >
                            Shortlist
                          </button>
                          <button
                            onClick={() => handleUpdatePitchStatus(pitch, 'accepted')}
                            className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide-sm bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs transition-colors shadow-xs"
                          >
                            Accept & Book
                          </button>
                        </>
                      ) : (
                        <span className="text-xs font-semibold text-ink-400 uppercase tracking-wide-sm">
                          Pitch {pitch.status}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Modal: View Attached Media Files */}
        {selectedPitchForModal && (
          <div className="fixed inset-0 z-50 bg-ink/70 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in" onClick={() => setSelectedPitchForModal(null)}>
            <div className="bg-paper border border-line p-6 max-w-lg w-full relative shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
              <button onClick={() => setSelectedPitchForModal(null)} className="absolute top-4 right-4 text-ink-400 hover:text-ink">
                <X className="w-5 h-5" />
              </button>

              <div>
                <h3 className="font-display text-xl font-bold text-ink">Talent Pitch Showcase Media</h3>
                <p className="text-xs text-ink-400">Submitted by {selectedPitchForModal.artist?.full_name || 'Artist'} for {selectedPitchForModal.gig?.title}</p>
              </div>

              <div className="space-y-3 max-h-[60vh] overflow-y-auto">
                {selectedPitchForModal.media_urls?.map((url, idx) => {
                  const lower = url.toLowerCase();
                  const isAudio = lower.endsWith('.mp3') || lower.endsWith('.wav') || lower.endsWith('.m4a');
                  const isVideo = lower.endsWith('.mp4') || lower.endsWith('.mov') || lower.endsWith('.webm');

                  return (
                    <div key={idx} className="border border-line bg-white p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-ink">
                        <span className="truncate flex items-center gap-1.5">
                          {isAudio ? <FileAudio className="w-4 h-4 text-purple-700" /> : isVideo ? <FileVideo className="w-4 h-4 text-blue-700" /> : <ImageIcon className="w-4 h-4 text-emerald-700" />}
                          Media File {idx + 1}
                        </span>
                        <a href={url} target="_blank" rel="noopener noreferrer" className="text-purple-900 underline flex items-center gap-1">
                          <ExternalLink className="w-3 h-3" /> Open Full
                        </a>
                      </div>

                      {isAudio && <audio controls src={url} className="w-full mt-1" />}
                      {isVideo && <video controls src={url} className="w-full max-h-48 object-cover mt-1" />}
                      {!isAudio && !isVideo && <img src={url} alt="" className="w-full max-h-48 object-cover border border-line mt-1" />}
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-line flex justify-end">
                <button onClick={() => setSelectedPitchForModal(null)} className="btn-primary text-xs px-5 py-2">
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-line py-6">
          {[
            { label: 'Total', value: counts.all },
            { label: 'Pending', value: counts.pending },
            { label: 'In Review', value: counts.pending_verification },
            { label: 'Confirmed', value: counts.confirmed },
          ].map((stat) => (
            <div key={stat.label}>
              <div className="font-display text-4xl font-bold text-ink mb-1">{stat.value}</div>
              <div className="text-xs uppercase tracking-wide-sm text-ink-400">{stat.label}</div>
            </div>
          ))}
        </div>

        {/* Host Reviews & Feedback Section */}
        <div className="border border-line bg-paper-100 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-lg font-bold text-ink">Reviews from Booked Talent</h3>
              <p className="text-xs text-ink-500">Ratings and feedback submitted by artists you have booked</p>
            </div>
            {hostReviews.length > 0 && (
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink bg-paper border border-line px-3 py-1.5">
                <Star className="w-4 h-4 fill-amber-500 text-amber-500" />
                <span>
                  {(
                    hostReviews.reduce((acc, r) => acc + r.rating, 0) / hostReviews.length
                  ).toFixed(1)} / 5.0
                </span>
                <span className="text-ink-400 font-normal">({hostReviews.length})</span>
              </div>
            )}
          </div>

          {hostReviews.length === 0 ? (
            <div className="border border-dashed border-line p-6 text-center text-xs text-ink-500">
              No reviews received from artists yet.
            </div>
          ) : (
            <div className="space-y-3">
              {hostReviews.map((rev) => (
                <div key={rev.id} className="border border-line bg-paper p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      {rev.reviewer?.avatar_url ? (
                        <img src={rev.reviewer.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover border border-line" />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-ink text-paper flex items-center justify-center font-bold text-xs">
                          {rev.reviewer?.full_name?.[0]?.toUpperCase() || 'A'}
                        </div>
                      )}
                      <div>
                        <p className="text-xs font-bold text-ink">
                          {rev.reviewer?.full_name || 'Talent Provider'}
                        </p>
                        <p className="text-[10px] text-ink-400">
                          {new Date(rev.created_at).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          className={`w-3.5 h-3.5 ${
                            star <= rev.rating ? 'fill-amber-500 text-amber-500' : 'text-ink-300'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  {rev.comment && (
                    <p className="text-xs text-ink-600 bg-paper-100 p-2.5 border border-line">
                      "{rev.comment}"
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-line">
          <div className="flex flex-wrap gap-2">
            {['all', 'pending', 'pending_verification', 'confirmed', 'accepted', 'declined'].map((f) => (
              <button key={f} onClick={() => setFilter(f)}
                className={`filter-chip capitalize ${filter === f ? 'filter-chip-active' : 'filter-chip-inactive'}`}>
                {f.replace('_', ' ')} {counts[f as keyof typeof counts] > 0 && `(${counts[f as keyof typeof counts]})`}
              </button>
            ))}
          </div>

          {filtered.length > 0 && (
            <div className="flex items-center gap-3">
              <button
                onClick={toggleSelectAll}
                className="text-xs font-semibold text-ink-500 hover:text-ink flex items-center gap-1.5"
              >
                {selectedBookingIds.length === filtered.length && filtered.length > 0 ? (
                  <CheckSquare className="w-4 h-4 text-ink" />
                ) : (
                  <Square className="w-4 h-4 text-ink-400" />
                )}
                <span>{selectedBookingIds.length === filtered.length ? 'Deselect All' : 'Select All'}</span>
              </button>

              {selectedBookingIds.length > 0 && (
                <button
                  onClick={() => handleDeleteBookings(selectedBookingIds)}
                  disabled={isDeleting}
                  className="px-3 py-1.5 bg-red-50 text-red-700 border border-red-200 text-xs font-semibold rounded hover:bg-red-100 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  <span>Delete Selected ({selectedBookingIds.length})</span>
                </button>
              )}
            </div>
          )}
        </div>

        {filtered.length === 0 ? (
          <EmptyState icon={<Calendar className="w-8 h-8" />}
            title={bookings.length === 0 ? "No booking requests yet" : "No bookings match this filter"}
            message={bookings.length === 0 ? "Browse talent and send your first booking request to get started." : "Try a different filter."}
            actionLabel={bookings.length === 0 ? "Browse Talent" : undefined}
            actionTo={bookings.length === 0 ? "/artists" : undefined} />
        ) : (
          <div className="space-y-6">
            {filtered.map((booking) => {
              if (!booking) return null;
              const isSelected = selectedBookingIds.includes(booking.id);
              const isDepositPaid = booking.deposit_paid || booking.status?.toLowerCase() === 'confirmed';
              const isPendingVerification = booking.status?.toLowerCase() === 'pending_verification';
              const isPendingCheckoutApproval = booking.status === 'pending_checkout_approval' || booking.notes?.includes('Awaiting Host Approval');
              const isBalancePaid = booking.balance_paid || booking.status?.toLowerCase() === 'fully_paid';
              const isCompleted = booking.status?.toLowerCase() === 'completed' || !!booking.completed_at;

              // Compute deposit amount as 40% if not stored directly
              const computedDeposit = booking.deposit_amount ?? ((booking.total_price || 0) * 0.4);
              const remainingBalance = (booking.total_price || 0) - computedDeposit;

              return (
                <div 
                  key={booking.id} 
                  onClick={() => setSelectedBooking(booking)}
                  className={`border p-6 bg-white cursor-pointer animate-fade-in transition-all relative ${
                    isSelected ? 'border-red-400 bg-red-50/10 shadow-sm' : 'border-line hover:border-ink/40 hover:shadow-sm'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start gap-6">
                    <div className="flex items-center gap-3 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button 
                        onClick={(e) => toggleSelectBooking(booking.id, e)}
                        className="p-1 text-ink-400 hover:text-ink transition-colors"
                        title="Select for bulk delete"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-5 h-5 text-red-600" />
                        ) : (
                          <Square className="w-5 h-5 text-ink-300 hover:text-ink-500" />
                        )}
                      </button>

                      <Link to={booking.artist_id ? `/artists/${booking.artist_id}` : '/artists'} aria-label={`View ${booking.artist?.full_name || 'talent'} profile`}>
                        {booking.artist?.avatar_url ? (
                          <img src={booking.artist.avatar_url} alt="" width={56} height={56} className="w-14 h-14 rounded-full object-cover border border-line" />
                        ) : (
                          <div className="w-14 h-14 rounded-full bg-ink text-paper flex items-center justify-center font-display text-lg font-bold">
                            {booking.artist?.full_name?.[0]?.toUpperCase() || '?'}
                          </div>
                        )}
                      </Link>
                      <div>
                        <Link to={booking.artist_id ? `/artists/${booking.artist_id}` : '/artists'} className="font-display font-semibold text-ink hover:text-accent transition-colors block">
                          {booking.artist?.full_name || 'Talent'}
                        </Link>
                        {booking.artist?.location && <div className="text-xs text-ink-400 flex items-center gap-1 mt-0.5"><MapPin className="w-3 h-3" />{booking.artist.location}</div>}
                      </div>
                    </div>

                    <div className="flex-1">
                      <div className="flex items-center justify-between gap-3 mb-4">
                        <h3 className="font-display text-xl font-semibold text-ink">{booking.event_name || 'Untitled Event'}</h3>
                        
                        <div className="flex items-center gap-2">
                          {renderCustomStatusBadge(booking)}

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteBookings([booking.id]);
                            }}
                            className="p-1.5 text-ink-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                            title="Delete booking card"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm mb-4">
                        <div className="flex items-center gap-1.5 text-ink-500">
                          <Calendar className="w-3.5 h-3.5 text-ink-300" />
                          <span>{booking.event_date ? new Date(booking.event_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>
                        </div>
                        {booking.start_time && <div className="flex items-center gap-1.5 text-ink-500"><Clock className="w-3.5 h-3.5 text-ink-300" /><span>{booking.start_time}</span></div>}
                        <div className="flex items-center gap-1.5 text-ink-500"><Clock className="w-3.5 h-3.5 text-ink-300" /><span className="truncate">{booking.gig_duration || '—'}</span></div>
                        <div className="flex items-center gap-1.5 text-ink-500"><MapPin className="w-3.5 h-3.5 text-ink-300" /><span className="truncate">{booking.location || '—'}</span></div>
                      </div>

                      <div className="pt-3 border-t border-line space-y-3" onClick={(e) => e.stopPropagation()}>
                        {booking.status === 'pending' ? (
                          <button 
                            onClick={() => updateBookingStatus(booking.id, 'cancelled')}
                            className="text-sm font-medium text-red-500 hover:text-red-600 uppercase tracking-wide-sm transition-colors"
                          >
                            Cancel Request
                          </button>
                        ) : (
                          <div className="flex flex-col gap-3">
                            {/* Option A: Pending Verification State */}
                            {isPendingVerification && !isCompleted && !isPendingCheckoutApproval && (
                              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide-sm text-amber-800 bg-amber-50 px-3 py-2 rounded border border-amber-200 w-fit">
                                <Clock3 className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
                                <span>Payment Reference Submitted — Awaiting Talent Confirmation</span>
                              </div>
                            )}

                            {/* Option B: Deposit Not Paid & Not Pending */}
                            {!isDepositPaid && !isPendingVerification && !isCompleted && !isPendingCheckoutApproval && (
                              <div className="flex flex-col gap-2.5">
                                <div className="flex flex-wrap items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => handlePaymentRedirect(booking, 'deposit')}
                                    className="px-3 py-1.5 bg-ink text-paper text-xs font-semibold uppercase tracking-wide-sm rounded hover:bg-ink/80 flex items-center gap-1.5 transition-colors"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Pay Deposit ({formatCurrency(computedDeposit)})</span>
                                  </button>
                                </div>

                                {submittingRefId === booking.id ? (
                                  <div className="bg-paper p-3 border border-line space-y-2 rounded max-w-md">
                                    <p className="text-xs text-ink-500">
                                      Enter your official <strong>Yoco Transaction Reference</strong> from your payment receipt email/SMS:
                                    </p>
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        placeholder="e.g. YCO-83921"
                                        value={refInput}
                                        onChange={(e) => setRefInput(e.target.value)}
                                        className="px-3 py-1.5 text-xs border border-line rounded flex-1 bg-white text-ink"
                                      />
                                      <button
                                        onClick={() => submitPaymentReference(booking)}
                                        className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-semibold uppercase tracking-wide-sm rounded hover:bg-emerald-800 whitespace-nowrap"
                                      >
                                        Verify & Submit
                                      </button>
                                      <button
                                        onClick={() => setSubmittingRefId(null)}
                                        className="px-2 py-1.5 text-xs text-ink-400 hover:text-ink"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <button
                                    onClick={() => setSubmittingRefId(booking.id)}
                                    className="text-xs text-ink-500 underline hover:text-ink w-fit"
                                  >
                                    Already paid on Yoco? Enter receipt reference to verify
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Option C: Deposit Paid & Balance Outstanding (Accessible even if event is completed until fully paid) */}
                            {isDepositPaid && !isBalancePaid && !isPendingVerification && (
                              <div className="flex flex-col gap-2.5">
                                <div className="flex flex-wrap items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => handlePaymentRedirect(booking, 'remaining')}
                                    className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-semibold uppercase tracking-wide-sm rounded hover:bg-emerald-800 flex items-center gap-1.5 transition-colors"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Pay Remaining ({formatCurrency(remainingBalance > 0 ? remainingBalance : booking.total_price)})</span>
                                  </button>
                                </div>

                                {submittingRefId === booking.id ? (
                                  <div className="bg-paper p-3 border border-line space-y-2 rounded max-w-md">
                                    <p className="text-xs text-ink-500">
                                      Enter your official <strong>Yoco Transaction Reference</strong> for the remaining balance:
                                    </p>
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        placeholder="e.g. YCO-99120"
                                        value={refInput}
                                        onChange={(e) => setRefInput(e.target.value)}
                                        className="px-3 py-1.5 text-xs border border-line rounded flex-1 bg-white text-ink"
                                      />
                                      <button
                                        onClick={() => submitPaymentReference(booking)}
                                        className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-semibold uppercase tracking-wide-sm rounded hover:bg-emerald-800 whitespace-nowrap"
                                      >
                                        Verify & Submit
                                      </button>
                                      <button
                                        onClick={() => setSubmittingRefId(null)}
                                        className="px-2 py-1.5 text-xs text-ink-400 hover:text-ink"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <button
                                    onClick={() => setSubmittingRefId(booking.id)}
                                    className="text-xs text-ink-500 underline hover:text-ink w-fit"
                                  >
                                    Already paid remaining on Yoco? Enter receipt reference to verify
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Option D: Pending Checkout Approval Action Button */}
                            {isPendingCheckoutApproval && (
                              <div className="flex flex-col gap-2 pt-1">
                                <div className="text-xs text-purple-800 font-medium bg-purple-50 p-2.5 rounded border border-purple-200">
                                  📍 Artist has requested checkout within the geofence. Review and approve completion below:
                                </div>
                                <button
                                  type="button"
                                  disabled={approvingBookingId === booking.id}
                                  onClick={() => handleApproveCheckout(
                                    booking.id, 
                                    booking.artist_id || booking.client_id || '', 
                                    booking.event_name || 'Event', 
                                    !!booking.balance_paid || booking.status === 'fully_paid',
                                    remainingBalance > 0 ? remainingBalance : (booking.total_price || 0) - computedDeposit
                                  )}
                                  className="bg-ink hover:bg-ink/90 text-paper text-xs font-semibold uppercase tracking-wide-sm px-4 py-2.5 rounded flex items-center justify-center gap-2 transition-colors disabled:opacity-50 w-fit"
                                >
                                  {approvingBookingId === booking.id ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>Approving Checkout...</span>
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5 text-purple-400" />
                                      <span>Approve Check Out</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )}

                            {/* Option E: Fully Paid Badge (when not pending approval) */}
                            {isBalancePaid && !isPendingCheckoutApproval && (
                              <span className="px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-semibold uppercase tracking-wide-sm rounded inline-flex items-center gap-1.5 w-fit">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Fully Paid
                              </span>
                            )}

                            {/* Option F: Completed Booking — Rate Artist Flow */}
                            {isCompleted && (
                              <div className="flex items-center gap-3 pt-2">
                                {booking.has_reviewed ? (
                                  <span className="px-3 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold uppercase tracking-wide-sm rounded inline-flex items-center gap-1.5">
                                    <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" /> Reviewed
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReviewBookingTarget(booking);
                                      setIsReviewModalOpen(true);
                                    }}
                                    className="px-4 py-2 bg-ink text-paper border border-ink text-xs font-semibold uppercase tracking-wide-sm rounded hover:bg-ink/90 flex items-center gap-1.5 transition-colors shadow-sm"
                                  >
                                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> Rate Artist
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openRecapModal(booking)}
                                  className={`px-4 py-2 text-xs font-semibold uppercase tracking-wide-sm rounded flex items-center gap-1.5 transition-colors shadow-sm ${hostRecaps[booking.id] ? 'bg-purple-600 text-paper hover:bg-purple-700 border border-purple-700' : 'bg-purple-50 text-purple-900 border border-purple-200 hover:bg-purple-100'}`}
                                >
                                  <PartyPopper className="w-3.5 h-3.5" />{' '}
                                  {hostRecaps[booking.id] ? 'Edit' : 'Post'} Event Recap
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Drawer: Detailed Event View */}
        {selectedBooking && (
          <div className="fixed inset-0 bg-ink/50 backdrop-blur-sm z-50 flex justify-end animate-fade-in" onClick={() => setSelectedBooking(null)}>
            <div className="bg-paper w-full max-w-lg h-full overflow-y-auto p-8 border-l border-line shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between pb-6 mb-6 border-b border-line">
                <div>
                  <h2 className="font-display text-2xl font-bold text-ink">{selectedBooking.event_name || 'Event Details'}</h2>
                  <p className="text-xs text-ink-400 mt-1">Booking ID: {selectedBooking.id}</p>
                </div>
                <button onClick={() => setSelectedBooking(null)} className="p-2 hover:bg-black/5 rounded-full text-ink-400 hover:text-ink">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-6">
                {(selectedBooking.status === 'confirmed' || selectedBooking.deposit_paid || selectedBooking.status === 'accepted' || selectedBooking.is_arrival_verified || selectedBooking.completed_at || selectedBooking.status === 'pending_checkout_approval') && (
                  <div className="border border-line p-5 bg-white space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide-sm text-ink-400">Talent On-Site Pass</span>
                      {selectedBooking.completed_at || selectedBooking.status === 'completed' ? (
                        <span className="inline-flex items-center gap-1 text-xs text-purple-800 bg-purple-50 px-2 py-0.5 rounded font-medium border border-purple-200">
                          <PartyPopper className="w-3.5 h-3.5 text-purple-600" /> Event Completed
                        </span>
                      ) : selectedBooking.status === 'pending_checkout_approval' ? (
                        <span className="inline-flex items-center gap-1 text-xs text-purple-900 bg-purple-50 px-2 py-0.5 rounded font-medium border border-purple-200 animate-pulse">
                          <LogOut className="w-3.5 h-3.5 text-purple-700" /> Checkout Pending Approval
                        </span>
                      ) : selectedBooking.is_arrival_verified ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-medium border border-emerald-200">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Checked In
                        </span>
                      ) : (
                        <span className="text-xs text-amber-700 bg-amber-50 px-2 py-0.5 rounded font-medium">
                          Awaiting Talent Check-in
                        </span>
                      )}
                    </div>

                    {!selectedBooking.is_arrival_verified && !selectedBooking.completed_at ? (
                      <div className="bg-paper p-4 border border-line text-center space-y-2">
                        <div className="flex items-center justify-center gap-2 text-ink-500 text-xs font-medium">
                          <KeyRound className="w-4 h-4 text-ink-400" />
                          <span>Show 4-Digit PIN to Talent</span>
                        </div>
                        <div className="font-mono text-3xl font-bold tracking-widest text-ink">
                          {selectedBooking.verification_pin || '----'}
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-emerald-800 bg-emerald-50 p-3 border border-emerald-200 rounded space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-medium flex items-center gap-1">
                            <MapPinCheck className="w-3.5 h-3.5 text-emerald-600" /> Verified at:
                          </span>
                          <span className="font-mono font-semibold">
                            {formatTimeOnly(selectedBooking.arrival_verified_at) || '12:05 PM'}
                          </span>
                        </div>

                        {(selectedBooking.completed_at || selectedBooking.status === 'completed') && (
                          <div className="flex items-center justify-between pt-1.5 border-t border-emerald-200/60 text-purple-900">
                            <span className="font-medium flex items-center gap-1">
                              <LogOut className="w-3.5 h-3.5 text-purple-600" /> Checked out at:
                            </span>
                            <span className="font-mono font-semibold">
                              {formatTimeOnly(selectedBooking.completed_at) || formatTimeOnly(new Date().toISOString())}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="border border-line p-5 bg-white space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide-sm text-ink-400">Financial Overview</h4>
                  <div className="flex justify-between text-sm py-1 border-b border-line/50">
                    <span className="text-ink-500">Total Price</span>
                    <span className="font-medium text-ink">{formatCurrency(selectedBooking.total_price)}</span>
                  </div>
                  <div className="flex justify-between text-sm py-1 border-b border-line/50">
                    <span className="text-ink-500">Deposit Amount Paid (40%)</span>
                    <span className="font-medium text-ink">
                      {formatCurrency(selectedBooking.deposit_amount ?? ((selectedBooking.total_price || 0) * 0.4))}
                    </span>
                  </div>

                  {(
                    selectedBooking.balance_paid || 
                    selectedBooking.status === 'fully_paid' || 
                    selectedBooking.status === 'completed' || 
                    !!selectedBooking.completed_at
                  ) && (
                    <div className="flex justify-between text-sm py-1 font-semibold text-emerald-800 bg-emerald-50/60 px-2 py-1.5 rounded mt-1 border border-emerald-200/50">
                      <span className="flex items-center gap-1.5 text-xs">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Remaining Balance Paid
                      </span>
                      <span>
                        {formatCurrency((selectedBooking.total_price || 0) - (selectedBooking.deposit_amount ?? ((selectedBooking.total_price || 0) * 0.4)))}
                      </span>
                    </div>
                  )}
                </div>

                {selectedBooking.notes && (
                  <div className="border border-line p-5 bg-white">
                    <h4 className="text-xs font-semibold uppercase tracking-wide-sm text-ink-400 mb-2">Booking Notes</h4>
                    <p className="text-sm text-ink-500 whitespace-pre-wrap">{selectedBooking.notes}</p>
                  </div>
                )}

                <div className="pt-4 flex justify-between items-center">
                  <button
                    onClick={() => handleDeleteBookings([selectedBooking.id])}
                    className="text-xs font-semibold text-red-600 hover:text-red-700 flex items-center gap-1.5 p-2 rounded hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" /> Delete Booking Card
                  </button>
                  <button onClick={() => setSelectedBooking(null)} className="btn-secondary text-xs px-4 py-2">
                    Close Details
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Review Modal Trigger */}
        {reviewBookingTarget && (
          <ReviewModal
            isOpen={isReviewModalOpen}
            onClose={() => {
              setIsReviewModalOpen(false);
              setReviewBookingTarget(null);
            }}
            bookingId={reviewBookingTarget.id}
            artistId={reviewBookingTarget.artist_id || reviewBookingTarget.client_id || ''}
            artistName={reviewBookingTarget.artist?.full_name || 'Talent'}
            onSuccess={() => loadData()}
          />
        )}

        {/* Host Event Recap Modal */}
        {isRecapModalOpen && recapBookingTarget && (
          <div
            className="fixed inset-0 z-50 bg-ink/70 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
            onClick={() => setIsRecapModalOpen(false)}
          >
            <div
              className="bg-paper border border-line p-8 max-w-lg w-full relative shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setIsRecapModalOpen(false)}
                className="absolute top-4 right-4 text-ink-400 hover:text-ink transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <div>
                <p className="text-[10px] uppercase tracking-wide-sm text-ink-400 font-bold mb-1">
                  Post-Gig Recap
                </p>
                <h2 className="font-display text-2xl font-bold text-ink tracking-tight">
                  {hostRecaps[recapBookingTarget.id] ? 'Edit Event Recap' : 'Post Event Recap'}
                </h2>
                <p className="text-xs text-ink-500 mt-1">
                  Share a short public recap of this hosted event with booked talent.
                </p>
              </div>

              {recapError && (
                <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 text-red-800 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{recapError}</span>
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label className="block text-[10px] uppercase tracking-wide-sm text-ink-400 mb-1">Event Title</label>
                  <input
                    type="text"
                    value={recapEventTitle}
                    onChange={(e) => setRecapEventTitle(e.target.value)}
                    placeholder="e.g. Summer Showcase Night"
                    className="input-field w-full p-3 text-xs bg-paper-100 border border-line focus:border-ink focus:bg-paper focus:outline-none text-ink"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wide-sm text-ink-400 mb-1">Area / City (general only)</label>
                  <input
                    type="text"
                    value={recapAreaLabel}
                    onChange={(e) => setRecapAreaLabel(e.target.value)}
                    placeholder="e.g. Cape Town City Centre"
                    className="input-field w-full p-3 text-xs bg-paper-100 border border-line focus:border-ink focus:bg-paper focus:outline-none text-ink"
                  />
                  <p className="text-[10px] text-ink-400 mt-1">Never enter a full street address, email, or phone number.</p>
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wide-sm text-ink-400 mb-1">Short Recap (1–2 sentences)</label>
                  <textarea
                    rows={3}
                    value={recapSummary}
                    onChange={(e) => setRecapSummary(e.target.value)}
                    placeholder="How did the event go?"
                    className="input-field w-full p-3 text-xs bg-paper-100 border border-line focus:border-ink focus:bg-paper focus:outline-none text-ink"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wide-sm text-ink-400 mb-1">Talent Role Label (optional)</label>
                  <input
                    type="text"
                    value={recapTalentLabel}
                    onChange={(e) => setRecapTalentLabel(e.target.value)}
                    placeholder="e.g. Tattoo Artist, Assets Hire"
                    className="input-field w-full p-3 text-xs bg-paper-100 border border-line focus:border-ink focus:bg-paper focus:outline-none text-ink"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wide-sm text-ink-400 mb-1">Photos (1–4)</label>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleRecapPhotoChange}
                    className="text-xs text-ink-500"
                  />
                  {recapPhotos.length > 0 && (
                    <div className="grid grid-cols-4 gap-2 mt-2">
                      {recapPhotos.map((p, idx) => (
                        <div key={idx} className="relative">
                          <img src={p} alt="" className="w-full h-20 object-cover border border-line" />
                          <button
                            type="button"
                            onClick={() => {
                              if (recapPhotos[idx].startsWith('data:')) {
                                removeRecapPhoto(idx);
                              } else {
                                handleRemoveUploadedPhoto(recapPhotos[idx]);
                              }
                            }}
                            className="absolute top-1 right-1 bg-ink text-paper text-[10px] px-1.5 py-0.5 rounded"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={recapPublished}
                    onChange={(e) => setRecapPublished(e.target.checked)}
                    className="w-4 h-4"
                  />
                  Publish to booked talent
                </label>
              </div>

              <div className="flex gap-3 pt-2">
                {recapBookingTarget && hostRecaps[recapBookingTarget.id] && (
                  <button
                    type="button"
                    disabled={recapDeleting}
                    onClick={handleDeleteRecap}
                    className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide-sm bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 disabled:opacity-50 transition-colors"
                  >
                    {recapDeleting ? 'Deleting...' : 'Delete Recap'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsRecapModalOpen(false)}
                  className="flex-1 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide-sm border border-line text-ink-500 hover:text-ink transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={recapSubmitting}
                  onClick={handleRecapSubmit}
                  className="flex-1 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide-sm bg-ink text-paper border border-ink hover:bg-ink/90 disabled:opacity-50 transition-colors"
                >
                  {recapSubmitting ? 'Saving...' : 'Save Recap'}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
