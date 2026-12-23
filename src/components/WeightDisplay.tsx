"use client";

import { useEffect, useState } from "react";
import { getReadingState, type ReadingState } from "@/services/data/readingState";
import type { ConnectionStatus, WeightReading } from "@/types/scale";
import { CONNECTION_LABELS } from "./ConnectionCard";
import { StatusBadge, type Tone } from "./StatusBadge";

const SOURCE_LABELS = { ble: "BLE", serial: "Serial", wifi: "Wi-Fi" } as const;

const STATE_LABELS: Record<ReadingState, { label: string; tone: Tone }> = {
  disconnected: { label: "Disconnected", tone: "neutral" },
  waiting: { label: "Connected, no data received", tone: "warning" },
  unparsed: { label: "Data received but not parsed", tone: "warning" },
  valid: { label: "Valid weight detected", tone: "success" },
  stale: { label: "Reading stale", tone: "warning" },
};

interface WeightDisplayProps {
  status: ConnectionStatus;
  /** The source shown: the connected one, else that of the last reading. */
  source: "ble" | "serial" | "wifi" | null;
  deviceName: string | null;
  reading: WeightReading | null;
  connectedSince: number | null;
  lastDataAt: number | null;
  lastRejectedAt: number | null;
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function age(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 1) return "just now";
  return seconds < 60 ? `${seconds} s ago` : `${Math.floor(seconds / 60)} min ago`;
}

export function WeightDisplay({
  status,
  source,
  deviceName,
  reading,
  connectedSince,
  lastDataAt,
  lastRejectedAt,
}: WeightDisplayProps) {
  const now = useNow(500);
  const state = getReadingState({ connectedSince, lastDataAt, lastRejectedAt, reading, now });
  const current = state === "valid";

  const stability =
    reading?.stable === true ? "Stable" : reading?.stable === false ? "Unstable" : "Unknown";

  const details = [
    { label: "Connection status", value: CONNECTION_LABELS[status].label },
    { label: "Data status", value: STATE_LABELS[state].label },
    { label: "Data source", value: source ? SOURCE_LABELS[source] : "None" },
    { label: "Device", value: deviceName ?? "None" },
    {
      label: "Last received reading",
      value: reading ? new Date(reading.timestamp).toLocaleTimeString() : "None",
    },
    {
      label: "Freshness",
      value: reading
        ? `${current ? "Current" : "Not current"}, ${age(reading.timestamp, now)}`
        : "No valid reading",
    },
    { label: "Stability", value: reading ? stability : "Unknown" },
    {
      label: "Verification",
      value: reading ? "Decoded, not verified against the scale" : "No valid reading",
    },
  ];

  return (
    <section
      aria-labelledby="weight-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
        <h2 id="weight-heading" className="font-semibold">
          Live Weight Reading
        </h2>
        <span aria-live="polite">
          <StatusBadge tone={STATE_LABELS[state].tone}>{STATE_LABELS[state].label}</StatusBadge>
        </span>
      </div>

      <div className="px-5 py-10 text-center">
        <p
          className={`font-mono text-6xl font-semibold tracking-tight break-all tabular-nums sm:text-8xl ${
            current ? "text-slate-900" : "text-slate-300"
          }`}
        >
          {reading ? reading.value.toFixed(reading.decimals) : "0.000"}
          <span className="ml-3 text-3xl sm:text-4xl">{reading ? reading.unit : "kg"}</span>
        </p>

        {reading ? (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {!current && <StatusBadge tone="warning">Previous reading, not current</StatusBadge>}
            <StatusBadge
              tone={
                reading.stable === true
                  ? "success"
                  : reading.stable === false
                    ? "warning"
                    : "neutral"
              }
            >
              Stability: {stability}
            </StatusBadge>
            {reading.unit === null && (
              <StatusBadge tone="warning">Unit not reported</StatusBadge>
            )}
            {!reading.confirmed && (
              <StatusBadge tone="warning">Unconfirmed: framed by timeout</StatusBadge>
            )}
          </div>
        ) : (
          <>
            <p className="mt-4 font-medium">Waiting for weighing scale connection...</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
              The figure above is a placeholder, not a measurement. A weight appears once a
              connected device sends data in a recognised format.
            </p>
          </>
        )}
      </div>

      <dl className="grid gap-px overflow-hidden rounded-b-xl border-t border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4">
        {details.map((item) => (
          <div key={item.label} className="bg-slate-50 px-5 py-3">
            <dt className="text-xs text-slate-500">{item.label}</dt>
            <dd className="text-sm font-medium break-words">{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
