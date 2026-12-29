import {
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  MP4,
  WEBM,
  Mp4OutputFormat,
  WebMOutputFormat,
  Output,
  VideoSampleSink,
  AudioSampleSink,
} from "mediabunny";
import type { LocalEntry } from "../../src/jobs";
import { budget, dimensions, timeRange } from "./processing";

export async function inspectVideo(
  blob: Blob,
  expected?: {
    width: number;
    height: number;
    duration: number;
    sound: boolean;
  },
) {
  const input = new Input({
    formats: [blob.type === "video/mp4" ? MP4 : WEBM],
    source: new BlobSource(blob),
  });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video) throw Error("No video track found.");
    const duration =
      (await video.computeDuration()) - (await video.getFirstTimestamp());
    if (!Number.isFinite(duration) || duration <= 0)
      throw Error("Cannot read the video duration.");
    if (
      expected &&
      (expected.width !== (await video.getDisplayWidth()) ||
        expected.height !== (await video.getDisplayHeight()) ||
        expected.sound !== !!audio ||
        Math.abs(duration - expected.duration) >
          Math.max(0.25, expected.duration * 0.01))
    )
      throw Error(
        "The video did not pass the duration, dimensions or sound check.",
      );
    const sink = new VideoSampleSink(video);
    for (const position of [0, Math.max(0, duration - 0.15)]) {
      const frame = await sink.getSample(
        (await video.getFirstTimestamp()) + position,
      );
      if (!frame) throw Error("Could not decode the finished video.");
      frame.close();
    }
    if (audio) {
      // Opus codec delay can put the first decoded sample after the first packet.
      let decoded = false;
      for await (const sample of new AudioSampleSink(audio).samples()) {
        decoded = sample.numberOfFrames > 0;
        sample.close();
        if (decoded) break;
      }
      if (!decoded) throw Error("Could not verify the soundtrack.");
    }
  } finally {
    input.dispose();
  }
}

export async function videoExport(
  input: Input,
  options: LocalEntry["options"],
  limit: number,
) {
  const video = await input.getPrimaryVideoTrack();
  if (!video) throw Error("No video track found.");
  const { task, format, resolution, quality } = options;
  const mp4 = format === "MP4";
  const edit = task?.mode === "edit" ? task : undefined;
  const audio = edit?.mute ? null : await input.getPrimaryAudioTrack();
  const w = await video.getDisplayWidth(),
    h = await video.getDisplayHeight();
  const dims = dimensions(w, h, resolution, edit?.crop);
  const range = timeRange(
    await video.getFirstTimestamp(),
    await video.computeDuration(),
    task,
  );
  const compress = task?.mode === "compress";
  const bitrate = compress
    ? budget(task.target, range.duration, !!audio)
    : Math.round(
        Math.max(
          150000,
          Math.min(
            14000000,
            dims.width *
              dims.height *
              (quality === "High quality"
                ? 6
                : quality === "Smaller file"
                  ? 1.4
                  : 3),
          ),
        ),
      );
  const target = new BufferTarget();
  target.onwrite = (_, end) => {
    if (end > limit)
      throw Error(
        "Video exceeds the available space. Try a shorter clip or lower resolution.",
      );
  };
  const output = new Output({
    target,
    format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(),
  });
  const copy =
    !compress &&
    !edit?.crop &&
    !edit?.start &&
    dims.width === w &&
    dims.height === h &&
    quality === "Balanced" &&
    (await video.getCodec()) === (mp4 ? "avc" : "vp8");
  const conversion = await Conversion.init({
    input,
    output,
    tracks: "primary",
    tags: {},
    showWarnings: false,
    trim: edit ? { start: range.start, end: range.end } : undefined,
    video: copy
      ? { codec: mp4 ? "avc" : "vp8" }
      : {
          ...dims,
          fit: "contain",
          codec: mp4 ? "avc" : "vp8",
          bitrate,
          forceTranscode: true,
          allowTransformationMetadata: false,
        },
    audio: audio
      ? {
          codec: mp4 ? "aac" : "opus",
          ...(compress ? { bitrate: 96000, forceTranscode: true } : {}),
        }
      : { discard: true },
  });
  if (
    !conversion.isValid ||
    !conversion.utilizedTracks.includes(video) ||
    (audio && !conversion.utilizedTracks.includes(audio))
  )
    throw Error(
      "This device cannot encode the selected video or audio. Try " +
        (mp4 ? "WebM" : "MP4") +
        " or mute the soundtrack.",
    );
  let last = -1;
  conversion.onProgress = (progress) => {
    const pct = Math.floor(progress * 100);
    if (pct !== last) {
      last = pct;
      self.postMessage({
        progress: {
          status: "encoding",
          seconds: progress * range.duration,
          duration: range.duration,
        },
      });
    }
  };
  await conversion.execute();
  if (!target.buffer?.byteLength || target.buffer.byteLength > limit)
    throw Error("Video exceeds available space.");
  if (compress && target.buffer.byteLength > task.target)
    throw Error("Could not meet the target. Try lowering the resolution.");
  const blob = new Blob([target.buffer], {
    type: mp4 ? "video/mp4" : "video/webm",
  });
  self.postMessage({ verifying: true });
  await inspectVideo(blob, {
    ...dims,
    duration: range.duration,
    sound: !!audio,
  });
  return blob;
}
