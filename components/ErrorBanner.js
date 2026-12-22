"use client";

export default function ErrorBanner({ error, onRetry, onDismiss }) {
  if (!error) return null;

  const notice = error.code === "guardrail";

  return (
    <div className={`error-banner ${notice ? "is-notice" : ""}`} role={notice ? "status" : "alert"}>
      <div className="error-body">
        <strong>{error.message}</strong>
      </div>
      <div className="error-actions">
        {error.retryable && <button type="button" className="dark-pill small" onClick={onRetry}>Try again</button>}
        <button type="button" className="ghost-pill" onClick={onDismiss}>Dismiss</button>
      </div>
    </div>
  );
}
