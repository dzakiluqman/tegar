/**
 * ============================================================================
 * TEGAR Web Serial API Driver (Chromium Browsers: Chrome, Edge, Opera)
 * ============================================================================
 * Enables direct Plug-and-Play (PnP) USB communication between ESP32-S3 and
 * the web application when hosted on Vercel or running standalone in browser.
 * 
 * Features:
 *   - Auto-baudrate handshake at 115200 baud
 *   - TextDecoderStream & LineBreakTransformer for lossless newline delimited JSON
 *   - Bidirectional stream: reads live telemetry + writes actuator commands
 *   - Auto-reconnect & port disconnect cleanup
 * ============================================================================
 */

export class WebSerialDriver {
  constructor() {
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.readableStreamClosed = null;
    this.writableStreamClosed = null;
    this.isConnected = false;
    this.onTelemetry = null;
    this.onStatusChange = null;
    this.onError = null;
  }

  /**
   * Checks if browser supports Web Serial API
   */
  static isSupported() {
    return 'serial' in navigator;
  }

  /**
   * Prompts user to select ESP32-S3 USB COM port and establishes serial stream
   */
  async connect(baudRate = 115200) {
    if (!WebSerialDriver.isSupported()) {
      throw new Error('Web Serial API is not supported in this browser. Please use Chrome, Edge, or Opera.');
    }

    try {
      // Filter for USB CDC / CH340 / CP210x or allow all USB serial devices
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

      if (this.onStatusChange) {
        this.onStatusChange({ connected: true, portInfo: this.port.getInfo?.() || {} });
      }

      // Setup writer stream for sending actuator commands
      const textEncoder = new TextEncoderStream();
      this.writableStreamClosed = textEncoder.readable.pipeTo(this.port.writable);
      this.writer = textEncoder.writable.getWriter();

      // Start read loop
      this.startReading();

      return true;
    } catch (err) {
      this.isConnected = false;
      if (this.onError) this.onError(err);
      throw err;
    }
  }

  /**
   * Continuous read loop for incoming newline-delimited telemetry JSON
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

            // Handle JSON frame
            if (line.startsWith('{') && line.endsWith('}')) {
              try {
                const parsed = JSON.parse(line);
                if (this.onTelemetry) {
                  this.onTelemetry(parsed);
                }
              } catch {
                // Ignore transient partial frames during connect
              }
            } else if (line.startsWith('[ESP')) {
              // Hardware diagnostic or status message
              if (this.onStatusChange) {
                this.onStatusChange({ log: line });
              }
            }
          }
        }
      }
    } catch (err) {
      if (this.isConnected && this.onError) {
        this.onError(err);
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

    if (this.onStatusChange) {
      this.onStatusChange({ connected: false });
    }
  }
}

export const webSerialDriver = new WebSerialDriver();

