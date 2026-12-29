import { plan } from "./image";
import type { LocalEntry } from "../../src/jobs";

// Decode, resize and encode away from the UI. Terminating the worker cancels a job.
self.onmessage = async ({
  data,
}: MessageEvent<{
  file: File;
  options: LocalEntry["options"];
  inspect?: boolean;
}>) => {
  try {
    const source = await createImageBitmap(data.file, {
      imageOrientation: "from-image",
    });
    if (data.inspect) {
      const head = new Uint8Array(await data.file.slice(0, 12).arrayBuffer());
      const sig = String.fromCharCode(...head);
      const valid =
        data.file.type === "image/png"
          ? sig.startsWith("\x89PNG")
          : data.file.type === "image/jpeg"
            ? sig.startsWith("\xff\xd8\xff")
            : sig.startsWith("RIFF") && sig.slice(8) === "WEBP";
      if (!valid || source.width * source.height > 24000000)
        throw Error("Unsupported image download.");
      source.close();
      self.postMessage({ blob: data.file });
      return;
    }
    const { w, h, type, quality } = plan(
      source.width,
      source.height,
      data.options,
    );
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Image processing unavailable on this device.");
    if (type === "image/jpeg") {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, w, h);
    source.close();
    let blob = await canvas.convertToBlob({ type, quality });
    const task = data.options.task;
    if (task?.mode === "compress") {
      for (
        let q = quality - 0.1;
        blob.size > task.target && q >= 0.09;
        q -= 0.1
      ) {
        blob = await canvas.convertToBlob({ type, quality: q });
      }
    }
    canvas.width = canvas.height = 1;
    if (blob.type !== type || !blob.size)
      throw Error("This format is unavailable. Try PNG.");
    if (blob.size > 12 * 1024 * 1024)
      throw Error("Result exceeds 12 MB. Choose a smaller resolution.");
    self.postMessage({ verifying: true });
    const check = await createImageBitmap(blob);
    const valid = check.width === w && check.height === h;
    check.close();
    if (!valid) throw Error("Result failed verification.");
    self.postMessage({ blob });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error && !(error instanceof DOMException)
          ? error.message
          : "Cannot read this image. Try a different file.",
    });
  }
};
