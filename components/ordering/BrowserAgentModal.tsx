"use client";

import { useState, useRef } from "react";
import type { ExecutionLogEntry } from "@/lib/types";

type ModalPhase = "idle" | "running" | "completed" | "failed";

interface SSEEvent {
  type: string;
  stepIndex?: number;
  description?: string;
  status?: string;
  screenshotBase64?: string;
  error?: string;
  confirmationNumber?: string;
}

export interface BrowserAgentModalProps {
  open: boolean;
  onClose: () => void;
  orderId: string;
  vendorId: string;
  vendorName: string;
  orderItemIds: string[];
  items: Array<{ name: string; quantity: number; unit: string }>;
  onOrderComplete: () => void;
}

export default function BrowserAgentModal({
  open,
  onClose,
  orderId,
  vendorId,
  vendorName,
  orderItemIds,
  items,
  onOrderComplete,
}: BrowserAgentModalProps) {
  const [phase, setPhase] = useState<ModalPhase>("idle");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [executionLog, setExecutionLog] = useState<ExecutionLogEntry[]>([]);
  const [confirmationNumber, setConfirmationNumber] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [latestScreenshot, setLatestScreenshot] = useState<string | null>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  if (!open) return null;

  async function handleStart() {
    setPhase("running");
    setExecutionLog([]);
    setErrorMessage(null);
    setConfirmationNumber(null);

    try {
      const res = await fetch("/api/agent/browser-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, vendorId, orderItemIds }),
      });
      const data = await res.json() as { sessionId: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to create session");

      const sid = data.sessionId;
      setSessionId(sid);

      const execRes = await fetch(`/api/agent/browser-order/${sid}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved: true }),
      });

      if (!execRes.ok || !execRes.body) throw new Error("Execution request failed");

      const reader = execRes.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        for (const line of chunk.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          try {
            const event = JSON.parse(line.slice(6)) as SSEEvent;
            handleSSEEvent(event);
          } catch { /* skip malformed */ }
        }
      }
    } catch (err) {
      setErrorMessage(String(err));
      setPhase("failed");
    }
  }

  function handleSSEEvent(event: SSEEvent) {
    if (event.type === "step_start") {
      if (event.screenshotBase64) setLatestScreenshot(event.screenshotBase64);
      const entry: ExecutionLogEntry = {
        stepIndex: event.stepIndex ?? 0,
        action: "running",
        description: event.description ?? "",
        status: "running",
        timestamp: new Date().toISOString(),
      };
      setExecutionLog((log) => [...log, entry]);
      setTimeout(() => logEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    } else if (event.type === "step_complete") {
      if (event.screenshotBase64) setLatestScreenshot(event.screenshotBase64);
      setExecutionLog((log) =>
        log.map((e) =>
          e.stepIndex === event.stepIndex
            ? { ...e, status: (event.status ?? "success") as ExecutionLogEntry["status"], error: event.error }
            : e
        )
      );
    } else if (event.type === "session_complete") {
      setConfirmationNumber(event.confirmationNumber ?? null);
      setPhase("completed");
      onOrderComplete();
    } else if (event.type === "session_failed") {
      setErrorMessage(event.error ?? "Unknown error");
      setPhase("failed");
    } else if (event.type === "session_cancelled") {
      setPhase("failed");
      setErrorMessage("Session cancelled.");
    }
  }

  async function handleCancel() {
    if (sessionId) {
      await fetch(`/api/agent/browser-order/${sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
    }
    handleClose();
  }

  function handleClose() {
    setPhase("idle");
    setSessionId(null);
    setExecutionLog([]);
    setLatestScreenshot(null);
    setConfirmationNumber(null);
    setErrorMessage(null);
    onClose();
  }

  const completedSteps = executionLog.filter((e) => e.status === "success").length;
  const totalSteps = executionLog.length;
  const progress = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;
  const currentStep = executionLog.find((e) => e.status === "running");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-[900px] max-h-[80vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-tan shrink-0">
          <div>
            <h2 className="text-base font-semibold text-off-black">Auto-Order: {vendorName}</h2>
            <p className="text-xs text-gray-tan mt-0.5">
              {phase === "idle" && "Ready to place order automatically"}
              {phase === "running" && (currentStep ? currentStep.description : "Processing order…")}
              {phase === "completed" && "Form filled — ready for manual review"}
              {phase === "failed" && "Order failed"}
            </p>
          </div>
          {(phase === "idle" || phase === "completed" || phase === "failed") && (
            <button
              type="button"
              onClick={handleClose}
              className="text-gray-tan hover:text-off-black transition-colors"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <path d="M15 5L5 15M5 5l10 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>

        {/* Two-column body */}
        <div className="flex flex-1 overflow-hidden min-h-0">

          {/* Left column: items + progress + log */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 min-w-0">

            {/* Items list */}
            <div>
              <p className="text-xs font-medium text-gray-tan uppercase tracking-wide mb-2">Items</p>
              <ul className="space-y-1.5">
                {items.map((item, i) => (
                  <li key={i} className="flex items-center justify-between text-sm text-off-black">
                    <span>{item.name}</span>
                    <span className="text-gray-tan">{item.quantity} {item.unit}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Idle state */}
            {phase === "idle" && (
              <div className="text-center py-4">
                <p className="text-sm text-gray-tan mb-4">
                  The agent will navigate{" "}
                  <span className="font-medium text-off-black">{vendorName}&apos;s</span> website,
                  fill out the order form, and stop before final submission.
                </p>
                <button
                  type="button"
                  onClick={handleStart}
                  className="px-5 py-2.5 bg-green text-white text-sm font-medium rounded-lg hover:bg-dark-green transition-colors"
                >
                  Start Agent
                </button>
              </div>
            )}

            {/* Running */}
            {phase === "running" && (
              <div>
                <div className="mb-4">
                  <div className="h-1.5 bg-tan rounded-full overflow-hidden">
                    <div
                      className="h-full bg-green rounded-full transition-all duration-500"
                      style={{ width: totalSteps > 0 ? `${progress}%` : "10%" }}
                    />
                  </div>
                  {totalSteps > 0 && (
                    <p className="text-xs text-gray-tan mt-1">{completedSteps} of {totalSteps} steps</p>
                  )}
                </div>
                {executionLog.length > 0 && (
                  <>
                    <p className="text-xs font-medium text-gray-tan uppercase tracking-wide mb-2">Progress</p>
                    <ol className="space-y-1.5">
                      {executionLog.map((entry, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm">
                          <span className="shrink-0 mt-0.5">
                            {entry.status === "success" && <span className="text-green">✓</span>}
                            {entry.status === "failed" && <span className="text-red-500">✗</span>}
                            {entry.status === "running" && (
                              <span className="inline-block w-3 h-3 border border-green border-t-transparent rounded-full animate-spin" />
                            )}
                          </span>
                          <span className={entry.status === "failed" ? "text-red-600" : "text-off-black"}>
                            {entry.description}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <div ref={logEndRef} />
                  </>
                )}
              </div>
            )}

            {/* Completed */}
            {phase === "completed" && (
              <div className="rounded-[10px] bg-green-25 border border-green/20 px-4 py-4">
                <p className="text-sm font-medium text-dark-green">Form filled — review and submit manually</p>
                {confirmationNumber && (
                  <p className="text-xs text-gray-tan mt-1.5">
                    Confirmation #{confirmationNumber}
                  </p>
                )}
              </div>
            )}

            {/* Failed */}
            {phase === "failed" && errorMessage && (
              <div className="rounded-[10px] bg-red-50 border border-red-200 px-4 py-4">
                <p className="text-sm font-medium text-red-800">Agent stopped</p>
                <p className="text-xs text-red-600 mt-1">{errorMessage}</p>
              </div>
            )}
          </div>

          {/* Right column: live browser preview */}
          {phase !== "idle" && (
            <div className="w-[380px] shrink-0 border-l border-tan bg-off-white flex flex-col">
              <p className="px-4 py-3 text-xs font-medium uppercase tracking-wide text-gray-tan border-b border-tan shrink-0">
                Live Browser Preview
              </p>
              <div className="flex-1 overflow-hidden flex items-center justify-center p-3">
                {latestScreenshot ? (
                  <img
                    src={`data:image/jpeg;base64,${latestScreenshot}`}
                    alt="Browser preview"
                    className="w-full rounded-lg shadow-sm object-contain"
                  />
                ) : (
                  <p className="text-xs text-gray-tan text-center">Waiting for browser…</p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-tan shrink-0 flex justify-end gap-2">
          {phase === "running" && (
            <button
              type="button"
              onClick={handleCancel}
              className="px-4 py-2 text-sm font-medium border border-tan rounded-lg text-off-black hover:bg-off-white transition-colors"
            >
              Cancel
            </button>
          )}
          {(phase === "completed" || phase === "failed") && (
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-sm font-medium bg-green text-white rounded-lg hover:bg-dark-green transition-colors"
            >
              {phase === "completed" ? "Done" : "Close"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
