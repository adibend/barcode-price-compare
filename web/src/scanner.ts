/**
 * Barcode scanning.
 * - Android app: Google's code scanner (ML Kit). It shows its own camera screen
 *   and needs no camera permission.
 * - Website: the camera in the page, read with BarcodeDetector (built in on
 *   Chrome for Android, a WebAssembly fallback elsewhere, such as iPhone Safari).
 */
import { Capacitor } from '@capacitor/core';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

export const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] as const;

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

/** Opens Google's scanner. Resolves to the code, or null if the user backed out. */
export async function scanNative(): Promise<string | null> {
  const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning');
  const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
  if (!available) await BarcodeScanner.installGoogleBarcodeScannerModule();
  try {
    const { barcodes } = await BarcodeScanner.scan({
      formats: [BarcodeFormat.Ean13, BarcodeFormat.Ean8, BarcodeFormat.UpcA, BarcodeFormat.UpcE, BarcodeFormat.Code128],
    });
    return barcodes[0]?.rawValue ?? null;
  } catch (error) {
    if (String(error).toLowerCase().includes('cancel')) return null;
    throw error;
  }
}

interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

async function makeDetector(): Promise<Detector> {
  const native = (globalThis as { BarcodeDetector?: { new (o: object): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector;
  if (native) {
    const supported = await native.getSupportedFormats();
    if (supported.includes('ean_13')) return new native({ formats: FORMATS.filter((f) => supported.includes(f)) });
  }
  const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill');
  prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } });
  return new BarcodeDetector({ formats: [...FORMATS] }) as unknown as Detector;
}

/** Live camera scanning inside a <video>. Call the returned stop() when leaving the screen. */
export async function scanWithCamera(video: HTMLVideoElement, onCode: (code: string) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  await video.play();
  const detector = await makeDetector();
  let stopped = false;
  const stop = () => {
    stopped = true;
    stream.getTracks().forEach((track) => track.stop());
  };
  const tick = async () => {
    if (stopped) return;
    try {
      if (video.readyState >= 2) {
        const [hit] = await detector.detect(video);
        if (hit?.rawValue) {
          stop();
          onCode(hit.rawValue);
          return;
        }
      }
    } catch {
      // A frame that can't be read; try the next one.
    }
    window.setTimeout(tick, 200);
  };
  tick();
  return stop;
}
