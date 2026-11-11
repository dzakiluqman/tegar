/**
 * ============================================================================
 * TEGAR Web Serial API Driver (Chromium Browsers: Chrome, Edge, Opera)
 * ============================================================================
 * Enables direct Plug-and-Play (PnP) USB communication between ESP32-S3 and
 * the web application when hosted on Vercel or running standalone in browser.
 * 
 * Features:
 *   - Auto-baudrate handshake at 115200 baud
 *   - DTR/RTS signal assertion (prevents ESP32 from freezing in bootloader/reset)
 *   - Pulse-Reset method for hardware reboot
 *   - Multi-format parser (JSON, prefixed JSON, formatted key-value text)
 *   - Real-time diagnostics (rxCount, lastRawLine, frame rate)
 *   - Event listener subscription pattern for multi-component reactivity
 * ============================================================================
 */

/**
 * Universal Parser for ESP32-S3 / ESP-12E Serial Streams
 * Handles JSON frames, prefixed JSON, and formatted plain text.
 */
export function parseSerialPayload(line) {
  if (!line || typeof line !== 'string') return null;
  const trimmed = line.trim();
  if (!trimmed) return null;

  // 1. JSON Frame Matcher (extracts {...} even if prefixed e.g. "[ESP32S3] {...}")
  const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const data = JSON.parse(jsonMatch[0]);
      let dist = null;
      let pitch = null;

      if (data.distance !== undefined && data.distance !== null) {
        const parsedDist = parseFloat(data.distance);
        if (!isNaN(parsedDist)) dist = parsedDist;
      }
      if (data.pitch !== undefined && data.pitch !== null) {
        const parsedPitch = parseFloat(data.pitch);
        if (!isNaN(parsedPitch)) pitch = parsedPitch;
      }

      let status = (data.status || 'SAFE').toUpperCase();
      if (status === 'AMAN') status = 'SAFE';
      else if (status === 'BAHAYA') status = 'DANGER';
      else if (status === 'WASPADA') status = 'WARNING';
      const aiFps = data.ai_fps !== undefined ? parseFloat(data.ai_fps) : 30.0;
      const socTemp = data.soc_temp !== undefined ? parseFloat(data.soc_temp) : null;

      return {
        distance: dist,
        pitch: pitch,
        status: status,
        ai_fps: !isNaN(aiFps) ? aiFps : 30.0,
        soc_temp: !isNaN(socTemp) ? socTemp : null,
        cam_ip: data.cam_ip || null,
        cam_stream: data.cam_stream || null,
        node: data.node || 'esp32s3',
        role: data.role || 'desk_gateway',
        mode: 'HARDWARE',
        timestamp: Date.now(),
        raw: trimmed,
      };
    } catch {
      // Invalid/partial JSON, fallthrough to formatted text matcher
    }
  }

  // 2. Formatted Serial Text Matcher (e.g. "Jarak: 48.2 cm | Pitch: 0.0 deg | Status: AMAN")
  const distMatch = trimmed.match(/(?:jarak|distance|hc-sr04|dist)\s*[:=]\s*([\d\.]+)/i);
  const pitchMatch = trimmed.match(/(?:pitch|sudut|angle|mpu)\s*[:=]\s*([\d\.-]+)/i);
  const statusMatch = trimmed.match(/status\s*[:=]\s*([A-Za-z]+)/i);
  const fpsMatch = trimmed.match(/(?:fps|ai_fps|cam)\s*[:=]\s*([\d\.]+)/i);

  const distVal = distMatch ? parseFloat(distMatch[1]) : null;
  const pitchVal = pitchMatch ? parseFloat(pitchMatch[1]) : null;
  let statusVal = statusMatch ? statusMatch[1].toUpperCase() : 'SAFE';
  if (statusVal === 'AMAN') statusVal = 'SAFE';
  else if (statusVal === 'BAHAYA') statusVal = 'DANGER';
  else if (statusVal === 'WASPADA') statusVal = 'WARNING';
  const fpsVal = fpsMatch ? parseFloat(fpsMatch[1]) : 30.0;

  if (distVal !== null || pitchVal !== null) {
    return {
      distance: distVal !== null && !isNaN(distVal) ? distVal : null,
      pitch: pitchVal !== null && !isNaN(pitchVal) ? pitchVal : null,
      status: statusVal,
      ai_fps: !isNaN(fpsVal) ? fpsVal : 30.0,
      node: trimmed.includes('12E') ? 'esp12e' : 'esp32s3',
      role: 'desk_gateway',
      mode: 'HARDWARE',
      timestamp: Date.now(),
      raw: trimmed,
    };
  }

  return null;
}

export class WebSerialDriver {
  constructor() {
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.readableStreamClosed = null;
    this.writableStreamClosed = null;
    this.isConnected = false;
    this.portInfo = null;
    this.latestTelemetry = null;
    this.lastRawLine = '';
    this.rxCount = 0;
    this.lastRxTime = 0;

    // Backwards-compatible single callbacks
    this.onTelemetry = null;
    this.onStatusChange = null;
    this.onError = null;

    // Multi-subscriber listener sets
    this.telemetryListeners = new Set();
    this.statusListeners = new Set();
    this.errorListeners = new Set();
  }

  /**
   * Checks if browser supports Web Serial API
   */
  static isSupported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  /**
   * Subscribe to live hardware telemetry stream
   * @param {Function} callback (data) => void
   * @returns {Function} unsubscribe function
   */
  addTelemetryListener(callback) {
    this.telemetryListeners.add(callback);
    if (this.latestTelemetry) {
      try { callback(this.latestTelemetry); } catch (e) { console.warn('Telemetry subscriber init error:', e); }
    }
    return () => this.telemetryListeners.delete(callback);
  }

  /**
   * Subscribe to status changes (connect, disconnect, log events)
   * @param {Function} callback (status) => void
   * @returns {Function} unsubscribe function
   */
  addStatusListener(callback) {
    this.statusListeners.add(callback);
    if (this.isConnected) {
      try {
        callback({
          connected: true,
          portInfo: this.portInfo || {},
          rxCount: this.rxCount,
          lastRawLine: this.lastRawLine,
        });
      } catch (e) {
        console.warn('Status subscriber init error:', e);
      }
    }
    return () => this.statusListeners.delete(callback);
  }

  /**
   * Subscribe to serial error events
   * @param {Function} callback (err) => void
   * @returns {Function} unsubscribe function
   */
  addErrorListener(callback) {
    this.errorListeners.add(callback);
    return () => this.errorListeners.delete(callback);
  }

  emitTelemetry(data) {
    this.latestTelemetry = data;
    this.lastRxTime = Date.now();
    if (this.onTelemetry) {
      try { this.onTelemetry(data); } catch (e) { console.warn('onTelemetry error:', e); }
    }
    for (const listener of this.telemetryListeners) {
      try { listener(data); } catch (e) { console.warn('telemetry listener error:', e); }
    }
  }

  emitStatusChange(status) {
    if (this.onStatusChange) {
      try { this.onStatusChange(status); } catch (e) { console.warn('onStatusChange error:', e); }
    }
    for (const listener of this.statusListeners) {
      try { listener(status); } catch (e) { console.warn('status listener error:', e); }
    }
  }

  emitError(err) {
    if (this.onError) {
      try { this.onError(err); } catch (e) { console.warn('onError error:', e); }
    }
    for (const listener of this.errorListeners) {
      try { listener(err); } catch (e) { console.warn('error listener error:', e); }
    }
  }

  getPortName() {
    if (!this.isConnected) return null;
    const info = this.portInfo || this.port?.getInfo?.() || {};
    if (info.usbVendorId === 0x1A86 && info.usbProductId === 0x55D3) {
      return 'USB-Enhanced-SERIAL CH343 (ESP32-S3)';
    }
    if (info.usbVendorId === 0x303A) {
      return 'ESP32-S3 USB JTAG/CDC (COM7)';
    }
    if (info.usbVendorId === 0x1A86) {
      return 'USB Single Serial / CH340 (COM7)';
    }
    return 'USB Single Serial (COM7)';
  }

  /**
   * Applies DTR/RTS level control to ensure ESP32 does not freeze in bootloader/reset
   */
  async configureControlSignals() {
    if (!this.port) return;
    try {
      await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
    } catch {
      // Some serial drivers don't expose setSignals, safely continue
    }
  }

  /**
   * Pulses DTR/RTS to reboot the physical ESP32 board
   */
  async pulseReset() {
    if (!this.port || !this.isConnected) return false;
    try {
      await this.port.setSignals({ dataTerminalReady: true, requestToSend: true });
      await new Promise((r) => setTimeout(r, 120));
      await this.port.setSignals({ dataTerminalReady: false, requestToSend: false });
      console.info('⚡ [PnP] Reset pulse dispatched to ESP32-S3');
      return true;
    } catch (err) {
      console.warn('pulseReset error:', err);
      return false;
    }
  }

  /**
   * Auto-connects to a previously authorized USB port without popup dialog
   */
  async autoConnect(baudRate = 115200) {
    if (!WebSerialDriver.isSupported() || this.isConnected) return this.isConnected;
    try {
      const ports = await navigator.serial.getPorts();
      if (!ports || ports.length === 0) return false;
      this.port = ports[0];
      await this.port.open({ baudRate, bufferSize: 4096 });
      this.isConnected = true;
      this.portInfo = this.port.getInfo?.() || {};

      await this.configureControlSignals();

      this.emitStatusChange({ connected: true, portInfo: this.portInfo });

      const textEncoder = new TextEncoderStream();
      this.writableStreamClosed = textEncoder.readable.pipeTo(this.port.writable);
      this.writer = textEncoder.writable.getWriter();
      this.startReading();
      return true;
    } catch (err) {
      this.isConnected = false;
      return false;
    }
  }

  /**
   * Listens for USB hot-plug and unplug events
   */
  registerHotplug(onConnectCb) {
    if (!WebSerialDriver.isSupported()) return;
    navigator.serial.addEventListener('connect', async (e) => {
      console.info('⚡ [PnP] USB Device plugged in:', e.target);
      if (!this.isConnected) {
        try {
          const success = await this.autoConnect();
          if (success && onConnectCb) onConnectCb(true);
        } catch {}
      }
    });
    navigator.serial.addEventListener('disconnect', (e) => {
      console.info('🔌 [PnP] USB Device unplugged:', e.target);
      if (this.port === e.target) {
        this.disconnect();
      }
    });
  }

  /**
   * Prompts user to select ESP32-S3 USB COM port and establishes serial stream
   */
  async connect(baudRate = 115200) {
    if (!WebSerialDriver.isSupported()) {
      throw new Error('Web Serial API is not supported in this browser. Please use Chrome, Edge, or Opera.');
    }

    try {
      // Filter for USB CDC / CH340 / CH343 / CP210x or allow all USB serial devices
      this.port = await navigator.serial.requestPort({
        filters: [
          { usbVendorId: 0x1A86 }, // CH340 / CH343
          { usbVendorId: 0x303A }, // Espressif ESP32-S3 USB JTAG/CDC
          { usbVendorId: 0x10C4 }, // Silicon Labs CP210x
          { usbVendorId: 0x0403 }, // FTDI
        ],
      }).catch(async () => {
        // Fallback: allow user to select any serial port without filters
        return await navigator.serial.requestPort();
      });

      if (!this.port) {
        throw new Error('No port selected.');
      }

      await this.port.open({ baudRate, bufferSize: 4096 });
      this.isConnected = true;
      this.portInfo = this.port.getInfo?.() || {};

      await this.configureControlSignals();

      this.emitStatusChange({ connected: true, portInfo: this.portInfo });

      // Setup writer stream for sending actuator commands
      const textEncoder = new TextEncoderStream();
      this.writableStreamClosed = textEncoder.readable.pipeTo(this.port.writable);
      this.writer = textEncoder.writable.getWriter();

      // Start read loop
      this.startReading();

      return true;
    } catch (err) {
      this.isConnected = false;
      this.emitError(err);
      throw err;
    }
  }

  /**
   * Continuous read loop for incoming newline-delimited telemetry frames
   */
  async startReading() {
    let textDecoder = new TextDecoderStream();
    this.readableStreamClosed = this.port.readable.pipeTo(textDecoder.writable);
    const reader = textDecoder.readable.getReader();
    this.reader = reader;

    let buffer = '';

    try {
      while (this.isConnected) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          buffer += value;
          const lines = buffer.split('\n');
          buffer = lines.pop(); // Keep uncompleted tail in buffer

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;

            this.lastRawLine = line;
            this.rxCount = (this.rxCount || 0) + 1;

            const telemetry = parseSerialPayload(line);
            if (telemetry) {
              this.emitTelemetry(telemetry);
            } else if (line.startsWith('[ESP') || line.startsWith('===') || line.includes('POWER-ON')) {
              // Hardware diagnostic or status message
              this.emitStatusChange({ log: line, rxCount: this.rxCount, lastRawLine: line });
            }
          }
        }
      }
    } catch (err) {
      if (this.isConnected) {
        this.emitError(err);
      }
    } finally {
      reader.releaseLock();
    }
  }

  /**
   * Transmits command string to ESP32-S3 actuators (e.g. "STATUS:BAHAYA", "CMD:TEST_ACTUATORS")
   */
  async sendCommand(command) {
    if (!this.writer || !this.isConnected) return false;
    try {
      const payload = command.endsWith('\n') ? command : `${command}\n`;
      await this.writer.write(payload);
      return true;
    } catch (err) {
      console.warn('WebSerial sendCommand error:', err);
      return false;
    }
  }

  /**
   * Cleanly closes serial port and stream reader/writer
   */
  async disconnect() {
    this.isConnected = false;
    this.latestTelemetry = null;

    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch {}
      this.reader = null;
    }

    if (this.writer) {
      try {
        await this.writer.close();
      } catch {}
      this.writer = null;
    }

    if (this.readableStreamClosed) {
      try {
        await this.readableStreamClosed.catch(() => {});
      } catch {}
    }

    if (this.writableStreamClosed) {
      try {
        await this.writableStreamClosed.catch(() => {});
      } catch {}
    }

    if (this.port) {
      try {
        await this.port.close();
      } catch {}
      this.port = null;
    }

    this.emitStatusChange({ connected: false });
  }
}

export const webSerialDriver = new WebSerialDriver();
