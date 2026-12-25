type Props = {
  isView: boolean;
  /** For notes from a newer version, which can only be read. */
  canEdit: boolean;
  onChange(isView: boolean): void;
};

/** Stays at the top right while the note scrolls. */
export function ModeSwitch({ isView, canEdit, onChange }: Props) {
  return (
    <div className="switch" role="group" aria-label="Mode">
      <button type="button" aria-pressed={isView} onClick={() => onChange(true)}>
        View
      </button>
      <button type="button" aria-pressed={!isView} disabled={!canEdit} onClick={() => onChange(false)}>
        Edit
      </button>
    </div>
  );
}
