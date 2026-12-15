import { isAdminRole } from "../../../utils/roles";
import { useEffect, useRef, useState } from "react";
import {
  Camera,
  BarChart3,
  Copy,
  Download,
  Eraser,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  Lock,
  RefreshCw,
  Save,
  Unlock,
  Upload,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { useAuth } from "../../../auth/useAuth";
import { useToast } from "../../../toast/useToast";
import CopyMarksDialog from "./CopyMarksDialog";
import { useConfirm } from "../../../confirm/useConfirm";
import { useLanguage } from "../../../i18n/useLanguage";
import { copyMarksTranslations, markEntryManagerTranslations, markScanTranslations } from "../../../i18n/translations";
import { ClasseReader } from "../../../dbmanger/ClasseReader";
import { SubjectReader } from "../../../dbmanger/SubjectReader";
import { StudentReader } from "../../../dbmanger/StudentReader";
import { StaffReader } from "../../../dbmanger/StaffReader";
import { MarkReader, type MarkInput } from "../../../dbmanger/MarkReader";
import type { Classe } from "../../../interfaces/Classe";
import type { SubjectClasseRow } from "../../../interfaces/SubjectClasseRow";
import type { SubjectCompetence } from "../../../interfaces/SubjectCompetence";
import type { Student } from "../../../interfaces/Student";
import type { Mark } from "../../../interfaces/Mark";
import LoadingOverlay, { type LoadingOverlayProgress } from "../../sharedcomp/LoadingOverlay";
import TableSkeleton from "../../sharedcomp/skeletons/TableSkeleton";
import CloseButton from "../../sharedcomp/CloseButton";
import SearchInput from "../../sharedcomp/SearchInput";
import { sanitizeMarkInput, isMarkInRange, formatMarkValue } from "../../../utils/textValidation";
import {
  buildTimestampedFilename,
  capitalizeSectionName,
  exportRowsToXlsx,
  exportRowsToPdf,
} from "../../../utils/exportData";
import { parseMarkImportFile } from "../../../utils/markImport";
import {
  buildUniqueSheetName,
  exportMarksWorkbookToXlsx,
  type MarksSheet,
} from "../../../utils/exportMarksWorkbook";
import {
  exportAllMarksReportToPdf,
  type AllMarksReportBlock,
  type AllMarksReportRow,
} from "../../../utils/exportAllMarksReport";
import { useSchoolHeader } from "../../../hooks/useSchoolHeader";
import FillRateChartDialog from "./FillRateChartDialog";
import MarkSheetScanDialog, { type ScanImportRow } from "./MarkSheetScanDialog";
import {
  APC_OCR_COLUMNS,
  MarkSheetOcrError,
  NON_APC_OCR_COLUMNS,
  recognizeMarkSheet,
  type OcrCellsBySequence,
} from "../../../utils/markSheetOcr";
import VoiceMarkToolbox from "./VoiceMarkToolbox";
import { computeDbSequence } from "../../../utils/markSequence";
import { DEFAULT_REPORT_CONCURRENCY, mapWithConcurrency } from "../../../utils/concurrency";

const TERMS = [1, 2, 3];

const isTouchDevice =
  Capacitor.isNativePlatform() || (typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
const SEQUENCES = [1, 2];

// Column headers for a non-APC classe's block in the "all classes" PDF report - the term's two
// sequences, always exactly these two literal labels (see exportAllMarksReport.ts).
const NON_APC_COLUMN_HEADERS = ["NOTE1", "NOTE2"];

// Raw numeric value for the "all classes" PDF report - unlike the on-screen "XX.YY" display format
// (formatMarkValue), the report shows plain numbers ("16.5", "20"), matching the reference document.
const formatReportMarkValue = (row: Mark | undefined): string =>
  row && row.isEmpty !== 1 ? String(Number(row.mark)) : "";

interface MarkEntry {
  value: string;
  isEmpty: boolean;
  dirty: boolean;
}

// "Saisie des notes" - the ADMIN mark entry screen. Structural precedent: SubjectCompetenceManager's
// classe->subject->term cascade and isLevelApc(level) split (apc_level is a per-level flag, not a
// per-classe one - see that screen's comment). Two independent modes hang off the same selectors:
// non-APC classes edit student_subject rows keyed by a derived dbsequence, APC classes edit
// stud_comp_mark rows keyed by (term, competence). lock_sequence.is_blocked is genuinely global
// (keyed only by (sy_id, seq), no classe/subject column) - see the `effectiveLockSeq` comment below
// for how APC and non-APC classes share that same `seq` axis.
const MarkEntryManager = () => {
  const { connection, schoolYear, section, accessToken, authPayload } = useAuth();
  const showToast = useToast();
  const confirm = useConfirm();
  const [language] = useLanguage();
  const t = markEntryManagerTranslations[language];
  const scanT = markScanTranslations[language];
  const copyT = copyMarksTranslations[language];
  const [isCopyDialogOpen, setIsCopyDialogOpen] = useState(false);
  const schoolHeader = useSchoolHeader();
  const [isChartDialogOpen, setIsChartDialogOpen] = useState(false);
  const [isExportingAll, setIsExportingAll] = useState(false);
  const [isExportingReport, setIsExportingReport] = useState(false);
  const [exportProgress, setExportProgress] = useState<LoadingOverlayProgress | null>(null);

  const [classes, setClasses] = useState<Classe[]>([]);
  const [apcLevels, setApcLevels] = useState<Map<number, boolean>>(new Map());
  const [isLoadingClasses, setIsLoadingClasses] = useState(false);
  const [selectedClasseId, setSelectedClasseId] = useState<number | null>(null);

  const [subjects, setSubjects] = useState<SubjectClasseRow[]>([]);
  const [isLoadingSubjects, setIsLoadingSubjects] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(null);

  const [selectedTerm, setSelectedTerm] = useState(TERMS[0]);
  const [selectedSequence, setSelectedSequence] = useState(SEQUENCES[0]);

  const [competences, setCompetences] = useState<SubjectCompetence[]>([]);
  const [isLoadingCompetences, setIsLoadingCompetences] = useState(false);
  const [selectedCompetenceId, setSelectedCompetenceId] = useState<number | null>(null);

  const [roster, setRoster] = useState<Student[]>([]);
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);

  const [marks, setMarks] = useState<Map<number, MarkEntry>>(new Map());
  const [isLoadingMarks, setIsLoadingMarks] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [locks, setLocks] = useState<Map<number, boolean>>(new Map());
  const [subjectFillRates, setSubjectFillRates] = useState<Map<number, number | null>>(new Map());

  const [searchQuery, setSearchQuery] = useState("");
  const [entryMode, setEntryMode] = useState<"manual" | "voice">("manual");

  // SG/TEACHER only ever see the classes/subjects they've actually been assigned via Course
  // assignment (StaffController::AllAttributionsOfSection, filtered client-side to this staff
  // member's own staff_id - the JWT's user_id for a staff-type account, see
  // AccountController::connect). ADMIN and CENSEUR keep full, unfiltered access - CENSEUR is only
  // restricted from locking/unlocking a sequence (see canLockSequence below), not from which
  // classes/subjects it can see.
  const isRestrictedToAssignments =
    authPayload?.role === "SG" || authPayload?.role === "TEACHER";
  const canLockSequence = isAdminRole(authPayload?.role);
  const [assignedSubjectIdsByClasse, setAssignedSubjectIdsByClasse] = useState<
    Map<number, Set<number>>
  >(new Map());

  // Keyed by stud_id so Up/Down can jump straight to the neighboring row's mark input without a
  // mouse click - the only way to move between marks before this. Entries are added/removed by the
  // input's own ref callback as filteredRoster (search) changes which rows are actually mounted.
  const markInputRefs = useRef<Map<number, HTMLInputElement>>(new Map());
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const scanFileInputRef = useRef<HTMLInputElement>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<LoadingOverlayProgress | null>(null);
  const [scanResult, setScanResult] = useState<OcrCellsBySequence | null>(null);
  const [scanKey, setScanKey] = useState(0);
  const [isScanDialogOpen, setIsScanDialogOpen] = useState(false);

  const isLevelApc = (level: number): boolean => apcLevels.get(level) === true;
  const selectedClasse = classes.find((c) => c.classe_id === selectedClasseId) ?? null;
  const isApc = selectedClasse ? isLevelApc(selectedClasse.level) : false;
  const dbsequence = computeDbSequence(selectedTerm, selectedSequence);
  // lock_sequence.seq has no APC/non-APC distinction, so APC classes reuse the term id (1-3) as
  // `seq` and non-APC classes use the dbsequence (1-6) - a school mixing both class types in the
  // same year could see a term-1 APC lock collide with a dbsequence-1 non-APC lock. Inherited
  // backend limitation, not fixed here (see plan notes).
  const effectiveLockSeq = isApc ? selectedTerm : dbsequence;
  const isLocked = locks.get(effectiveLockSeq) === true;
  const selectedSubject = subjects.find((s) => s.subject_id === selectedSubjectId) ?? null;
  const selectedCompetence =
    competences.find((c) => c.subject_competence_id === selectedCompetenceId) ?? null;

  const filteredRoster = roster.filter((s) =>
    `${s.name} ${s.surname ?? ""}`.toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );
  const currentFilledCount = Array.from(marks.values()).filter((m) => !m.isEmpty).length;
  const currentFillRate = roster.length > 0 ? (currentFilledCount / roster.length) * 100 : 0;
  // apc_level's competences are per (classe, subject, term), not per-classe (see the module comment
  // above) - so an APC classe can legitimately have zero competences defined yet for the currently
  // selected subject+term. Marks can't be attached to a nonexistent competence, so the whole
  // roster/save UI is hidden in favor of this message rather than letting the user type into a
  // table that has nothing to save against.
  const apcHasNoCompetence = isApc && !isLoadingCompetences && competences.length === 0;

  // Classes + APC levels + locks - reloaded whenever connection/schoolYear/section changes. For
  // SG/TEACHER, also fetches every attribution of the section and keeps only this staff member's
  // own rows, to (a) narrow the classe list to classes they're actually assigned a course in and
  // (b) build the per-classe assigned-subject-ids map the next effect filters `subjects` with.
  useEffect(() => {
    const load = async () => {
      setIsLoadingClasses(true);
      const [classeList, apcLevelList, lockList, attributions] = await Promise.all([
        ClasseReader.fetchClasses(accessToken, connection, schoolYear, section),
        ClasseReader.fetchApcLevels(accessToken, connection, schoolYear, section),
        MarkReader.fetchLocksOfYear(accessToken, connection, schoolYear),
        isRestrictedToAssignments
          ? StaffReader.fetchAllAttributionsOfSection(accessToken, connection, schoolYear, section)
          : Promise.resolve([]),
      ]);
      const ownAttributions = attributions.filter((a) => a.staff_id === authPayload?.user_id);
      const subjectIdsByClasse = new Map<number, Set<number>>();
      ownAttributions.forEach((a) => {
        if (!subjectIdsByClasse.has(a.classe_id)) {
          subjectIdsByClasse.set(a.classe_id, new Set());
        }
        subjectIdsByClasse.get(a.classe_id)?.add(a.subject_id);
      });
      const visibleClasses = isRestrictedToAssignments
        ? classeList.filter((c) => subjectIdsByClasse.has(c.classe_id))
        : classeList;
      const levelMap = new Map(apcLevelList.map((entry) => [entry.level, entry.activated]));
      setClasses(visibleClasses);
      setAssignedSubjectIdsByClasse(subjectIdsByClasse);
      setApcLevels(levelMap);
      setLocks(new Map(lockList.map((l) => [l.seq, l.is_blocked === 1])));
      setSelectedClasseId((prev) => {
        if (prev !== null && visibleClasses.some((c) => c.classe_id === prev)) {
          return prev;
        }
        return visibleClasses.length > 0 ? visibleClasses[0].classe_id : null;
      });
      setIsLoadingClasses(false);
    };
    load();
    setSearchQuery("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, schoolYear, section]);

  // Subjects + roster of the selected classe. For SG/TEACHER, subjects are further narrowed to the
  // ones assigned to them for this specific classe (assignedSubjectIdsByClasse, built above).
  useEffect(() => {
    const load = async () => {
      if (selectedClasseId === null) {
        setSubjects([]);
        setSelectedSubjectId(null);
        setRoster([]);
        return;
      }
      setIsLoadingSubjects(true);
      setIsLoadingRoster(true);
      const [subjectList, rosterList] = await Promise.all([
        SubjectReader.fetchSubjectsOfClasse(
          accessToken,
          connection,
          schoolYear,
          section,
          selectedClasseId,
        ),
        StudentReader.fetchStudentsOfClasse(accessToken, connection, schoolYear, selectedClasseId),
      ]);
      const visibleSubjects = isRestrictedToAssignments
        ? subjectList.filter((s) =>
            assignedSubjectIdsByClasse.get(selectedClasseId)?.has(s.subject_id),
          )
        : subjectList;
      setSubjects(visibleSubjects);
      setRoster(rosterList);
      setSelectedSubjectId((prev) => {
        if (prev !== null && visibleSubjects.some((s) => s.subject_id === prev)) {
          return prev;
        }
        return visibleSubjects.length > 0 ? visibleSubjects[0].subject_id : null;
      });
      setIsLoadingSubjects(false);
      setIsLoadingRoster(false);
    };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClasseId]);

  // Competences of the selected (classe, subject, term) - only fetched for an APC classe.
  useEffect(() => {
    const load = async () => {
      if (!isApc || selectedClasseId === null || selectedSubjectId === null) {
        setCompetences([]);
        setSelectedCompetenceId(null);
        return;
      }
      setIsLoadingCompetences(true);
      const list = await SubjectReader.fetchCompetences(
        accessToken,
        connection,
        schoolYear,
        section,
        selectedClasseId,
        selectedSubjectId,
        selectedTerm,
      );
      setCompetences(list);
      setSelectedCompetenceId((prev) => {
        if (prev !== null && list.some((c) => c.subject_competence_id === prev)) {
          return prev;
        }
        return list.length > 0 ? list[0].subject_competence_id : null;
      });
      setIsLoadingCompetences(false);
    };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isApc, selectedClasseId, selectedSubjectId, selectedTerm]);

  const loadMarks = async () => {
    if (selectedClasseId === null || selectedSubjectId === null) {
      setMarks(new Map());
      return;
    }
    if (isApc && selectedCompetenceId === null) {
      setMarks(new Map());
      return;
    }
    setIsLoadingMarks(true);
    const rows = isApc
      ? await MarkReader.fetchCompMarks(
          accessToken,
          connection,
          schoolYear,
          selectedClasseId,
          selectedSubjectId,
          selectedTerm,
          selectedCompetenceId as number,
          { fresh: true },
        )
      : await MarkReader.fetchSeqMarks(
          accessToken,
          connection,
          schoolYear,
          selectedClasseId,
          selectedSubjectId,
          dbsequence,
          { fresh: true },
        );
    const byStudId = new Map(rows.map((r) => [r.stud_id, r]));
    const next = new Map<number, MarkEntry>();
    roster.forEach((student) => {
      const row = byStudId.get(student.stud_id);
      const isEmpty = !row || row.isEmpty === 1;
      next.set(student.stud_id, {
        value: isEmpty ? "" : formatMarkValue(String(row!.mark)),
        isEmpty,
        dirty: false,
      });
    });
    setMarks(next);
    setIsLoadingMarks(false);
  };

  useEffect(() => {
    loadMarks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClasseId, selectedSubjectId, selectedTerm, selectedSequence, selectedCompetenceId, roster]);

  const loadFillRates = async () => {
    if (selectedClasseId === null || subjects.length === 0 || roster.length === 0) {
      setSubjectFillRates(new Map());
      return;
    }
    const classeId = selectedClasseId;
    const entries = await Promise.all(
      subjects.map(async (subject): Promise<[number, number | null]> => {
        if (isApc) {
          const subjectCompetences = await SubjectReader.fetchCompetences(
            accessToken,
            connection,
            schoolYear,
            section,
            classeId,
            subject.subject_id,
            selectedTerm,
          );
          if (subjectCompetences.length === 0) {
            return [subject.subject_id, null];
          }
          const rates = await Promise.all(
            subjectCompetences.map(async (comp) => {
              const marksList = await MarkReader.fetchCompMarks(
                accessToken,
                connection,
                schoolYear,
                classeId,
                subject.subject_id,
                selectedTerm,
                comp.subject_competence_id,
              );
              const filled = marksList.filter((m) => m.isEmpty !== 1).length;
              return (filled / roster.length) * 100;
            }),
          );
          const avg = rates.reduce((sum, r) => sum + r, 0) / rates.length;
          return [subject.subject_id, avg];
        }
        const marksList = await MarkReader.fetchSeqMarks(
          accessToken,
          connection,
          schoolYear,
          classeId,
          subject.subject_id,
          dbsequence,
        );
        const filled = marksList.filter((m) => m.isEmpty !== 1).length;
        return [subject.subject_id, (filled / roster.length) * 100];
      }),
    );
    setSubjectFillRates(new Map(entries));
  };

  useEffect(() => {
    loadFillRates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClasseId, selectedTerm, selectedSequence, subjects, roster, isApc]);

  const handleMarkChange = (studId: number, raw: string) => {
    let sanitized = sanitizeMarkInput(raw);
    // Reject the newest keystroke if it pushed the value out of [0, MAX_MARK_VALUE] rather than
    // waiting for blur - e.g. "5" + "2" => "52" drops back to "5", not left invalid until blur.
    while (sanitized !== "" && !isMarkInRange(sanitized)) {
      sanitized = sanitized.slice(0, -1);
    }
    setMarks((prev) => {
      const next = new Map(prev);
      next.set(studId, { value: sanitized, isEmpty: sanitized.trim() === "", dirty: true });
      return next;
    });
  };

  // Shared by blur and Enter (see handleMarkKeyDown) - both are "the user is done editing this
  // cell" moments per the "XX.YY" display-format requirement: out-of-range clears the cell (same as
  // before), otherwise the value is reformatted to the fixed 2-digit-integer/2-digit-decimal shape.
  const commitMarkFormat = (studId: number) => {
    const entry = marks.get(studId);
    if (!entry) {
      return;
    }
    if (!isMarkInRange(entry.value)) {
      showToast(t.markOutOfRange, { type: "warning" });
      setMarks((prev) => {
        const next = new Map(prev);
        next.set(studId, { ...entry, value: "", isEmpty: true });
        return next;
      });
      return;
    }
    if (entry.value.trim() === "") {
      return;
    }
    const formatted = formatMarkValue(entry.value);
    if (formatted === entry.value) {
      return;
    }
    setMarks((prev) => {
      const next = new Map(prev);
      next.set(studId, { ...entry, value: formatted });
      return next;
    });
  };

  const handleMarkBlur = (studId: number) => {
    commitMarkFormat(studId);
  };

  // VoiceMarkToolbox already validated/parsed the value into [0, MAX_MARK_VALUE] before offering it
  // for Confirm - this just writes it into the same state handleMarkChange/commitMarkFormat would
  // have produced from typing, so Save behaves identically regardless of entry mode.
  const handleVoiceConfirm = (studId: number, value: number) => {
    setMarks((prev) => {
      const next = new Map(prev);
      next.set(studId, { value: formatMarkValue(String(value)), isEmpty: false, dirty: true });
      return next;
    });
  };

  const getMarkValue = (studId: number): string => marks.get(studId)?.value ?? "";

  const handleMarkKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, rowIndex: number) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitMarkFormat(filteredRoster[rowIndex].stud_id);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") {
      return;
    }
    e.preventDefault();
    const targetIndex = e.key === "ArrowDown" ? rowIndex + 1 : rowIndex - 1;
    const targetStudent = filteredRoster[targetIndex];
    if (!targetStudent) {
      return;
    }
    const targetInput = markInputRefs.current.get(targetStudent.stud_id);
    targetInput?.focus();
    targetInput?.select();
  };

  const saveRows = async (rows: MarkInput[]) => {
    if (selectedSubjectId === null) {
      return { status: false, message: "" };
    }
    return isApc
      ? MarkReader.saveCompMarks(
          accessToken,
          connection,
          schoolYear,
          selectedSubjectId,
          selectedTerm,
          selectedCompetenceId as number,
          rows,
          selectedClasseId ?? undefined,
        )
      : MarkReader.saveSeqMarks(
          accessToken,
          connection,
          schoolYear,
          selectedSubjectId,
          dbsequence,
          rows,
          selectedClasseId ?? undefined,
        );
  };

  const handleSave = async () => {
    const rows: MarkInput[] = roster
      .filter((s) => marks.get(s.stud_id)?.dirty)
      .map((s) => {
        const entry = marks.get(s.stud_id) as MarkEntry;
        return {
          stud_id: s.stud_id,
          mark: entry.isEmpty ? 0 : Number(entry.value),
          isEmpty: entry.isEmpty ? 1 : 0,
        };
      });
    if (rows.length === 0) {
      showToast(t.noMarksToSave, { type: "warning" });
      return;
    }
    setIsSaving(true);
    const result = await saveRows(rows);
    setIsSaving(false);
    showToast(result.status ? t.saveSuccess : t.saveFailure, {
      type: result.status ? "info" : "danger",
    });
    if (result.status) {
      await loadMarks();
      loadFillRates();
    }
  };

  const handleClearAll = async () => {
    if (filteredRoster.length === 0) {
      return;
    }
    const confirmed = await confirm(t.clearAllConfirm, { danger: true });
    if (!confirmed) {
      return;
    }
    const rows: MarkInput[] = filteredRoster.map((s) => ({
      stud_id: s.stud_id,
      mark: 0,
      isEmpty: 1,
    }));
    setIsSaving(true);
    const result = await saveRows(rows);
    setIsSaving(false);
    showToast(result.status ? t.clearAllSuccess : t.clearAllFailure, {
      type: result.status ? "info" : "danger",
    });
    if (result.status) {
      await loadMarks();
      loadFillRates();
    }
  };

  const handleToggleLock = async () => {
    const nextLocked = !isLocked;
    setIsSaving(true);
    const result = await MarkReader.saveLock(
      accessToken,
      connection,
      schoolYear,
      effectiveLockSeq,
      nextLocked,
    );
    setIsSaving(false);
    showToast(result.status ? t.lockSuccess : t.lockFailure, {
      type: result.status ? "info" : "danger",
    });
    if (result.status) {
      setLocks((prev) => {
        const next = new Map(prev);
        next.set(effectiveLockSeq, nextLocked);
        return next;
      });
    }
  };

  // "Seq N"/"Comp id" segment shared by the export filename and the file's own header/import
  // confirm message - Comp uses the raw subject_competence_id (not the full competence text) since
  // it must stay short and filesystem-safe.
  const periodFilenameSegment = isApc ? `Comp ${selectedCompetenceId ?? ""}` : `Seq ${selectedSequence}`;

  const handleExportMarks = () => {
    const filename = buildTimestampedFilename(
      selectedClasse?.classe_name ?? "",
      [selectedSubject?.subject_title ?? "", `Trim ${selectedTerm}`, periodFilenameSegment],
      "xlsx",
    );
    // Always the full roster, never filteredRoster - matches every other manager's "export ignores
    // the active search filter" convention. The mark cell is re-parsed to a plain Number rather than
    // exported as the displayed "XX.YY" string, so re-importing the same file round-trips exactly
    // and a whole mark doesn't carry a misleading ".00".
    exportRowsToXlsx(
      filename,
      [
        { header: t.exportMarksColIndex, accessor: (_row: Student, index: number) => index + 1 },
        { header: t.exportMarksColStudId, accessor: (row: Student) => row.stud_id },
        { header: t.exportMarksColMatricule, accessor: (row: Student) => row.matricule ?? "" },
        {
          header: t.exportMarksColName,
          accessor: (row: Student) => `${row.name} ${row.surname ?? ""}`.trim(),
        },
        {
          header: t.exportMarksColMark,
          accessor: (row: Student) => {
            const entry = marks.get(row.stud_id);
            return entry && !entry.isEmpty && entry.value.trim() !== "" ? Number(entry.value) : "";
          },
        },
      ],
      roster,
    );
  };

  const handleImportMarksFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || selectedSubjectId === null || (isApc && selectedCompetenceId === null)) {
      return;
    }

    setIsSaving(true);
    const parsed = await parseMarkImportFile(file, roster);
    setIsSaving(false);
    if (!parsed.status) {
      switch (parsed.error.type) {
        case "unsupportedExtension":
          showToast(t.importMarksUnsupportedExtension, { type: "danger" });
          break;
        case "emptyFile":
          showToast(t.importMarksEmptyFile, { type: "danger" });
          break;
        case "unknownMatricule":
          showToast(t.importMarksUnknownMatricule(parsed.error.row, parsed.error.matricule), {
            type: "danger",
          });
          break;
        case "invalidMark":
          showToast(t.importMarksInvalidMark(parsed.error.row, parsed.error.matricule), {
            type: "danger",
          });
          break;
      }
      return;
    }

    const periodLabel = isApc
      ? `${t.termInfoLabel} ${selectedTerm} - ${t.competenceInfoLabel} ${selectedCompetence?.competence_text ?? ""}`
      : `${t.termInfoLabel} ${selectedTerm} - ${t.sequenceInfoLabel} ${selectedSequence}`;
    const confirmed = await confirm(
      t.importMarksConfirm(selectedSubject?.subject_title ?? "", periodLabel),
      { danger: true, confirmLabel: t.importMarksConfirmBtn },
    );
    if (!confirmed) {
      return;
    }

    setIsSaving(true);
    const result = await saveRows(
      parsed.marks.map((m) => ({ stud_id: m.stud_id, mark: m.mark, isEmpty: m.isEmpty })),
    );
    setIsSaving(false);
    showToast(result.status ? t.importMarksSuccess(parsed.marks.length) : t.importMarksFailure, {
      type: result.status ? "info" : "danger",
    });
    if (result.status) {
      await loadMarks();
      loadFillRates();
    }
  };

  // "Scan a handwritten sheet" (non-APC only): step 1 runs the OCR on the photo and opens
  // MarkSheetScanDialog; step 2 (handleScanValidate) imports the ticked sequences. Note1..Note6 on the
  // paper sheet are dbsequence 1..6, so a column index is used as the dbsequence directly.
  const handleScanFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || selectedSubjectId === null) {
      return;
    }
    if (isApc && competences.length === 0) {
      showToast(scanT.noCompetenceOnSheet, { type: "warning" });
      return;
    }
    setIsScanning(true);
    try {
      const result = await recognizeMarkSheet(
        file,
        roster.map((s) => ({ stud_id: s.stud_id, label: `${s.name} ${s.surname ?? ""}`.trim() })),
        isApc ? APC_OCR_COLUMNS : NON_APC_OCR_COLUMNS,
        (progress) =>
          setScanProgress(
            progress.phase === "cells"
              ? { current: progress.done, total: progress.total, label: scanT.progressCells(progress.done, progress.total) }
              : { current: 0, total: 0, label: progress.phase === "loading" ? scanT.progressLoading : scanT.progressLayout },
          ),
      );
      if (result.size === 0) {
        showToast(scanT.nothingDetected, { type: "warning" });
        return;
      }
      setScanResult(result);
      setScanKey((k) => k + 1);
      setIsScanDialogOpen(true);
    } catch (error) {
      console.error(`MarkEntryManager.handleScanFileChange(): Error: ${error}`);
      const message =
        error instanceof MarkSheetOcrError
          ? { unreadableImage: scanT.errorUnreadableImage, noHeaders: scanT.errorNoHeaders, noRows: scanT.errorNoRows }[error.code]
          : scanT.errorGeneric;
      showToast(message, { type: "danger" });
    } finally {
      setIsScanning(false);
      setScanProgress(null);
    }
  };

  // Copies every student's mark of the current subject+term from one sequence (non-APC, ids 1/2)
  // or competence (APC, subject_competence_id) to another. Only students with a real source mark
  // are written (an empty source never erases an existing target mark).
  const handleCopyMarks = async (sourceId: number, targetId: number) => {
    setIsCopyDialogOpen(false);
    if (selectedClasseId === null || selectedSubjectId === null) {
      return;
    }
    const labelOf = (id: number): string =>
      isApc
        ? copyT.competenceLabel(
            competences.findIndex((c) => c.subject_competence_id === id) + 1,
            competences.find((c) => c.subject_competence_id === id)?.competence_text ?? "",
          )
        : copyT.sequenceLabel(id);
    // Same lock key as the entry screen: APC = term id, non-APC = dbsequence of the target.
    const targetLockSeq = isApc ? selectedTerm : computeDbSequence(selectedTerm, targetId);
    if (locks.get(targetLockSeq) === true) {
      showToast(copyT.locked, { type: "warning" });
      return;
    }
    const confirmed = await confirm(
      copyT.confirm(
        selectedSubject?.subject_title ?? "",
        selectedClasse?.classe_name ?? "",
        labelOf(sourceId),
        labelOf(targetId),
      ),
      { danger: true, confirmLabel: copyT.confirmBtn },
    );
    if (!confirmed) {
      return;
    }
    setIsSaving(true);
    const sourceRows = isApc
      ? await MarkReader.fetchCompMarks(
          accessToken,
          connection,
          schoolYear,
          selectedClasseId,
          selectedSubjectId,
          selectedTerm,
          sourceId,
          { fresh: true },
        )
      : await MarkReader.fetchSeqMarks(
          accessToken,
          connection,
          schoolYear,
          selectedClasseId,
          selectedSubjectId,
          computeDbSequence(selectedTerm, sourceId),
          { fresh: true },
        );
    const rows: MarkInput[] = sourceRows
      .filter((r) => r.isEmpty !== 1)
      .map((r) => ({ stud_id: r.stud_id, mark: Number(r.mark), isEmpty: 0 }));
    if (rows.length === 0) {
      setIsSaving(false);
      showToast(copyT.nothing, { type: "warning" });
      return;
    }
    const result = isApc
      ? await MarkReader.saveCompMarks(
          accessToken,
          connection,
          schoolYear,
          selectedSubjectId,
          selectedTerm,
          targetId,
          rows,
          selectedClasseId ?? undefined,
        )
      : await MarkReader.saveSeqMarks(
          accessToken,
          connection,
          schoolYear,
          selectedSubjectId,
          computeDbSequence(selectedTerm, targetId),
          rows,
          selectedClasseId ?? undefined,
        );
    setIsSaving(false);
    showToast(result.status ? copyT.success(rows.length) : copyT.failure, {
      type: result.status ? "info" : "danger",
    });
    if (result.status) {
      await loadMarks();
      loadFillRates();
    }
  };

  const handleScanValidate = async (rowsBySeq: Map<number, ScanImportRow[]>) => {
    setIsScanDialogOpen(false);
    if (selectedSubjectId === null || rowsBySeq.size === 0) {
      return;
    }
    const seqLabels = [...rowsBySeq.keys()]
      .map((n) => (isApc ? scanT.competenceLabel(n, competences[n - 1]?.competence_text ?? "") : scanT.sequenceLabel(n)))
      .join(", ");
    const confirmed = await confirm(
      isApc
        ? scanT.confirmApc(selectedSubject?.subject_title ?? "", seqLabels, selectedClasse?.classe_name ?? "", selectedTerm)
        : scanT.confirm(selectedSubject?.subject_title ?? "", seqLabels, selectedClasse?.classe_name ?? ""),
      { danger: true, confirmLabel: scanT.confirmBtn },
    );
    if (!confirmed) {
      return;
    }
    setIsSaving(true);
    let imported = 0;
    let failed = false;
    for (const [column, rows] of rowsBySeq) {
      const markRows = rows.map((r) => ({ stud_id: r.stud_id, mark: r.mark, isEmpty: 0 }));
      // Column n of an APC sheet is the n-th competence of the subject this term (same order as the dropdown).
      const competence = isApc ? competences[column - 1] : null;
      if (isApc && !competence) {
        continue;
      }
      const result = competence
        ? await MarkReader.saveCompMarks(
            accessToken,
            connection,
            schoolYear,
            selectedSubjectId,
            selectedTerm,
            competence.subject_competence_id,
            markRows,
            selectedClasseId ?? undefined,
          )
        : await MarkReader.saveSeqMarks(
            accessToken,
            connection,
            schoolYear,
            selectedSubjectId,
            column,
            markRows,
            selectedClasseId ?? undefined,
          );
      if (result.status) {
        imported += rows.length;
      } else {
        failed = true;
      }
    }
    setIsSaving(false);
    showToast(failed ? scanT.failure : scanT.success(imported), { type: failed ? "danger" : "info" });
    if (imported > 0) {
      await loadMarks();
      loadFillRates();
    }
  };

  // "All marks" toolbox - one workbook, one sheet per subject (non-APC, current term+sequence) or
  // per (subject, competence) pair (APC, current term - APC marks have no sequence axis, but do
  // still need a competence to be a valid key, so "current term" alone isn't enough to address a
  // single sheet the way it is for non-APC). Subjects/competences with nothing to export (an APC
  // subject with zero competences this term) are simply skipped, matching apcHasNoCompetence's
  // handling elsewhere on this screen.
  const handleExportAllMarks = async () => {
    if (selectedClasseId === null || subjects.length === 0) {
      showToast(t.exportAllMarksEmpty, { type: "warning" });
      return;
    }
    const classeId = selectedClasseId;
    setIsExportingAll(true);
    const usedNames = new Set<string>();
    const total = subjects.length;
    const onSubjectDone = (subject: SubjectClasseRow, _index: number, completed: number) =>
      setExportProgress({
        current: completed,
        total,
        label: t.progressLoadingData,
        overall: t.progressSubject(completed, total, subject.subject_title),
      });
    let sheets: MarksSheet[];
    if (isApc) {
      const perSubject = await mapWithConcurrency(
        subjects,
        DEFAULT_REPORT_CONCURRENCY,
        async (subject) => {
          const subjectCompetences = await SubjectReader.fetchCompetences(
            accessToken,
            connection,
            schoolYear,
            section,
            classeId,
            subject.subject_id,
            selectedTerm,
          );
          return Promise.all(
            subjectCompetences.map(async (comp) => {
              const rows = await MarkReader.fetchCompMarks(
                accessToken,
                connection,
                schoolYear,
                classeId,
                subject.subject_id,
                selectedTerm,
                comp.subject_competence_id,
              );
              return {
                sheetName: buildUniqueSheetName(
                  `${subject.subject_title} - ${comp.competence_text}`,
                  usedNames,
                ),
                marksByStudId: new Map(rows.map((r) => [r.stud_id, r])),
              };
            }),
          );
        },
        onSubjectDone,
      );
      sheets = perSubject.flat();
    } else {
      sheets = await mapWithConcurrency(
        subjects,
        DEFAULT_REPORT_CONCURRENCY,
        async (subject) => {
          const rows = await MarkReader.fetchSeqMarks(
            accessToken,
            connection,
            schoolYear,
            classeId,
            subject.subject_id,
            dbsequence,
          );
          return {
            sheetName: buildUniqueSheetName(subject.subject_title, usedNames),
            marksByStudId: new Map(rows.map((r) => [r.stud_id, r])),
          };
        },
        onSubjectDone,
      );
    }
    setExportProgress({ current: total, total, label: t.progressGeneratingDocument });
    const filename = buildTimestampedFilename(
      selectedClasse?.classe_name ?? "",
      isApc ? [`Trim ${selectedTerm}`] : [`Trim ${selectedTerm}`, `Seq ${selectedSequence}`],
      "xlsx",
    );
    await exportMarksWorkbookToXlsx(filename, roster, sheets, {
      index: t.exportMarksColIndex,
      studId: t.exportMarksColStudId,
      matricule: t.exportMarksColMatricule,
      name: t.exportMarksColName,
      mark: t.exportMarksColMark,
    });
    setIsExportingAll(false);
    setExportProgress(null);
  };

  // "Notes trim N" report - a single PDF spanning EVERY classe of the current section (not just the
  // selected one, unlike every other export on this screen) for the current term, one page-per-block
  // table per (classe, subject): NOTE1/NOTE2 columns for non-APC classes (the term's two sequences),
  // one "Comp. N" column per subject-competence for APC classes (the competence's own wording is
  // deliberately not used as the header, since it can be paragraph-length - see
  // exportAllMarksReport.ts). Same "whole scope, not just what's on screen" precedent as
  // EffectifsManager's report. Fetches each classe's own subjects/roster independently (not the
  // single-selected-classe `subjects`/`roster` state above), and classes with an empty roster or APC
  // subjects with zero competences this term are skipped entirely rather than emitting an empty block.
  const handleExportAllClassesMarks = async () => {
    if (classes.length === 0) {
      showToast(t.exportAllClassesMarksEmpty, { type: "warning" });
      return;
    }
    setIsExportingReport(true);
    const total = classes.length;
    const perClasse = await mapWithConcurrency(
      classes,
      DEFAULT_REPORT_CONCURRENCY,
      async (classe): Promise<AllMarksReportBlock[]> => {
        const classeIsApc = isLevelApc(classe.level);
        const [subjectList, rosterList] = await Promise.all([
          SubjectReader.fetchSubjectsOfClasse(
            accessToken,
            connection,
            schoolYear,
            section,
            classe.classe_id,
          ),
          StudentReader.fetchStudentsOfClasse(accessToken, connection, schoolYear, classe.classe_id),
        ]);
        if (rosterList.length === 0) {
          return [];
        }
        const nameByStudId = new Map(
          rosterList.map((s) => [s.stud_id, `${s.name} ${s.surname ?? ""}`.trim()]),
        );

        if (classeIsApc) {
          const subjectBlocks = await Promise.all(
            subjectList.map(async (subject): Promise<AllMarksReportBlock | null> => {
              const subjectCompetences = await SubjectReader.fetchCompetences(
                accessToken,
                connection,
                schoolYear,
                section,
                classe.classe_id,
                subject.subject_id,
                selectedTerm,
              );
              if (subjectCompetences.length === 0) {
                return null;
              }
              const marksPerCompetence = await Promise.all(
                subjectCompetences.map((comp) =>
                  MarkReader.fetchCompMarks(
                    accessToken,
                    connection,
                    schoolYear,
                    classe.classe_id,
                    subject.subject_id,
                    selectedTerm,
                    comp.subject_competence_id,
                  ),
                ),
              );
              const marksByStudIdPerCompetence = marksPerCompetence.map(
                (rows) => new Map(rows.map((r) => [r.stud_id, r])),
              );
              const rows: AllMarksReportRow[] = rosterList.map((student) => ({
                studId: student.stud_id,
                name: nameByStudId.get(student.stud_id) ?? "",
                values: marksByStudIdPerCompetence.map((m) =>
                  formatReportMarkValue(m.get(student.stud_id)),
                ),
              }));
              return {
                classeName: classe.classe_name,
                subjectTitle: subject.subject_title,
                columnHeaders: subjectCompetences.map((_, index) => `Comp. ${index + 1}`),
                rows,
              };
            }),
          );
          return subjectBlocks.filter((block): block is AllMarksReportBlock => block !== null);
        }

        const dbseq1 = computeDbSequence(selectedTerm, 1);
        const dbseq2 = computeDbSequence(selectedTerm, 2);
        return Promise.all(
          subjectList.map(async (subject): Promise<AllMarksReportBlock> => {
            const [seq1Rows, seq2Rows] = await Promise.all([
              MarkReader.fetchSeqMarks(
                accessToken,
                connection,
                schoolYear,
                classe.classe_id,
                subject.subject_id,
                dbseq1,
              ),
              MarkReader.fetchSeqMarks(
                accessToken,
                connection,
                schoolYear,
                classe.classe_id,
                subject.subject_id,
                dbseq2,
              ),
            ]);
            const seq1ByStudId = new Map(seq1Rows.map((r) => [r.stud_id, r]));
            const seq2ByStudId = new Map(seq2Rows.map((r) => [r.stud_id, r]));
            const rows: AllMarksReportRow[] = rosterList.map((student) => ({
              studId: student.stud_id,
              name: nameByStudId.get(student.stud_id) ?? "",
              values: [
                formatReportMarkValue(seq1ByStudId.get(student.stud_id)),
                formatReportMarkValue(seq2ByStudId.get(student.stud_id)),
              ],
            }));
            return {
              classeName: classe.classe_name,
              subjectTitle: subject.subject_title,
              columnHeaders: NON_APC_COLUMN_HEADERS,
              rows,
            };
          }),
        );
      },
      (classe, _index, completed) =>
        setExportProgress({
          current: completed,
          total,
          label: t.progressLoadingData,
          overall: t.progressClasse(completed, total, classe.classe_name),
        }),
    );
    const blocks = perClasse.flat();

    if (blocks.length === 0) {
      setIsExportingReport(false);
      setExportProgress(null);
      showToast(t.exportAllClassesMarksEmpty, { type: "warning" });
      return;
    }

    setExportProgress({ current: total, total, label: t.progressGeneratingDocument });
    const filename = buildTimestampedFilename(
      `Notes trim ${selectedTerm}`,
      [`Section ${capitalizeSectionName(section)}`],
      "pdf",
    );
    await exportAllMarksReportToPdf(schoolYear, selectedTerm, blocks, schoolHeader, filename);
    setIsExportingReport(false);
    setExportProgress(null);
  };

  const handleExportFillRatePdf = async () => {
    const classeName = selectedClasse?.classe_name ?? "";
    await exportRowsToPdf(
      t.fillRatePdfTitle(classeName),
      buildTimestampedFilename(t.fillRatePdfTitle(classeName), [], "pdf"),
      [
        { header: t.fillRatePdfColIndex, accessor: (_row: SubjectClasseRow, index: number) => index + 1 },
        { header: t.fillRatePdfColSubject, accessor: (row: SubjectClasseRow) => row.subject_title },
        {
          header: t.fillRatePdfColRate,
          accessor: (row: SubjectClasseRow) => {
            const rate = subjectFillRates.get(row.subject_id);
            return rate === null || rate === undefined ? "…" : rate.toFixed(1);
          },
        },
      ],
      subjects,
      schoolHeader,
      true,
      true,
      [
        `Année scolaire: ${schoolYear}  -  Section: ${capitalizeSectionName(section)}  -  Trimestre ${selectedTerm}${
          isApc ? "" : `  -  Séquence ${selectedSequence}`
        }`,
        ...(isApc && selectedCompetence ? [`Compétence: ${selectedCompetence.competence_text}`] : []),
      ],
      "portrait",
      "below",
    );
  };

  return (
    <div className="page-shell-wide pb-32">
      {isScanning && <LoadingOverlay progress={scanProgress} />}
      {(isSaving || isExportingAll || isExportingReport) && (
        <LoadingOverlay progress={isExportingAll || isExportingReport ? exportProgress : null} />
      )}
      <div className="page-header">
        <h1 className="page-title">{t.title}</h1>
        <CloseButton />
      </div>

      {isLoadingClasses ? (
        <div
          className="surface-card p-4 md:p-6 mb-6 flex flex-col gap-4"
          aria-hidden="true"
        >
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="skeleton h-8 w-48 rounded-lg"></div>
            <div className="skeleton h-8 w-48 rounded-lg"></div>
            <div className="skeleton h-8 w-36 rounded-lg"></div>
            <div className="skeleton h-8 w-56 rounded-lg"></div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="skeleton h-8 w-8 rounded-lg"></div>
            ))}
          </div>
        </div>
      ) : classes.length === 0 ? (
        <p className="empty-state">{t.emptyClasses}</p>
      ) : (
        <>
          <div className="surface-card p-4 md:p-6 mb-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="flex items-center gap-2">
                <label className="font-medium">{t.classeLabel}</label>
                <select
                  className="select w-48"
                  title={t.classeSelectTooltip}
                  value={selectedClasseId ?? ""}
                  onChange={(e) => setSelectedClasseId(Number(e.target.value))}
                >
                  {classes.map((c) => (
                    <option key={c.classe_id} value={c.classe_id}>
                      {c.classe_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label className="font-medium">{t.subjectLabel}</label>
                <select
                  className="select w-48"
                  title={t.subjectSelectTooltip}
                  disabled={isLoadingSubjects || subjects.length === 0}
                  value={selectedSubjectId ?? ""}
                  onChange={(e) => setSelectedSubjectId(Number(e.target.value))}
                >
                  {subjects.map((s) => (
                    <option key={s.subject_id} value={s.subject_id}>
                      {s.subject_title}
                    </option>
                  ))}
                </select>
              </div>

              {canLockSequence && (
                <button
                  type="button"
                  className={`btn btn-sm gap-2 ${isLocked ? "btn-error" : "btn-neutral"}`}
                  onClick={handleToggleLock}
                >
                  {isLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  {isLocked ? t.unlockBtn : t.lockBtn}
                </button>
              )}

              <div className="flex items-center gap-2">
                <label className="font-medium">{t.termLabel}</label>
                <select
                  className="select w-36"
                  title={t.termSelectTooltip}
                  value={selectedTerm}
                  onChange={(e) => setSelectedTerm(Number(e.target.value))}
                >
                  {TERMS.map((term) => (
                    <option key={term} value={term}>
                      {t.term(term)}
                    </option>
                  ))}
                </select>
              </div>

              {isApc ? (
                <div className="flex flex-col items-start gap-1">
                  <label className="font-medium">{t.competenceLabel}</label>
                  <select
                    className="select w-full sm:w-64"
                    title={t.competenceSelectTooltip}
                    disabled={isLoadingCompetences || competences.length === 0}
                    value={selectedCompetenceId ?? ""}
                    onChange={(e) => setSelectedCompetenceId(Number(e.target.value))}
                  >
                    {competences.map((c) => (
                      <option key={c.subject_competence_id} value={c.subject_competence_id}>
                        {c.competence_text.length > 40
                          ? `${c.competence_text.slice(0, 40)}…`
                          : c.competence_text}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <label className="font-medium">{t.sequenceLabel}</label>
                  <select
                    className="select w-36"
                    title={t.sequenceSelectTooltip}
                    value={selectedSequence}
                    onChange={(e) => setSelectedSequence(Number(e.target.value))}
                  >
                    {SEQUENCES.map((seq) => (
                      <option key={seq} value={seq}>
                        {t.sequence(seq)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder={t.filterPlaceholder}
                title={t.searchTooltip}
                className="w-56"
              />

              <div className="flex items-center gap-2">
                <label className="font-medium hidden sm:inline">{t.entryModeLabel}</label>
                <div className="join">
                  <button
                    type="button"
                    className={`btn btn-sm join-item ${entryMode === "manual" ? "btn-primary" : "btn-neutral"}`}
                    onClick={() => setEntryMode("manual")}
                  >
                    {t.entryModeManual}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm join-item ${entryMode === "voice" ? "btn-primary" : "btn-neutral"}`}
                    onClick={() => setEntryMode("voice")}
                  >
                    {t.entryModeVoice}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={importFileInputRef}
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                title={t.importMarksTooltip}
                onChange={handleImportMarksFileChange}
              />
              <div className="tooltip" data-tip={t.exportMarksTooltip}>
                <button
                  type="button"
                  className="btn btn-neutral btn-sm gap-2"
                  disabled={selectedSubjectId === null || roster.length === 0}
                  onClick={handleExportMarks}
                >
                  <FileDown className="w-4 h-4" />
                </button>
              </div>
              <div
                className="tooltip"
                data-tip={isApc ? t.exportAllMarksTooltipApc : t.exportAllMarksTooltip}
              >
                <button
                  type="button"
                  className="btn btn-neutral btn-sm gap-2"
                  disabled={subjects.length === 0 || roster.length === 0 || isExportingAll}
                  onClick={handleExportAllMarks}
                >
                  <FileSpreadsheet className="w-4 h-4" />
                </button>
              </div>
              <div className="tooltip" data-tip={t.exportAllClassesMarksTooltip}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm gap-2"
                  disabled={classes.length === 0 || isExportingReport}
                  onClick={handleExportAllClassesMarks}
                >
                  <FileText className="w-4 h-4" />
                </button>
              </div>
              <div className="tooltip" data-tip={t.importMarksTooltip}>
                <button
                  type="button"
                  className="btn btn-neutral btn-sm gap-2"
                  disabled={
                    selectedSubjectId === null ||
                    isLocked ||
                    (isApc && selectedCompetenceId === null)
                  }
                  onClick={() => importFileInputRef.current?.click()}
                >
                  <Upload className="w-4 h-4" />
                </button>
              </div>
              {(
                <>
                  <input
                    ref={scanFileInputRef}
                    type="file"
                    accept="image/*"
                    // Phone/tablet (native app or touch browser): open the camera straight away to scan the sheet;
                    // on a desktop the attribute is omitted so the user picks an image file.
                    capture={isTouchDevice ? "environment" : undefined}
                    className="hidden"
                    onChange={handleScanFileChange}
                  />
                  <div className="tooltip" data-tip={scanT.scanTooltip}>
                    <button
                      type="button"
                      className="btn btn-neutral btn-sm gap-2"
                      disabled={
                        selectedSubjectId === null ||
                        roster.length === 0 ||
                        isScanning ||
                        (isApc && competences.length === 0)
                      }
                      onClick={() => scanFileInputRef.current?.click()}
                    >
                      <Camera className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}
              <div className="tooltip" data-tip={copyT.tooltip}>
                <button
                  type="button"
                  className="btn btn-neutral btn-sm gap-2"
                  disabled={
                    selectedSubjectId === null ||
                    roster.length === 0 ||
                    isSaving ||
                    (isApc && competences.length < 2)
                  }
                  onClick={() => setIsCopyDialogOpen(true)}
                >
                  <Copy className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                className="btn btn-neutral btn-sm gap-2"
                onClick={() => {
                  loadMarks();
                  loadFillRates();
                }}
              >
                <RefreshCw className="w-4 h-4" />
                {t.refreshBtn}
              </button>
            </div>
          </div>

          {!isLoadingSubjects && subjects.length === 0 && (
            <p className="empty-state">{t.emptySubjects}</p>
          )}

          {selectedSubjectId !== null && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4 bg-base-200/50 rounded-xl px-4 py-3">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="font-medium">
                    {t.classeInfo(selectedClasse?.classe_name ?? "", subjects.length)}
                  </span>
                  <span className="flex items-center gap-1">
                    {t.subjectInfoLabel}
                    <span className="tooltip" data-tip={selectedSubject?.subject_title ?? ""}>
                      <Eye className="w-4 h-4" />
                    </span>
                  </span>
                  <span>
                    {t.termInfoLabel} <strong>{selectedTerm}</strong>
                  </span>
                  {isApc ? (
                    <span className="flex items-center gap-1">
                      {t.competenceInfoLabel}
                      <span
                        className="tooltip"
                        data-tip={selectedCompetence?.competence_text ?? ""}
                      >
                        <Eye className="w-4 h-4" />
                      </span>
                    </span>
                  ) : (
                    <span>
                      {t.sequenceInfoLabel} <strong>{selectedSequence}</strong>
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <span>
                    {t.fillRateLabel} <strong>{currentFillRate.toFixed(1)}</strong>
                  </span>
                  <span>
                    {t.totalCountLabel} <strong>{roster.length}</strong>
                  </span>
                </div>
              </div>

              {apcHasNoCompetence ? (
                <p className="text-warning mb-4">{t.noCompetenceCannotEnterMarks}</p>
              ) : (
                <>
                  {isLocked && (
                    <p className="text-warning mb-4">
                      {isApc ? t.lockedHintTerm : t.lockedHint}
                    </p>
                  )}

                  {entryMode === "voice" && (
                    <VoiceMarkToolbox
                      t={t}
                      language={language}
                      roster={filteredRoster}
                      getMarkValue={getMarkValue}
                      isLocked={isLocked}
                      onConfirm={handleVoiceConfirm}
                    />
                  )}

                  <div className="flex flex-col lg:flex-row gap-6">
                    <div className="flex-1 surface-card overflow-hidden">
                      {isLoadingRoster || isLoadingMarks ? (
                        <TableSkeleton rows={8} columns={3} showToolbar={false} card={false} />
                      ) : (
                        <div className="overflow-x-auto">
                        <table className="table table-zebra data-table">
                          <thead>
                            <tr>
                              <th>{t.tableHeaderIndex}</th>
                              <th>{t.tableHeaderName} ↑</th>
                              <th>{t.tableHeaderMark}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredRoster.map((student, index) => {
                              const entry = marks.get(student.stud_id) ?? {
                                value: "",
                                isEmpty: true,
                                dirty: false,
                              };
                              return (
                                <tr key={student.stud_id}>
                                  <td>{index + 1}</td>
                                  <td>
                                    {student.name} {student.surname ?? ""}
                                  </td>
                                  <td>
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className="input input-sm w-20"
                                      disabled={isLocked}
                                      value={entry.value}
                                      ref={(el) => {
                                        if (el) {
                                          markInputRefs.current.set(student.stud_id, el);
                                        } else {
                                          markInputRefs.current.delete(student.stud_id);
                                        }
                                      }}
                                      onChange={(e) =>
                                        handleMarkChange(student.stud_id, e.target.value)
                                      }
                                      onBlur={() => handleMarkBlur(student.stud_id)}
                                      onKeyDown={(e) => handleMarkKeyDown(e, index)}
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                            {roster.length === 0 && (
                              <tr>
                                <td colSpan={3}>
                                  <p className="empty-state">{t.emptyRoster}</p>
                                </td>
                              </tr>
                            )}
                            {roster.length > 0 && filteredRoster.length === 0 && (
                              <tr>
                                <td colSpan={3}>
                                  <p className="empty-state">{t.noSearchResults}</p>
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                        </div>
                      )}
                    </div>

                    <aside className="lg:w-72 shrink-0 surface-card p-4">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <h2 className="font-medium">
                          {t.fillRatePanelTitle(selectedClasse?.classe_name ?? "")}
                        </h2>
                        <div className="flex gap-1 shrink-0">
                          <div className="tooltip" data-tip={t.exportFillRatePdfTooltip}>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs btn-circle"
                              disabled={subjects.length === 0}
                              onClick={handleExportFillRatePdf}
                            >
                              <Download className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="tooltip" data-tip={t.visualizeFillRateTooltip}>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs btn-circle"
                              disabled={subjects.length === 0}
                              onClick={() => setIsChartDialogOpen(true)}
                            >
                              <BarChart3 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                      <ul className="space-y-1">
                        {subjects.map((subject, index) => {
                          const rate = subjectFillRates.get(subject.subject_id);
                          return (
                            <li key={subject.subject_id} className="flex justify-between gap-2">
                              <span>
                                {index + 1} - {subject.subject_title}
                              </span>
                              <strong
                                className={
                                  rate !== null && rate !== undefined && rate < 100
                                    ? "text-error"
                                    : ""
                                }
                              >
                                {rate === null || rate === undefined ? "…" : rate.toFixed(1)}
                              </strong>
                            </li>
                          );
                        })}
                      </ul>
                    </aside>
                  </div>

                  <div className="fixed bottom-[calc(2rem+var(--safe-bottom))] left-1/2 -translate-x-1/2 flex gap-8 z-10">
                    <div className="tooltip" data-tip={t.clearAllTooltip}>
                      <button
                        type="button"
                        className="btn btn-circle btn-error"
                        disabled={isLocked || isSaving || filteredRoster.length === 0}
                        onClick={handleClearAll}
                      >
                        <Eraser className="w-5 h-5" />
                      </button>
                    </div>
                    <div className="tooltip" data-tip={t.saveTooltip}>
                      <button
                        type="button"
                        className="btn btn-circle btn-primary"
                        disabled={isLocked || isSaving}
                        onClick={handleSave}
                      >
                        <Save className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}

      <CopyMarksDialog
        open={isCopyDialogOpen}
        isApc={isApc}
        options={
          isApc
            ? competences.map((c, i) => ({
                id: c.subject_competence_id,
                label: copyT.competenceLabel(i + 1, c.competence_text),
              }))
            : [1, 2].map((n) => ({ id: n, label: copyT.sequenceLabel(n) }))
        }
        onClose={() => setIsCopyDialogOpen(false)}
        onValidate={handleCopyMarks}
      />

      {scanResult && (
        <MarkSheetScanDialog
          key={scanKey}
          isOpen={isScanDialogOpen}
          onClose={() => setIsScanDialogOpen(false)}
          subjectTitle={selectedSubject?.subject_title ?? ""}
          result={scanResult}
          roster={roster}
          columns={Array.from({ length: isApc ? Math.min(APC_OCR_COLUMNS, competences.length) : NON_APC_OCR_COLUMNS }, (_, i) => i + 1)}
          isApc={isApc}
          competenceTexts={competences.map((c) => c.competence_text)}
          lockedSeqs={
            isApc
              ? new Set(locks.get(selectedTerm) === true ? [1, 2, 3] : [])
              : new Set([1, 2, 3, 4, 5, 6].filter((seq) => locks.get(seq) === true))
          }
          onValidate={handleScanValidate}
        />
      )}

      <FillRateChartDialog
        isOpen={isChartDialogOpen}
        onClose={() => setIsChartDialogOpen(false)}
        title={t.fillRateChartTitle(selectedClasse?.classe_name ?? "")}
        entries={subjects.map((s) => ({
          id: s.subject_id,
          label: s.subject_title,
          rate: subjectFillRates.get(s.subject_id) ?? null,
        }))}
      />
    </div>
  );
};

export default MarkEntryManager;
