"use client";

import { useState } from "react";
import {
  WEIGHT_MEASUREMENT,
  WEIGHT_SCALE_FEATURE,
  WEIGHT_SCALE_SERVICE,
} from "@/services/data/weightScaleService";
import type { BleCharacteristicInfo, BleServiceInfo } from "@/types/scale";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "./styles";

const PROPERTIES = ["read", "notify", "indicate", "write"] as const;

const NAMES: Record<string, string> = {
  [WEIGHT_SCALE_SERVICE]: "Weight Scale Service",
  [WEIGHT_MEASUREMENT]: "Weight Measurement",
  [WEIGHT_SCALE_FEATURE]: "Weight Scale Feature",
};

interface BleExplorerProps {
  services: BleServiceInfo[];
  subscribed: string[];
  busy: boolean;
  notice: string | null;
  onRead: (id: string) => void;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
}

const isSelectable = (item: BleCharacteristicInfo) => item.read || item.notify || item.indicate;

export function BleExplorer({
  services,
  subscribed,
  busy,
  notice,
  onRead,
  onStart,
  onStop,
}: BleExplorerProps) {
  const standard = services.find((service) => service.uuid === WEIGHT_SCALE_SERVICE);
  const measurement = standard?.characteristics.find(
    (item) => item.uuid === WEIGHT_MEASUREMENT && (item.indicate || item.notify),
  );
  // The panel is mounted after discovery, so this preselects the standard one.
  const [selectedId, setSelectedId] = useState<string | null>(measurement?.id ?? null);
  const selected =
    services.flatMap((service) => service.characteristics).find((item) => item.id === selectedId) ??
    null;
  const isSubscribed = selected !== null && subscribed.includes(selected.id);
  const canSubscribe = selected !== null && (selected.notify || selected.indicate);

  return (
    <section
      aria-labelledby="explorer-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="border-b border-slate-200 px-5 py-3">
        <h2 id="explorer-heading" className="font-semibold">
          BLE Services and Characteristics
        </h2>
        <p className="text-sm text-slate-600">
          Choose a characteristic, then read it or start notifications. A scale that streams weight
          usually uses notify or indicate.
        </p>
      </div>

      {standard && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-green-50 px-5 py-3">
          <p className="text-sm text-green-900">
            <span className="font-medium">Standard Weight Scale Service found.</span>{" "}
            {measurement
              ? "Start, then place a weight on the scale."
              : "It does not expose a Weight Measurement characteristic that can indicate."}
          </p>
          {measurement && (
            <button
              type="button"
              disabled={busy || subscribed.includes(measurement.id)}
              onClick={() => {
                setSelectedId(measurement.id);
                onStart(measurement.id);
              }}
              className={BUTTON_PRIMARY}
            >
              {subscribed.includes(measurement.id)
                ? "Receiving measurements"
                : "Start weight measurements"}
            </button>
          )}
        </div>
      )}

      {services.length === 0 && (
        <p className="px-5 py-8 text-center text-sm text-slate-600">
          No accessible services found. Add the scale&apos;s service UUID in the BLE card, then
          disconnect and connect again.
        </p>
      )}

      <div className="max-h-96 overflow-auto">
        {services.map((service, serviceIndex) => (
          <fieldset key={`${service.uuid}-${serviceIndex}`} className="border-b border-slate-100 py-2">
            <legend className="float-left w-full px-5 py-1 text-xs text-slate-500">
              Service{NAMES[service.uuid] ? `: ${NAMES[service.uuid]}` : ""}{" "}
              <span className="font-mono break-all text-slate-900">{service.uuid}</span>
            </legend>
            <div className="clear-both">
              {service.error && <p className="px-5 text-sm text-red-700">{service.error}</p>}
              {service.characteristics.map((item) => (
                <label
                  key={item.id}
                  className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2 hover:bg-slate-50 has-checked:bg-slate-100"
                >
                  <input
                    type="radio"
                    name="characteristic"
                    checked={selectedId === item.id}
                    disabled={!isSelectable(item)}
                    onChange={() => setSelectedId(item.id)}
                    className="size-4 accent-slate-900"
                  />
                  <span className="min-w-0 flex-1 basis-56 font-mono text-xs break-all">
                    {NAMES[item.uuid] && (
                      <span className="block font-sans font-medium">{NAMES[item.uuid]}</span>
                    )}
                    {item.uuid}
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {PROPERTIES.map((property) => (
                      <span
                        key={property}
                        className={`rounded border px-1.5 py-0.5 text-xs ${
                          item[property]
                            ? "border-green-200 bg-green-50 text-green-800"
                            : "border-slate-200 text-slate-400 line-through"
                        }`}
                      >
                        {property}
                        <span className="sr-only">: {item[property] ? "yes" : "no"}</span>
                      </span>
                    ))}
                    {subscribed.includes(item.id) && (
                      <span className="rounded bg-slate-900 px-1.5 py-0.5 text-xs text-white">
                        listening
                      </span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 px-5 py-3">
        <button
          type="button"
          disabled={busy || !selected?.read}
          onClick={() => selected && onRead(selected.id)}
          className={BUTTON_SECONDARY}
        >
          Read value
        </button>
        <button
          type="button"
          disabled={busy || !canSubscribe || isSubscribed}
          onClick={() => selected && onStart(selected.id)}
          className={BUTTON_PRIMARY}
        >
          {selected?.indicate && !selected.notify ? "Start indications" : "Start notifications"}
        </button>
        <button
          type="button"
          disabled={busy || !isSubscribed}
          onClick={() => selected && onStop(selected.id)}
          className={BUTTON_SECONDARY}
        >
          {selected?.indicate && !selected.notify ? "Stop indications" : "Stop notifications"}
        </button>
        {notice && (
          <p role="alert" className="w-full text-sm text-red-700">
            {notice}
          </p>
        )}
      </div>
    </section>
  );
}
