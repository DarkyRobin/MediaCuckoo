import { useEffect, useState } from "react";
import { ArrowRight, Film, ImageIcon, Music, X } from "lucide-react";
import { size, time } from "./media";
import type { Item } from "./jobs";

function Media({ item }: { item: Item }) {
  const { file, type } = item;
  const [meta, setMeta] = useState(
    file instanceof File
      ? "Reading metadata…"
      : "sourceId" in file
        ? "Restored input"
        : "Saved output",
  );
  const [url, setUrl] = useState("");
  const Icon = { Audio: Music, Video: Film, Image: ImageIcon }[type];
  useEffect(() => {
    if (!(file instanceof File)) return;
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  const fail = () => setMeta("Preview unavailable");
  return (
    <>
      <div className="thumb">
        <Icon size={25} />
        {url &&
          meta !== "Preview unavailable" &&
          (type === "Image" ? (
            <img
              src={url}
              alt=""
              onError={fail}
              onLoad={({ currentTarget: i }) =>
                setMeta(i.naturalWidth + " × " + i.naturalHeight)
              }
            />
          ) : type === "Video" ? (
            <video
              muted
              preload="metadata"
              src={url}
              onError={fail}
              onLoadedMetadata={({ currentTarget: v }) => {
                setMeta(
                  v.videoWidth +
                    " × " +
                    v.videoHeight +
                    " · " +
                    time(v.duration),
                );
              }}
            />
          ) : (
            <audio
              preload="metadata"
              src={url}
              onError={fail}
              onLoadedMetadata={(e) => {
                setMeta(
                  time(e.currentTarget.duration) || "Duration unavailable",
                );
              }}
            />
          ))}
      </div>
      <div className="flex-1 min-w-0">
        <strong className="block truncate" title={file.name}>
          {file.name}
        </strong>
        <p>
          {size(file.size)} · {meta}
        </p>
        <div className="flex items-center gap-2">
          <small>{file.name.split(".").pop()?.toUpperCase()}</small>
          <ArrowRight size={13} />
          <small className="target">{item.format}</small>
        </div>
      </div>
    </>
  );
}

export function FileRow({
  item,
  selected,
  locked,
  edit,
  remove,
}: {
  item: Item;
  selected: boolean;
  locked: boolean;
  edit: () => void;
  remove: () => void;
}) {
  return (
    <article className={selected ? "selected" : ""}>
      <div className="flex items-center gap-3">
        <button className="item" onClick={edit}>
          <Media item={item} />
        </button>
        <button
          aria-label={"Remove " + item.file.name}
          disabled={locked}
          onClick={remove}
        >
          <X />
        </button>
      </div>
    </article>
  );
}
