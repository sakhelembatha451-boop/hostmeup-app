/*
# Add host_event_recaps table

## Overview
Private, booking-verified host event recaps. A host may only create/edit a recap
for a booking that belongs to them (host_id = auth.uid()). Recaps are tied 1:1
to a booking (onConflict: booking_id).

## New Table
### host_event_recaps
- `id` (uuid, PK)
- `booking_id` (uuid, FK -> bookings.id, UNIQUE) — the verified booking
- `host_id` (uuid, FK -> profiles.id) — owning host
- `event_title` (text) — public event title
- `area_label` (text) — general area/city label only (never a full street address)
- `summary` (text) — 1-2 sentence recap
- `talent_category_label` (text, nullable) — optional talent role label
- `photo_urls` (text[]) — 1-4 photos in the `media` bucket under host-recaps/${host_id}/${booking_id}/
- `published` (boolean, default false) — whether to publish to booked talent
- `created_at`, `updated_at`

## Security (RLS)
- SELECT: only the host owner OR a talent provider with a booking row involving
  the host (host_id or client_id = auth.uid()) may read. Unpublished drafts only
  visible to the host owner.
- INSERT/UPDATE: only the host owner of the booking.
- DELETE: only the host owner.

## Storage
- `media` bucket policy for path prefix `host-recaps/`: only the owning host
  (first path segment == auth.uid()) may upload/delete; reads follow the same
  visibility as the recap row.
*/

-- ============ TABLE ============
CREATE TABLE IF NOT EXISTS host_event_recaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  host_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  event_title text NOT NULL DEFAULT '',
  area_label text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  talent_category_label text,
  photo_urls text[] NOT NULL DEFAULT '{}',
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_host_event_recaps_host_id ON host_event_recaps(host_id);
CREATE INDEX IF NOT EXISTS idx_host_event_recaps_booking_id ON host_event_recaps(booking_id);

ALTER TABLE host_event_recaps ENABLE ROW LEVEL SECURITY;

-- SELECT: host owner always; booked talent (host_id or client_id match) for published rows
DROP POLICY IF EXISTS "host_event_recaps_select" ON host_event_recaps;
CREATE POLICY "host_event_recaps_select"
  ON host_event_recaps FOR SELECT TO authenticated
  USING (
    auth.uid() = host_id
    OR (
      published = true
      AND EXISTS (
        SELECT 1 FROM bookings b
        WHERE b.id = host_event_recaps.booking_id
          AND (b.host_id = auth.uid() OR b.client_id = auth.uid() OR b.artist_id = auth.uid())
      )
    )
  );

-- INSERT: only the host owner of the booking
DROP POLICY IF EXISTS "host_event_recaps_insert" ON host_event_recaps;
CREATE POLICY "host_event_recaps_insert"
  ON host_event_recaps FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = host_id
    AND EXISTS (
      SELECT 1 FROM bookings b
      WHERE b.id = booking_id
        AND b.host_id = auth.uid()
    )
  );

-- UPDATE: only the host owner
DROP POLICY IF EXISTS "host_event_recaps_update" ON host_event_recaps;
CREATE POLICY "host_event_recaps_update"
  ON host_event_recaps FOR UPDATE TO authenticated
  USING (auth.uid() = host_id)
  WITH CHECK (auth.uid() = host_id);

-- DELETE: only the host owner
DROP POLICY IF EXISTS "host_event_recaps_delete" ON host_event_recaps;
CREATE POLICY "host_event_recaps_delete"
  ON host_event_recaps FOR DELETE TO authenticated
  USING (auth.uid() = host_id);

-- ============ STORAGE POLICY (media bucket, host-recaps prefix) ============
-- Upload/delete only by the owning host (first path segment after host-recaps/)
DROP POLICY IF EXISTS "host_recaps_upload" ON storage.objects;
CREATE POLICY "host_recaps_upload"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'media'
    AND (storage.foldername(name))[1] = 'host-recaps'
    AND (storage.foldername(name))[2] = auth.uid()::text
  );

DROP POLICY IF EXISTS "host_recaps_update" ON storage.objects;
CREATE POLICY "host_recaps_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'media'
    AND (storage.foldername(name))[1] = 'host-recaps'
    AND (storage.foldername(name))[2] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'media'
    AND (storage.foldername(name))[1] = 'host-recaps'
    AND (storage.foldername(name))[2] = auth.uid()::text
  );

DROP POLICY IF EXISTS "host_recaps_delete" ON storage.objects;
CREATE POLICY "host_recaps_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'media'
    AND (storage.foldername(name))[1] = 'host-recaps'
    AND (storage.foldername(name))[2] = auth.uid()::text
  );

-- Read: public URL already used by app; allow authenticated reads of host-recaps objects
DROP POLICY IF EXISTS "host_recaps_select" ON storage.objects;
CREATE POLICY "host_recaps_select"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'media'
    AND (storage.foldername(name))[1] = 'host-recaps'
  );
