import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../../i18n/useLanguage";
import { copyMarksTranslations } from "../../../i18n/translations";

export interface CopyMarksOption {
  id: number;
  label: string;
}

interface CopyMarksDialogProps {
  open: boolean;
  // Sequences 1/2 of the current term (non-APC) or the competences of the subject+term (APC).
  options: CopyMarksOption[];
  isApc: boolean;
  onClose: () => void;
  onValidate: (sourceId: number, targetId: number) => void;
}

// Asks which sequence/competence to copy the marks FROM and TO; the manager then asks the final
// confirmation and performs the copy. Native <dialog>, same pattern as the other mark dialogs.
const CopyMarksDialog = ({ open, options, isApc, onClose, onValidate }: CopyMarksDialogProps) => {
  const [language] = useLanguage();
  const t = copyMarksTranslations[language];
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [sourceId, setSourceId] = useState<number | null>(null);
  const [targetId, setTargetId] = useState<number | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      setSourceId(options[0]?.id ?? null);
      setTargetId(options[1]?.id ?? null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const canValidate = sourceId !== null && targetId !== null && sourceId !== targetId;

  return (
    <dialog ref={dialogRef} className="modal" onCancel={onClose}>
      <div className="modal-box max-w-md">
        <h3 className="font-bold text-lg mb-3">{isApc ? t.titleApc : t.title}</h3>
        <p className="text-sm mb-4">{isApc ? t.introApc : t.intro}</p>
        <div className="space-y-3">
          <label className="flex items-center gap-2">
            <span className="font-medium w-28 shrink-0">{isApc ? t.sourceApc : t.source}</span>
            <select
              className="select select-sm flex-1 min-w-0"
              value={sourceId ?? ""}
              onChange={(e) => setSourceId(Number(e.target.value))}
            >
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="font-medium w-28 shrink-0">{isApc ? t.targetApc : t.target}</span>
            <select
              className="select select-sm flex-1 min-w-0"
              value={targetId ?? ""}
              onChange={(e) => setTargetId(Number(e.target.value))}
            >
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {sourceId !== null && sourceId === targetId && (
            <p className="text-sm text-error">{isApc ? t.sameApc : t.same}</p>
          )}
        </div>
        <div className="modal-action">
          <button type="button" className="btn" onClick={onClose}>
            {t.cancel}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canValidate}
            onClick={() => sourceId !== null && targetId !== null && onValidate(sourceId, targetId)}
          >
            {t.copy}
          </button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="button" aria-label={t.cancel} onClick={onClose} />
      </form>
    </dialog>
  );
};

export default CopyMarksDialog;
