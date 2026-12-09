"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { ReadableStream } = require("node:stream/web");
const hardware = require("../assets/hardware-tools.js");

function dataView(bytes) {
  return new DataView(Uint8Array.from(bytes).buffer);
}

test("hardware runtime availability is feature-detected and fail-closed", () => {
  assert.deepEqual(hardware.availability(null), { webusb: false, webserial: false, webbluetooth: false });
  assert.deepEqual(hardware.availability({}), { webusb: false, webserial: false, webbluetooth: false });
  assert.deepEqual(hardware.availability({
    usb: { requestDevice() {} },
    serial: { requestPort() {} },
    bluetooth: { requestDevice() {} }
  }), { webusb: true, webserial: true, webbluetooth: true });
});

test("WebUSB reads only the user-selected device descriptors", async () => {
  const calls = [];
  const navigator = {
    usb: {
      async requestDevice(options) {
        calls.push(options);
        return {
          vendorId: 0x0403,
          productId: 0x6001,
          manufacturerName: "FTDI",
          productName: "USB Serial",
          serialNumber: "A1",
          deviceClass: 0,
          deviceSubclass: 0,
          deviceProtocol: 0,
          usbVersionMajor: 2,
          usbVersionMinor: 0,
          usbVersionSubminor: 0,
          configurations: [{ configurationValue: 1, configurationName: "Default", interfaces: [{}, {}] }]
        };
      }
    }
  };
  const result = await hardware.requestUsb(navigator);
  assert.deepEqual(calls, [{ filters: [] }]);
  assert.equal(result.ok, true);
  assert.equal(result.device.vendorId, "0x0403");
  assert.equal(result.device.productId, "0x6001");
  assert.equal(result.device.manufacturer, "FTDI");
  assert.equal(result.device.configurations[0].interfaces, 2);
  assert.equal("opened" in result.device, false);

  const unavailable = await hardware.requestUsb({});
  assert.deepEqual(unavailable, { ok: false, error: "webusb_unavailable" });
});

test("Web Bluetooth reads standard GATT metadata and disconnects", async () => {
  let disconnected = false;
  const values = {
    0x2a29: dataView([0x4d, 0x6f, 0x74, 0x6f, 0x72]),
    0x2a24: dataView([0x42, 0x4c, 0x45, 0x2d, 0x31]),
    0x2a19: dataView([87])
  };
  const device = {
    id: "ble-device-1",
    name: "MotorBoy BLE",
    gatt: {
      async connect() {
        return {
          async getPrimaryService(uuid) {
            if (![0x1800, 0x180a, 0x180f].includes(uuid)) throw new Error("missing");
            return {
              async getCharacteristic(uuid) {
                if (!values[uuid]) throw new Error("missing characteristic");
                return { async readValue() { return values[uuid]; } };
              }
            };
          }
        };
      },
      disconnect() { disconnected = true; }
    }
  };
  const result = await hardware.inspectBluetooth({ bluetooth: { async requestDevice() { return device; } } });
  assert.equal(result.ok, true);
  assert.equal(result.device.name, "MotorBoy BLE");
  assert.equal(result.disconnected, true);
  assert.equal(disconnected, true);
  const manufacturer = result.services.flatMap((service) => service.characteristics).find((item) => item.name === "Manufacturer");
  assert.equal(manufacturer.text, "Motor");
  const battery = result.services.flatMap((service) => service.characteristics).find((item) => item.name === "Battery Level");
  assert.equal(battery.hex, "57");
});

test("Web Serial opens with the selected adapter filter and reads without a writer", async () => {
  let requestOptions;
  let openOptions;
  let closed = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from([0x4f, 0x4b]));
      controller.enqueue(Uint8Array.from([0x0d, 0x0a]));
      controller.close();
    }
  });
  const port = {
    async open(options) { openOptions = options; },
    async close() { closed = true; },
    getInfo() { return { usbVendorId: 0x0403, usbProductId: 0x6001 }; },
    readable: stream
  };
  const navigator = {
    serial: {
      async requestPort(options) {
        requestOptions = options;
        return port;
      }
    }
  };
  const chunks = [];
  let closedEvent;
  const done = new Promise((resolve, reject) => {
    hardware.openSerial("ftdi", 115200, (chunk) => chunks.push(chunk), (event) => {
      if (event.type === "closed") { closedEvent = event; resolve(); }
    }, navigator).then((result) => {
      try {
        assert.equal(result.ok, true);
      } catch (error) {
        reject(error);
      }
    }, reject);
  });
  await done;
  assert.deepEqual(requestOptions, { filters: [{ usbVendorId: 0x0403 }] });
  assert.deepEqual(openOptions, { baudRate: 115200 });
  assert.equal(chunks.map((chunk) => chunk.text).join(""), "OK\r\n");
  assert.equal(chunks[0].hex, "4f 4b");
  assert.equal(chunks.at(-1).totalBytes, 4);
  assert.equal(closedEvent.totalBytes, 4);
  assert.equal(closed, true);
  assert.equal("getWriter" in port, false);

  const unavailable = await hardware.openSerial("ftdi", 9600, () => {}, () => {}, {});
  assert.deepEqual(unavailable, { ok: false, error: "webserial_unavailable" });
});

test("Web Serial rejects unknown tool IDs and unavailable APIs before opening", async () => {
  assert.deepEqual(await hardware.openSerial("k-line", 9600, () => {}, () => {}, {
    serial: { async requestPort() { throw new Error("must not open"); } }
  }), { ok: false, error: "serial_tool_not_allowlisted" });
});

test("Web Serial stop cancels the active reader and closes the port", async () => {
  let streamController;
  let streamCancelled = false;
  let portClosed = false;
  const chunks = [];
  const events = [];
  const stream = new ReadableStream({
    start(controller) { streamController = controller; },
    cancel() { streamCancelled = true; }
  });
  const port = {
    async open() {},
    async close() { portClosed = true; },
    getInfo() { return { usbVendorId: 0x1a86, usbProductId: 0x7523 }; },
    readable: stream
  };
  const result = await hardware.openSerial(
    "ch340",
    9600,
    (chunk) => chunks.push(chunk),
    (event) => events.push(event),
    { serial: { async requestPort() { return port; } } }
  );
  assert.equal(result.ok, true);
  streamController.enqueue(Uint8Array.from([0x41]));
  const deadline = Date.now() + 1000;
  while (chunks.length === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(chunks[0].hex, "41");
  await result.session.stop();
  const closeDeadline = Date.now() + 1000;
  while (!events.some((event) => event.type === "closed") && Date.now() < closeDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(streamCancelled, true);
  assert.equal(portClosed, true);
  assert.equal(events.at(-1).type, "closed");
  assert.equal(events.at(-1).totalBytes, 1);
  assert.equal("getWriter" in port, false);
});
