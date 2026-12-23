"use client";

import { useState } from "react";
import { FRAMING_OPTIONS, MAX_IDLE_MS, MIN_IDLE_MS } from "@/services/data/framing";
import { BAUD_RATES } from "@/services/scale/BluetoothSerialService";
import type { FramingMode, SerialFraming } from "@/types/scale";
import { FIELD } from "./styles";

interface SerialSettingsProps {
  baudRate: number;
  /** Baud rate is fixed while the port is open. */
  baudLocked: boolean;
  framing: SerialFraming;
  onBaudRateChange: (baudRate: number) => void;
  onFramingChange: (framing: SerialFraming) => void;
}

export function SerialSettings({
  baudRate,
  baudLocked,
  framing,
  onBaudRateChange,
  onFramingChange,
}: SerialSettingsProps) {
  // Free text while typing; applied when it is a number in range.
  const [idleText, setIdleText] = useState(String(framing.idleMs));
  const idleMs = Number(idleText);
  const idleValid = Number.isInteger(idleMs) && idleMs >= MIN_IDLE_MS && idleMs <= MAX_IDLE_MS;

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor="baud-rate" className="block text-sm font-medium">
          Baud rate
        </label>
        <select
          id="baud-rate"
          value={baudRate}
          disabled={baudLocked}
          onChange={(event) => onBaudRateChange(Number(event.target.value))}
          className={FIELD}
        >
          {BAUD_RATES.map((rate) => (
            <option key={rate} value={rate}>
              {rate}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="framing" className="block text-sm font-medium">
          Message framing
        </label>
        <select
          id="framing"
          value={framing.mode}
          onChange={(event) =>
            onFramingChange({ ...framing, mode: event.target.value as FramingMode })
          }
          className={FIELD}
        >
          {FRAMING_OPTIONS.map((option) => (
            <option key={option.mode} value={option.mode}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {framing.mode === "idle" && (
        <div className="space-y-1.5">
          <label htmlFor="idle-ms" className="block text-sm font-medium">
            Idle timeout (ms)
          </label>
          <input
            id="idle-ms"
            type="number"
            inputMode="numeric"
            min={MIN_IDLE_MS}
            max={MAX_IDLE_MS}
            step={10}
            value={idleText}
            aria-invalid={!idleValid}
            onChange={(event) => {
              setIdleText(event.target.value);
              const value = Number(event.target.value);
              if (Number.isInteger(value) && value >= MIN_IDLE_MS && value <= MAX_IDLE_MS) {
                onFramingChange({ ...framing, idleMs: value });
              }
            }}
            className={FIELD}
          />
          <p className={`text-xs ${idleValid ? "text-slate-500" : "text-red-700"}`}>
            {idleValid
              ? "A pause ends the message. Weights read this way are marked unconfirmed, and need a unit."
              : `Enter ${MIN_IDLE_MS} to ${MAX_IDLE_MS}. Still using ${framing.idleMs} ms.`}
          </p>
        </div>
      )}

      <p className="text-xs text-slate-500">
        Both settings depend on the scale. If data looks garbled, try another baud rate.
      </p>
    </div>
  );
}
