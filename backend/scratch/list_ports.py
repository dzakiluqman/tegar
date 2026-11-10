import serial.tools.list_ports as p
ports = list(p.comports())
print(f"Found {len(ports)} ports:")
for x in ports:
    print(f"- {x.device}: {x.description} | {x.hwid}")

