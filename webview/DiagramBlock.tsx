import { useEffect, useRef, useState } from "react";
import type { DiagramBlock as DiagramBlockData } from "../src/format";

type Props = {
  block: DiagramBlockData;
  readOnly: boolean;
  onOpen(): void;
  onCaption(caption: string): void;
};

/** How far outside the window a preview is prepared, so that it is ready when scrolled to. */
const DRAW_AHEAD = "600px";

/** A picture of the drawing. A click opens the large editor. */
export function DiagramBlock({ block, readOnly, onOpen, onCaption }: Props) {
  const { data, caption = "" } = block;
  const frame = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  const [picture, setPicture] = useState<string>();
  const [failed, setFailed] = useState(false);

  const isEmpty =
    !Array.isArray(data.elements) || data.elements.every((element) => element?.isDeleted);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setNear(true);
      },
      { rootMargin: DRAW_AHEAD },
    );
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near || isEmpty) return;
    let current = true;
    let url: string | undefined;
    setFailed(false);
    import("./drawPreview")
      .then(({ drawPreview }) => drawPreview(data))
      .then((blob) => {
        if (!current) return;
        url = URL.createObjectURL(blob);
        setPicture(url);
      })
      .catch((error) => {
        console.error("Devnote could not draw a preview.", error);
        if (current) setFailed(true);
      });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [near, isEmpty, data]);

  const action = readOnly ? "Open diagram" : "Edit diagram";
  return (
    <figure className="diagram">
      <button
        ref={frame}
        type="button"
        className="preview"
        aria-label={caption ? `${action}: ${caption}` : action}
        title={action}
        onClick={onOpen}
      >
        {isEmpty ? (
          "Empty diagram"
        ) : failed ? (
          "This diagram can't be previewed. Click to open it."
        ) : picture ? (
          <img src={picture} alt="" />
        ) : (
          "Loading diagram…"
        )}
      </button>
      {readOnly ? (
        caption && <figcaption>{caption}</figcaption>
      ) : (
        <input
          className="caption"
          aria-label="Caption"
          placeholder="Add a caption"
          value={caption}
          onChange={(event) => onCaption(event.target.value)}
        />
      )}
    </figure>
  );
}
