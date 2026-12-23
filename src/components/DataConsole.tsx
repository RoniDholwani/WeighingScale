"use client";

import { memo, useState } from "react";
import { toHex, visibleText } from "@/services/data/bytes";
import {
  buildSessionExport,
  downloadJson,
  formatRawData,
} from "@/services/diagnostics/sessionExport";
import type { ConnectionLogEntry, DataStatus, ScaleDataEvent } from "@/types/scale";
import { BUTTON_SECONDARY, FIELD } from "./styles";

/** Rendering more rows than this makes tablets sluggish. */
const MAX_ROWS = 300;

const STATUS_STYLES: Record<DataStatus, string> = {
  parsed: "text-green-700",
  unparsed: "text-amber-700",
  fragment: "text-slate-500",
  error: "text-red-700",
};

const HEADINGS = [
  "Timestamp",
  "Source / device",
  "Raw text",
  "Raw bytes (hex)",
  "Parsed weight",
  "Status / error",
];

const clock = (timestamp: number) => {
  const time = new Date(timestamp);
  return `${time.toLocaleTimeString(undefined, { hour12: false })}.${String(time.getMilliseconds()).padStart(3, "0")}`;
};

const DataRow = memo(function DataRow({ event }: { event: ScaleDataEvent }) {
  const { reading, measurement } = event;

  return (
    <tr className="border-t border-slate-100 align-top">
      <td className="px-3 py-2 whitespace-nowrap">{clock(event.timestamp)}</td>
      <td className="max-w-52 px-3 py-2 break-words">
        {event.method === "ble" ? "BLE" : "Serial"}
        <span className="block font-sans">{event.deviceName}</span>
        {event.method === "ble" && (
          <span className="block break-all text-slate-500">{event.channel}</span>
        )}
      </td>
      <td className="max-w-56 px-3 py-2 break-all">
        {event.text === null ? (
          <span className="text-slate-500">(binary, not text)</span>
        ) : (
          visibleText(event.text)
        )}
      </td>
      <td className="max-w-64 px-3 py-2 break-words">{toHex(event.bytes)}</td>
      <td className="px-3 py-2">
        <span className="whitespace-nowrap">
          {reading ? `${reading.value.toFixed(reading.decimals)} ${reading.unit ?? ""}` : "—"}
        </span>
        {measurement && (
          <span className="block font-sans text-slate-500">
            raw {measurement.rawWeight}
            {measurement.timestamp && `, at ${measurement.timestamp.replace("T", " ")}`}
            {measurement.userId !== null && `, user ${measurement.userId}`}
            {measurement.bmi !== null && `, BMI ${measurement.bmi}`}
            {measurement.height !== null && `, height ${measurement.height} ${measurement.heightUnit}`}
          </span>
        )}
      </td>
      <td className={`max-w-56 px-3 py-2 ${STATUS_STYLES[event.status]}`}>
        {event.status}
        {event.note && <span className="block font-sans text-slate-500">{event.note}</span>}
      </td>
    </tr>
  );
});

interface DataConsoleProps {
  events: ScaleDataEvent[];
  errors: ConnectionLogEntry[];
  limit: number;
  limits: readonly number[];
  onLimitChange: (limit: number) => void;
  onClear: () => void;
}

export function DataConsole({
  events,
  errors,
  limit,
  limits,
  onLimitChange,
  onClear,
}: DataConsoleProps) {
  /** A frozen copy while paused; capture carries on underneath. */
  const [snapshot, setSnapshot] = useState<ScaleDataEvent[] | null>(null);
  const [copyResult, setCopyResult] = useState<string | null>(null);
  const shown = snapshot ?? events;
  const rows = shown.slice(-MAX_ROWS).reverse();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formatRawData(shown));
      setCopyResult(`Copied ${shown.length} messages.`);
    } catch {
      setCopyResult("The browser did not allow copying. Use Export JSON instead.");
    }
  };

  return (
    <section
      aria-labelledby="console-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="space-y-3 border-b border-slate-200 px-5 py-3">
        <div>
          <h2 id="console-heading" className="font-semibold">
            Raw Data Console
          </h2>
          <p className="text-xs text-slate-500">
            Newest first. {events.length} of at most {limit} messages kept
            {shown.length > MAX_ROWS && `; showing the newest ${MAX_ROWS}`}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={snapshot !== null}
            onClick={() => setSnapshot(snapshot ? null : events)}
            className={BUTTON_SECONDARY}
          >
            {snapshot ? "Resume display" : "Pause display"}
          </button>
          <button
            type="button"
            disabled={shown.length === 0}
            onClick={() => void copy()}
            className={BUTTON_SECONDARY}
          >
            Copy raw data
          </button>
          <button
            type="button"
            disabled={events.length === 0 && errors.length === 0}
            onClick={() =>
              downloadJson("scaleconnect-session", buildSessionExport(events, errors, Date.now()))
            }
            className={BUTTON_SECONDARY}
          >
            Export JSON
          </button>
          <button
            type="button"
            disabled={shown.length === 0}
            onClick={() => {
              setSnapshot(null);
              setCopyResult(null);
              onClear();
            }}
            className={BUTTON_SECONDARY}
          >
            Clear Console
          </button>
          <label className="flex items-center gap-2 text-sm">
            Keep
            <select
              value={limit}
              onChange={(event) => onLimitChange(Number(event.target.value))}
              className={`${FIELD} w-24!`}
            >
              {limits.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
        </div>
        {snapshot && (
          <p className="text-sm text-amber-800">
            Display paused. Data is still being captured and is included in the export.
          </p>
        )}
        {copyResult && (
          <p role="status" className="text-sm text-slate-600">
            {copyResult}
          </p>
        )}
      </div>

      <div className="max-h-96 overflow-auto">
        <table className="w-full min-w-4xl text-left text-sm">
          <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
            <tr>
              {HEADINGS.map((heading) => (
                <th key={heading} scope="col" className="px-3 py-2 font-medium">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono text-xs">
            {rows.map((event) => (
              <DataRow key={event.id} event={event} />
            ))}
          </tbody>
        </table>
      </div>

      {shown.length === 0 && (
        <p className="border-t border-slate-100 px-5 py-8 text-center text-sm text-slate-600">
          No data received yet. Raw messages from a connected scale will be listed here.
        </p>
      )}

      {errors.length > 0 && (
        <div className="border-t border-slate-200 px-5 py-3">
          <h3 className="text-sm font-medium">Recent connection errors</h3>
          <ul className="mt-1 space-y-1 text-xs break-words text-red-700">
            {errors
              .slice(-5)
              .reverse()
              .map((error, index) => (
                <li key={`${error.timestamp}-${index}`}>
                  {clock(error.timestamp)} {error.method === "ble" ? "BLE" : "Serial"}:{" "}
                  {error.message}
                </li>
              ))}
          </ul>
        </div>
      )}
    </section>
  );
}
