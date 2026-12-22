const HOUR = 3_600_000;

// Customers may cancel online while now < min(createdAt + 48 h, startAt − 48 h).
// The owner can always cancel; that path doesn't use this policy. `reason`
// names the limit that closed the window (04 §4 CANCELLATION_WINDOW_CLOSED).
// The hours are the ones the appointment was booked under (follow-up C); an
// appointment from before that snapshot follows the current setting.
export function cancellationDecision(appointment, now, settingsPolicy) {
  const policy = appointment.cancellationPolicy ?? settingsPolicy;
  const afterBooking = appointment.createdAt.getTime() + policy.afterBookingHours * HOUR;
  const beforeAppointment = appointment.startAt.getTime() - policy.beforeAppointmentHours * HOUR;
  const until = new Date(Math.min(afterBooking, beforeAppointment));
  if (now < until) return { allowed: true, cancellableUntil: until, reason: null };
  const reason = afterBooking <= beforeAppointment ? 'after_booking_window' : 'too_close_to_appointment';
  return { allowed: false, cancellableUntil: until, reason };
}
