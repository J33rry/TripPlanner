"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildRequest } from "@/lib/browse/handoff";
import { describeApp, describeTrip } from "@/lib/voice/context";
import { parseCall, VoiceError } from "@/lib/voice/tools";
import { findDay, TRIP_EDITS } from "@/lib/voice/tripEdits";

const CONFIRM_MS = 60 * 1000;
const MAX_UNDO = 20;

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local

/**
 * Runs the voice agent's actions on the app, through the same functions the
 * buttons use, so autosave, live updates and view-only trips work as always.
 * `app` is the shell's current state and handlers.
 *
 * Edits can be undone as long as the trip is still exactly as the voice edit
 * left it; a later change by hand, or from a friend, is never thrown away.
 * Deleting, or leaving a trip that isn't saved, waits for a tap on `confirm`.
 */
export function useVoiceActions(app) {
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  });

  const [undoStack, setUndoStack] = useState([]); // [{ before, after (JSON), note }]
  const [confirm, setConfirm] = useState(null); // { title, detail, action }
  const answerRef = useRef(null);

  const tripJson = useMemo(() => (undoStack.length && app.trip ? JSON.stringify(app.trip) : ""), [undoStack, app.trip]);
  const last = undoStack.at(-1);
  const undoable = last && !app.viewOnly && last.after === tripJson ? last : null;
  const undoRef = useRef(undoable);
  useEffect(() => {
    undoRef.current = undoable;
  });

  const answer = useCallback((yes) => answerRef.current?.(yes), []);
  useEffect(() => () => answerRef.current?.(false), []);

  /** Shows a Confirm card and resolves to true only if it's tapped. */
  const ask = useCallback((question) => {
    answerRef.current?.(false);
    return new Promise((resolve) => {
      const settle = (yes) => {
        clearTimeout(timer);
        if (answerRef.current === settle) {
          answerRef.current = null;
          setConfirm(null);
        }
        resolve(yes);
      };
      const timer = setTimeout(() => settle(false), CONFIRM_MS);
      answerRef.current = settle;
      setConfirm(question);
    });
  }, []);

  const remember = useCallback((before, after, note) => {
    const entry = { before, after: JSON.stringify(after), note };
    undoRef.current = entry;
    setUndoStack((stack) => [...stack.slice(1 - MAX_UNDO), entry]);
  }, []);

  const undo = useCallback(() => {
    const entry = undoRef.current;
    if (!entry) return null;
    appRef.current = { ...appRef.current, trip: entry.before };
    undoRef.current = null; // until the next render finds the one before it
    appRef.current.replaceTrip(entry.before);
    setUndoStack((stack) => stack.filter((item) => item !== entry));
    return entry.note;
  }, []);

  const getContext = useCallback(() => describeApp({ ...appRef.current, today: today() }), []);

  const run = useCallback(async (name, rawArgs) => {
    const args = parseCall(name, rawArgs);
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
    const edit = (editName, editArgs) => {
      const before = editableTrip();
      const { trip: after, note } = TRIP_EDITS[editName](before, editArgs);
      // Two actions can arrive together; the second must build on the first.
      appRef.current = { ...current(), trip: after };
      current().replaceTrip(after);
      remember(before, after, note);
      return { done: note };
    };
    /** Leaving a trip that was never saved loses it, so that takes a tap. */
    const mayLeave = async () => {
      const { trip, viewOnly, saveState } = current();
      if (!trip || viewOnly || saveState !== "not saved") return;
      const yes = await ask({ title: `Leave “${trip.tripTitle}” without saving?`, detail: "It isn’t saved, so it will be lost.", action: "Leave it" });
      if (!yes) throw new VoiceError("The user didn’t confirm, so the open trip was kept. They can save it first.");
    };
    const savedTrip = (id) => {
      const saved = current().saved.find((item) => item.id === id);
      if (!saved) throw new VoiceError("No saved trip has that id. Call get_app_state for the current list.");
      return saved;
    };

    if (TRIP_EDITS[name] && name !== "remove_day") return edit(name, args);

    switch (name) {
      case "get_app_state":
        return { state: getContext() };

      case "plan_trip": {
        if (current().loading) throw new VoiceError("A trip is already being planned. Wait for it to finish.");
        await mayLeave();
        const result = await current().planTrip(args.request);
        if (!result.success) throw new VoiceError(result.error);
        return { done: "The new trip is open", trip: describeTrip(result.trip) };
      }

      case "change_trip": {
        const before = editableTrip();
        const result = await current().refineTrip(args.request);
        if (!result.success) throw new VoiceError(result.error);
        remember(before, result.trip, "Reworked the trip");
        return { done: "The trip was changed", trip: describeTrip(result.trip) };
      }

      case "remove_day": {
        const trip = editableTrip();
        const stop = findDay(trip, args.day);
        TRIP_EDITS.remove_day(trip, args); // refuses before asking, if it can't be done
        const yes = await ask({
          title: `Delete day ${args.day}?`,
          detail: `${stop.theme ? `${stop.theme} · ` : ""}${stop.activities.length} ${stop.activities.length === 1 ? "activity" : "activities"}`,
          action: "Delete day",
        });
        if (!yes) throw new VoiceError("The user didn’t confirm, so the day was kept.");
        // The trip may have changed while the question was open.
        if (current().trip?.tripId !== trip.tripId || findDay(current().trip, args.day).id !== stop.id) {
          throw new VoiceError("The trip changed in the meantime, so nothing was deleted.");
        }
        return { done: `The user confirmed. ${edit("remove_day", args).done}` };
      }

      case "undo": {
        const note = undo();
        if (!note) throw new VoiceError("There’s no voice change to undo, or the trip has changed since.");
        return { done: `Undid: ${note}` };
      }

      case "go_to": {
        const { place } = args;
        if (place === "itinerary" || place === "expenses") {
          openTrip();
          if (place === "expenses" && !current().hasExpenses) {
            throw new VoiceError(current().viewOnly ? "A view-only trip doesn’t show expenses." : "Save the trip first; expenses come with saved trips.");
          }
          current().showPanel(place);
        } else {
          await mayLeave();
          current().goTo(place === "home" ? "/" : "/trips");
        }
        return { done: `Opened ${place}` };
      }

      case "show_on_map": {
        const trip = openTrip();
        if (args.activity_id) {
          const activity = trip.stops.flatMap((stop) => stop.activities).find((item) => item.id === args.activity_id);
          if (!activity) throw new VoiceError("No activity has that id. Call get_app_state for the current ids.");
          current().showActivity(activity.id);
          return { done: `Showing ${activity.title}` };
        }
        current().showDay(args.day === undefined ? null : findDay(trip, args.day).id);
        return { done: args.day === undefined ? "Showing the whole trip" : `Showing day ${args.day}` };
      }

      case "open_trip": {
        const saved = savedTrip(args.trip_id);
        await mayLeave();
        current().openSaved(saved);
        return { done: `Opened ${saved.title}`, trip: describeTrip(saved.data) };
      }

      case "delete_trip": {
        const saved = savedTrip(args.trip_id);
        if (!saved.owned) throw new VoiceError("That trip belongs to a friend, so it can’t be deleted. The user can leave it from its People menu.");
        const yes = await ask({ title: `Delete “${saved.title}”?`, detail: "This can’t be undone.", action: "Delete trip" });
        if (!yes) throw new VoiceError("The user didn’t confirm, so the trip was kept.");
        current().deleteTrip(savedTrip(args.trip_id));
        return { done: `Deleted ${saved.title}` };
      }

      case "save_trip": {
        openTrip();
        if (current().viewOnly) throw new VoiceError("This is someone else’s trip, shared for viewing only.");
        if (current().saveState === "saves automatically") return { done: "It’s already saved, and changes save automatically" };
        const result = await current().saveTrip();
        if (result === "failed") throw new VoiceError("Couldn’t save the trip. Check the connection and try again.");
        return { done: result === "login" ? "Opened the login page. The trip is kept and saves once they log in." : "Saved. Changes save automatically from now on." };
      }

      case "search_prices": {
        const trip = editableTrip();
        const request = buildRequest(trip, args, { id: crypto.randomUUID(), today: today() });
        if (!request) throw new VoiceError("Those search details don’t make sense. Kinds are flights, trains, buses or hotels, and dates are YYYY-MM-DD.");
        const result = await current().searchPrices(request);
        if (result === "opened") return { done: "Roam search has taken over in the side panel. Say nothing more." };
        return {
          done: result === "needs tap"
            ? "Not open yet. Tell the user to tap “Open Roam search” in the trip."
            : "Roam’s Chrome extension isn’t in this browser. Tell the user there’s a link to ixigo in the trip instead.",
        };
      }

      case "draft_expense":
        openTrip();
        if (!current().hasExpenses) throw new VoiceError(current().viewOnly ? "A view-only trip doesn’t have expenses." : "Save the trip first; expenses come with saved trips.");
        current().draftExpense(args);
        return { done: `Filled in the form in ${current().currency}. It is not saved until the user presses Save.` };

      case "set_theme":
        current().setTheme(args.theme);
        return { done: `Switched to ${args.theme} mode` };

      default:
        throw new VoiceError(`There is no action called ${name}.`);
    }
  }, [ask, getContext, remember, undo]);

  return { run, getContext, confirm, answer, undo, undoNote: undoable?.note ?? null };
}
