import urllib.request
import time

def benchmark(url, label, duration=4.0):
    print(f"Testing {label} at {url}...")
    req = urllib.request.urlopen(url, timeout=5)
    start = time.time()
    frames = 0
    buffer = b''
    while time.time() - start < duration:
        chunk = req.read(4096)
        if not chunk:
            break
        buffer += chunk
        while True:
            a = buffer.find(b'\xff\xd8')
            if a == -1:
                buffer = b''
                break
            b = buffer.find(b'\xff\xd9', a + 2)
            if b == -1:
                buffer = buffer[a:]
                break
            frames += 1
            buffer = buffer[b+2:]
    total_time = time.time() - start
    fps = frames / total_time
    print(f"{label} RESULT: {frames} frames in {total_time:.2f}s -> {fps:.1f} FPS!")
    return fps

if __name__ == '__main__':
    raw_fps = benchmark('http://127.0.0.1:8000/api/vision/stream?mode=raw', 'RAW STREAM', 3.0)
    ann_fps = benchmark('http://127.0.0.1:8000/api/vision/stream?mode=annotated', 'ANNOTATED AI STREAM', 3.0)

