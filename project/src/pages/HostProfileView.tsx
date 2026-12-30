import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Star, MapPin, ArrowLeft, ArrowRight, X, Loader2, Image as ImageIcon, Calendar, PartyPopper, Trash2 } from 'lucide-react';

interface ReviewItem {
  id: string;
  rating: number;
  comment: string;
  created_at: string;
  reviewer_id: string;
  reviewer?: {
    full_name: string;
    avatar_url: string | null;
  };
}

interface EventPost {
  id: string;
  title: string;
  event_date: string;
  media_url?: string | null;
  media_type?: 'image' | 'video';
  description?: string;
}

interface HostProfileData {
  id: string;
  full_name: string;
  avatar_url: string | null;
  location: string;
}

export default function HostProfileView() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const user = session?.user ?? null;
  const [host, setHost] = useState<HostProfileData | null>(null);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [pastEvents, setPastEvents] = useState<EventPost[]>([]);
  const [recaps, setRecaps] = useState<any[]>([]);
  const [hasBooking, setHasBooking] = useState<boolean>(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxPhotos, setLightboxPhotos] = useState<string[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'reviews' | 'events'>('reviews');

  console.log('DEBUG AUTH USER ID:', user?.id);

  async function loadHostData() {
    if (!id) return;
    setLoading(true);

    try {
      const { data: profileData, error: profileErr } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, location')
        .eq('id', id)
        .maybeSingle();

      if (profileErr || !profileData) {
        setLoading(false);
        return;
      }

      setHost(profileData);

      const { data: reviewData } = await supabase
        .from('reviews')
        .select('id, rating, comment, created_at, reviewer_id')
        .eq('target_host_id', id)
        .order('created_at', { ascending: false });

      if (reviewData) {
        const reviewerIds = Array.from(new Set(reviewData.map((r) => r.reviewer_id).filter(Boolean)));
        
        let reviewerMap = new Map();
        if (reviewerIds.length > 0) {
          const { data: reviewers } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url')
            .in('id', reviewerIds);

          if (reviewers) {
            reviewerMap = new Map(reviewers.map((rev) => [rev.id, rev]));
          }
        }

        setReviews(reviewData.map((r) => {
          console.log('DEBUG REVIEW ITEM:', r.id, 'Reviewer ID:', r.reviewer_id);
          return {
            id: r.id,
            rating: r.rating,
            comment: r.comment,
            created_at: r.created_at,
            reviewer_id: r.reviewer_id,
            reviewer: reviewerMap.get(r.reviewer_id) || { full_name: 'Talent Provider', avatar_url: null },
          };
        }));
      }

      const { data: eventsData } = await supabase
        .from('bookings')
        .select('id, event_name, event_date, notes')
        .or(`host_id.eq.${id},client_id.eq.${id}`)
        .or('status.eq.completed,completed_at.not.is.null')
        .order('event_date', { ascending: false });

      if (eventsData) {
        setPastEvents(eventsData.map((e) => ({
          id: e.id,
          title: e.event_name || 'Past Hosted Event',
          event_date: e.event_date || '',
          description: e.notes || undefined,
        })));
      }

      // Booking access check for signed-in viewer
      if (user?.id && user.id !== id) {
        const { data: accessRows } = await supabase
          .from('bookings')
          .select('id')
          .eq('host_id', id)
          .or(`client_id.eq.${user.id},artist_id.eq.${user.id}`)
          .limit(1);
        setHasBooking(Boolean(accessRows && accessRows.length > 0));
      } else if (user?.id === id) {
        setHasBooking(true);
      } else {
        setHasBooking(false);
      }

      // Load host_event_recaps (published to everyone; drafts only to host owner)
      try {
        let recapQuery = supabase
          .from('host_event_recaps')
          .select('id, booking_id, host_id, event_title, area_label, summary, talent_category_label, photo_urls, published, created_at')
          .eq('host_id', id)
          .order('created_at', { ascending: false });

        if (user?.id !== id) {
          recapQuery = recapQuery.eq('published', true);
        }

        const { data: recapData } = await recapQuery;
        if (recapData) setRecaps(recapData);
      } catch (e) {
        console.error('Error loading host event recaps:', e);
      }

    } catch (err) {
      console.error('Error loading host view:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadHostData();
  }, [id]);

  const handleDeleteReview = async (reviewId: string) => {
    if (!window.confirm('Are you sure you want to delete your review? You will be able to submit a new one afterwards.')) {
      return;
    }

    setDeletingId(reviewId);
    try {
      const { error } = await supabase
        .from('reviews')
        .delete()
        .eq('id', reviewId);

      if (error) throw error;

      setReviews((prev) => prev.filter((r) => r.id !== reviewId));
      alert('Review deleted successfully! You can now rate this host again.');
    } catch (err: any) {
      console.error('Error deleting review:', err);
      alert(`Could not delete review: ${err.message || 'Permission denied'}`);
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-paper">
        <Loader2 className="w-6 h-6 text-ink animate-spin" />
      </div>
    );
  }

  if (!host) {
    return (
      <div className="min-h-screen bg-paper flex flex-col items-center justify-center p-6 text-center">
        <h2 className="font-display text-2xl font-bold text-ink mb-2">Host Not Found</h2>
        <Link to="/artists" className="btn-primary px-5 py-2.5 text-xs uppercase tracking-wide-sm">
          Back to Browse
        </Link>
      </div>
    );
  }

  const isHostOwner = Boolean(user && user.id === id);
  const canView = isHostOwner || hasBooking;

  if (!canView) {
    return (
      <div className="min-h-screen bg-paper flex flex-col items-center justify-center p-6 text-center">
        <h2 className="font-display text-2xl font-bold text-ink mb-2">Private Host Profile</h2>
        <p className="text-xs text-ink-500 max-w-md">
          Host profiles and past event recaps are only visible to talent booked with that host.
        </p>
        {!user && (
          <Link to="/login" className="btn-primary px-5 py-2.5 text-xs uppercase tracking-wide-sm mt-4">
            Sign In
          </Link>
        )}
      </div>
    );
  }

  const avgRating = reviews.length > 0
    ? (reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length).toFixed(1)
    : 'New';

  return (
    <div className="min-h-screen bg-paper py-12 px-6 lg:px-12">
      <div className="max-w-4xl mx-auto space-y-8 animate-fade-in">
        
        <Link to={-1 as any} className="inline-flex items-center gap-2 text-xs font-semibold text-ink-500 hover:text-ink transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back
        </Link>

        <div className="border border-line bg-white p-8 shadow-sm flex flex-col items-center text-center space-y-4">
          {host.avatar_url ? (
            <img src={host.avatar_url} alt={host.full_name} className="w-28 h-28 rounded-full object-cover border border-line shadow-xs" />
          ) : (
            <div className="w-28 h-28 rounded-full bg-ink-200 text-ink-600 flex items-center justify-center font-display text-4xl font-bold">
              {host.full_name?.[0]?.toUpperCase() || 'H'}
            </div>
          )}

          <div>
            <h1 className="font-display text-3xl font-bold text-ink mb-1">{host.full_name}</h1>
            {host.location && (
              <p className="text-xs text-ink-500 flex items-center justify-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-ink-400" /> {host.location}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1 font-semibold text-ink text-xs pt-2">
            <Star className="w-4 h-4 fill-amber-500 text-amber-500" />
            <span>{avgRating}</span>
            <span className="text-ink-400 font-normal">({reviews.length} {reviews.length === 1 ? 'review' : 'reviews'})</span>
          </div>
        </div>

        <div className="flex border-b border-line">
          <button
            onClick={() => setActiveTab('reviews')}
            className={`pb-3 px-6 text-xs font-bold uppercase tracking-wide-sm transition-colors relative ${
              activeTab === 'reviews' ? 'text-ink border-b-2 border-ink' : 'text-ink-400 hover:text-ink'
            }`}
          >
            Talent Reviews ({reviews.length})
          </button>
          <button
            onClick={() => setActiveTab('events')}
            className={`pb-3 px-6 text-xs font-bold uppercase tracking-wide-sm transition-colors relative ${
              activeTab === 'events' ? 'text-ink border-b-2 border-ink' : 'text-ink-400 hover:text-ink'
            }`}
          >
            Past Hosted Events ({pastEvents.length})
          </button>
        </div>

        {activeTab === 'reviews' && (
          <div className="space-y-4">
            {reviews.length === 0 ? (
              <div className="border border-line bg-white p-8 text-center space-y-1">
                <p className="text-xs text-ink-500">No reviews left by talent providers yet.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {reviews.map((review) => {
                  const isAuthor = Boolean(user && review.reviewer_id === user.id); 

                  return (
                    <div key={review.id} className="border border-line bg-white p-6 space-y-3 shadow-xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          {review.reviewer?.avatar_url ? (
                            <img src={review.reviewer.avatar_url} alt="" className="w-10 h-10 rounded-full object-cover border border-line" />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-ink-200 text-ink-600 flex items-center justify-center font-display font-bold text-sm">
                              {review.reviewer?.full_name?.[0]?.toUpperCase() || 'A'}
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="font-display font-semibold text-ink text-sm">{review.reviewer?.full_name || 'Talent Provider'}</h4>
                              <span className="text-[9px] uppercase font-bold tracking-wider text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">You</span>
                            </div>
                            <span className="text-[10px] text-ink-400">
                              {new Date(review.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <Star
                                key={star}
                                className={`w-3.5 h-3.5 ${
                                  star <= review.rating ? 'fill-amber-500 text-amber-500' : 'text-ink-300'
                                }`}
                              />
                            ))}
                          </div>

                          {/* Delete Button (Forced visible for testing) */}
                          {isAuthor && (
                            <button
                              onClick={() => handleDeleteReview(review.id)}
                              disabled={deletingId === review.id}
                              title="Delete your review"
                              className="p-1.5 text-ink-300 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                            >
                              {deletingId === review.id ? (
                                <Loader2 className="w-4 h-4 animate-spin text-red-600" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      {review.comment && (
                        <p className="text-xs text-ink-600 italic bg-paper-100 p-3 border border-line">
                          "{review.comment}"
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'events' && (
          <div className="space-y-4">
            {recaps.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {recaps.map((recap) => {
                  const photos: string[] = recap.photo_urls || [];
                  const cover = photos[0];
                  return (
                    <div key={recap.id} className="border border-line bg-white p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-sm inline-flex items-center gap-1">
                          <PartyPopper className="w-3 h-3 text-emerald-600" /> Verified HostMeUp Event
                        </span>
                        {recap.created_at && (
                          <span className="text-[10px] text-ink-400 flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {new Date(recap.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
                          </span>
                        )}
                      </div>

                      {cover ? (
                        <img src={cover} alt={recap.event_title} className="w-full max-h-96 object-contain bg-black/5 cursor-zoom-in border border-line" onClick={() => { setLightboxPhotos(photos); setLightboxIndex(0); setLightboxOpen(true); }} />
                      ) : (
                        <div className="w-full h-32 bg-paper-100 border border-line flex items-center justify-center text-ink-400 text-xs gap-1.5">
                          <ImageIcon className="w-4 h-4" /> Event Completed
                        </div>
                      )}

                      {photos.length > 1 && (
                        <div className="flex gap-2">
                          {photos.slice(1).map((p, idx) => (
                            <img key={idx} src={p} alt="" className="w-14 h-14 object-cover object-center cursor-zoom-in border border-line" onClick={() => { setLightboxPhotos(photos); setLightboxIndex(idx + 1); setLightboxOpen(true); }} />
                          ))}
                        </div>
                      )}

                      <h3 className="font-display font-semibold text-ink text-base">{recap.event_title}</h3>
                      {recap.area_label && <p className="text-xs text-ink-400">{recap.area_label}</p>}
                      {recap.summary && <p className="text-xs text-ink-600">{recap.summary}</p>}
                      {recap.talent_category_label && (
                        <span className="inline-block px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-purple-50 text-purple-800 border border-purple-200 rounded-sm">
                          {recap.talent_category_label}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : pastEvents.length === 0 ? (
              <div className="border border-line bg-white p-8 text-center space-y-1">
                <p className="text-xs text-ink-500">No past event records found for this host.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {pastEvents.map((evt) => (
                  <div key={evt.id} className="border border-line bg-white p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-purple-50 text-purple-800 border border-purple-200 rounded-sm inline-flex items-center gap-1">
                        <PartyPopper className="w-3 h-3 text-purple-600" /> Hosted Gig
                      </span>
                      {evt.event_date && (
                        <span className="text-[10px] text-ink-400 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {new Date(evt.event_date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
                        </span>
                      )}
                    </div>

                    <h3 className="font-display font-semibold text-ink text-base">{evt.title}</h3>

                    <div className="w-full h-32 bg-paper-100 border border-line flex items-center justify-center text-ink-400 text-xs gap-1.5">
                      <ImageIcon className="w-4 h-4" /> Event Completed
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

      </div>

      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setLightboxOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setLightboxOpen(false);
            else if (e.key === 'ArrowLeft' && lightboxIndex > 0) setLightboxIndex(lightboxIndex - 1);
            else if (e.key === 'ArrowRight' && lightboxIndex < lightboxPhotos.length - 1) setLightboxIndex(lightboxIndex + 1);
          }}
        >
          <div
            className="bg-paper border border-line p-6 max-w-[92vw] max-h-[85vh] relative shadow-2xl flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
            tabIndex={-1}
            onFocus={() => {}}
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              className="absolute top-4 right-4 text-paper hover:text-ink-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="relative flex items-center justify-center w-full max-h-[70vh]">
              {lightboxIndex > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxIndex(lightboxIndex - 1);
                  }}
                  className="absolute left-0 text-paper hover:text-ink-100 transition-colors z-10"
                >
                  <ArrowLeft className="w-6 h-6" />
                </button>
              )}
              <img
                src={lightboxPhotos[lightboxIndex]}
                alt=""
                className="max-w-full max-h-full object-contain"
              />
              {lightboxIndex < lightboxPhotos.length - 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxIndex(lightboxIndex + 1);
                  }}
                  className="absolute right-0 text-paper hover:text-ink-100 transition-colors z-10"
                >
                  <ArrowRight className="w-6 h-6" />
                </button>
              )}
            </div>

            <div className="mt-3 text-[10px] text-ink-400">
              {lightboxIndex + 1} of {lightboxPhotos.length}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
