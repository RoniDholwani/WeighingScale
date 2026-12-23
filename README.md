# ScaleConnect – Hardware Integration Tester

Tests whether an electronic weighing scale can talk to a web app on a computer or Android device.

```
npm install
npm run dev
```

Then open http://localhost:3000. Requires Node.js 22.12 or later.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the application |
| `npm test` | Automated tests (parsers, framing, connection lifecycles) |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

## Status

| Area | State |
| --- | --- |
| BLE: chooser, GATT, discovery, read, notify/indicate, reconnect | Implemented |
| Bluetooth SIG Weight Scale Service (0x181D) | Implemented |
| Bluetooth serial: baud rate, framing modes, open, read, close | Implemented |
| Generic text weight parser | Implemented; formats are assumptions |
| Raw data console, session export, diagnostic report | Implemented |
| Wi-Fi | Pending Protocol Discovery |
| Database (MySQL) | Not started |

**No scale hardware has been tested.** Parsers are tested with made-up fixtures, and connection
flows with stand-ins for the browser APIs. Neither proves anything about a real device.

## Browser and HTTPS requirements

- Use a current Chrome or Edge. Firefox and Safari (including every iPhone and iPad browser) do not
  provide Web Bluetooth or Web Serial.
- Both APIs need a secure context. `http://localhost` qualifies; `http://192.168.x.x:3000` does not.
- Web Serial over Bluetooth on Android needs a recent Chrome
  ([Serial over Bluetooth on the web](https://developer.chrome.com/blog/serial-over-bluetooth)).

To test on an Android device: connect it by USB with USB debugging on, open
`chrome://inspect/#devices` in desktop Chrome, forward port `3000 → localhost:3000`, then open
`http://localhost:3000` in Chrome on the device. An HTTPS deployment also works.

Only one link (BLE or serial) can be open at a time.

## Connect a BLE device

1. Switch on Bluetooth and the scale. Close other apps connected to it, including the vendor app.
2. If you know custom service UUIDs, enter them under **Additional service UUIDs**.
3. Press **Connect** and choose the device.
4. In **BLE Services and Characteristics**, select a characteristic, then **Read value** or
   **Start notifications / indications**.

The browser only exposes services requested before the chooser opened. The Weight Scale Service
and a few common serial-module services are requested automatically. Any other custom service
stays invisible until you enter its UUID and connect again.

If the link drops, press **Reconnect** to reopen it without the chooser. It never reconnects by
itself. Press **Clear selection** to choose another device or to add service UUIDs. Nothing is
written to the device apart from enabling notifications.

## Bluetooth SIG Weight Scale Service

If the device exposes service `0x181D`, the panel says so and offers **Start weight
measurements**, which subscribes to indications of Weight Measurement (`0x2A9D`). Some scales
require pairing first, and many send one indication only after the weight settles.

### How the binary value is decoded

All fields are little-endian, in this order:

| Field | Bytes | Present | Meaning |
| --- | --- | --- | --- |
| Flags | 1 | always | bit 0 Imperial, bit 1 time, bit 2 user ID, bit 3 BMI and height |
| Weight | 2 | always | × 0.005 kg or × 0.01 lb; `0xFFFF` = unsuccessful |
| Time stamp | 7 | bit 1 | year (2), month, day, hour, minute, second |
| User ID | 1 | bit 2 | `0xFF` = unknown |
| BMI | 2 | bit 3 | × 0.1 |
| Height | 2 | bit 3 | × 0.001 m or × 0.1 in |

Payloads that are too short, too long or set reserved flags are shown as errors and give no weight.

The Weight Scale Feature (`0x2A9E`) is read when connecting. Its resolution bits are
informational in the specification: they **do not change what one count is worth**. They are used
only to choose how many decimals to display, and never to round a value away.

Reference: [Weight Scale Service 1.0.1](https://www.bluetooth.com/specifications/specs/weight-scale-service-1-0-1/).
The service has no stability flag, so stability shows as Unknown.

## Connect a Bluetooth serial device

1. Pair the scale in the operating system's Bluetooth settings first.
2. Press **Connect** and choose the port. On Windows a paired device may appear as a COM port.
3. Set the baud rate and message framing, then press **Open port** (8 data bits, no parity, 1 stop
   bit).

To change the baud rate, press **Disconnect**, choose another rate and press **Open port**. Over
Bluetooth SPP the rate may have no effect. A Bluetooth Classic device may not appear at all.
Services with a custom (non-SPP) UUID are not supported.

### Serial framing

| Mode | A message ends at |
| --- | --- |
| Auto (default) | CR, LF or ETX, keeping runs such as CR LF together |
| CR / LF / ETX | that byte only |
| CR LF | the two-byte pair |
| Idle timeout | a pause of 20–2000 ms (default 150) |

Framing can be changed while the port is open. In delimiter modes, bytes left without a delimiter
for one second are shown as a fragment and not parsed.

Idle timeout is a fallback for scales that send no delimiter. A pause is weaker evidence than a
delimiter, so those weights are accepted only with a unit and are marked **Unconfirmed**. If
messages arrive closer together than the timeout they merge and are not parsed; lower the timeout.

## Weight parsing

`src/services/data/weightParser.ts` accepts only whole messages such as `2.450`, `2.450 kg`,
`WT: 2.450 KG`, `ST,GS,2.450kg`, `NT 2.450` and `2450 g`. `ST` means stable and `US` unstable.
A negative number needs a unit or label. These are examples, not a confirmed protocol.

To support the client's protocol, implement `WeightParser` and put it first in `PARSERS`. It
receives the raw bytes, so binary protocols work too.

## Reading states

| State | Meaning |
| --- | --- |
| Disconnected | No link is open |
| Connected, no data received | Nothing from the device yet |
| Data received but not parsed | The newest data gave no weight |
| Valid weight detected | A weight under 5 seconds old |
| Reading stale | No new weight for 5 seconds |

Anything but a valid weight greys out the previous number. Compare readings with the scale's own
display: a decoded value is not a verified one.

## Raw data console

Shows time, source, device, characteristic, text, hex bytes, parsed weight and status (`parsed`,
`unparsed`, `fragment`, `error`), plus recent connection errors.

- **Pause display** freezes the table; capture continues.
- **Keep** sets how many messages are held (100–5000). The table shows the newest 300.
- **Copy raw data** copies tab-separated lines.
- **Export JSON** saves the held messages with exact bytes and timestamps.

Nothing is saved or uploaded automatically. Reloading the page clears everything.

## Diagnostic report

The **Hardware Diagnostic Report** at the bottom shows browser, platform, API availability, the
connection, BLE services, serial settings and message counts. Press **Export report** to save it
as JSON. Values the browser does not provide are shown as `Unavailable`.

When testing with the client, connect, weigh two or three known items, photograph the scale's
display each time, then send both JSON exports. They contain device names and identifiers.

## Current limitations

- The first delimited or timed message after listening starts is not parsed, as it may be cut
  off. A scale that sends only on a button press needs a second press.
- A BLE device (outside the Weight Scale Service) that splits messages into packets under 20 bytes
  with no terminator could be misread.
- In idle-timeout mode, a pause in the middle of a message could produce a wrong unconfirmed value.
- Proprietary binary protocols show as hex only. Text weights must be kg or g, with a decimal
  point rather than a comma.
- No commands are sent, so a scale that waits for a request stays silent.
- Web pages may be throttled or disconnected when in the background. Keep the tab in front.

## Information needed from the client

1. Make and model of both scales, and the protocol manual if there is one.
2. The name of the Android app they use now, and the tablet's Android and Chrome versions.
3. Whether each scale appears in Android's Bluetooth pairing list (suggests Classic) or only
   inside the app (suggests BLE).
4. nRF Connect screenshots of the BLE services and characteristics.
5. Serial settings: baud rate, data bits, parity, delimiter.
6. Whether the scale sends continuously, when stable, on a button press or on request (and the
   command).
7. Sample output next to a photo of the scale's display at the same moment: zero, a light and a
   heavy item, negative (after tare), and unstable.
8. For Scale 2 on Wi-Fi: who hosts the network, IP address, port, protocol, and vendor
   documentation.

## Structure

- `src/services/scale/` – one class per transport behind the `ScaleConnection` interface
- `src/services/data/` – framing, parsers, Weight Scale Service decoder, reading state
- `src/services/diagnostics/` – environment detection, report and exports
- `src/hooks/` – capability detection and connection state
- `src/components/` – dashboard UI
- `tests/` – automated tests; all data in them is made-up fixtures
