"use client";

import { withoutFind } from "@/lib/browse/handoff";
import { bookingsOf, withBooking, withoutBooking } from "@/lib/bookings";
import { deleteTickets, ticketUrl, uploadTicket } from "@/lib/ticketStore";

/**
 * Saving, removing and opening what's booked on the open trip. Files go to
 * storage before the booking mentions them, and leave it only after the
 * booking has let go of them. `tripRef` is the trip as it is now: an upload
 * takes a while, and friends may change the trip meanwhile.
 */
export function useBookings({ tripRef, setTrip, userId, openSaved }) {
  const update = (next) => {
    tripRef.current = next;
    setTrip(next);
  };

  /** `added` are files to upload; `findId` is the search result it was booked from. */
  const saveBooking = async (booking, { added = [], findId = null } = {}) => {
    const { tripId } = tripRef.current;
    const uploads = await Promise.allSettled(added.map((file) => uploadTicket(file, { userId, teamId: openSaved?.teamId })));
    const uploaded = uploads.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
    try {
      const failed = uploads.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
      const current = tripRef.current;
      if (current?.tripId !== tripId) throw new Error("That trip isn’t open any more, so nothing was saved.");
      const before = bookingsOf(current).find(({ id }) => id === booking.id);
      const files = [...booking.files, ...uploaded];
      const next = withBooking(current, { ...booking, files });
      update(findId ? withoutFind(next, findId) : next);
      const dropped = (before?.files || []).filter((file) => !files.some(({ id }) => id === file.id));
      if (dropped.length) deleteTickets(dropped);
    } catch (error) {
      if (uploaded.length) deleteTickets(uploaded);
      throw error;
    }
  };

  const removeBooking = (booking) => {
    update(withoutBooking(tripRef.current, booking.id));
    if (booking.files.length) deleteTickets(booking.files);
  };

  /** Opens a ticket in a new tab. The tab has to open during the tap, or the browser blocks it. */
  const openFile = async (file) => {
    const tab = window.open("", "_blank");
    try {
      const url = await ticketUrl(file);
      if (tab) tab.location.href = url;
      else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
    } catch (error) {
      tab?.close();
      throw error;
    }
  };

  return { saveBooking, removeBooking, openFile };
}
