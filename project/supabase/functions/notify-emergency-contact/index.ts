import { serve } from '@hono/nodejs';
import { createClient } from '@supabase/supabase-js';

// Initialize Supabase clients
const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const supabase = createClient(supabaseUrl, supabaseServiceKey);

// SMS configuration
const SMS_WEBHOOK_URL = Deno.env.get('SMS_WEBHOOK_URL') || '';
const SMS_API_KEY = Deno.env.get('SMS_API_KEY') || '';

interface AlertData {
  alert_id: string;
}

interface SmsPayload {
  to: string;
  from?: string;
  body: string;
}

const handler = async (c: any) => {
  try {
    const { alert_id } = await c.req.json();

    // Fetch the critical alert with reporter profile data
    const { data: alert, error: alertError } = await supabase
      .from('safety_alerts')
      .select(`
        id,
        severity,
        status,
        reporter_id,
        bookings!safety_alerts_booking_id_fkey ( event_name, location, host_id ),
        profiles!safety_alerts_reporter_id_fkey ( full_name, phone_number, emergency_contact_name, emergency_contact_phone, emergency_contact_relationship )
      `)
      .eq('id', alert_id)
      .single();

    if (alertError || !alert) {
      return c.json({ error: 'Alert not found' }, 404);
    }

    // Get the reporter's profile
    const reporter = alert.profiles as any;

    // Determine the phone number to send SMS to
    // Priority: talent's phone, then emergency contact, then fallback
    let targetPhone = reporter?.phone_number;
    let contactName = reporter?.full_name;
    let isEmergencyContact = false;

    if (!targetPhone && reporter?.emergency_contact_phone) {
      targetPhone = reporter.emergency_contact_phone;
      contactName = reporter.emergency_contact_name || contactName;
      isEmergencyContact = true;
    }

    if (!targetPhone) {
      return c.json({ error: 'No phone number available for SMS' }, 400);
    }

    // Build the message body
    const locationInfo = alert.bookings?.location
      ? `Area: ${alert.bookings.location}`
      : alert.last_lat && alert.last_lng
        ? `Coordinates: ${alert.last_lat}, ${alert.last_lng}`
        : '';

    const googleMapsLink = alert.last_lat && alert.last_lng
      ? `https://google.com/maps?q=${alert.last_lat},${alert.last_lng}`
      : '';

    const smsBody = `🚨 EMERGENCY SAFETY ALERT\n\n`;
    smsBody += `Talent/Reporter: ${contactName}\n`;
    smsBody += `Alert Type: ${alert.severity === 'critical' ? 'CRITICAL' : 'HIGH'}\n`;
    smsBody += `Reason: ${alert.details?.reason || 'Not specified'}\n`;
    smsBody += `${locationInfo}\n`;
    smsBody += `${googleMapsLink ? `Maps: ${googleMapsLink}` : ''}\n`;
    smsBody += `\n⚠️ IMMEDIATE ACTION REQUIRED:\n`;
    smsBody += `Call SAPS 10111 or 112 immediately if there is physical danger.\n`;
    smsBody += `Verify the talent's safety and report back.\n`;
    smsBody += `\n--- Sent via HostMeUp Safety System ---`;

    // Send SMS via webhook (Twilio or similar)
    let smsResult = { status: 'failed' as const };

    if (SMS_WEBHOOK_URL && SMS_API_KEY) {
      try {
        const smsResponse = await fetch(SMS_WEBHOOK_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${SMS_API_KEY}`,
          },
          body: JSON.stringify({
            to: targetPhone,
            body: smsBody,
            ...(isEmergencyContact && { tag: 'emergency' }),
          }),
        });

        if (smsResponse.ok) {
          smsResult = { status: 'sent' as const };
        } else {
          console.error('SMS webhook error:', smsResponse.statusText);
        }
      } catch (smsError) {
        console.error('SMS send error:', smsError);
      }
    }

    // Update the safety_alerts record with SMS status
    const { error: updateError } = await supabase
      .from('safety_alerts')
      .update({
        emergency_sms_status: smsResult.status,
        emergency_contact_notified_at: smsResult.status === 'sent' ? new Date().toISOString() : null,
      })
      .eq('id', alert_id);

    if (updateError) {
      console.error('Failed to update alert SMS status:', updateError);
    }

    return c.json({
      success: true,
      alert_id: alert.id,
      emergency_sms_status: smsResult.status,
      contact_name: contactName,
      target_phone: targetPhone,
    });
  } catch (error) {
    console.error('notify-emergency-contact function error:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
};

serve(handler);

export const onRequest = handler;