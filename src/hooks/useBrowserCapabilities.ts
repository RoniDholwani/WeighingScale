"use client";

import { useEffect, useState } from "react";
import type { BrowserCapabilities } from "@/types/scale";

async function detectCapabilities(): Promise<BrowserCapabilities> {
  const bluetooth = "bluetooth" in navigator;
  let bluetoothAdapter: boolean | null = null;

  if (bluetooth) {
    try {
      bluetoothAdapter = await navigator.bluetooth.getAvailability();
    } catch {
      bluetoothAdapter = null;
    }
  }

  return {
    secureContext: window.isSecureContext,
    bluetooth,
    bluetoothAdapter,
    serial: "serial" in navigator,
    online: navigator.onLine,
    webSocket: "WebSocket" in window,
  };
}

/**
 * Returns null during server rendering and until detection has run, so the
 * server and first client render always match.
 */
export function useBrowserCapabilities(): BrowserCapabilities | null {
  const [capabilities, setCapabilities] = useState<BrowserCapabilities | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void detectCapabilities().then((result) => {
        if (active) setCapabilities(result);
      });
    };
    const bluetooth = "bluetooth" in navigator ? navigator.bluetooth : null;

    refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    bluetooth?.addEventListener("availabilitychanged", refresh);

    return () => {
      active = false;
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      bluetooth?.removeEventListener("availabilitychanged", refresh);
    };
  }, []);

  return capabilities;
}
