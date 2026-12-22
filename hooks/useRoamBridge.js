"use client";

import { useCallback, useEffect, useRef } from "react";
import { buildRequest, findsOf, withoutFind } from "@/lib/browse/handoff";
import { suggestionsOf } from "@/lib/places";
import { describeApp, describeTrip } from "@/lib/voice/context";
import { addPlacesByName, anchorNamed, describeNearby } from "@/lib/voice/places";
import { parseCall, VoiceError } from "@/lib/voice/tools";
import { findDay, toEdit, TRIP_EDITS } from "@/lib/voice/tripEdits";

// How the extension asks the page to do something (extension/src/roam.js sends it).
const CALL_EVENT = "roam-extension-call";
const MAX_UNDO = 20;

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local

/** An action that needs the user's tap first. The side panel shows the question and calls again. */
class NeedsConfirm extends Error {
  constructor(question) {
    super("Needs a tap to confirm.");
    this.question = question;
  }
}

/**
 * Lets Roam's Chrome extension work the app, through the same functions the
 * buttons use, so autosave, live updates and view-only trips work as always.
 * `app` is the shell's current state and handlers.
 *
 * Edits can be undone as long as the trip is still exactly as the assistant
 * left it; a later change by hand, or from a friend, is never thrown away.
 * Deleting, or leaving a trip that isn't saved, waits for a tap in the panel.
 */
export function useRoamBridge(app) {
  const appRef = useRef(app);
  const nearbyRef = useRef({ tripId: null, places: [], nearId: undefined }); // what a look around found last, to add from
  const undoStack = useRef([]); // [{ before, after (JSON), note }]
  useEffect(() => {
    appRef.current = app;
  });

  /** The change that can still be taken back, or undefined. */
  const undoable = useCallback(() => {
    const { trip, viewOnly } = appRef.current;
    const last = undoStack.current.at(-1);
    return last && trip && !viewOnly && last.after === JSON.stringify(trip) ? last : undefined;
  }, []);

  const remember = useCallback((before, after, note) => {
    undoStack.current = [...undoStack.current.slice(1 - MAX_UNDO), { before, after: JSON.stringify(after), note }];
  }, []);

  const undo = useCallback(() => {
    const entry = undoable();
    if (!entry) return null;
    appRef.current = { ...appRef.current, trip: entry.before };
    appRef.current.replaceTrip(entry.before);
    undoStack.current = undoStack.current.slice(0, -1);
    return entry.note;
  }, [undoable]);

  const getContext = useCallback(() => describeApp({ ...appRef.current, today: today() }), []);

  const run = useCallback(async (name, rawArgs, confirmed) => {
    // Not Gemini's actions: the extension asks for these itself.
    const args = name === "search_request" || name === "saved_read" ? rawArgs : parseCall(name, rawArgs);
    /** Goes on only if the user has tapped Confirm for exactly this. */
    const ask = (key, question) => {
      if (!confirmed.includes(key)) throw new NeedsConfirm({ key, ...question });
    };
    const current = () => appRef.current;

    const openTrip = () => {
      const { trip } = current();
      if (!trip) throw new VoiceError("No trip is open. Open a saved trip or plan a new one first.");
      return trip;
    };
    const editableTrip = () => {
      const trip = openTrip();
      if (current().viewOnly) throw new VoiceError("This trip was shared for viewing only, so it can’t be changed.");
      if (current().loading) throw new VoiceError("The planner is still working on this trip. Wait for it to finish.");
      return trip;
    };
    /** Puts a changed trip on screen, so that it can be undone. */
    const change = (before, after, note) => {
      // Two actions can arrive together; the second must build on the first.
      appRef.current = { ...current(), trip: after };
      current().replaceTrip(after);
      remember(before, after, note);
      return { done: note };
    };
    const edit = (editName, editArgs) => {
      const before = editableTrip();
      const { trip: after, note } = TRIP_EDITS[editName](before, editArgs);
      return change(before, after, note);
    };
    /** Leaving a trip that was never saved loses it, so that takes a tap. */
    const mayLeave = async () => {
      const { trip, viewOnly, saveState } = current();
      if (!trip || viewOnly || saveState !== "not saved") return;
      ask(`leave:${trip.tripId}`, { title: `Leave “${trip.tripTitle}” without saving?`, detail: "It isn’t saved, so it will be lost.", action: "Leave it" });
    };
    const savedTrip = (id) => {
      const saved = current().saved.find((item) => item.id === id);
      if (!saved) throw new VoiceError("No saved trip has that id. Call trip_read for the current list.");
      return saved;
    };

    const direct = toEdit(name, args);
    if (direct) return edit(direct.edit, direct.args);

    switch (name) {
      case "trip_read":
        return { state: getContext() };

      case "saved_read": {
        const { trip } = current();
        return { title: trip?.tripTitle ?? null, finds: findsOf(trip) };
      }

      case "trip_plan": {
        if (current().loading) throw new VoiceError("Roam is already looking up places. Wait for it to finish.");
        await mayLeave();
        const result = await current().planTrip(args);
        if (!result?.success) throw new VoiceError(result?.error || "Couldn’t look up places. Try again in a moment.");
        return { done: `Opened a new trip: ${result.trip.tripTitle}. Nothing is on it yet`, suggestions: suggestionsOf(result.trip).map(({ name, why }) => ({ name, why: why || undefined })) };
      }

      case "trip_add_places": {
        const before = editableTrip();
        const nearby = nearbyRef.current.tripId === before.tripId ? nearbyRef.current : undefined;
        const { trip: after, note, missing } = addPlacesByName(before, args, nearby);
        return { ...change(before, after, note), ...(missing.length && { not_found: missing }) };
      }

      case "trip_find_places": {
        const trip = editableTrip();
        if (args.near) {
          const anchor = anchorNamed(trip, args.near);
          const result = await current().lookNearby(anchor, { foodFirst: args.kind === "eat" });
          if (!result) throw new VoiceError("Another look around replaced this one.");
          if (result.error) throw new VoiceError(result.error);
          nearbyRef.current = { tripId: trip.tripId, places: [...result.sights, ...result.food], nearId: anchor.activityId };
          return { around: anchor.name, ...describeNearby(current().trip ?? trip, result, args.kind) };
        }
        // The same chat the user can type in, so they can read it there too.
        const answer = await current().askChat(args.request);
        if (answer.error) throw new VoiceError(answer.error);
        // The next action can come before the page has redrawn, and has to build on what was found.
        appRef.current = { ...current(), trip: answer.trip };
        return { roam_said: answer.reply, places: answer.places.map(({ name, dest, why }) => ({ name, in: dest || undefined, why: why || undefined })) };
      }

      case "trip_edit_day": { // only removing gets here; toEdit handles moving
        const trip = editableTrip();
        const stop = findDay(trip, args.day);
        TRIP_EDITS.remove_day(trip, args); // refuses before asking, if it can't be done
        // The key names the day itself, so a trip that changed in the meantime asks again.
        ask(`day:${trip.tripId}:${stop.id}`, {
          title: `Delete day ${args.day}?`,
          detail: `${stop.theme ? `${stop.theme} · ` : ""}${stop.activities.length} ${stop.activities.length === 1 ? "activity" : "activities"}`,
          action: "Delete day",
        });
        return { done: `The user confirmed. ${edit("remove_day", args).done}` };
      }

      case "trip_remove_saved": {
        const before = editableTrip();
        const find = findsOf(before).find((item) => item.id === args.id);
        if (!find) throw new VoiceError("No saved item has that id. Call panel_open with page saved for the ids.");
        const after = withoutFind(before, find.id);
        return change(before, after, `Removed ${find.title} from saved items`);
      }

      case "trip_undo": {
        const note = undo();
        if (!note) throw new VoiceError("There’s no change of yours to undo, or the trip has changed since.");
        return { done: `Undid: ${note}` };
      }

      case "app_show": {
        const { place } = args;
        if (place === "home" || place === "trips") {
          await mayLeave();
          current().goTo(place === "home" ? "/" : "/trips");
          return { done: `Opened ${place}` };
        }
        const trip = openTrip();
        if (place === "map") {
          if (args.activity_id) {
            const activity = trip.stops.flatMap((stop) => stop.activities).find((item) => item.id === args.activity_id);
            if (!activity) throw new VoiceError("No activity has that id. Call trip_read for the current ids.");
            current().showActivity(activity.id);
            return { done: `Showing ${activity.title}` };
          }
          current().showDay(args.day === undefined ? null : findDay(trip, args.day).id);
          return { done: args.day === undefined ? "Showing the whole trip" : `Showing day ${args.day}` };
        }
        if (place === "suggestions") {
          editableTrip();
          if (!suggestionsOf(trip).length) throw new VoiceError("This trip has no suggestions. It was made before Roam recommended places.");
        }
        if (place === "expenses" && !current().hasExpenses) {
          throw new VoiceError(current().viewOnly ? "A view-only trip doesn’t show expenses." : "Save the trip first; expenses come with saved trips.");
        }
        current().showPanel(place);
        return { done: `Opened ${place}` };
      }

      case "trip_open": {
        const saved = savedTrip(args.trip_id);
        await mayLeave();
        current().openSaved(saved);
        return { done: `Opened ${saved.title}`, trip: describeTrip(saved.data) };
      }

      case "trip_delete": {
        const saved = savedTrip(args.trip_id);
        if (!saved.owned) throw new VoiceError("That trip belongs to a friend, so it can’t be deleted. The user can leave it from its People menu.");
        ask(`delete:${saved.id}`, { title: `Delete “${saved.title}”?`, detail: "This can’t be undone.", action: "Delete trip" });
        current().deleteTrip(saved);
        return { done: `Deleted ${saved.title}` };
      }

      case "trip_save": {
        openTrip();
        if (current().viewOnly) throw new VoiceError("This is someone else’s trip, shared for viewing only.");
        if (current().saveState === "saves automatically") return { done: "It’s already saved, and changes save automatically" };
        const result = await current().saveTrip();
        if (result === "failed") throw new VoiceError("Couldn’t save the trip. Check the connection and try again.");
        return { done: result === "login" ? "Opened the login page. The trip is kept and saves once they log in." : "Saved. Changes save automatically from now on." };
      }

      case "search_request": {
        const trip = editableTrip();
        const { request, kinds, ...said } = args;
        const built = buildRequest(trip, { ...said, kinds, request: request || `Find ${kinds.join(" and ")} for this trip` }, { id: crypto.randomUUID(), today: today() });
        if (!built) throw new VoiceError("Those search details don’t make sense. Kinds are flights, trains, buses or hotels, and dates are YYYY-MM-DD.");
        return { request: built };
      }

      case "trip_add_expense":
        openTrip();
        if (!current().hasExpenses) throw new VoiceError(current().viewOnly ? "A view-only trip doesn’t have expenses." : "Save the trip first; expenses come with saved trips.");
        current().draftExpense(args);
        return { done: `Filled in the form in ${current().currency}. It is not saved until the user presses Save.` };

      case "app_theme":
        current().setTheme(args.theme);
        return { done: `Switched to ${args.theme} mode` };

      default:
        throw new VoiceError(`There is no action called ${name}.`);
    }
  }, [getContext, remember, undo]);

  useEffect(() => {
    const respond = async ({ name, args, confirmed }) => {
      // Still signing in or loading saved trips: the extension tries again shortly.
      if (!appRef.current.ready) return { ok: false, loading: true };
      let answer;
      try {
        answer = { ok: true, result: await run(name, args, Array.isArray(confirmed) ? confirmed : []) };
      } catch (error) {
        if (error instanceof NeedsConfirm) answer = { ok: false, confirm: error.question };
        else {
          if (!(error instanceof VoiceError)) console.error(`Action ${name} failed`, error);
          answer = { ok: false, error: error instanceof VoiceError ? error.message : "Something went wrong in the app." };
        }
      }
      // After leaving the trip there's nothing to take back, though the page hasn't re-rendered yet.
      const left = answer.ok && (name === "trip_open" || (name === "app_show" && (args.place === "home" || args.place === "trips")));
      return { ...answer, undo: left ? null : (undoable()?.note ?? null) };
    };
    // The extension reads the promise off the event as soon as it has been handled.
    const receive = (event) => {
      event.detail.answer = respond(event.detail);
    };
    window.addEventListener(CALL_EVENT, receive);
    return () => window.removeEventListener(CALL_EVENT, receive);
  }, [run, undoable]);
}
