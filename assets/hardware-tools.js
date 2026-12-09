(function attachHardwareTools(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MotorBoyHardware = api;
})(typeof window !== "undefined" ? window : globalThis, function createHardwareTools() {
  "use strict";

  const SERIAL_FILTERS = Object.freeze({
    "serial-port": [],
    ttl: [],
    ftdi: [{ usbVendorId: 0x0403 }],
    ch340: [{ usbVendorId: 0x1a86 }]
  });
  const BLUETOOTH_SERVICES = Object.freeze([
    { uuid: 0x1800, name: "Generic Access", characteristics: [[0x2a00, "Device Name"]] },
    {
      uuid: 0x180a,
      name: "Device Information",
      characteristics: [
        [0x2a29, "Manufacturer"],
        [0x2a24, "Model"],
        [0x2a25, "Serial Number"],
        [0x2a26, "Firmware Revision"],
        [0x2a27, "Hardware Revision"]
      ]
    },
    { uuid: 0x180f, name: "Battery", characteristics: [[0x2a19, "Battery Level"]] }
  ]);

  function availability(nav = typeof navigator !== "undefined" ? navigator : null) {
    return Object.freeze({
      webusb: Boolean(nav && nav.usb && typeof nav.usb.requestDevice === "function"),
      webserial: Boolean(nav && nav.serial && typeof nav.serial.requestPort === "function"),
      webbluetooth: Boolean(nav && nav.bluetooth && typeof nav.bluetooth.requestDevice === "function")
    });
  }

  function errorText(error) {
    if (!error) return "Unknown error";
    const name = typeof error.name === "string" ? error.name : "Error";
    const message = typeof error.message === "string" ? error.message : String(error);
    return `${name}: ${message}`.slice(0, 500);
  }

  function cancelled(error) {
    return error && error.name === "NotFoundError";
  }

  function usbSummary(device) {
    return {
      vendorId: device.vendorId == null ? null : `0x${Number(device.vendorId).toString(16).padStart(4, "0")}`,
      productId: device.productId == null ? null : `0x${Number(device.productId).toString(16).padStart(4, "0")}`,
      manufacturer: device.manufacturerName || "",
      product: device.productName || "",
      serialNumber: device.serialNumber || "",
      deviceClass: device.deviceClass,
      deviceSubclass: device.deviceSubclass,
      deviceProtocol: device.deviceProtocol,
      usbVersion: device.usbVersionMajor == null ? "" : `${device.usbVersionMajor}.${device.usbVersionMinor}.${device.usbVersionSubminor}`,
      configurations: Array.isArray(device.configurations) ? device.configurations.map((configuration) => ({
        value: configuration.configurationValue,
        name: configuration.configurationName || "",
        interfaces: Array.isArray(configuration.interfaces) ? configuration.interfaces.length : 0
      })) : []
    };
  }

  async function requestUsb(nav = typeof navigator !== "undefined" ? navigator : null) {
    if (!availability(nav).webusb) return { ok: false, error: "webusb_unavailable" };
    try {
      const device = await nav.usb.requestDevice({ filters: [] });
      return { ok: true, device: usbSummary(device) };
    } catch (error) {
      return {
        ok: false,
        error: cancelled(error) ? "no_device_selected" : "usb_request_failed",
        message: errorText(error)
      };
    }
  }

  function bytesHex(value) {
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value.buffer || value, value.byteOffset || 0, value.byteLength);
    return Array.from(bytes.slice(0, 64), (byte) => byte.toString(16).padStart(2, "0")).join(" ");
  }

  function bluetoothValue(value) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(" ");
    let text = "";
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = "";
    }
    return { text, hex };
  }

  function withTimeout(promise, milliseconds, label) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  async function inspectBluetooth(nav = typeof navigator !== "undefined" ? navigator : null, options = {}) {
    if (!availability(nav).webbluetooth) return { ok: false, error: "webbluetooth_unavailable" };
    let device;
    try {
      const request = {
        optionalServices: BLUETOOTH_SERVICES.map((service) => service.uuid)
      };
      if (options.namePrefix) {
        request.filters = [{ namePrefix: String(options.namePrefix).slice(0, 60) }];
      } else {
        request.acceptAllDevices = true;
      }
      device = await nav.bluetooth.requestDevice(request);
      const result = {
        ok: true,
        device: {
          id: device.id || "",
          name: device.name || ""
        },
        services: [],
        disconnected: false
      };
      if (!device.gatt || typeof device.gatt.connect !== "function") {
        result.message = "Device selected but GATT is not available";
        return result;
      }
      const server = await withTimeout(device.gatt.connect(), 10_000, "GATT connect");
      try {
        for (const descriptor of BLUETOOTH_SERVICES) {
          let service;
          try {
            service = await withTimeout(server.getPrimaryService(descriptor.uuid), 3000, descriptor.name);
          } catch {
            continue;
          }
          const entry = { name: descriptor.name, uuid: descriptor.uuid, characteristics: [] };
          for (const [uuid, name] of descriptor.characteristics) {
            try {
              const characteristic = await withTimeout(service.getCharacteristic(uuid), 3000, name);
              const value = await withTimeout(characteristic.readValue(), 3000, name);
              entry.characteristics.push({ name, uuid, ...bluetoothValue(value) });
            } catch {
              // A service may omit optional characteristics or reject a read.
            }
          }
          result.services.push(entry);
        }
      } finally {
        if (typeof device.gatt.disconnect === "function") device.gatt.disconnect();
        result.disconnected = true;
      }
      return result;
    } catch (error) {
      if (device && device.gatt && typeof device.gatt.disconnect === "function") device.gatt.disconnect();
      return {
        ok: false,
        error: cancelled(error) ? "no_device_selected" : "bluetooth_request_failed",
        message: errorText(error)
      };
    }
  }

  async function openSerial(id, baudRate, onData, onStatus, nav = typeof navigator !== "undefined" ? navigator : null) {
    if (!Object.hasOwn(SERIAL_FILTERS, id)) return { ok: false, error: "serial_tool_not_allowlisted" };
    if (!availability(nav).webserial) return { ok: false, error: "webserial_unavailable" };
    let port;
    try {
      const filters = SERIAL_FILTERS[id];
      port = filters.length
        ? await nav.serial.requestPort({ filters })
        : await nav.serial.requestPort();
      await port.open({ baudRate: Number(baudRate) || 9600 });
    } catch (error) {
      return {
        ok: false,
        error: cancelled(error) ? "no_device_selected" : "serial_open_failed",
        message: errorText(error)
      };
    }

    let stopped = false;
    let finished = false;
    let reader = null;
    let totalBytes = 0;
    const decoder = new TextDecoder();
    const session = {
      port,
      async stop() {
        if (stopped) return;
        stopped = true;
        try {
          if (reader) await reader.cancel();
        } catch {
          // The stream may already be closed.
        }
      }
    };

    (async () => {
      try {
        while (!stopped && !finished && port.readable) {
          reader = port.readable.getReader();
          try {
            while (!stopped && !finished) {
              const { value, done } = await reader.read();
              if (done) {
                finished = true;
                break;
              }
              if (value && value.byteLength) {
                totalBytes += value.byteLength;
                onData({
                  bytes: value,
                  hex: bytesHex(value),
                  text: decoder.decode(value, { stream: true }),
                  totalBytes
                });
              }
            }
          } finally {
            reader.releaseLock();
            reader = null;
          }
        }
      } catch (error) {
        if (!stopped) onStatus({ type: "error", message: errorText(error), totalBytes });
      } finally {
        try {
          await port.close();
        } catch {
          // The device may have been unplugged.
        }
        onStatus({ type: "closed", totalBytes });
      }
    })();

    return {
      ok: true,
      session,
      port: typeof port.getInfo === "function" ? port.getInfo() : {}
    };
  }

  return Object.freeze({
    SERIAL_FILTERS,
    BLUETOOTH_SERVICES,
    availability,
    usbSummary,
    requestUsb,
    inspectBluetooth,
    openSerial
  });
});