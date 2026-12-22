"use client";

import { useState, useRef, useCallback } from "react";

const CANCELLED = { success: false, error: "It was cancelled." };

/**
 * `generate()` resolves to `{ success: true, trip }` (what `onSuccess` returned
 * for the new plan) or `{ success: false, error }`, for callers that wait.
 * `getToken()` resolves to the signed-in account's token, or null for a guest,
 * who can plan too but with a lower limit.
 */
export function useGenerateTrip(onSuccess, getToken) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const abortControllerRef = useRef(null);
  const requestIdRef = useRef(0);

  const generate = useCallback(
    async ({ userInput, existingTrip, refinement }) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      const currentRequestId = ++requestIdRef.current;

      setLoading(true);
      setError(null);

      try {
        const token = await getToken?.();
        const response = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
          body: JSON.stringify({ userInput, existingTrip, refinement }),
          signal: controller.signal,
        });

        if (currentRequestId !== requestIdRef.current) {
          return CANCELLED;
        }

        const data = await response.json();

        if (currentRequestId !== requestIdRef.current) {
          return CANCELLED;
        }

        if (!response.ok || !data.success) {
          setError({
            message: data.error || "Something went wrong",
            code: data.code,
            details: data.details,
            raw: data.raw,
            retryable: data.retryable !== false,
          });
          setLoading(false);
          return { success: false, error: data.error || "Something went wrong" };
        }

        const trip = onSuccess(data.data);
        setLoading(false);
        return { success: true, trip };
      } catch (err) {
        if (err.name === "AbortError") {
          return CANCELLED;
        }

        if (currentRequestId !== requestIdRef.current) {
          return CANCELLED;
        }

        const message = navigator.onLine
          ? "Failed to connect to the server. Please try again."
          : "You appear to be offline. Please check your connection.";
        setError({ message, retryable: true });
        setLoading(false);
        return { success: false, error: message };
      }
    },
    [onSuccess, getToken]
  );

  const cancel = useCallback(() => {
    requestIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoading(false);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { loading, error, generate, cancel, clearError };
}
