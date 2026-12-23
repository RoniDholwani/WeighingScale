import type { BleCharacteristicInfo, BleServiceInfo, ScaleDevice } from "@/types/scale";
import { WEIGHT_SCALE_FEATURE } from "@/services/data/weightScaleService";
import { DEFAULT_OPTIONAL_SERVICES, NON_WEIGHT_SERVICES } from "./bleUuids";
import { BaseScaleConnection } from "./ScaleConnection";

const CONNECT_TIMEOUT_MS = 20_000;
const CLEANUP_TIMEOUT_MS = 1_000;
const FEATURE_TIMEOUT_MS = 5_000;

interface CharacteristicEntry {
  characteristic: BluetoothRemoteGATTCharacteristic;
  serviceUuid: string;
}

export class BluetoothLEService extends BaseScaleConnection {
  readonly method = "ble";
  private device: BluetoothDevice | null = null;
  private readonly characteristics = new Map<string, CharacteristicEntry>();
  private readonly subscriptions = new Map<string, (event: Event) => void>();
  private discovered: BleServiceInfo[] = [];
  /** Bumped on every teardown so that stale async work can tell. */
  private session = 0;
  private connecting = false;

  get services(): BleServiceInfo[] {
    return this.discovered;
  }

  /**
   * Chrome only grants access to services named here, so any custom service of
   * an unknown scale must be passed in `extraServices` before choosing it.
   */
  async selectDevice(extraServices: string[] = []): Promise<ScaleDevice> {
    await this.disconnect();
    this.device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [
        ...new Set([...DEFAULT_OPTIONAL_SERVICES.map((service) => service.uuid), ...extraServices]),
      ],
    });

    this.deviceName = this.device.name ?? "Unnamed BLE device";
    return { id: this.device.id, name: this.deviceName };
  }

  /**
   * Opens the GATT connection and discovers accessible characteristics. May be
   * called again after a lost link, without reopening the chooser.
   */
  async connect(): Promise<void> {
    const device = this.device;
    if (!device?.gatt) throw new Error("No Bluetooth device with GATT support is selected.");
    if (this.connecting || device.gatt.connected) throw new Error("Already connecting or connected.");

    this.connecting = true;
    const session = this.session;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      device.addEventListener("gattserverdisconnected", this.handleDisconnected);
      const server = await Promise.race([
        device.gatt.connect(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Connection timed out. Is the device on and in range?")),
            CONNECT_TIMEOUT_MS,
          );
        }),
      ]);
      this.assertCurrent(session);
      const discovered = await this.discover(server, session);
      this.assertCurrent(session);
      this.discovered = discovered;
      await this.readWeightScaleFeature();
      this.assertCurrent(session);
    } catch (error) {
      if (session === this.session) this.teardown();
      throw error;
    } finally {
      clearTimeout(timer);
      this.connecting = false;
    }
  }

  async read(id: string): Promise<void> {
    const entry = this.entry(id);
    const session = this.session;
    const value = await entry.characteristic.readValue();
    // While subscribed, a read also fires the notification listener.
    if (session !== this.session || this.subscriptions.has(id)) return;
    this.receive(entry, value, "read");
  }

  /** Subscribes to notifications or indications. */
  async startNotifications(id: string): Promise<void> {
    const entry = this.entry(id);
    if (this.subscriptions.has(id)) return;

    const listener = (event: Event) => {
      const { value } = event.target as BluetoothRemoteGATTCharacteristic;
      if (value) this.receive(entry, value, "notification");
    };
    // Listen first so the first notification cannot be missed.
    entry.characteristic.addEventListener("characteristicvaluechanged", listener);
    this.subscriptions.set(id, listener);
    try {
      await entry.characteristic.startNotifications();
    } catch (error) {
      entry.characteristic.removeEventListener("characteristicvaluechanged", listener);
      this.subscriptions.delete(id);
      throw error;
    }
  }

  async stopNotifications(id: string): Promise<void> {
    const entry = this.characteristics.get(id);
    const listener = this.subscriptions.get(id);
    if (!entry || !listener) return;

    entry.characteristic.removeEventListener("characteristicvaluechanged", listener);
    this.subscriptions.delete(id);
    if (entry.characteristic.service.device.gatt?.connected) {
      await entry.characteristic.stopNotifications();
    }
  }

  async disconnect(): Promise<void> {
    // Ask the device to stop sending before dropping the link.
    const stopping = [...this.subscriptions.keys()].map((id) =>
      this.stopNotifications(id).catch(() => {}),
    );
    if (stopping.length > 0) await withTimeout(Promise.all(stopping), CLEANUP_TIMEOUT_MS);
    this.teardown();
    this.device = null;
  }

  /** The feature value tells how precisely weights should be shown. */
  private async readWeightScaleFeature(): Promise<void> {
    for (const [id, { characteristic }] of this.characteristics) {
      if (characteristic.uuid !== WEIGHT_SCALE_FEATURE || !characteristic.properties.read) continue;
      // Optional information: failing to read it must not fail the connection.
      await withTimeout(
        this.read(id).catch(() => {}),
        FEATURE_TIMEOUT_MS,
      );
      return;
    }
  }

  private teardown(): void {
    this.session += 1;
    this.subscriptions.forEach((listener, id) =>
      this.characteristics
        .get(id)
        ?.characteristic.removeEventListener("characteristicvaluechanged", listener),
    );
    this.subscriptions.clear();
    this.characteristics.clear();
    this.discovered = [];
    // Removed first, so an intentional disconnect is not reported as lost.
    this.device?.removeEventListener("gattserverdisconnected", this.handleDisconnected);
    // Also cancels a connection attempt that is still pending.
    this.device?.gatt?.disconnect();
  }

  private readonly handleDisconnected = () => {
    this.teardown();
    this.emitLost("The Bluetooth device disconnected. Check power and range, then connect again.");
  };

  private assertCurrent(session: number): void {
    if (session !== this.session) throw new Error("The connection was closed.");
  }

  private entry(id: string): CharacteristicEntry {
    const entry = this.characteristics.get(id);
    if (!entry) throw new Error("That characteristic is no longer available.");
    return entry;
  }

  private receive(entry: CharacteristicEntry, value: DataView, kind: "read" | "notification"): void {
    this.emitPacket({
      kind,
      channel: entry.characteristic.uuid,
      // Copied, because the browser may reuse the underlying buffer.
      bytes: new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice(),
      parseable: !NON_WEIGHT_SERVICES.has(entry.serviceUuid),
    });
  }

  private async discover(
    server: BluetoothRemoteGATTServer,
    session: number,
  ): Promise<BleServiceInfo[]> {
    let services: BluetoothRemoteGATTService[];
    try {
      services = await server.getPrimaryServices();
    } catch (error) {
      // Thrown when the device has none of the requested services.
      if (error instanceof DOMException && error.name === "NotFoundError") return [];
      throw error;
    }

    const result: BleServiceInfo[] = [];
    for (const [serviceIndex, service] of services.entries()) {
      const info: BleServiceInfo = { uuid: service.uuid, characteristics: [], error: null };
      try {
        const characteristics = await service.getCharacteristics();
        this.assertCurrent(session);
        characteristics.forEach((characteristic, index) => {
          const id = `${serviceIndex}:${index}`;
          const { properties } = characteristic;
          const details: BleCharacteristicInfo = {
            id,
            uuid: characteristic.uuid,
            read: properties.read,
            notify: properties.notify,
            indicate: properties.indicate,
            write: properties.write || properties.writeWithoutResponse,
          };
          this.characteristics.set(id, { characteristic, serviceUuid: service.uuid });
          info.characteristics.push(details);
        });
      } catch (error) {
        this.assertCurrent(session);
        // One inaccessible service must not hide the others.
        info.error = error instanceof Error ? error.message : "Could not list characteristics.";
      }
      result.push(info);
    }
    return result;
  }
}

/** Resolves when the work does, or after the timeout, whichever is first. */
async function withTimeout(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    work,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
}
