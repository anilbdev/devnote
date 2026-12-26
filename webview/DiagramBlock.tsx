import { useEffect, useRef, useState } from "react";
import type { DiagramBlock as DiagramBlockData } from "../src/format";
import { useTheme } from "./theme";

type Props = {
  block: DiagramBlockData;
  isView: boolean;
  onOpen(): void;
  onCaption(caption: string): void;
};

/** A picture of the drawing. A click opens the large editor, or in View a larger picture. */
export function DiagramBlock({ block, isView, onOpen, onCaption }: Props) {
  const { data, caption = "" } = block;
  const [picture, setPicture] = useState<string>();
  const { clearDiagrams } = useTheme();
  const large = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);

  const isEmpty =
    !Array.isArray(data.elements) || data.elements.every((element) => element?.isDeleted);

  useEffect(() => {
    if (isEmpty) return;
    let current = true;
    let url: string | undefined;
    setFailed(false);
    import("./drawPreview")
      .then(({ drawPreview }) => drawPreview(data, clearDiagrams))
      .then((blob) => {
        if (!current) return;
        url = URL.createObjectURL(blob);
        setPicture(url);
      })
      .catch((error) => {
        console.error("Kurukkan Notes could not draw a preview.", error);
        if (current) setFailed(true);
      });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [isEmpty, data, clearDiagrams]);

  const action = isView ? "Enlarge diagram" : "Edit diagram";
  // An empty drawing, or one that failed, has nothing to enlarge.
  const open = isView ? () => picture && large.current?.showModal() : onOpen;
  return (
    <figure className="diagram">
      <button
        type="button"
        className="preview"
        aria-label={caption ? `${action}: ${caption}` : action}
        title={action}
        onClick={open}
      >
        {isEmpty ? (
          "Empty diagram"
        ) : failed ? (
          isView ? "This diagram can't be shown." : "This diagram can't be previewed. Click to open it."
        ) : picture ? (
          <img src={picture} alt="" />
        ) : (
          "Loading diagram…"
        )}
      </button>
      {isView && picture && (
        <dialog ref={large} className="large" aria-label={caption || "Diagram"} onClick={() => large.current?.close()}>
          <img src={picture} alt="" />
          <button type="button">Close</button>
        </dialog>
      )}
      {isView ? (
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
