-- ============ SAFETY_ALERTS ============
CREATE TABLE IF NOT EXISTS public.safety_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reporter_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reported_host_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  alert_type text NOT NULL CHECK (alert_type IN ('emergency', 'location_checkin', 'dispute', 'report_host', 'emergency_cancel')),
  severity text DEFAULT 'high' CHECK (severity IN ('high', 'critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved')),
  cancelled_booking boolean NOT NULL DEFAULT false,
  details jsonb DEFAULT '{}'::jsonb,
  resolved_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now,
  last_lat float,
  last_lng float,
  location_accuracy_m float,
  location_captured_at timestamptz,
  emergency_sms_status text DEFAULT NULL CHECK (emergency_sms_status IN ('sent', 'failed', NULL)),
  emergency_contact_notified_at timestamptz
);

ALTER TABLE public.safety_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "safety_alerts_select_admin" ON public.safety_alerts;
CREATE POLICY "safety_alerts_select_admin"
  ON public.safety_alerts FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_admin = true));

DROP POLICY IF EXISTS "safety_alerts_insert_own" ON public.safety_alerts;
CREATE POLICY "safety_alerts_insert_own"
  ON public.safety_alerts FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "safety_alerts_update_admin" ON public.safety_alerts;
CREATE POLICY "safety_alerts_update_admin"
  ON public.safety_alerts FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_admin = true))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_admin = true));

CREATE OR REPLACE FUNCTION public.notify_safety_alert_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, type, title, message, link_url, booking_id, created_at, updated_at)
  SELECT p.id, 'system', 'New Safety Alert', 'A safety alert has been submitted and requires review.', '/admin/safety', NEW.booking_id, now(), now()
  FROM public.profiles p
  WHERE p.is_admin = true;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_safety_alert_created ON public.safety_alerts;
CREATE TRIGGER trg_notify_safety_alert_created
  AFTER INSERT ON public.safety_alerts
  FOR EACH ROW EXECUTE FUNCTION public.notify_safety_alert_created();

CREATE INDEX IF NOT EXISTS idx_safety_alerts_user_id ON public.safety_alerts(user_id);
CREATE INDEX IF NOT EXISTS idx_safety_alerts_booking_id ON public.safety_alerts(booking_id);
CREATE INDEX IF NOT EXISTS idx_safety_alerts_created_at ON public.safety_alerts(created_at DESC);

DO $$
DECLARE
  v_old_def text;
  v_new_values text := '''report_host'', ''emergency_cancel''';
  v_existing text;
BEGIN
  SELECT pg_get_constraintdef(c.oid)
  INTO v_old_def
  FROM pg_constraint c
  WHERE c.conname = 'safety_alerts_alert_type_check'
    AND c.conrelid = 'public.safety_alerts'::regclass;

  IF v_old_def IS NOT NULL THEN
    SELECT string_agg(quote_literal(m[1]), ', ')
    INTO v_existing
    FROM regexp_matches(v_old_def, '''([^'']+)''', 'g') AS m
    WHERE m[1] NOT IN ('report_host', 'emergency_cancel');

    IF v_existing IS NOT NULL AND v_existing <> '' THEN
      v_new_values := v_existing || ', ' || v_new_values;
    END IF;
  END IF;

  ALTER TABLE public.safety_alerts
    DROP CONSTRAINT IF EXISTS safety_alerts_alert_type_check;

  EXECUTE format(
    'ALTER TABLE public.safety_alerts ADD CONSTRAINT safety_alerts_alert_type_check CHECK (alert_type IN (%s))',
    v_new_values
  );
END $$;

NOTIFY pgrst, 'reload schema';

-- Add safety_alerts_status_check columns if they don't exist (idempotent migration)
ALTER TABLE public.safety_alerts ADD COLUMN IF NOT EXISTS last_lat float;
ALTER TABLE public.safety_alerts ADD COLUMN IF NOT EXISTS last_lng float;
ALTER TABLE public.safety_alerts ADD COLUMN IF NOT EXISTS location_accuracy_m float;
ALTER TABLE public.safety_alerts ADD COLUMN IF NOT EXISTS location_captured_at timestamptz;
ALTER TABLE public.safety_alerts ADD COLUMN IF NOT EXISTS emergency_sms_status text DEFAULT NULL CHECK (emergency_sms_status IN ('sent', 'failed', NULL));
ALTER TABLE public.safety_alerts ADD COLUMN IF NOT EXISTS emergency_contact_notified_at timestamptz;
