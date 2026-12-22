"use client";

import { useCallback, useRef, useState } from "react";

const CANCELLED = { success: false, error: "It was cancelled." };

/**
 * Asks Roam what to see at one or more destinations. `suggest({ destinations, interests })`
 * resolves to `{ success: true, trip }` (what `onSuccess(data, request)`
 * returned) or `{ success: false, error }`, for callers that wait.
 * `getToken()` resolves to the signed-in account's token, or null for a guest,
 * who can plan too but with a lower limit.
 */
export function useSuggestPlaces(onSuccess, getToken) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const controllerRef = useRef(null);
  const requestIdRef = useRef(0);

  const suggest = useCallback(
    async (request) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      // Only the newest request may change anything; an older one's answer is dropped.
      const id = ++requestIdRef.current;
      const stale = () => id !== requestIdRef.current;
      const fail = (failure) => {
        setError(failure);
        setLoading(false);
        return { success: false, error: failure.message };
      };

      setLoading(true);
      setError(null);
      try {
        const token = await getToken?.();
        const response = await fetch("/api/suggest", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
          body: JSON.stringify({ destinations: request.destinations, interests: request.interests || undefined }),
          signal: controller.signal,
        });
        const result = await response.json();
        if (stale()) return CANCELLED;
        if (!response.ok || !result.success) {
          return fail({ message: result.error || "Something went wrong", code: result.code, retryable: result.retryable !== false });
        }
        const trip = onSuccess(result.data, request);
        setLoading(false);
        return { success: true, trip };
      } catch (err) {
        if (err.name === "AbortError" || stale()) return CANCELLED;
        return fail({
          message: navigator.onLine ? "Failed to connect to the server. Please try again." : "You appear to be offline. Please check your connection.",
          retryable: true,
        });
      }
    },
    [onSuccess, getToken]
  );

  const cancel = useCallback(() => {
    requestIdRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    setLoading(false);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { loading, error, suggest, cancel, clearError };
}
