import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { LogOut, LayoutDashboard, User, Menu, X, Bell, Mail, Shield, ShieldCheck, AlertTriangle, Radio, Wallet } from 'lucide-react';
import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { markNotificationRead, markAllNotificationsRead } from '@/lib/messaging';
import type { Notification } from '@/types';

export default function Navbar() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [readerOpen, setReaderOpen] = useState(false);
  const [readerNotif, setReaderNotif] = useState<Notification | null>(null);
  const [selectedNotifIds, setSelectedNotifIds] = useState<string[]>([]);

  // Check user role strictly
  const isHost = profile?.role === 'host';
  const isArtist = profile?.role === 'artist' || profile?.role === 'producer' || profile?.role === 'talent';

  // Dynamic dashboard path based on role and admin status
  const dashboardPath = profile?.is_admin
    ? '/admin'
    : isArtist
    ? '/artist-dashboard'
    : isHost
    ? '/host-dashboard'
    : '/artist-dashboard'; // Default safe fallback for creative accounts

  // Dynamic profile edit/view path based on role
  const profileEditPath = profile?.is_admin
    ? '/admin/settings'
    : isHost
    ? '/host-settings'
    : '/artist-profile/edit'; // Direct artists & producers to artist edit/profile page

  const inboxPath = profile?.is_admin ? '/admin/inbox' : '/inbox';

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  const fetchNotifications = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(10);

    if (!error && data) {
      const notifs = data as Notification[];
      setNotifications(notifs);
      setUnreadCount(
        notifs.filter((n) => {
          const isRead = (n as any).is_read ?? n.read;
          return !isRead;
        }).length
      );
    }
  }, []);

  useEffect(() => {
    if (!notifOpen) setSelectedNotifIds([]);
  }, [notifOpen]);

  useEffect(() => {
    if (!profile?.id) return;

    fetchNotifications(profile.id);

    const channel = supabase
      .channel(`user_notifications_${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${profile.id}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newNotif = payload.new as Notification;
            setNotifications((prev) => [
              newNotif,
              ...prev.filter((n) => n.id !== newNotif.id).slice(0, 9),
            ]);
            
            const isRead = (newNotif as any).is_read ?? newNotif.read;
            if (!isRead) {
              setUnreadCount((count) => count + 1);
            }
          } else if (payload.eventType === 'UPDATE') {
            const updatedNotif = payload.new as Notification;
            setNotifications((prev) => {
              const updatedList = prev.map((n) => (n.id === updatedNotif.id ? updatedNotif : n));
              setUnreadCount(
                updatedList.filter((n) => {
                  const isRead = (n as any).is_read ?? n.read;
                  return !isRead;
                }).length
              );
              return updatedList;
            });
          } else if (payload.eventType === 'DELETE') {
            fetchNotifications(profile.id);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.id, fetchNotifications]);

  const handleNotifClick = async (notif: Notification) => {
    await markNotificationRead(notif.id);
    setNotifOpen(false);

    const notifTitle = notif.title?.toLowerCase() || '';
    const notifType = (notif as any).type || '';
    const notifAny = notif as any;
    const rawLink = notifAny.link;

    const isAdvisory =
      !notifAny.conversation_id &&
      !notifAny.booking_id &&
      (!rawLink || rawLink === '' || rawLink === '/artist-dashboard') &&
      !(notifTitle.includes('payout') || notifTitle.includes('earning') || notifTitle.includes('escrow'));

    if (isAdvisory) {
      setReaderNotif(notif);
      setReaderOpen(true);
      return;
    }

    // If the notification has a custom link, route it to /inbox instead of /messages
    if (rawLink) {
      const targetLink = rawLink.replace('/messages', '/inbox');
      navigate(targetLink);
    } else if (notifAny.conversation_id) {
      navigate(inboxPath);
    } else if (notifAny.booking_id) {
      navigate(dashboardPath);
    } else if (notifType === 'pitch_received' || notifTitle.includes('pitch')) {
      navigate(isHost ? '/host-dashboard' : dashboardPath);
    } else if (isHost) {
      navigate('/host-settings');
    } else {
      navigate(dashboardPath);
    }
  };

  const handleDeleteNotif = async (notifId: string) => {
    if (!profile?.id) return;
    const { data, error } = await supabase
      .from('notifications')
      .delete()
      .eq('id', notifId)
      .eq('user_id', profile.id)
      .select('id');

    if (error || !data || data.length === 0) {
      alert('Could not delete this notification. Please try again.');
      return;
    }

    setNotifications((prev) => {
      const remaining = prev.filter((n) => n.id !== notifId);
      setUnreadCount(
        remaining.filter((n) => {
          const isRead = (n as any).is_read ?? n.read;
          return !isRead;
        }).length
      );
      return remaining;
    });

    setReaderOpen((open) => {
      if (open && readerNotif?.id === notifId) {
        setReaderNotif(null);
        return false;
      }
      return open;
    });
  };

  const handleDeleteSelectedNotifs = async () => {
    if (!profile?.id || selectedNotifIds.length === 0) return;
    const { data, error } = await supabase
      .from('notifications')
      .delete()
      .in('id', selectedNotifIds)
      .eq('user_id', profile.id)
      .select('id');

    if (error || !data || data.length === 0) {
      alert('Could not delete the selected notifications. Please try again.');
      return;
    }

    const deletedIds = new Set(data.map((r: { id: string }) => r.id));
    setNotifications((prev) => {
      const remaining = prev.filter((n) => !deletedIds.has(n.id));
      setUnreadCount(
        remaining.filter((n) => {
          const isRead = (n as any).is_read ?? n.read;
          return !isRead;
        }).length
      );
      return remaining;
    });
    setSelectedNotifIds((prev) => prev.filter((id) => !deletedIds.has(id)));

    setReaderOpen((open) => {
      if (open && readerNotif && deletedIds.has(readerNotif.id)) {
        setReaderNotif(null);
        return false;
      }
      return open;
    });
  };

  const handleMarkAllRead = async () => {
    if (!profile) return;
    await markAllNotificationsRead(profile.id);
    setNotifications((prev) =>
      prev.map((n) => ({ ...n, read: true, is_read: true } as Notification))
    );
    setUnreadCount(0);
  };

  return (
    <nav className="sticky top-0 z-50 bg-paper/95 backdrop-blur-sm border-b border-line">
      <div className="max-w-editorial mx-auto px-6 lg:px-12">
        <div className="flex items-center justify-between h-20">
          <Link to="/" className="flex items-center gap-3 group" aria-label="HostMeUp home">
            <span className="font-display text-2xl font-bold text-ink tracking-tightest">
              HostMeUp
            </span>
          </Link>

          {/* Desktop nav */}
          <div className="hidden md:flex items-center gap-3 lg:gap-5">
            <Link
              to="/artists"
              className={`text-xs font-medium transition-colors uppercase tracking-wide-sm ${
                location.pathname === '/artists' ? 'text-ink font-bold' : 'text-ink-500 hover:text-ink'
              }`}
              aria-label="Browse all talent"
            >
              Browse
            </Link>

            {/* Gig Board Navigation Link */}
            <Link
              to="/gigs"
              aria-label="Browse open gigs"
              className={`flex items-center gap-1 text-xs font-bold uppercase tracking-wide-sm transition-colors ${
                location.pathname === '/gigs' ? 'text-purple-900 border-b-2 border-purple-900 pb-0.5' : 'text-purple-800 hover:text-purple-950'
              }`}
            >
              <Radio className="w-3.5 h-3.5 text-purple-700 animate-pulse" /> Gig Board
            </Link>

            {profile ? (
              <>
                <Link
                  to={dashboardPath}
                  aria-label="Go to your dashboard"
                  className={`flex items-center gap-1 text-xs font-medium transition-colors uppercase tracking-wide-sm ${
                    location.pathname === dashboardPath ? 'text-ink font-bold' : 'text-ink-500 hover:text-ink'
                  }`}
                >
                  <LayoutDashboard className="w-3.5 h-3.5" /> Dashboard
                </Link>

                {/* Talent Earnings Link */}
                {isArtist && (
                  <Link
                    to="/artist-earnings"
                    aria-label="View earnings and escrow"
                    className={`flex items-center gap-1 text-xs font-semibold transition-colors uppercase tracking-wide-sm ${
                      location.pathname === '/artist-earnings' ? 'text-emerald-800 font-bold' : 'text-emerald-700 hover:text-emerald-900'
                    }`}
                  >
                    <Wallet className="w-3.5 h-3.5 text-emerald-600" /> Earnings
                  </Link>
                )}
                
                {/* Profile Link */}
                <Link
                  to={profileEditPath}
                  aria-label="View or edit your profile"
                  className={`flex items-center gap-1 text-xs font-medium transition-colors uppercase tracking-wide-sm ${
                    location.pathname === profileEditPath ? 'text-ink font-bold' : 'text-ink-500 hover:text-ink'
                  }`}
                >
                  <User className="w-3.5 h-3.5" /> Profile
                </Link>

                {profile.is_admin && (
                  <>
                    <Link
                      to="/admin/verifications"
                      aria-label="Admin Verifications"
                      className="flex items-center gap-1 text-xs font-medium text-ink-500 hover:text-ink transition-colors uppercase tracking-wide-sm"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-accent" /> Verifications
                    </Link>
                    <Link
                      to="/admin/safety"
                      aria-label="Admin Safety Hub"
                      className="flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-800 transition-colors uppercase tracking-wide-sm font-semibold"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Safety
                    </Link>
                  </>
                )}

                <Link
                  to={inboxPath}
                  aria-label={profile.is_admin ? 'Go to admin inbox' : 'Go to your inbox'}
                  className={`flex items-center gap-1 text-xs font-medium transition-colors uppercase tracking-wide-sm ${
                    location.pathname.startsWith('/inbox') ? 'text-ink font-bold' : 'text-ink-500 hover:text-ink'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" /> {profile.is_admin ? 'Admin Inbox' : 'Inbox'}
                </Link>
                {profile.is_admin && (
                  <Link
                    to="/admin/settings"
                    aria-label="Admin settings"
                    className="flex items-center gap-1 text-xs font-medium text-ink-500 hover:text-ink transition-colors uppercase tracking-wide-sm"
                  >
                    <Shield className="w-3.5 h-3.5" /> Settings
                  </Link>
                )}
                <Link
                  to="/legal"
                  className="text-xs font-medium text-ink-500 hover:text-ink transition-colors uppercase tracking-wide-sm"
                >
                  T&C's
                </Link>

                {/* Notifications Bell */}
                <div className="relative">
                  <button
                    onClick={() => setNotifOpen(!notifOpen)}
                    aria-label={`${unreadCount} unread notifications`}
                    className="relative flex items-center text-ink-500 hover:text-ink transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-accent text-white text-[10px] font-bold flex items-center justify-center rounded-full animate-pulse">
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </span>
                    )}
                  </button>
                  {notifOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
                      <div className="absolute right-0 top-full mt-2 w-80 bg-paper border border-line shadow-lg z-50 animate-fade-in">
                        <div className="flex items-center justify-between p-4 border-b border-line">
                          <span className="text-xs uppercase tracking-wide-sm text-ink-500 font-medium">
                            Notifications
                          </span>
                          {unreadCount > 0 && (
                            <button
                              onClick={handleMarkAllRead}
                              className="text-xs text-accent hover:text-accent-600"
                            >
                              Mark all read
                            </button>
                          )}
                          <button
                            onClick={() => setSelectedNotifIds(selectedNotifIds.length > 0 ? [] : notifications.map((n) => n.id))}
                            className="text-xs text-accent hover:text-accent-600"
                          >
                            {selectedNotifIds.length > 0 ? 'Clear' : 'Select all'}
                          </button>
                          {selectedNotifIds.length > 0 && (
                            <button
                              onClick={handleDeleteSelectedNotifs}
                              className="text-xs text-red-500 hover:text-red-700"
                            >
                              Delete ({selectedNotifIds.length})
                            </button>
                          )}
                        </div>
                        <div className="max-h-80 overflow-y-auto">
                          {notifications.length === 0 ? (
                            <p className="text-sm text-ink-400 text-center py-8">
                              No notifications yet.
                            </p>
                          ) : (
                            notifications.map((notif) => {
                              const isRead = (notif as any).is_read ?? notif.read;
                              const notifText = (notif as any).message || (notif as any).body;
                              return (
                                <div
                                  key={notif.id}
                                  className={`w-full text-left p-4 border-b border-line last:border-0 transition-colors hover:bg-paper-200 ${
                                    !isRead ? 'bg-accent-50/50' : ''
                                  }`}
                                >
                                  <div className="flex items-start gap-2">
                                    <input type="checkbox" checked={selectedNotifIds.includes(notif.id)} onClick={(e) => e.stopPropagation()} onChange={() => setSelectedNotifIds((prev) => prev.includes(notif.id) ? prev.filter((id) => id !== notif.id) : [...prev, notif.id])} className="mt-1 shrink-0 accent-ink cursor-pointer" />
                                    {!isRead && (
                                      <span className="w-2 h-2 bg-accent rounded-full mt-1.5 flex-shrink-0" />
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleNotifClick(notif)}
                                      className="flex-1 min-w-0 text-left"
                                    >
                                      <p className="text-sm font-medium text-ink">{notif.title}</p>
                                      {notifText && (
                                        <p className="text-xs text-ink-400 mt-0.5 line-clamp-2">
                                          {notifText}
                                        </p>
                                      )}
                                      <p className="text-xs text-ink-300 mt-1">
                                        {new Date(notif.created_at as any).toLocaleString('en-US', {
                                          month: 'short',
                                          day: 'numeric',
                                          hour: 'numeric',
                                          minute: '2-digit',
                                        })}
                                      </p>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); handleDeleteNotif(notif.id); }}
                                      aria-label={`Delete notification: ${notif.title}`}
                                      className="ml-1 flex-shrink-0 text-xs text-red-500 hover:text-red-700 px-2 py-1 rounded hover:bg-red-50 transition-colors"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="w-px h-5 bg-line" />
                
                {/* Desktop User Avatar & Name */}
                <Link
                  to={profileEditPath}
                  aria-label="View or edit your profile"
                  className="flex items-center gap-2 hover:opacity-80 transition-opacity"
                >
                  {profile.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt="Your profile photo"
                      width={32}
                      height={32}
                      className="w-8 h-8 rounded-full object-cover border border-line"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-ink text-paper flex items-center justify-center font-medium text-sm">
                      {profile.full_name?.[0]?.toUpperCase() || '?'}
                    </div>
                  )}
                  <span className="text-xs font-medium text-ink-600 max-w-[80px] truncate">
                    {profile.full_name || 'User'}
                  </span>
                </Link>

                <button
                  onClick={handleSignOut}
                  aria-label="Sign out of your account"
                  className="flex items-center gap-1 text-xs font-medium text-ink-400 hover:text-ink transition-colors uppercase tracking-wide-sm"
                >
                  <LogOut className="w-3.5 h-3.5" /> Exit
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/legal"
                  className="text-xs font-medium text-ink-500 hover:text-ink transition-colors uppercase tracking-wide-sm"
                >
                  T&C's
                </Link>
                <Link
                  to="/login"
                  aria-label="Sign in to your account"
                  className="text-xs font-medium text-ink-500 hover:text-ink transition-colors uppercase tracking-wide-sm"
                >
                  Sign In
                </Link>
                <Link
                  to="/signup"
                  aria-label="Create a new account"
                  className="btn-primary px-4 py-2 text-xs uppercase tracking-wide-sm"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>

          {/* Mobile menu button */}
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            className="md:hidden p-2 text-ink hover:bg-paper-300 rounded-none"
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {menuOpen && (
        <div className="md:hidden border-t border-line bg-paper animate-fade-in">
          <div className="px-6 py-4 space-y-1">
            <Link
              to="/artists"
              onClick={() => setMenuOpen(false)}
              className="block py-2.5 text-sm font-medium text-ink-600 hover:text-ink uppercase tracking-wide-sm"
            >
              Browse
            </Link>

            <Link
              to="/gigs"
              onClick={() => setMenuOpen(false)}
              className="block py-2.5 text-sm font-bold text-purple-900 hover:text-purple-950 uppercase tracking-wide-sm flex items-center gap-2"
            >
              <Radio className="w-4 h-4 text-purple-700 animate-pulse" /> Gig Board
            </Link>

            {profile ? (
              <>
                <Link
                  to={dashboardPath}
                  onClick={() => setMenuOpen(false)}
                  className="block py-2.5 text-sm font-medium text-ink-600 hover:text-ink uppercase tracking-wide-sm"
                >
                  Dashboard
                </Link>
                {isArtist && (
                  <Link
                    to="/artist-earnings"
                    onClick={() => setMenuOpen(false)}
                    className="block py-2.5 text-sm font-semibold text-emerald-800 hover:text-emerald-950 uppercase tracking-wide-sm flex items-center gap-2"
                  >
                    <Wallet className="w-4 h-4 text-emerald-600" /> Earnings
                  </Link>
                )}
                <Link
                  to={profileEditPath}
                  onClick={() => setMenuOpen(false)}
                  className="block py-2.5 text-sm font-medium text-ink-600 hover:text-ink uppercase tracking-wide-sm"
                >
                  Profile
                </Link>
                {profile.is_admin && (
                  <>
                    <Link
                      to="/admin/verifications"
                      onClick={() => setMenuOpen(false)}
                      className="block py-2.5 text-sm font-medium text-ink-600 hover:text-ink uppercase tracking-wide-sm"
                    >
                      Verifications
                    </Link>
                    <Link
                      to="/admin/safety"
                      onClick={() => setMenuOpen(false)}
                      className="block py-2.5 text-sm font-semibold text-amber-700 hover:text-amber-800 uppercase tracking-wide-sm"
                    >
                      Safety
                    </Link>
                  </>
                )}
                <Link
                  to={inboxPath}
                  onClick={() => setMenuOpen(false)}
                  className="block py-2.5 text-sm font-medium text-ink-600 hover:text-ink uppercase tracking-wide-sm"
                >
                  {profile.is_admin ? 'Admin Inbox' : 'Inbox'}
                </Link>
                {profile.is_admin && (
                  <Link
                    to="/admin/settings"
                    onClick={() => setMenuOpen(false)}
                    className="block py-2.5 text-sm font-medium text-ink-600 hover:text-ink uppercase tracking-wide-sm"
                  >
                    Admin Settings
                  </Link>
                )}
                <Link
                  to="/legal"
                  onClick={() => setMenuOpen(false)}
                  className="block py-2.5 text-sm font-medium text-ink-600 hover:text-ink uppercase tracking-wide-sm"
                >
                  T&C's
                </Link>
                {unreadCount > 0 && (
                  <span className="ml-2 inline-flex items-center justify-center w-5 h-5 bg-accent text-white text-xs font-bold rounded-full">
                    {unreadCount}
                  </span>
                )}
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    handleSignOut();
                  }}
                  className="block w-full text-left py-2.5 text-sm font-medium text-ink-400 uppercase tracking-wide-sm"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/legal"
                  onClick={() => setMenuOpen(false)}
                  className="block py-2.5 text-sm font-medium text-ink-600 hover:text-ink uppercase tracking-wide-sm"
                >
                  T&C's
                </Link>
                <Link
                  to="/login"
                  onClick={() => setMenuOpen(false)}
                  className="block py-2.5 text-sm font-medium text-ink-600 hover:text-ink uppercase tracking-wide-sm"
                >
                  Sign In
                </Link>
                <Link
                  to="/signup"
                  onClick={() => setMenuOpen(false)}
                  className="block py-2.5 text-sm font-semibold text-paper bg-ink uppercase tracking-wide-sm text-center"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      )}
      {readerOpen && readerNotif && createPortal(
        <div className="fixed inset-0 z-[100] bg-ink/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setReaderOpen(false)}>
          <div className="bg-paper border border-line max-w-md w-full p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase tracking-wide-sm text-ink-500 font-medium">SAFETY ADVISORY</span>
              <button type="button" onClick={() => setReaderOpen(false)} aria-label="Close advisory" className="text-ink-400 hover:text-ink text-lg leading-none">×</button>
            </div>
            <h2 className="text-lg font-bold text-ink">{readerNotif.title}</h2>
            <p className="text-xs text-ink-400">
              From: HostMeUp Safety Team (Admin) &middot; {new Date(readerNotif.created_at as any).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
            </p>
            <div className="border border-line p-4 text-sm leading-relaxed whitespace-pre-wrap">
              {String((readerNotif as any).message || (readerNotif as any).body || '')}
            </div>
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => { if (readerNotif) handleDeleteNotif(readerNotif.id); }}
                className="px-4 py-2 text-sm border border-red-200 text-red-600 rounded hover:bg-red-50"
              >
                Delete
              </button>
              <div className="flex gap-3">
                <button type="button" onClick={() => setReaderOpen(false)} className="px-4 py-2 text-sm border rounded hover:bg-gray-50">Close</button>
                <button type="button" onClick={() => { setReaderOpen(false); navigate('/artist-dashboard'); }} className="px-4 py-2 text-sm bg-amber-600 text-white rounded hover:bg-amber-700">Go to Dashboard</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </nav>
  );
}
