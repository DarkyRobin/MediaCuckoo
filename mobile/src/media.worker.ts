import {
  ADTS,
  FLAC,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  QTFF,
  WAVE,
  WEBM,
  AudioSampleSink,
  BlobSource,
  Input,
  Output,
  BufferTarget,
  Conversion,
  Mp3OutputFormat,
  WavOutputFormat,
  UnsupportedInputFormatError,
} from "mediabunny";
import { registerMp3Encoder } from "@mediabunny/mp3-encoder";
import { audioPlan, maxAudioBytes } from "./audio";
import type { LocalEntry } from "../../src/jobs";
import { videoFormats, timeRange } from "./processing";
import { videoExport, inspectVideo } from "./video";
type ExportOptions = LocalEntry["options"];

// Audio and video share one worker bundle. Only local containers are accepted.
const formats = [MP4, QTFF, WEBM, MATROSKA, MP3, WAVE, FLAC, OGG, ADTS];
registerMp3Encoder();

async function verify(blob: Blob, mp3: boolean, duration: number) {
  const input = new Input({
    formats: [mp3 ? MP3 : WAVE],
    source: new BlobSource(blob),
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || (await track.getCodec()) !== (mp3 ? "mp3" : "pcm-s16"))
      throw Error("Unexpected audio format.");
    let frames = 0;
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        if (sample.sampleRate !== 44100 || sample.numberOfChannels !== 2)
          throw Error("Unexpected audio settings.");
        frames += sample.numberOfFrames;
      } finally {
        sample.close();
      }
    }
    if (
      !frames ||
      Math.abs(frames / 44100 - duration) > Math.max(0.25, duration * 0.01)
    )
      throw Error("Audio is incomplete. Try a different source.");
  } finally {
    input.dispose();
  }
}

async function convert(file: File, options: ExportOptions, limit: number) {
  const input = new Input({ formats, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw Error("No audio track in this file.");
    if (!(await track.canDecode()))
      throw Error(
        "This device cannot decode the audio track. Try another file.",
      );
    const range = timeRange(
      await track.getFirstTimestamp(),
      await track.computeDuration(),
      options.task,
    );
    const { duration } = range;
    const { mp3, bits, type } = audioPlan(
      options.format,
      options.quality,
      duration,
      limit,
    );
    const target = new BufferTarget();
    // The synchronous callback can stop an oversized write. Event listeners swallow exceptions.
    target.onwrite = (_, end) => {
      if (end > limit)
        throw Error("Audio output is too large. Try a shorter clip.");
    };
    const output = new Output({
      format: mp3 ? new Mp3OutputFormat() : new WavOutputFormat(),
      target,
    });
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      trim:
        options.task?.mode === "edit"
          ? { start: range.start, end: range.end }
          : undefined,
      tags: {},
      showWarnings: false,
      video: { discard: true },
      audio: {
        codec: mp3 ? "mp3" : "pcm-s16",
        forceTranscode: true,
        numberOfChannels: 2,
        sampleRate: 44100,
        ...(mp3 ? { bitrate: bits } : {}),
      },
    });
    if (!conversion.isValid)
      throw Error("This audio conversion is unavailable on this device.");
    let last = -1;
    conversion.onProgress = (progress) => {
      const percent = Math.floor(progress * 100);
      if (percent !== last) {
        last = percent;
        self.postMessage({
          progress: {
            status: "encoding",
            seconds: progress * duration,
            duration,
          },
        });
      }
    };
    await conversion.execute();
    const bytes = target.buffer;
    if (!bytes?.byteLength || bytes.byteLength > limit)
      throw Error("Could not create a complete audio file.");
    return { blob: new Blob([bytes], { type }), mp3, duration };
  } finally {
    input.dispose();
  }
}

self.onmessage = async ({
  data,
}: MessageEvent<{
  file: File;
  options: ExportOptions;
  limit: number;
  inspect?: boolean;
}>) => {
  try {
    if (data.inspect) {
      if (data.file.type.startsWith("video/")) await inspectVideo(data.file);
      else {
        const input = new Input({
          formats: [data.file.type === "audio/mpeg" ? MP3 : WAVE],
          source: new BlobSource(data.file),
        });
        try {
          const track = await input.getPrimaryAudioTrack();
          if (!track) throw Error("Invalid audio download.");
          const sample = await new AudioSampleSink(track).getSample(
            await track.getFirstTimestamp(),
          );
          if (!sample) throw Error("Could not decode the download.");
          sample.close();
        } finally {
          input.dispose();
        }
      }
      self.postMessage({ blob: data.file });
      return;
    }
    if (videoFormats.includes(data.options.format)) {
      const input = new Input({ formats, source: new BlobSource(data.file) });
      try {
        const blob = await videoExport(
          input,
          data.options,
          Math.min(maxAudioBytes, data.limit),
        );
        self.postMessage({ blob });
      } finally {
        input.dispose();
      }
      return;
    }
    const { blob, mp3, duration } = await convert(
      data.file,
      data.options,
      Math.min(maxAudioBytes, data.limit),
    );
    self.postMessage({ verifying: true });
    await verify(blob, mp3, duration);
    self.postMessage({ blob });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof UnsupportedInputFormatError
          ? "Unsupported or damaged media file."
          : error instanceof Error
            ? error.message.slice(0, 180)
            : "Could not convert the audio.",
    });
  }
};
