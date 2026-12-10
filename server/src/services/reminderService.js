/**
 * Stubbed Email & SMS Reminder Service
 * ------------------------------------
 * Logs structured notification payloads in memory (and via HandoffEvent)
 * ready to be wired to SendGrid / Twilio in production.
 */

const reminderLog = [];

function recordReminder({ channel, recipient, appointmentId, patientName, event, message }) {
  const entry = {
    id: `REM-${Date.now().toString().slice(-5)}-${reminderLog.length + 1}`,
    channel,
    recipient,
    appointmentId,
    patientName,
    event,
    message,
    status: 'SENT_STUB',
    sentAt: new Date().toISOString(),
  };
  reminderLog.unshift(entry);
  if (reminderLog.length > 50) reminderLog.pop();
  return entry;
}

export const reminderService = {
  sendBookingConfirmation({ appointmentId, patientName, phone, scheduledFor, departmentName }) {
    const timeStr = new Date(scheduledFor).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    const sms = recordReminder({
      channel: 'SMS',
      recipient: phone || 'on-file-mobile',
      appointmentId,
      patientName,
      event: 'BOOKING_CONFIRMED',
      message: `CareFlow: Hi ${patientName}, your ${departmentName} visit (${appointmentId}) is confirmed for ${timeStr}.`,
    });
    const email = recordReminder({
      channel: 'EMAIL',
      recipient: 'patient-on-file@careflow.org',
      appointmentId,
      patientName,
      event: 'BOOKING_CONFIRMED',
      message: `Appointment ${appointmentId} confirmed at ${timeStr} (${departmentName}).`,
    });
    return [sms, email];
  },

  sendRescheduleNotice({ appointmentId, patientName, phone, scheduledFor }) {
    const timeStr = new Date(scheduledFor).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    return [
      recordReminder({
        channel: 'SMS',
        recipient: phone || 'on-file-mobile',
        appointmentId,
        patientName,
        event: 'RESCHEDULED',
        message: `CareFlow: Appointment ${appointmentId} has been rescheduled to ${timeStr}.`,
      }),
    ];
  },

  sendCancellationNotice({ appointmentId, patientName, phone }) {
    return [
      recordReminder({
        channel: 'SMS',
        recipient: phone || 'on-file-mobile',
        appointmentId,
        patientName,
        event: 'CANCELLED',
        message: `CareFlow: Appointment ${appointmentId} has been cancelled.`,
      }),
    ];
  },

  getRecentReminders(limit = 20) {
    return reminderLog.slice(0, limit);
  },

  clearReminders() {
    reminderLog.length = 0;
  },
};
