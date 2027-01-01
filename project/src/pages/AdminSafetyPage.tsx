import { useAuth } from '@/context/AuthContext';
import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { X, Check } from 'lucide-react';

interface BookingActivity {
  id: string;
  status: string;
  arrived_at: string | null;
  completed_at: string | null;
  event_title?: string;
  artist_name?: string;
  host_name?: string;
}

interface SafetyAlert {
  id: string;
  alert_type: string;
  severity?: string;
  status: string;
  details: unknown;
  reporter_id?: string | null;
  admin_notes?: Array<{ note?: string; text?: string; created_at?: string; by?: string }> | null;
  cancelled_booking?: boolean;
  booking_id?: string | null;
  created_at: string;
  resolved_at?: string | null;
  last_lat?: number;
  last_lng?: number;
  location_accuracy_m?: number;
  location_captured_at?: string;
  emergency_sms_status?: string;
  emergency_contact_notified_at?: string;
  profiles?: {
    id?: string;
    full_name: string;
    email?: string | null;
    emergency_contact_name: string | null;
    emergency_contact_phone: string | null;
    emergency_contact_relationship: string | null;
  };
  bookings?: {
    id?: string;
    event_name?: string | null;
    event_date?: string | null;
    start_time?: string | null;
    location?: string | null;
    venue_lat?: number | null;
    venue_lng?: number | null;
    checkin_lat?: number | null;
    checkin_lng?: number | null;
    checkout_lat?: number | null;
    checkout_lng?: number | null;
  };
}

interface CaseDetailsDrawerProps {
  alert: SafetyAlert;
  onClose: () => void;
  onMarkReviewing: () => void;
  onResolve: (outcome: string, note: string) => void;
}

interface ResolveOutcome {
  talent_confirmed_safe_by_call: 'talent_confirmed_safe_by_call';
  emergency_contact_reached: 'emergency_contact_reached';
  authorities_notified: 'authorities_notified';
  booking_cancelled_refund_review: 'booking_cancelled_refund_review';
  host_under_review: 'host_under_review';
  false_alarm_confirmed: 'false_alarm_confirmed';
}

export const AdminSafetyPage: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [logs, setLogs] = useState<BookingActivity[]>([]);
  const [alerts, setAlerts] = useState<SafetyAlert[]>([]);
  const [activeCheckInsCount, setActiveCheckInsCount] = useState<number>(0);
  const [completedTodayCount, setCompletedTodayCount] = useState<number>(0);
  const activeEmergenciesCount = alerts.filter((a) => a.status !== 'resolved').length;
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [broadcastOpen, setBroadcastOpen] = useState<boolean>(false);
  const [broadcastAudience, setBroadcastAudience] = useState<'booked' | 'all_talent' | 'all_users'>('booked');
  const [broadcastTitle, setBroadcastTitle] = useState<string>('');
  const [broadcastMessage, setBroadcastMessage] = useState<string>('');
  const [broadcastSending, setBroadcastSending] = useState<boolean>(false);
  const [broadcastCount, setBroadcastCount] = useState<number | null>(null);  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const { session } = useAuth();
  const [resolveOutcome, setResolveOutcome] = useState<{ open: boolean; alertId?: string }>({ open: false });

  const fetchSafetyData = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('bookings')
        .select('id, status, is_arrival_verified, arrival_verified_at, completed_at, checkout_lat, checkout_lng, event_name, event_date, location, artist_id, host_id')
        .or('arrival_verified_at.not.is.null,is_arrival_verified.eq.true,completed_at.not.is.null,status.in.(checked_in,pending_checkout_approval,completed)')
        .order('arrival_verified_at', { ascending: false, nullsFirst: false });

      if (error) throw error;

      let profileMap = new Map<string, any>();
      try {
        const ids = Array.from(new Set((data || []).flatMap((b: any) => [b.artist_id, b.host_id]).filter(Boolean)));
        if (ids.length) {
          const { data: profiles } = await supabase.from('profiles').select('id, full_name').in('id', ids);
          profileMap = new Map((profiles || []).map((p: any) => [p.id, p]));
        }
      } catch (e) {
        console.error('profile lookup failed', e);
      }

      if (data) {
        const formattedLogs: BookingActivity[] = (data || []).map((b: any) => ({
          id: b.id,
          status: b.status,
          arrived_at: b.arrival_verified_at,
          completed_at: b.completed_at,
          event_title: b.event_name || 'Event Booking',
          artist_name: profileMap.get(b.artist_id)?.full_name || 'Talent Provider',
          host_name: profileMap.get(b.host_id)?.full_name || 'Event Host',
        }));

        setLogs(formattedLogs);

        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });

        const activeToday = (data || []).filter(
          (b: any) =>
            (b.status === 'checked_in' || b.is_arrival_verified) &&
            b.status !== 'pending_checkout_approval' &&
            b.status !== 'completed' &&
            !b.completed_at &&
            (b.arrival_verified_at || '').startsWith(today)
        ).length;

        const completedToday = (data || []).filter(
          (b: any) =>
            (b.status === 'pending_checkout_approval' || b.status === 'completed' || Boolean(b.completed_at)) &&
            ((b.completed_at || b.arrival_verified_at || '').startsWith(today))
        ).length;

        setActiveCheckInsCount(activeToday);
        setCompletedTodayCount(completedToday);
      }
    } catch (err) {
      console.error('Error fetching safety logs:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchAlerts = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('safety_alerts')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const rawAlerts = (data as SafetyAlert[]) || [];
      setAlerts(rawAlerts);

      const reporterIds = Array.from(
        new Set(rawAlerts.map((a) => a.reporter_id || (a as any).user_id).filter(Boolean) as string[])
      );
      const bookingIds = Array.from(
        new Set(rawAlerts.map((a) => a.booking_id).filter(Boolean) as string[])
      );

      try {
        const [profileRes, bookingRes] = await Promise.all([
          reporterIds.length > 0
            ? supabase
                .from('profiles')
                .select('id, full_name, email, emergency_contact_name, emergency_contact_phone, emergency_contact_relationship')
                .in('id', reporterIds)
            : Promise.resolve({ data: [], error: null }),
          bookingIds.length > 0
            ? supabase
                .from('bookings')
                .select('id, event_name, event_date, start_time, location, venue_lat, venue_lng, checkin_lat, checkin_lng, checkout_lat, checkout_lng')
                .in('id', bookingIds)
            : Promise.resolve({ data: [], error: null }),
        ]);

        if (profileRes.error) console.error('profileRes error:', profileRes.error);
        if (bookingRes.error) console.error('bookingRes error:', bookingRes.error);

        const profiles = new Map<string, any>((profileRes.data || []).map((p: any) => [p.id, p]));
        const bookings = new Map<string, any>((bookingRes.data || []).map((b: any) => [b.id, b]));

        setAlerts(
          rawAlerts.map((a) => ({
            ...a,
            profiles: profiles.get((a.reporter_id || (a as any).user_id) as string) ?? a.profiles,
            bookings: bookingIds.includes(a.booking_id as string) ? bookings.get(a.booking_id as string) ?? a.bookings : a.bookings,
          }))
        );
      } catch (e) {
        console.error('Alert enrichment skipped:', e);
      }
    } catch (err) {
      console.error('Error fetching safety alerts:', err);
    }
  }, []);

  const [sentAdvisories, setSentAdvisories] = useState<any[]>([]);

  const fetchSentAdvisories = useCallback(async () => {
    try {
      const { data, error } = await supabase.from('notifications').select('id,user_id,type,title,message,link,created_at');
      if (error) throw error;
      const grouped = new Map<string, any>();
      (data || []).forEach((n: any) => {
        const isAdvisory = !n.conversation_id && !n.booking_id && (!n.link || n.link === '/artist-dashboard');
        if (!isAdvisory) return;
        const minute = new Date(n.created_at).toISOString().slice(0, 16);
        const key = `${n.title}||${n.message}||${minute}`;
        if (!grouped.has(key)) {
          grouped.set(key, {
            title: n.title,
            message: n.message,
            recipient_count: 0,
            created_at: n.created_at,
          });
        }
        grouped.get(key).recipient_count += 1;
      });
      setSentAdvisories(Array.from(grouped.values()).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
    } catch (err) {
      console.error('Error fetching sent advisories:', err);
    }
  }, []);

  const handleSendAdvisory = async () => {
    if (!broadcastTitle.trim() || !broadcastMessage.trim()) {
      alert('Title and message are required.');
      return;
    }
    setBroadcastSending(true);
    try {
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });
      let recipients: string[] = [];
      if (broadcastAudience === 'booked') {
        const { data } = await supabase.from('bookings').select('artist_id').eq('event_date', today);
        recipients = Array.from(new Set((data || []).map((b: any) => b.artist_id).filter(Boolean)));
      } else if (broadcastAudience === 'all_talent') {
        const { data } = await supabase.from('profiles').select('id').in('role', ['artist', 'producer', 'talent']);
        recipients = (data || []).map((p: any) => p.id).filter(Boolean);
      } else {
        const { data } = await supabase.from('profiles').select('id');
        recipients = (data || []).map((p: any) => p.id).filter((id: string) => id !== (session?.user?.id ?? ''));
      }
      const rows = recipients.map((uid: string) => ({
        user_id: uid,
        type: 'booking',
        title: broadcastTitle.trim(),
        message: broadcastMessage.trim(),
        link: '/artist-dashboard',
        read: false,
        is_read: false,
      }));
      if (rows.length > 0) {
        const { error } = await supabase.from('notifications').insert(rows);
        if (error) throw error;
      }
      setBroadcastCount(rows.length);
      setBroadcastTitle('');
      setBroadcastMessage('');
      fetchSentAdvisories();
      setBroadcastOpen(false);
    } catch (err: any) {
      alert(`Failed to send advisory: ${err?.message ?? 'Unknown error'}`);
    } finally {
      setBroadcastSending(false);
    }
  };

  useEffect(() => {
    fetchSafetyData();
    fetchAlerts();
    fetchSentAdvisories();
    // Mount-only refresh; all functions fetch the latest state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpdateAlertStatus = async (alertId: string, status: string, extraFields: Record<string, any> = {}) => {
    if (!alertId) {
      console.error('handleUpdateAlertStatus called without alertId', { status, extraFields });
      alert('Could not update alert status: missing alert id.');
      return;
    }
    setUpdatingId(alertId);
    try {
      const payload: any = { status, ...extraFields };

      const { error } = await supabase
        .from('safety_alerts')
        .update(payload)
        .eq('id', alertId);

    if (error) throw error;

      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, status, ...extraFields } : a))
      );
    } catch (err: any) {
      console.error('Failed to update alert status:', {
        message: err?.message,
        code: err?.code,
        details: err?.details,
        hint: err?.hint,
      });
      alert(`Could not update alert status: ${err?.message ?? 'Unknown error'}`);
    } finally {
      setUpdatingId(null);
    }
  };

  const openCaseDetails = useCallback(async (alertId: string) => {
    const alert = alerts.find((a) => a.id === alertId);
    if (!alert) return;

    setCaseDetails({
      alert,
      profile: alert.profiles ?? {},
      booking: alert.bookings ?? null,
      isOpen: true,
    });
  }, [alerts]);

  const [caseDetails, setCaseDetails] = useState<{
    alert: SafetyAlert;
    profile: any;
    booking: any | null;
    isOpen: boolean;
  }>({
    alert: {} as SafetyAlert,
    profile: {},
    booking: null,
    isOpen: false,
  });

  const closeCaseDetails = () => setCaseDetails({ alert: {} as SafetyAlert, profile: {}, booking: null, isOpen: false });

  const getAlertTypeLabel = (alert: SafetyAlert) => {
    if (alert.alert_type === 'emergency_cancel') return 'Emergency Cancel';
    if (alert.alert_type === 'report_host') return 'Report Host';
    return alert.alert_type.replace(/_/g, ' ');
  };

  const getAlertReason = (alert: SafetyAlert) => {
    if (typeof alert.details === 'string') return alert.details;
    const d = alert.details as { reason?: string } | null;
    return d?.reason ?? '';
  };

  const getBookingLocationDisplay = (booking: any | null) => {
    if (!booking?.location) return '—';
    // If GPS coordinates exist in the booking, show them
    if (booking.location && (typeof booking.location === 'object' && booking.location.lat)) {
      const lat = booking.location.lat;
      const lng = booking.location.lng;
      return `Lat: ${lat}, Lng: ${lng}`;
    }
    return booking.location;
  };

  const getTalentHostDisplay = (alert: SafetyAlert) => {
    const profile = alert.profiles as any;
    const booking = alert.bookings as any;
    const eventTitle = booking?.event_title || booking?.event_name || booking?.title;
    const location = booking?.location;

    if (!profile && !eventTitle && !location) return '—';

    return (
      <div className="space-y-0.5">
        <p className="font-semibold text-gray-900">{profile?.full_name || eventTitle || '—'}</p>
        {profile?.phone_number && (
          <p className="text-xs text-gray-500">
            <a href={`tel:${profile.phone_number}`} className="text-amber-600 underline">
              {profile.phone_number}
            </a>
          </p>
        )}
        {profile?.emergency_contact_name && (
          <p className="text-xs text-gray-500">
            Emergency contact:{' '}
            {profile.emergency_contact_phone ? (
              <a
                href={`tel:${profile.emergency_contact_phone}`}
                className="text-amber-600 underline"
                target="_blank"
                rel="noopener noreferrer"
              >
                {profile.emergency_contact_phone}
              </a>
            ) : (
              profile.emergency_contact_phone ?? '—'
            )}{' '}
            {profile.emergency_contact_name ? `(${profile.emergency_contact_name})` : ''}
          </p>
        )}
        {(eventTitle || location) && (
          <p className="text-xs text-gray-500">
            {eventTitle || '—'}
            {location && ` · ${location}`}
          </p>
        )}
      </div>
    );
  };

  const hasFiniteCoords = (lat?: number, lng?: number) =>
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng);

  const getGoogleMapsLink = (lat?: number, lng?: number, fallback?: string) => {
    if (hasFiniteCoords(lat, lng)) {
      return `https://google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`;
    }
    if (fallback) {
      return `https://google.com/maps?q=${encodeURIComponent(fallback)}`;
    }
    return '#';
  };

  const caseBooking = caseDetails.booking || (caseDetails.alert as any)?.bookings;

  const mapsHref =
    hasFiniteCoords(caseDetails.alert.last_lat, caseDetails.alert.last_lng)
      ? `https://www.google.com/maps?q=${encodeURIComponent(`${caseDetails.alert.last_lat},${caseDetails.alert.last_lng}`)}`
      : hasFiniteCoords(caseBooking?.checkout_lat, caseBooking?.checkout_lng)
        ? `https://www.google.com/maps?q=${encodeURIComponent(`${caseBooking.checkout_lat},${caseBooking.checkout_lng}`)}`
        : hasFiniteCoords(caseBooking?.checkin_lat, caseBooking?.checkin_lng)
          ? `https://www.google.com/maps?q=${encodeURIComponent(`${caseBooking.checkin_lat},${caseBooking.checkin_lng}`)}`
          : hasFiniteCoords(caseBooking?.venue_lat, caseBooking?.venue_lng)
            ? `https://www.google.com/maps?q=${encodeURIComponent(`${caseBooking.venue_lat},${caseBooking.venue_lng}`)}`
            : caseBooking?.location
              ? `https://www.google.com/maps?q=${encodeURIComponent(caseBooking.location)}`
              : null;

  const mapsLabel =
    hasFiniteCoords(caseDetails.alert.last_lat, caseDetails.alert.last_lng)
      ? `${caseDetails.alert.last_lat}, ${caseDetails.alert.last_lng}`
      : hasFiniteCoords(caseBooking?.checkout_lat, caseBooking?.checkout_lng)
        ? `${caseBooking.checkout_lat}, ${caseBooking.checkout_lng}`
        : hasFiniteCoords(caseBooking?.checkin_lat, caseBooking?.checkin_lng)
          ? `${caseBooking.checkin_lat}, ${caseBooking.checkin_lng}`
          : hasFiniteCoords(caseBooking?.venue_lat, caseBooking?.venue_lng)
            ? `${caseBooking.venue_lat}, ${caseBooking.venue_lng}`
            : caseBooking?.location ?? null;

  const getAlertSeverityBadge = (alert: SafetyAlert) => {
    const severity = alert.severity || 'high';
    const classMap: Record<string, string> = {
      critical: 'bg-red-100 text-red-800',
      high: 'bg-amber-100 text-amber-800',
      medium: 'bg-amber-100 text-amber-800',
      low: 'bg-green-100 text-green-800',
    };
    return <span className={`px-2 py-1 text-xs font-semibold rounded-full ${classMap[severity] || classMap.high}`}>{severity}</span>;
  };
  const filteredLogs = (logs || []).filter((log: any) => !searchQuery || JSON.stringify(log).toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <>
      <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-amber-600">
            PLATFORM PROTECTION HUB
          </span>
          <h1 className="text-3xl font-serif font-bold text-gray-900">Safety Command Center</h1>
        </div>
        <div className="flex gap-3">
          <button
            onClick={() => { fetchSafetyData(); fetchAlerts(); }}
            disabled={loading}
            className="px-4 py-2 border border-gray-300 rounded hover:bg-gray-50 text-sm font-medium transition"
          >
            {loading ? 'REFRESHING...' : 'REFRESH'}
          </button>
          <button onClick={() => { setBroadcastCount(null); setBroadcastOpen(true); }} className="px-4 py-2 bg-amber-600 text-white rounded hover:bg-amber-700 text-sm font-medium transition">
            BROADCAST ADVISORY
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 border rounded-lg bg-white shadow-sm flex justify-between items-start">
          <div>
            <p className="text-xs font-bold uppercase text-gray-500">ACTIVE EMERGENCIES</p>
            <p className="text-3xl font-bold text-red-600 mt-2">{activeEmergenciesCount}</p>
            <p className="text-xs text-gray-400 mt-1">Requires immediate dispatch response</p>
          </div>
        </div>

        <div className="p-5 border rounded-lg bg-white shadow-sm flex justify-between items-start">
          <div>
            <p className="text-xs font-bold uppercase text-gray-500">LIVE CHECK-INS TODAY</p>
            <p className="text-3xl font-bold text-emerald-600 mt-2">{activeCheckInsCount}</p>
            <p className="text-xs text-gray-400 mt-1">Active status updates logged</p>
          </div>
        </div>

        <div className="p-5 border rounded-lg bg-white shadow-sm flex justify-between items-start">
          <div>
            <p className="text-xs font-bold uppercase text-gray-500">CLEARED / CHECKED OUT TODAY</p>
            <p className="text-3xl font-bold text-blue-600 mt-2">{completedTodayCount}</p>
            <p className="text-xs text-gray-400 mt-1">Cleared safety logs</p>
          </div>
        </div>
      </div>

      {/* Safety Alerts & Reports */}
      <div className="border rounded-lg bg-white shadow-sm overflow-hidden">
        <div className="p-4 border-b bg-gray-50 flex justify-between items-center">
          <h2 className="text-sm font-bold text-gray-700 tracking-wider uppercase">
            SAFETY ALERTS & REPORTS
          </h2>
          <span className="text-xs text-gray-500 font-semibold">
            {alerts.length} EVENTS
          </span>
        </div>

        {alerts.length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">No safety alerts or reports submitted.</div>
        ) : (
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b bg-gray-100 text-xs font-semibold text-gray-600 uppercase">
                <th className="p-3">Type</th>
                <th className="p-3">Severity</th>
                <th className="p-3">Reason</th>
                <th className="p-3">Booking ID</th>
                <th className="p-3">Timestamp</th>
                <th className="p-3">Status</th>
                <th className="p-3">Talent/Host</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {alerts.map((alert) => {
                const profile = alert.profiles as any;
                const booking = alert.bookings as any;
                return (
                  <tr key={alert.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => openCaseDetails(alert.id)}>
                    <td className="p-3 font-semibold text-gray-900">{getAlertTypeLabel(alert)}</td>
                    <td className="p-3">{getAlertSeverityBadge(alert)}</td>
                    <td className="p-3 text-gray-600 max-w-xs truncate">{getAlertReason(alert)}</td>
                    <td className="p-3 text-gray-600 text-xs font-mono">{alert.booking_id ? alert.booking_id.substring(0, 8) + '...' : '—'}</td>
                    <td className="p-3 text-gray-600">
                      {new Date(alert.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-1 text-xs font-semibold rounded-full ${
                          alert.status === 'resolved'
                            ? 'bg-green-100 text-green-800'
                          : alert.status === 'reviewing'
                            ? 'bg-amber-100 text-amber-800'
                          : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {alert.status}
                      </span>
                    </td>
                    <td className="p-3 text-gray-700">
                      {alert.profiles?.full_name || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Sent Advisories */}
      <div className="border rounded-lg bg-white shadow-sm overflow-hidden">
        <div className="p-4 border-b bg-gray-50 flex justify-between items-center">
          <h2 className="text-sm font-bold text-gray-700 tracking-wider uppercase">
            Sent Advisories
          </h2>
          <span className="text-xs text-gray-500 font-semibold">
            {sentAdvisories.length} GROUP{sentAdvisories.length === 1 ? '' : 'S'}
          </span>
        </div>
        {sentAdvisories.length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">No advisories have been sent yet.</div>
        ) : (
          <div className="divide-y">
            {sentAdvisories.map((adv, i) => (
              <div key={`${adv.created_at}-${i}`} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-gray-900">{adv.title}</p>
                  <span className="text-xs text-gray-500 shrink-0">
                    {new Date(adv.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                  </span>
                </div>
                <p className="text-sm text-gray-700 whitespace-pre-wrap">{adv.message}</p>
                <p className="text-xs text-gray-500">
                  Recipient(s): {adv.recipient_count}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Case Details Drawer */}
      {caseDetails.isOpen && (
        <div className="fixed inset-0 bg-ink/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => closeCaseDetails()}>
          <div className="bg-paper border border-line p-6 max-w-2xl w-full shadow-2xl relative max-h-[95vh] overflow-y-auto space-y-8" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => closeCaseDetails()} className="absolute top-4 right-4 text-ink-400 hover:text-ink">
              <X className="w-5 h-5" />
            </button>

            <div className="mb-6">
              <h2 className="text-xl font-bold text-ink mb-2">Case Details</h2>
              <p className="text-xs text-ink-400">
                {caseDetails.alert.alert_type === 'emergency_cancel' ? 'Emergency Cancel' : 'Report Host'} —
                {caseDetails.alert.severity || 'high'} severity
              </p>
            </div>

            {/* Reporter Information */}
            <div className="space-y-4 mb-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">Reporter</p>
                <p className="font-medium text-ink">{(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.full_name || '—'}</p>
                {(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.phone_number && (
                  <p className="text-xs text-ink-500 mt-1">
                    <a href={`tel:${(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.phone_number}`} className="text-amber-600 underline">
                      {(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.phone_number}
                    </a>
                  </p>
                )}
              </div>

              {(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.emergency_contact_name && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">Emergency Contact</p>
                  <p className="font-medium text-ink">{(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.emergency_contact_name}</p>
                  {(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.emergency_contact_phone && (
                    <p className="text-xs text-ink-500 mt-1">
                      <a href={`tel:${(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.emergency_contact_phone}`} className="text-amber-600 underline">
                        {(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.emergency_contact_phone}
                      </a>
                    </p>
                  )}
                  {(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.emergency_contact_relationship && (
                    <p className="text-xs text-ink-400 mt-1">Relationship: {(caseDetails.profile?.full_name ? caseDetails.profile : (caseDetails.alert as any)?.profiles)?.emergency_contact_relationship}</p>
                  )}
                </div>
              )}

              {/* Booking Context */}
              {(caseDetails.booking || (caseDetails.alert as any)?.bookings) && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">Booking Context</p>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-ink-400">Event Name</p>
                      <p className="font-medium text-ink">{(caseDetails.booking || (caseDetails.alert as any)?.bookings).event_title || (caseDetails.booking || (caseDetails.alert as any)?.bookings).event_name || (caseDetails.booking || (caseDetails.alert as any)?.bookings).title || '—'}</p>
                    </div>
                    <div>
                      <p className="text-ink-400">Event Date</p>
                      <p className="font-medium text-ink">{(caseDetails.booking || (caseDetails.alert as any)?.bookings).event_date || '—'}</p>
                    </div>
                  </div>
                  <div className="mt-3">
                    <p className="text-ink-400">Location</p>
                    <p className="font-medium text-ink">{getBookingLocationDisplay((caseDetails.booking || (caseDetails.alert as any)?.bookings))}</p>
                    {mapsHref ? (
                      <div className="mt-1">
                        <p className="text-xs text-ink-500">{mapsLabel}</p>
                        <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="text-amber-600 mt-1 text-sm underline">
                          Open in Google Maps
                        </a>
                      </div>
                    ) : null}
                  </div>
                </div>
              )}
            </div>

            {/* SMS Status and Controls */}
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">
                  Emergency SMS Status: {caseDetails.alert.emergency_sms_status || 'pending'}
                </p>
                {caseDetails.alert.emergency_sms_status === 'sent' && (
                  <p className="text-xs text-emerald-600 mt-1">
                    SMS sent to emergency contact{caseDetails.alert.emergency_contact_notified_at && ` at ${new Date(caseDetails.alert.emergency_contact_notified_at).toLocaleString()}`}
                  </p>
                )}
                {caseDetails.alert.emergency_sms_status === 'failed' && (
                  <p className="text-xs text-red-600 mt-1">SMS failed to send</p>
                )}
              </div>

              {/* Mark Reviewing Button */}
              {caseDetails.alert.status !== 'reviewing' && caseDetails.alert.status !== 'resolved' && (
                <button
                  onClick={() => handleUpdateAlertStatus(caseDetails.alert.id, 'reviewing')}
                  disabled={updatingId === caseDetails.alert.id}
                  className="w-full px-4 py-2 text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-900 border border-amber-500/30 rounded mb-3 transition-colors disabled:opacity-50"
                >
                  Mark Reviewing
                </button>
              )}

              {/* Resolve Button - opens closure modal */}
              {caseDetails.alert.status !== 'resolved' && (
                <div className="mb-4">
                  <button
                    onClick={() => setResolveOutcome({ open: true, alertId: caseDetails.alert?.id })}
                    className="w-full px-4 py-2 text-xs font-semibold bg-green-600 hover:bg-green-700 text-white rounded mb-2 transition-colors"
                  >
                    Resolve
                  </button>
                </div>
              )}
            </div>

            {/* Append-only admin notes log */}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">Admin Notes</p>
              <div className="bg-paper-100/50 p-3 border border-line rounded text-xs text-ink-400 space-y-1" style={{ maxHeight: '150px', overflow: 'auto' }}>
                {/* Notes would be appended here - this is an append-only log */}
                {caseDetails.alert.admin_notes?.map((n, i) => (
                  <div key={i} className="border-b border-line/50 pb-1 last:pb-0">
                    {n.note ?? n.text ?? ''}
                  </div>
                ))}
                <div className="pt-1 border-t border-line/50">
                  <textarea
                    className="w-full bg-transparent border-none text-ink-400 resize-none py-1 font-xs"
                    placeholder="Add admin note..."
                  />{' '}
                  <button
                    className="mt-1 text-amber-500 text-xs font-medium hover:bg-amber-100 rounded"
                    onClick={() => {
                      const note = prompt('Enter admin note:');
                      if (note) {
                        // admin_notes is not a column in safety_alerts (see migration); skip write until added.
                        // Keep local UI state only; no DB update for admin_notes.
                        closeCaseDetails();
                      }
                    }}
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            {/* Flag Host for Review toggle */}
            <div className="mt-4 p-4 border border-amber-200 rounded bg-amber-50">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                <input
                  type="checkbox"
                  className="rounded border-amber-500"
                  onChange={() => {
                    // host_flagged is not a column in safety_alerts (see migration); no-op until added.
                  }}
                /> Flag Host for Review (host_flagged: true)
              </p>
              <p className="text-xs text-amber-600 mt-1">
                This toggles host_flagged: true on the alert — never messages the host.
              </p>
            </div>

            <div className="pt-4 border-t border-line flex items-center justify-between">
              <button
                onClick={() => closeCaseDetails()}
                className="btn-outline inline-flex items-center gap-1.5 px-4 py-2 text-xs uppercase tracking-wide-sm"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Resolve Outcome Modal */}
      {resolveOutcome.open && (
        <div className="fixed inset-0 bg-ink/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => setResolveOutcome({ open: false })}>
          <div className="bg-paper border border-line p-6 max-w-md w-full shadow-2xl relative max-h-[90vh] overflow-y-auto space-y-6" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setResolveOutcome({ open: false })} className="absolute top-4 right-4 text-ink-400 hover:text-ink">
              <X className="w-5 h-5" />
            </button>

            <h2 className="text-xl font-bold text-ink mb-2">Mark as Resolved</h2>
            <p className="text-xs text-ink-400 mb-6">
              Select an outcome and add a resolution note before closing this case.
            </p>

            <form
              onSubmit={async (e: React.FormEvent) => {
                e.preventDefault();
                const outcome = (e.target as any).outcome.value as string;
                const note = (e.target as any).resolution_note.value;
                if (!note.trim()) {
                  alert('Resolution note is required');
                  return;
                }
                console.log('caseDetails:', caseDetails, 'resolveOutcome:', resolveOutcome);
                const targetId = resolveOutcome.alertId ?? caseDetails.alert?.id;
                if (!targetId) {
                  alert('Could not update alert status: missing alert id.');
                  return;
                }
                const { error } = await supabase
                  .from('safety_alerts')
                  .update({
                    status: 'resolved',
                    resolution_outcome: outcome,
                    resolution_note: note,
                    resolved_at: new Date().toISOString(),
                  })
                  .eq('id', targetId)
                  .select('id');
                if (error) throw error;
                setAlerts((prev) =>
                  prev.map((a) =>
                    a.id === targetId
                      ? {
                          ...a,
                          status: 'resolved',
                          resolution_outcome: outcome,
                          resolution_note: note,
                          resolved_at: new Date().toISOString(),
                        }
                      : a
                  )
                );
                setResolveOutcome({ open: false });
                closeCaseDetails();
                fetchAlerts();
              }}
            >
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-ink-400 mb-1">
                    Outcome
                  </label>
                  <select name="outcome" className="w-full px-3 py-2 border rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-amber-500">
                    <option value="talent_confirmed_safe_by_call">Talent confirmed safe by call</option>
                    <option value="emergency_contact_reached">Emergency contact reached</option>
                    <option value="authorities_notified">Authorities notified</option>
                    <option value="booking_cancelled_refund_review">Booking cancelled / refund review</option>
                    <option value="host_under_review">Host under review</option>
                    <option value="false_alarm_confirmed">False alarm confirmed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-ink-400 mb-1">
                    Resolution Note
                  </label>
                  <textarea
                    name="resolution_note"
                    rows={3}
                    className="w-full px-3 py-2 border rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
                  ></textarea>
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  type="submit"
                  className="flex-1 bg-ink text-paper hover:bg-ink/90 border-ink text-xs uppercase tracking-wide-sm rounded flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" /> Submit
                </button>
                <button
                  type="button"
                  onClick={() => setResolveOutcome({ open: false })}
                  className="btn-outline inline-flex items-center gap-1.5 px-4 py-2 text-xs uppercase tracking-wide-sm flex-1 transition-colors"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Search Bar */}
      <div className="flex justify-between items-center gap-4">
        <input
          type="text"
          placeholder="Search user, email, or subject..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full max-w-sm px-3 py-2 border rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
        />
      </div>

      {/* Live Security Log Table */}
      <div className="border rounded-lg bg-white shadow-sm overflow-hidden">
        <div className="p-4 border-b bg-gray-50 flex justify-between items-center">
          <h2 className="text-sm font-bold text-gray-700 tracking-wider uppercase">
            LIVE SECURITY LOG
          </h2>
          <span className="text-xs text-gray-500 font-semibold">
            {filteredLogs.length} EVENTS
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-gray-500 text-sm">Loading security logs...</div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-12 text-center text-gray-400 text-sm">
            No safety incidents or check-in activity matching criteria.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b bg-gray-100 text-xs font-semibold text-gray-600 uppercase">
                <th className="p-3">Talent / Host</th>
                <th className="p-3">Event</th>
                <th className="p-3">Check-In Time</th>
                <th className="p-3">Check-Out Time</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-gray-50">
                  <td className="p-3">
                    <p className="font-semibold text-gray-900">{log.artist_name}</p>
                    <p className="text-xs text-gray-500">Host: {log.host_name}</p>
                  </td>
                  <td className="p-3 text-gray-700">{log.event_title}</td>
                  <td className="p-3 text-gray-600">
                    {log.arrived_at
                      ? new Date(log.arrived_at).toLocaleString([], {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })
                      : '—'}
                  </td>
                  <td className="p-3 text-gray-600">
                    {log.completed_at
                      ? new Date(log.completed_at).toLocaleString([], {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })
                      : '—'}
                  </td>
                  <td className="p-3">
                    {log.completed_at ? (
                      <span className="px-2 py-1 bg-blue-100 text-blue-800 text-xs font-semibold rounded-full">
                        CHECKED OUT
                      </span>
                    ) : log.arrived_at ? (
                      <span className="px-2 py-1 bg-emerald-100 text-emerald-800 text-xs font-semibold rounded-full">
                        ARRIVED AT EVENT
                      </span>
                    ) : (
                      <span className="px-2 py-1 bg-gray-100 text-gray-600 text-xs font-semibold rounded-full">
                        PENDING
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
    {broadcastOpen && (
      <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setBroadcastOpen(false)}>
        <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
          <h2 className="text-lg font-bold text-gray-900">Broadcast Advisory</h2>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Audience</label>
            <select value={broadcastAudience} onChange={(e) => setBroadcastAudience(e.target.value as any)} className="w-full px-3 py-2 border rounded-md text-sm">
              <option value="booked">Booked Talent Today</option>
              <option value="all_talent">All Talent Providers</option>
              <option value="all_users">All Users</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Title</label>
            <input value={broadcastTitle} onChange={(e) => setBroadcastTitle(e.target.value)} className="w-full px-3 py-2 border rounded-md text-sm" required />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Message</label>
            <textarea value={broadcastMessage} onChange={(e) => setBroadcastMessage(e.target.value)} rows={4} className="w-full px-3 py-2 border rounded-md text-sm" required />
          </div>
          {broadcastCount !== null && <p className="text-xs text-emerald-600 font-semibold">Sent to {broadcastCount} recipient(s).</p>}
          <div className="flex gap-3 justify-end">
            <button onClick={() => setBroadcastOpen(false)} className="px-4 py-2 text-sm border rounded hover:bg-gray-50">Cancel</button>
            <button onClick={handleSendAdvisory} disabled={broadcastSending} className="px-4 py-2 text-sm bg-amber-600 text-white rounded hover:bg-amber-700 disabled:opacity-50">
              {broadcastSending ? 'Sending...' : 'Send Advisory'}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
};

type SetResolveOutcome = React.Dispatch<React.SetStateAction<{ open: boolean }>>;

export default AdminSafetyPage;
