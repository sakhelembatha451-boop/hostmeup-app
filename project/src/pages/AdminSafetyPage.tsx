import { useAuth } from '@/context/AuthContext';
import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';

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
    full_name: string;
    phone_number: string | null;
    emergency_contact_name: string | null;
    emergency_contact_phone: string | null;
    emergency_contact_relationship: string | null;
  };
  bookings?: {
    event_name: string;
    location: string;
    event_date: string;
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
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [user] = useAuth();
  const [resolveOutcome, setResolveOutcome] = useState<{ open: boolean }>({ open: false });

  const fetchSafetyData = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          id,
          status,
          arrived_at,
          completed_at,
          event_title,
          artist:artist_id ( full_name ),
          host:host_id ( full_name )
        `)
        .or('arrived_at.not.is.null,completed_at.not.is.null')
        .order('arrived_at', { ascending: false });

      if (error) throw error;

      if (data) {
        const formattedLogs: BookingActivity[] = (data || []).map((b: any) => ({
          id: b.id,
          status: b.status,
          arrived_at: b.arrived_at,
          completed_at: b.completed_at,
          event_title: b.event_title || 'Event Booking',
          artist_name: b.artist?.full_name || 'Talent Provider',
          host_name: b.host?.full_name || 'Event Host',
        }));

        setLogs(formattedLogs);

        const today = new Date().toISOString().split('T')[0];

        const activeToday = formattedLogs.filter(
          (item) => item.arrived_at && item.arrived_at.startsWith(today) && !item.completed_at
        ).length;

        const completedToday = formattedLogs.filter(
          (item) => item.completed_at && item.completed_at.startsWith(today)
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
        .select(`
          *,
          profiles!safety_alerts_reporter_id_fkey ( full_name, phone_number, emergency_contact_name, emergency_contact_phone, emergency_contact_relationship ),
          bookings ( event_name, location, event_date )
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setAlerts((data as SafetyAlert[]) || []);
    } catch (err) {
      console.error('Error fetching safety alerts:', err);
    }
  }, []);

  const handleUpdateAlertStatus = async (alertId: string, status: string, extraFields: Record<string, any> = {}) => {
    setUpdatingId(alertId);
    try {
      const payload: any = { status, ...extraFields };

      const { error } = await supabase
        .from('safety_alerts')
        .update(payload)
        .eq('id', alertId)
        .select('id');

      if (error) throw error;

      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, status, ...extraFields } : a))
      );
    } catch (err) {
      console.error('Failed to update alert status:', err);
      alert('Could not update alert status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const openCaseDetails = useCallback(async (alertId: string) => {
    const alert = alerts.find((a) => a.id === alertId);
    if (!alert) return;

    // Fetch full reporter profile and booking context if not already loaded
    const reporterId = alert.reporter_id;
    const bookingId = alert.booking_id;

    try {
      const [profileResp, bookingResp] = await Promise.all([
        supabase
          .from('profiles')
          .select('full_name, phone_number, emergency_contact_name, emergency_contact_phone, emergency_contact_relationship')
          .eq('id', reporterId)
          .maybeSingle(),
        bookingId ? supabase
          .from('bookings')
          .select('event_name, location, event_date')
          .eq('id', bookingId)
          .maybeSingle() : null
      ]);

      const profile = profileResp?.data || {};
      const booking = bookingResp?.data;

      setCaseDetails({
        alert,
        profile,
        booking,
        isOpen: true,
      });
    } catch (err) {
      console.error('Error fetching case details:', err);
    }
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

  const getGoogleMapsLink = (lat?: number, lng?: number) => {
    if (lat !== undefined && lng !== undefined) {
      return `https://google.com/maps?q=${lat},${lng}`;
    }
    return '—';
  };

  const getAlertSeverityBadge = (alert: SafetyAlert) => {
    const severity = alert.severity || 'high';
    const classMap: Record<string, string> = {
      critical: 'bg-red-100 text-red-800',
      high: 'bg-amber-100 text-amber-800',
      medium: 'bg-amber-100 text-amber-800',
      low: 'bg-green-100 text-green-800',
    };
    return `<span className="px-2 py-1 text-xs font-semibold rounded-full ${classMap[severity] || classMap.high}">${severity}</span>`;
  };
  const filteredLogs = (logs || []).filter((log: any) => !searchQuery || JSON.stringify(log).toLowerCase().includes(searchQuery.toLowerCase()));

  return (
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
          <button className="px-4 py-2 bg-amber-600 text-white rounded hover:bg-amber-700 text-sm font-medium transition">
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
                      {profile?.full_name || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
                <p className="font-medium text-ink">{caseDetails.profile?.full_name || '—'}</p>
                {caseDetails.profile?.phone_number && (
                  <p className="text-xs text-ink-500 mt-1">{caseDetails.profile?.phone_number}</p>
                )}
              </div>

              {caseDetails.profile?.emergency_contact_name && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">Emergency Contact</p>
                  <p className="font-medium text-ink">{caseDetails.profile?.emergency_contact_name}</p>
                  {caseDetails.profile?.emergency_contact_phone && (
                    <p className="text-xs text-ink-500 mt-1">
                      <a href={`tel:${caseDetails.profile?.emergency_contact_phone}`} className="text-amber-600 underline">
                        {caseDetails.profile?.emergency_contact_phone}
                      </a>
                    </p>
                  )}
                  {caseDetails.profile?.emergency_contact_relationship && (
                    <p className="text-xs text-ink-400 mt-1">Relationship: {caseDetails.profile?.emergency_contact_relationship}</p>
                  )}
                </div>
              )}

              {/* Booking Context */}
              {caseDetails.booking && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">Booking Context</p>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-ink-400">Event Name</p>
                      <p className="font-medium text-ink">{caseDetails.booking.event_name || '—'}</p>
                    </div>
                    <div>
                      <p className="text-ink-400">Event Date</p>
                      <p className="font-medium text-ink">{caseDetails.booking.event_date || '—'}</p>
                    </div>
                  </div>
                  <div className="mt-3">
                    <p className="text-ink-400">Location</p>
                    <p className="font-medium text-ink">{getBookingLocationDisplay(caseDetails.booking)}</p>
                    {caseDetails.booking.location && caseDetails.booking.location !== '—' && (
                      <a href={getGoogleMapsLink(
                        caseDetails.booking.last_lat,
                        caseDetails.booking.last_lng
                      )} target="_blank" rel="noopener noreferrer" className="text-amber-600 mt-1 text-sm underline">
                        Open in Google Maps
                      </a>
                    )}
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
                  onClick={() => handleUpdateAlertStatus(caseDetails.alert.id, 'reviewing', { reviewed_at: new Date().toISOString(), reviewed_by: user?.id })}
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
                    onClick={() => setResolveOutcome({ open: true })()}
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
                {caseDetails.alert.admin_notes?.split('\n').map((note, i) => (
                  <div key={i} className="border-b border-line/50 pb-1 last:pb-0">
                    {note}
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
                        // Append note to admin_notes
                        const currentNotes = caseDetails.alert.admin_notes || '';
                        handleUpdateAlertStatus(caseDetails.alert.id, caseDetails.alert.status, {
                          admin_notes: currentNotes ? `${currentNotes}\n${note}` : note,
                        });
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
                    handleUpdateAlertStatus(caseDetails.alert.id, caseDetails.alert.status, {
                      host_flagged: true,
                    });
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
      {setResolveOutcome && (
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
                await handleUpdateAlertStatus(caseDetails.alert.id, 'resolved', {
                  resolved_at: new Date().toISOString(),
                });
                // In a full implementation, we'd also store the outcome and note
                setResolveOutcome({ open: false });
                closeCaseDetails();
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
                  onClick={() => setResolveOutcome({ open: false })()}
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
  );
};

type SetResolveOutcome = React.Dispatch<React.SetStateAction<{ open: boolean }>>;

export default AdminSafetyPage;
