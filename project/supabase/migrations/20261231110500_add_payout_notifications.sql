CREATE OR REPLACE FUNCTION public.notify_payout_request_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amount text := 'R' || to_char(NEW.amount, 'FM999999990.00');
  v_last4 text := right(regexp_replace(coalesce(NEW.account_number, ''), '\s+', '', 'g'), 4);
  v_admin record;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    FOR v_admin IN
      SELECT id FROM public.profiles WHERE is_admin = true
    LOOP
      INSERT INTO public.notifications (user_id, type, title, message, link, read, is_read)
      VALUES (
        v_admin.id,
        'booking',
        'New Payout Request (' || v_amount || ')',
        NEW.account_holder || ' requested ' || v_amount || ' to ' || NEW.bank_name || ' (••••' || v_last4 || ').',
        '/admin',
        false,
        false
      );
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status IN ('approved', 'paid') THEN
      INSERT INTO public.notifications (user_id, type, title, message, link, read, is_read)
      VALUES (
        NEW.user_id,
        'booking',
        'Payout Successful (' || v_amount || ')',
        'Your payout is successful. Money will reflect in your account within 1-3 working days (' || NEW.bank_name || ' ••••' || v_last4 || ').',
        '/artist-earnings',
        false,
        false
      );
    ELSIF NEW.status = 'rejected' THEN
      INSERT INTO public.notifications (user_id, type, title, message, link, read, is_read)
      VALUES (
        NEW.user_id,
        'booking',
        'Payout Request Rejected (' || v_amount || ')',
        'Your payout request of ' || v_amount || ' to ' || NEW.bank_name || ' (••••' || v_last4 || ') was rejected. The amount is back in your available balance.',
        '/artist-earnings',
        false,
        false
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_payout_request_events ON public.payout_requests;

CREATE TRIGGER trg_notify_payout_request_events
AFTER INSERT OR UPDATE ON public.payout_requests
FOR EACH ROW
EXECUTE FUNCTION public.notify_payout_request_events();
