"use client";

import { useEffect, useState } from "react";
import { detectEnvironment, type EnvironmentInfo } from "@/services/diagnostics/environment";
import {
  UNAVAILABLE,
  buildDiagnosticReport,
  type ReportInput,
} from "@/services/diagnostics/report";
import { downloadJson } from "@/services/diagnostics/sessionExport";
import { BUTTON_SECONDARY } from "./styles";

type DiagnosticReportProps = Omit<ReportInput, "now" | "environment">;

export function DiagnosticReport(props: DiagnosticReportProps) {
  const [environment, setEnvironment] = useState<EnvironmentInfo | null>(null);

  useEffect(() => {
    let active = true;
    void detectEnvironment().then((result) => {
      if (active) setEnvironment(result);
    });
    return () => {
      active = false;
    };
  }, []);

  // The timestamp is only needed in the exported file.
  const report = buildDiagnosticReport({ ...props, environment, now: 0 });
  const { bluetooth, serial } = report;
  const activeDevice =
    report.connectionType === "ble"
      ? bluetooth.device
      : report.connectionType === "serial"
        ? serial.device
        : UNAVAILABLE;

  const rows = [
    { label: "Browser", value: report.browser },
    { label: "Operating system", value: report.platform },
    {
      label: "Secure context",
      value:
        report.secureContext === UNAVAILABLE ? UNAVAILABLE : report.secureContext ? "Yes" : "No",
    },
    { label: "Web Bluetooth", value: report.webBluetooth },
    { label: "Web Serial", value: report.webSerial },
    { label: "Connection type", value: report.connectionType },
    {
      label: "Connected device",
      value:
        typeof activeDevice === "string"
          ? activeDevice
          : `${activeDevice.name} (${activeDevice.id})`,
    },
    {
      label: "Serial configuration",
      value:
        typeof serial.configuration === "string"
          ? serial.configuration
          : `${serial.configuration.baudRate} baud, 8N1, ${serial.configuration.framing.mode} framing${
              serial.configuration.framing.mode === "idle"
                ? ` (${serial.configuration.framing.idleMs} ms)`
                : ""
            }`,
    },
    { label: "Messages received", value: String(report.messagesReceived) },
    { label: "Weights parsed", value: String(report.weightsParsed) },
    {
      label: "Last message",
      value:
        props.stats.lastMessageAt === null
          ? UNAVAILABLE
          : new Date(props.stats.lastMessageAt).toLocaleTimeString(),
    },
  ];

  return (
    <section
      aria-labelledby="report-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
        <div>
          <h2 id="report-heading" className="font-semibold">
            Hardware Diagnostic Report
          </h2>
          <p className="text-xs text-slate-500">Counts are since the page was loaded.</p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadJson(
              "scaleconnect-report",
              buildDiagnosticReport({ ...props, environment, now: Date.now() }),
            )
          }
          className={BUTTON_SECONDARY}
        >
          Export report
        </button>
      </div>

      <dl className="grid gap-x-6 px-5 py-3 sm:grid-cols-2">
        {rows.map((row) => (
          <div key={row.label} className="flex justify-between gap-3 border-b border-slate-100 py-2">
            <dt className="shrink-0 text-sm text-slate-500">{row.label}</dt>
            <dd className="min-w-0 text-right text-sm font-medium break-words">{row.value}</dd>
          </div>
        ))}
      </dl>

      <div className="px-5 pb-4">
        <h3 className="text-sm font-medium">BLE services and characteristics</h3>
        {props.bleServices.length === 0 ? (
          <p className="text-sm text-slate-500">{UNAVAILABLE}</p>
        ) : (
          <ul className="mt-1 space-y-2 font-mono text-xs break-all">
            {props.bleServices.map((service, index) => (
              <li key={`${service.uuid}-${index}`}>
                {service.uuid}
                <ul className="pl-4 text-slate-500">
                  {service.characteristics.map((item) => (
                    <li key={item.id}>
                      {item.uuid} (
                      {(["read", "notify", "indicate", "write"] as const)
                        .filter((property) => item[property])
                        .join(", ") || "no listed properties"}
                      )
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
