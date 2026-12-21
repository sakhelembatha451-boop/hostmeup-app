-- Add per-user soft-delete visibility flags to the bookings table.
-- When a user deletes a booking from their dashboard, only that user's view hides it;
-- the other party still sees the booking until they delete it themselves.

ALTER TABLE bookings
ADD COLUMN IF NOT EXISTS deleted_by_host BOOLEAN NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS deleted_by_artist BOOLEAN NOT NULL DEFAULT FALSE;
