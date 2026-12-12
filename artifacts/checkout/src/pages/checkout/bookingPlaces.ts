import type { BookingWithAttendees } from "@/types/booking";

// A saved draft can have missing seats and older records without a seat index.
// Keep every indexed attendee in the right place before filling gaps from older drafts.
export function bookingPlaces(booking: BookingWithAttendees) {
  const attendees = booking.attendees ?? [];
  const indexed = new Map(
    attendees.filter((a) => !a.isLead && a.seatIndex != null).map((a) => [a.seatIndex, a] as const),
  );
  const unindexed = attendees.filter((a) => !a.isLead && a.seatIndex == null);
  const lead = attendees.find((a) => a.isLead);
  return Array.from({ length: booking.quantity }, (_, i) =>
    i === 0 ? lead : (indexed.get(i) ?? unindexed.shift()),
  );
}
export function isNamed(attendee: BookingWithAttendees["attendees"][number] | undefined) {
  return Boolean(attendee && !attendee.isTbc && attendee.firstName && attendee.lastName);
}
