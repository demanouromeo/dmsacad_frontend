import { useEffect, useRef, useState } from "react";
import { FileText, Printer } from "lucide-react";
import { useAuth } from "../../../auth/useAuth";
import { useLanguage } from "../../../i18n/useLanguage";
import { studentManagerTranslations } from "../../../i18n/translations";
import { useToast } from "../../../toast/useToast";
import { useSchoolHeader } from "../../../hooks/useSchoolHeader";
import { ClasseReader } from "../../../dbmanger/ClasseReader";
import { StudentReader } from "../../../dbmanger/StudentReader";
import { StudParentReader } from "../../../dbmanger/StudParentReader";
import type { Classe } from "../../../interfaces/Classe";
import type { Student } from "../../../interfaces/Student";
import type { AssignableStudent } from "../../../interfaces/StudParent";
import {
  loadAnnualApcReportCardDataForClasse,
  loadAnnualReportCardDataForClasse,
} from "../../../utils/reportCard/loadAnnualReportCardData";
import { formatRangText } from "../../../utils/reportCard/reportCardCompute";
import {
  exportScolariteCertificateToPdf,
  exportTransferSheetToPdf,
  type TransferMarksExtract,
  type TransferStudentInfo,
} from "../../../utils/exportStudentTransfer";
import LoadingOverlay from "../../sharedcomp/LoadingOverlay";

interface StudentTransferDialogProps {
  open: boolean;
  classes: Classe[];
  initialClasseId: number | null;
  onClose: () => void;
}

const formatAvg = (value: number): string => value.toFixed(2);

// "Générer la fiche de transfert / le certificat de scolarité" form of the Students module: pick a
// classe and a student, fill the parents / destination / reason, then print one of the two PDFs.
// The father's name is prefilled from the student's parent (stud_parent) when there is one; the
// mother's name is typed by the user (nothing stores it).
const StudentTransferDialog = ({ open, classes, initialClasseId, onClose }: StudentTransferDialogProps) => {
  const { connection, schoolYear, section, accessToken } = useAuth();
  const [language] = useLanguage();
  const t = studentManagerTranslations[language];
  const showToast = useToast();
  const schoolHeader = useSchoolHeader();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [classeId, setClasseId] = useState<number | null>(null);
  const [roster, setRoster] = useState<Student[]>([]);
  const [parents, setParents] = useState<AssignableStudent[]>([]);
  const [studId, setStudId] = useState<number | null>(null);
  const [father, setFather] = useState("");
  const [mother, setMother] = useState("");
  const [toClasse, setToClasse] = useState("");
  const [reason, setReason] = useState("");
  const [isWorking, setIsWorking] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      setClasseId(initialClasseId ?? classes[0]?.classe_id ?? null);
      setMother("");
      setToClasse("");
      setReason("");
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Roster (+ parents) of the chosen classe.
  useEffect(() => {
    if (!open || classeId === null) {
      return;
    }
    let cancelled = false;
    const load = async () => {
      const [students, assignable] = await Promise.all([
        StudentReader.fetchStudentsOfClasse(accessToken, connection, schoolYear, classeId),
        StudParentReader.fetchStudentsOfClasseForAssignment(accessToken, connection, schoolYear, classeId),
      ]);
      if (cancelled) {
        return;
      }
      const sorted = [...students].sort((a, b) =>
        `${a.name} ${a.surname ?? ""}`.localeCompare(`${b.name} ${b.surname ?? ""}`),
      );
      setRoster(sorted);
      setParents(assignable);
      setStudId(sorted[0]?.stud_id ?? null);
    };
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, classeId]);

  // Father's name follows the selected student's parent.
  useEffect(() => {
    const parent = parents.find((p) => p.stud_id === studId);
    setFather(parent?.p_name ? `${parent.p_name} ${parent.p_surname ?? ""}`.trim() : "");
  }, [studId, parents]);

  const student = roster.find((s) => s.stud_id === studId) ?? null;
  const classe = classes.find((c) => c.classe_id === classeId) ?? null;

  const buildInfo = (): TransferStudentInfo | null => {
    if (!student || !classe) {
      return null;
    }
    return {
      fullName: `${student.name} ${student.surname ?? ""}`.trim(),
      matricule: student.matricule,
      bday: student.bday,
      bplace: student.bplace,
      classeName: classe.classe_name,
      schoolYear,
      fatherName: father,
      motherName: mother,
    };
  };

  // Same annual pipeline as the annual report card / student journey, run on this classe.
  const loadMarksExtract = async (studentRow: Student, classeRow: Classe): Promise<TransferMarksExtract> => {
    const empty: TransferMarksExtract = { moyTrim: ["", "", ""], moyAnnuelle: "", rangAnnuel: "" };
    const apcLevels = await ClasseReader.fetchApcLevels(accessToken, connection, schoolYear, section);
    const isApc = apcLevels.some((entry) => entry.level === classeRow.level && entry.activated);
    const params = {
      accessToken,
      connection,
      schoolYear,
      section,
      classes,
      schoolHeader,
      language: "fr" as const,
      classeId: classeRow.classe_id,
    };
    const rangText = (rang: number | null): string =>
      rang === null ? "" : formatRangText(rang, studentRow.sexe ?? "", "fr");
    if (isApc) {
      const data = await loadAnnualApcReportCardDataForClasse(params);
      const s = data.students.find((st) => st.studId === studentRow.stud_id);
      if (!s) {
        return empty;
      }
      return {
        moyTrim: [0, 1, 2].map((i) =>
          s.subjects.some((sub) => sub.notes[i] !== null) ? formatAvg(s.bilanTrimByTerm[i]) : "",
        ) as TransferMarksExtract["moyTrim"],
        moyAnnuelle: s.isAnnualAvgEmpty ? "" : formatAvg(s.avgAnnual),
        rangAnnuel: s.isAnnualAvgEmpty ? "" : rangText(s.rangAnnuel),
      };
    }
    const data = await loadAnnualReportCardDataForClasse(params);
    const s = data.students.find((st) => st.studId === studentRow.stud_id);
    if (!s) {
      return empty;
    }
    return {
      moyTrim: [0, 1, 2].map((i) =>
        s.subjects.some((sub) => sub.notes[2 * i] !== null || sub.notes[2 * i + 1] !== null)
          ? formatAvg(s.termSummaries[i].bilanTrim)
          : "",
      ) as TransferMarksExtract["moyTrim"],
      moyAnnuelle: s.isAnnualAvgEmpty ? "" : formatAvg(s.avgAnnual),
      rangAnnuel: s.isAnnualAvgEmpty ? "" : rangText(s.rangAnnuel),
    };
  };

  const handleTransferSheet = async () => {
    const info = buildInfo();
    if (!info || !student || !classe) {
      return;
    }
    setIsWorking(true);
    try {
      const marks = await loadMarksExtract(student, classe);
      await exportTransferSheetToPdf(info, toClasse, reason, marks, schoolHeader);
    } catch (error) {
      console.error(`StudentTransferDialog.handleTransferSheet(): Error: ${error}`);
      showToast(t.transferPrintFailure, { type: "danger" });
    }
    setIsWorking(false);
  };

  const handleCertificate = async () => {
    const info = buildInfo();
    if (!info) {
      return;
    }
    setIsWorking(true);
    try {
      await exportScolariteCertificateToPdf(info, schoolHeader);
    } catch (error) {
      console.error(`StudentTransferDialog.handleCertificate(): Error: ${error}`);
      showToast(t.transferPrintFailure, { type: "danger" });
    }
    setIsWorking(false);
  };

  return (
    <dialog ref={dialogRef} className="modal" onCancel={onClose}>
      {isWorking && <LoadingOverlay />}
      <div className="modal-box max-w-lg">
        <h3 className="font-bold text-lg mb-4 text-center">{t.transferDialogTitle}</h3>

        <div className="space-y-3">
          <label className="flex items-center gap-2">
            <span className="font-medium">{t.transferClasseLabel}</span>
            <select
              className="select select-sm flex-1"
              value={classeId ?? ""}
              onChange={(e) => setClasseId(Number(e.target.value))}
            >
              {classes.map((c) => (
                <option key={c.classe_id} value={c.classe_id}>
                  {c.classe_name}
                </option>
              ))}
            </select>
          </label>

          <select
            className="select w-full"
            value={studId ?? ""}
            onChange={(e) => setStudId(Number(e.target.value))}
          >
            {roster.map((s) => (
              <option key={s.stud_id} value={s.stud_id}>
                {`(${s.matricule ?? "-"}) ${s.name} ${s.surname ?? ""}`.trim()}
              </option>
            ))}
          </select>

          <input
            className="input w-full"
            placeholder={t.transferFatherName}
            value={father}
            onChange={(e) => setFather(e.target.value)}
          />
          <input
            className="input w-full"
            placeholder={t.transferMotherName}
            value={mother}
            onChange={(e) => setMother(e.target.value)}
          />
          <input
            className="input w-full"
            placeholder={t.transferToClasse}
            value={toClasse}
            onChange={(e) => setToClasse(e.target.value)}
          />
          <input
            className="input w-full"
            placeholder={t.transferReason}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <div className="modal-action justify-between flex-wrap">
          <button type="button" className="btn btn-neutral gap-2" disabled={!student} onClick={handleTransferSheet}>
            <FileText className="w-4 h-4" />
            {t.transferSheetBtn}
          </button>
          <button type="button" className="btn btn-neutral gap-2" disabled={!student} onClick={handleCertificate}>
            <Printer className="w-4 h-4" />
            {t.scolariteCertificateBtn}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {t.transferClose}
          </button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="button" aria-label={t.transferClose} onClick={onClose} />
      </form>
    </dialog>
  );
};

export default StudentTransferDialog;
