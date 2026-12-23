/** Connection lifecycles against stand-ins for the browser APIs. No hardware. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { BluetoothLEService } from "@/services/scale/BluetoothLEService";
import { BluetoothSerialService } from "@/services/scale/BluetoothSerialService";
import type { RawPacket } from "@/types/scale";
import { TEST_DEVICE, textBytes } from "./fixtures";

afterEach(() => void vi.unstubAllGlobals());

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function record(service: BluetoothLEService | BluetoothSerialService) {
  const packets: RawPacket[] = [];
  const lost: string[] = [];
  service.subscribe({
    onPacket: (packet) => packets.push(packet),
    onLost: (reason) => lost.push(reason),
  });
  return { packets, lost };
}

function serialStandIn() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const port = {
    readable: null as ReadableStream<Uint8Array> | null,
    opens: 0,
    closes: 0,
    getInfo: () => ({}),
    async open() {
      if (port.readable) throw new Error("already open");
      port.opens += 1;
      port.readable = new ReadableStream({
        start: (value) => {
          controller = value;
        },
        cancel: () => {
          port.readable = null;
        },
      });
    },
    async close() {
      if (port.readable?.locked) throw new Error("stream is locked");
      port.readable = null;
      port.closes += 1;
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal("navigator", { serial: { requestPort: async () => port } });
  return {
    port,
    send: (text: string) => controller.enqueue(textBytes(text)),
    fail: () => {
      port.readable = null;
      controller.error(new Error("test fixture: device gone"));
    },
  };
}

describe("serial lifecycle", () => {
  it("opens, reads, closes and reopens", async () => {
    const stand = serialStandIn();
    const service = new BluetoothSerialService();
    const log = record(service);
    await service.selectDevice();

    await service.connect(9600);
    stand.send("abc");
    await tick();
    await service.disconnect();
    await service.disconnect();
    await service.connect(4800);
    stand.send("def");
    await tick();
    await service.release();

    expect(log.packets).toHaveLength(2);
    expect([stand.port.opens, stand.port.closes]).toEqual([2, 2]);
    expect(log.lost).toEqual([]);
  });

  it("refuses a second read loop", async () => {
    serialStandIn();
    const service = new BluetoothSerialService();
    await service.selectDevice();
    const first = service.connect();
    await expect(service.connect()).rejects.toThrow("already open");
    await first;
    await expect(service.connect()).rejects.toThrow("already open");
    await service.release();
  });

  it("reports an unexpected end once and releases the port", async () => {
    const stand = serialStandIn();
    const service = new BluetoothSerialService();
    const log = record(service);
    await service.selectDevice();
    await service.connect();
    stand.fail();
    await tick();
    await tick();

    expect(log.lost).toHaveLength(1);
    expect(stand.port.closes).toBe(1);
    await service.connect();
    expect(stand.port.opens).toBe(2);
    await service.release();
  });
});

const uuid = (short: string) => `0000${short}-0000-1000-8000-00805f9b34fb`;

function bleStandIn() {
  const listeners = new Set<EventListener>();
  const device = Object.assign(new EventTarget(), {
    id: "test-fixture-id",
    name: TEST_DEVICE,
    gatt: undefined as unknown,
  });
  const service = { uuid: uuid("181d"), device, getCharacteristics: async () => characteristics };
  const make = (short: string, properties: object) => ({
    uuid: uuid(short),
    properties,
    service,
    value: null as DataView | null,
    startNotifications: vi.fn(async () => {}),
    stopNotifications: vi.fn(async () => {}),
    readValue: vi.fn(async () => new DataView(Uint8Array.from([3 << 3, 0, 0, 0]).buffer)),
    addEventListener(_type: string, listener: EventListener) {
      listeners.add(listener);
    },
    removeEventListener(_type: string, listener: EventListener) {
      listeners.delete(listener);
    },
  });
  const measurement = make("2a9d", { indicate: true });
  const feature = make("2a9e", { read: true });
  const characteristics = [measurement, feature];

  const gatt = {
    connected: false,
    connect: vi.fn(async () => {
      gatt.connected = true;
      return { getPrimaryServices: async () => [service] };
    }),
    disconnect: () => {
      if (!gatt.connected) return;
      gatt.connected = false;
      device.dispatchEvent(new Event("gattserverdisconnected"));
    },
  };
  device.gatt = gatt;
  const requestDevice = vi.fn(async () => device);
  vi.stubGlobal("navigator", { bluetooth: { requestDevice } });

  return {
    listeners,
    measurement,
    gatt,
    requestDevice,
    indicate(bytes: number[]) {
      measurement.value = new DataView(Uint8Array.from(bytes).buffer);
      listeners.forEach((listener) => listener({ target: measurement } as unknown as Event));
    },
  };
}

describe("BLE lifecycle", () => {
  async function connected() {
    const stand = bleStandIn();
    const service = new BluetoothLEService();
    const log = record(service);
    await service.selectDevice();
    await service.connect();
    const id = service.services[0].characteristics[0].id;
    return { stand, service, log, id };
  }

  it("requests the Weight Scale Service and reads its feature", async () => {
    const { stand, service, log } = await connected();
    expect(stand.requestDevice).toHaveBeenCalledWith(
      expect.objectContaining({ optionalServices: expect.arrayContaining([uuid("181d")]) }),
    );
    expect(log.packets.map((packet) => packet.channel)).toEqual([uuid("2a9e")]);
    await service.disconnect();
  });

  it("listens once, and stops and removes the listener on disconnect", async () => {
    const { stand, service, log, id } = await connected();
    await Promise.all([service.startNotifications(id), service.startNotifications(id)]);
    expect(stand.listeners.size).toBe(1);
    stand.indicate([0, 0xb0, 0x36]);

    await service.disconnect();
    expect(stand.measurement.stopNotifications).toHaveBeenCalledTimes(1);
    expect(stand.listeners.size).toBe(0);
    expect(stand.gatt.connected).toBe(false);
    expect(log.packets).toHaveLength(2);
    expect(log.lost).toEqual([]);
  });

  it("reports a dropped link and reconnects only when asked, without the chooser", async () => {
    const { stand, service, log, id } = await connected();
    await service.startNotifications(id);
    stand.gatt.disconnect();

    expect(log.lost).toHaveLength(1);
    expect(stand.listeners.size).toBe(0);
    expect(stand.gatt.connect).toHaveBeenCalledTimes(1);

    await service.connect();
    expect(stand.gatt.connect).toHaveBeenCalledTimes(2);
    expect(stand.requestDevice).toHaveBeenCalledTimes(1);
    await service.disconnect();
  });
});
