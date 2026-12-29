import spec from "../../shared/formats.json" with { type: "json" };
export const audioFormats = ["MP3", "WAV"];
export const maxAudioBytes = 48 * 1024 * 1024;
export const maxSessionBytes = 96 * 1024 * 1024;

export function bitrate(quality: string) {
  const preset = spec.qualities[quality as keyof typeof spec.qualities];
  if (!preset?.mp3Kbps) throw Error("Choose a supported MP3 quality.");
  return preset.mp3Kbps;
}

export function audioPlan(
  format: string,
  quality: string,
  duration: number,
  limit: number,
) {
  if (!audioFormats.includes(format)) throw Error("Choose MP3 or WAV.");
  if (!Number.isFinite(duration) || duration <= 0)
    throw Error("No readable audio was found.");
  const mp3 = format === "MP3";
  const bits = mp3 ? bitrate(quality) * 1000 : 44100 * 16 * 2;
  if ((duration * bits) / 8 > limit)
    throw Error(
      limit < maxAudioBytes
        ? "Save and clear previous results to free space."
        : "Output exceeds 48 MB. Try a shorter clip or a lower MP3 bitrate.",
    );
  return { mp3, bits, type: mp3 ? "audio/mpeg" : "audio/wav" };
}

export function mediaKind(
  file: Pick<File, "name" | "type">,
): "Audio" | "Video" | undefined {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (!ext || !file.name.includes(".")) return;
  if (
    ["mp4", "mov", "m4v", "mkv", "webm"].includes(ext) &&
    !file.type.startsWith("audio/")
  )
    return "Video";
  if (
    [
      "mp3",
      "wav",
      "m4a",
      "aac",
      "flac",
      "ogg",
      "oga",
      "opus",
      "mp4",
      "webm",
    ].includes(ext)
  )
    return "Audio";
}
