import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  FileAudio,
  Film,
  FolderOpen,
  ImageIcon,
  Plus,
  RotateCcw,
  Scissors,
  Shrink,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import { Field } from "./Field";
import type { Item } from "./jobs";
import { imageFormats, qualities, resolutions, size, time } from "./media";
import {
  hasCrop,
  outputFormat,
  resetEdits,
  targetBytes,
  tasksFor,
  validate,
  type Clip,
  type Draft,
  type Workspace,
} from "./workspace";

function Editor({
  clip,
  change,
}: {
  clip: Clip;
  change: (changes: Partial<Clip>) => void;
}) {
  const [url, setUrl] = useState("");
  const [failed, fail] = useState(false);
  const player = useRef<HTMLMediaElement | null>(null);
  const { type, crop, start, end, duration } = clip;
  useEffect(() => {
    const src = URL.createObjectURL(clip.file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [clip.file]);
  const media = {
    controls: true,
    preload: "metadata",
    src: url,
    ref: (node: HTMLMediaElement | null) => {
      player.current = node;
    },
    onLoadedMetadata: () => change({ duration: player.current?.duration }),
    onError: () => fail(true),
  };
  const w = 100 - crop.left - crop.right,
    h = 100 - crop.top - crop.bottom;
  const position = () =>
    String(Math.round((player.current?.currentTime ?? 0) * 1000) / 1000);
  return (
    <section className="edit-controls">
      <div className="flex items-center gap-3">
        <strong className="truncate" title={clip.file.name}>
          {clip.file.name}
        </strong>
        <button
          className="ml-auto shrink-0"
          onClick={() => change(resetEdits())}
        >
          <RotateCcw /> Reset
        </button>
      </div>
      <div className="media-stage">
        {failed ? (
          <p>Preview unavailable. You can still enter edits below.</p>
        ) : (
          url && (
            <div className="preview-media">
              {type === "Image" ? (
                <img src={url} alt="Source" onError={() => fail(true)} />
              ) : type === "Video" ? (
                <video {...media} />
              ) : (
                <audio {...media} />
              )}
              {type !== "Audio" && hasCrop(clip) && (
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  aria-label="Retained frame"
                >
                  <path
                    fillRule="evenodd"
                    d={`M0 0H100V100H0Z M${crop.left} ${crop.top}h${w}v${h}h-${w}Z`}
                    fill="#09090b"
                    fillOpacity=".7"
                  />
                  <rect
                    x={crop.left}
                    y={crop.top}
                    width={w}
                    height={h}
                    fill="none"
                    stroke="#49dff5"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              )}
            </div>
          )
        )}
      </div>
      {type !== "Image" && (
        <>
          <div className="flex items-center justify-between">
            <h3>Trim · seconds</h3>
            <p>
              {duration && Number.isFinite(duration)
                ? time(duration) + " total"
                : "Leave end blank to keep the rest"}
            </p>
          </div>
          <div className="trim-fields">
            {(["start", "end"] as const).map((key) => (
              <label key={key}>
                {key === "start" ? "Start" : "End"}
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label={
                      key === "start" ? "Start seconds" : "End seconds"
                    }
                    value={key === "start" ? start : end}
                    placeholder="End of clip"
                    onChange={(event) => change({ [key]: event.target.value })}
                  />
                  <button
                    type="button"
                    disabled={failed || !duration}
                    title="Use playback position"
                    onClick={() => change({ [key]: position() })}
                  >
                    Set here
                  </button>
                </div>
              </label>
            ))}
          </div>
        </>
      )}
      {type !== "Audio" && (
        <>
          <div className="flex items-center justify-between">
            <h3>Crop edges</h3>
            <p>
              Keep {w}% width · {h}% height
            </p>
          </div>
          <div className="crop-fields">
            {(["left", "right", "top", "bottom"] as const).map((edge) => (
              <label key={edge}>
                {edge} <b>{crop[edge]}%</b>
                <input
                  type="range"
                  aria-label={"Crop " + edge}
                  min="0"
                  max="45"
                  value={crop[edge]}
                  onChange={(event) =>
                    change({
                      crop: { ...crop, [edge]: Number(event.target.value) },
                    })
                  }
                />
              </label>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

type Props = {
  page: Workspace;
  draft: Draft;
  setDraft: (draft: Draft) => void;
  choose: () => void;
  folder: string;
  busy: boolean;
  browse: () => void;
  fromConverter?: () => void;
  start: (items: Item[]) => void;
};

export function MediaWorkspace({
  page,
  draft,
  setDraft,
  choose,
  folder,
  busy,
  browse,
  fromConverter,
  start,
}: Props) {
  const compress = page === "Compress";
  const {
    clips,
    merge,
    targetMode,
    percent,
    limit,
    quality,
    resolution,
    canvas,
    imageFormat,
  } = draft;
  const selected = clips.find((c) => c.id === draft.selected) ?? clips[0];
  const patch = (changes: Partial<Draft>) => setDraft({ ...draft, ...changes });
  function move(index: number, delta: number) {
    const ordered = [...clips];
    const [clip] = ordered.splice(index, 1);
    ordered.splice(index + delta, 0, clip);
    patch({ clips: ordered });
  }
  const error = validate(draft, selected, compress);
  const action = compress ? "Compress" : merge ? "Merge clips" : "Export edit";
  const Icon = compress ? Shrink : Scissors;
  return (
    <>
      <main className="tool-page">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1>{page}</h1>
            <p>
              {compress
                ? "Set a size limit for each file."
                : "Trim, crop or join local media."}
            </p>
          </div>
          <button className="primary shrink-0" onClick={browse}>
            <Plus />
            Add files
          </button>
        </div>
        {!compress && (
          <div className="tabs tool-tabs">
            <button
              aria-pressed={!merge}
              className={!merge ? "chosen" : ""}
              onClick={() => patch({ merge: false })}
            >
              Trim &amp; crop
            </button>
            <button
              aria-pressed={merge}
              className={merge ? "chosen" : ""}
              onClick={() => patch({ merge: true })}
            >
              Merge clips
            </button>
          </div>
        )}
        <div className="tool-bar">
          <p>
            {clips.length} {clips.length === 1 ? "file" : "files"} ·{" "}
            {size(clips.reduce((n, c) => n + c.file.size, 0))}
          </p>
          {fromConverter && (
            <button className="ml-auto" onClick={fromConverter}>
              Use Converter files
            </button>
          )}
          {!!clips.length && (
            <button
              className={fromConverter ? "" : "ml-auto"}
              onClick={() => patch({ clips: [], selected: "" })}
            >
              Clear list
            </button>
          )}
        </div>
        {!clips.length && (
          <button className="drop" onClick={browse}>
            <Upload size={46} />
            <div>
              Drop files here or <span>browse</span>
              <p>
                {merge
                  ? "Audio clips or video clips"
                  : "Video, audio and images"}
              </p>
            </div>
          </button>
        )}
        {merge && !!clips.length && (
          <p className="mb-4">
            Clips play from top to bottom. Merge uses the full originals. To
            merge edited clips, add the saved copies.
          </p>
        )}
        {clips.map((clip, index) => {
          const FileIcon = { Video: Film, Image: ImageIcon, Audio: FileAudio }[
            clip.type
          ];
          const target = targetBytes(draft, clip);
          return (
            <article
              key={clip.id}
              className={
                "clip-row " +
                (!compress && !merge && selected === clip ? "selected" : "")
              }
            >
              {merge && <small>{index + 1}</small>}
              <button
                className="item"
                onClick={() => patch({ selected: clip.id })}
                disabled={compress || merge}
              >
                <div className="job-icon">
                  <FileIcon size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <strong className="block truncate" title={clip.file.name}>
                    {clip.file.name}
                  </strong>
                  <p>
                    {size(clip.file.size)} · {clip.type} →{" "}
                    {outputFormat(clip.type, draft, compress)}
                  </p>
                </div>
              </button>
              {compress && (
                <div className="text-right">
                  <small className="target">
                    {target > 0 ? "≤ " + size(target) : "Set limit"}
                  </small>
                </div>
              )}
              {merge && (
                <>
                  <button
                    aria-label="Move up"
                    disabled={!index}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    aria-label="Move down"
                    disabled={index === clips.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown />
                  </button>
                </>
              )}
              <button
                aria-label={"Remove " + clip.file.name}
                onClick={() =>
                  patch({ clips: clips.filter((c) => c !== clip) })
                }
              >
                <X />
              </button>
            </article>
          );
        })}
        {!compress && !merge && selected && (
          <Editor
            key={selected.id}
            clip={selected}
            change={(changes) =>
              patch({
                clips: clips.map((c) =>
                  c === selected ? { ...c, ...changes } : c,
                ),
              })
            }
          />
        )}
        {compress && (
          <div className="tool-note">
            <h3>Output formats</h3>
            <p>MP4 video · MP3 audio · WebP images</p>
            <p>
              Each result must fit its limit before it can be saved. If the
              target is too small, the original stays intact and Queue shows the
              error.
            </p>
          </div>
        )}
        {!compress && merge && (
          <div className="tool-note">
            <h3>Merge settings</h3>
            <p>
              Video fits the selected frame at 30 fps with black padding. Silent
              sections stay silent. Audio clips merge into a stereo MP3.
            </p>
          </div>
        )}
      </main>
      <aside className="sized-settings tool-settings">
        <div className="flex items-center gap-3">
          <SlidersHorizontal color="#aa8aff" size={19} />
          <h2>{compress ? "Compression" : "Output"} settings</h2>
        </div>
        <hr />
        {compress ? (
          <>
            <Field
              name="Target size"
              options={["Percentage", "File size (MB)"]}
              value={targetMode}
              change={(targetMode) => patch({ targetMode })}
            />
            {targetMode === "Percentage" ? (
              <label className="target-slider">
                <div className="flex justify-between">
                  Keep per file <span>{percent}%</span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="95"
                  step="5"
                  value={percent}
                  onChange={(event) =>
                    patch({ percent: Number(event.target.value) })
                  }
                />
                <p>At least {100 - percent}% smaller</p>
              </label>
            ) : (
              <label>
                Maximum MB per file
                <input
                  type="number"
                  min="0.001"
                  step="0.1"
                  value={limit}
                  onChange={(event) => patch({ limit: event.target.value })}
                />
              </label>
            )}
          </>
        ) : (
          <>
            {selected?.type === "Image" && !merge && (
              <Field
                name="Output format"
                options={imageFormats}
                value={imageFormat}
                change={(imageFormat) => patch({ imageFormat })}
              />
            )}
            {!!selected && selected.type !== "Image" && (
              <p>
                {selected.type === "Video"
                  ? "MP4 · H.264 / AAC"
                  : "MP3 · Stereo"}
              </p>
            )}
            <Field
              name="Quality"
              options={qualities}
              value={quality}
              change={(quality) => patch({ quality })}
            />
          </>
        )}
        {merge
          ? selected?.type === "Video" && (
              <Field
                name="Video frame"
                options={resolutions.slice(1)}
                value={canvas}
                change={(canvas) => patch({ canvas })}
              />
            )
          : (compress
              ? !clips.length || clips.some((c) => c.type !== "Audio")
              : selected && selected.type !== "Audio") && (
              <Field
                name="Resolution limit"
                options={resolutions}
                value={resolution}
                change={(resolution) => patch({ resolution })}
              />
            )}
        <hr />
        <h3>Destination</h3>
        <button className="folder" onClick={choose} title={folder}>
          <FolderOpen />
          <div className="truncate">{folder || "Choose output folder"}</div>
        </button>
        <div className="mt-auto pt-4">
          {clips.some((c) => c.type === "Image") && (
            <p>Images use the first frame only.</p>
          )}
          <p
            className={
              "tool-message " + (error && selected ? "batch-warning" : "")
            }
          >
            {error ||
              (busy
                ? "The current run is still processing."
                : !folder
                  ? "Choose an output folder."
                  : "Saves a new copy and keeps your originals.")}
          </p>
          <button
            className="primary w-full"
            disabled={!!error || !folder || busy}
            onClick={() => start(tasksFor(draft, selected, compress))}
          >
            <Icon />
            {action}
            {(compress || merge) && clips.length
              ? " (" + clips.length + ")"
              : ""}
          </button>
        </div>
      </aside>
    </>
  );
}
