import type { jsPDF } from "jspdf";
import { drawPdfFooters, drawPdfLetterhead, drawPdfSignature, type SchoolHeader } from "./exportHeader";
import { computeResponsable } from "./schoolTypes";
import { saveOrShareBlob } from "./nativeFileSave";
import { buildTimestampedFilename } from "./exportData";

// "Fiche de transfert" and "Certificat de scolarité" of one student, printed from the Students
// module. Fixed fill-in-the-blank documents (bilingual FR/EN body, like exportServiceCertificates),
// built on the shared letterhead / signature / footer. The transfer sheet also carries an extract
// of the student's marks of the year (3 term averages, annual average and annual rank).

export interface TransferStudentInfo {
  fullName: string;
  matricule: string | null;
  bday: string | null;
  bplace: string | null;
  classeName: string;
  schoolYear: string;
  fatherName: string;
  motherName: string;
}

export interface TransferMarksExtract {
  // "" = no real mark for that term / the year.
  moyTrim: [string, string, string];
  moyAnnuelle: string;
  rangAnnuel: string;
}

const LEFT_X = 20;
const BLANK = "________";

const formatBirthDate = (bday: string | null): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(bday ?? "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : (bday ?? "").trim();
};

const orBlank = (value: string | null | undefined): string => (value ?? "").trim() || BLANK;

// Draws consecutive text runs on one line (normal or bold).
const drawInline = (
  doc: jsPDF,
  x: number,
  y: number,
  parts: { text: string; bold?: boolean }[],
): void => {
  let cursor = x;
  parts.forEach((part) => {
    doc.setFont("helvetica", part.bold ? "bold" : "normal");
    doc.text(part.text, cursor, y);
    cursor += doc.getTextWidth(part.text);
  });
  doc.setFont("helvetica", "normal");
};

// "FR label / EN label" stacked at the left, optional bold value at valueX with a fill-in line
// running to `lineEndX`.
const drawLabeled = (
  doc: jsPDF,
  y: number,
  fr: string,
  en: string,
  value: string | null,
  valueX: number,
  lineEndX: number,
): void => {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(fr, LEFT_X, y);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(9.5);
  doc.text(en, LEFT_X, y + 5);
  if (value !== null) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(value, valueX, y + 2);
    doc.setLineWidth(0.2);
    doc.line(valueX, y + 3.2, lineEndX, y + 3.2);
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
};

const newDoc = async () => {
  const [{ default: JsPdf }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  return { doc: new JsPdf(), autoTable };
};

export const exportScolariteCertificateToPdf = async (
  info: TransferStudentInfo,
  schoolHeader: SchoolHeader,
): Promise<void> => {
  const { doc } = await newDoc();
  const pageWidth = doc.internal.pageSize.getWidth();
  const centerX = pageWidth / 2;
  const rightX = pageWidth - LEFT_X;
  const config = schoolHeader.config;
  const responsable = computeResponsable(config?.type ?? "");

  let y = drawPdfLetterhead(doc, schoolHeader);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("CERTIFICAT DE SCOLARITE INDIVIDUEL", centerX, y + 14, { align: "center" });
  doc.setFontSize(10.5);
  doc.text("CERTIFICATE OF INDIVIDUAL SCOLARITY", centerX, y + 20, { align: "center" });
  doc.setFontSize(11);
  doc.text(`N° ${BLANK}`, centerX, y + 30, { align: "center" });
  doc.setFont("helvetica", "italic");
  doc.setFontSize(10);
  doc.text(`Année Scolaire: ${info.schoolYear}`, centerX, y + 36, { align: "center" });

  y += 54;
  drawLabeled(doc, y, "Je soussigné,", "I, the undersigned", "", LEFT_X + 42, rightX);
  y += 14;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`${responsable.fr} du ${config?.name_fr ?? ""}, certifie que :`, LEFT_X, y);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(9.5);
  doc.text(`${responsable.en} of ${config?.name_en ?? ""}, Certify`, LEFT_X, y + 5);

  y += 18;
  drawLabeled(doc, y, "L'élève :", "Student", info.fullName, 80, rightX);
  y += 14;
  drawLabeled(doc, y, "Matricule :", "Roll number", orBlank(info.matricule), 80, rightX);
  y += 14;
  drawLabeled(doc, y, "Né (e) le", "Born on", orBlank(formatBirthDate(info.bday)), 52, 112);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("à", 118, y + 2);
  doc.setFont("helvetica", "bold");
  doc.text(orBlank(info.bplace), 126, y + 2);
  doc.setLineWidth(0.2);
  doc.line(126, y + 3.2, rightX, y + 3.2);
  y += 14;
  drawLabeled(doc, y, "Fils / Fille de :", "Son / daughter", orBlank(info.fatherName), 62, rightX);
  y += 12;
  drawLabeled(doc, y, "et de :", "and", orBlank(info.motherName), 62, rightX);

  y += 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("est régulièrement inscrit (e) dans mon Etablissement en classe de", LEFT_X, y);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(9.5);
  doc.text("has been regularly registered in my", LEFT_X, y + 5);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(info.classeName, rightX, y + 2, { align: "right" });

  y += 14;
  doc.setFont("helvetica", "normal");
  doc.text("Pour l'année scolaire", LEFT_X, y);
  doc.setFont("helvetica", "italic");
  doc.setFontSize(9.5);
  doc.text("For academic year", LEFT_X, y + 5);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(info.schoolYear, rightX, y + 2, { align: "right" });

  y += 16;
  const contentWidth = rightX - LEFT_X;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  const fr = doc.splitTextToSize(
    "En foi de quoi, le présent certificat lui est délivré pour servir et valoir ce que de droit.",
    contentWidth,
  ) as string[];
  doc.text(fr, LEFT_X, y);
  y += fr.length * 5.5;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(9.5);
  const en = doc.splitTextToSize(
    "In testimony whereof, this present certificate is issued for the purpose it deserves.",
    contentWidth,
  ) as string[];
  doc.text(en, LEFT_X, y);
  y += en.length * 4.5;

  drawPdfSignature(doc, schoolHeader, y);
  drawPdfFooters(doc, schoolHeader);
  await saveOrShareBlob(
    doc.output("blob"),
    buildTimestampedFilename("Certificat de scolarité", [info.fullName], "pdf"),
  );
};

export const exportTransferSheetToPdf = async (
  info: TransferStudentInfo,
  transferToClasse: string,
  reason: string,
  marks: TransferMarksExtract,
  schoolHeader: SchoolHeader,
): Promise<void> => {
  const { doc, autoTable } = await newDoc();
  const pageWidth = doc.internal.pageSize.getWidth();
  const centerX = pageWidth / 2;
  const rightX = pageWidth - LEFT_X;
  const toClasse = `__${transferToClasse.trim() || "____"}__`;

  let y = drawPdfLetterhead(doc, schoolHeader);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(`N° ${BLANK}`, centerX, y + 14, { align: "center" });
  // Label (italic) + year (bold), measured so they never overlap and stay centered as one line.
  const yearLabel = "Année Scolaire:";
  const yearGap = 1.5;
  doc.setFontSize(10);
  doc.setFont("helvetica", "italic");
  const labelWidth = doc.getTextWidth(yearLabel);
  doc.setFont("helvetica", "bold");
  const yearX = centerX - (labelWidth + yearGap + doc.getTextWidth(info.schoolYear)) / 2;
  doc.text(info.schoolYear, yearX + labelWidth + yearGap, y + 22);
  doc.setFont("helvetica", "italic");
  doc.text(yearLabel, yearX, y + 22);

  y += 36;
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("A M./Mme", LEFT_X, y);
  doc.setLineWidth(0.2);
  doc.line(LEFT_X + 24, y + 1, rightX, y + 1);
  doc.line(LEFT_X, y + 9, rightX, y + 9);

  y += 20;
  doc.text("Objet: Demande de transfert", LEFT_X, y);
  y += 6;
  doc.text(`Pour la classe de ${toClasse}`, LEFT_X, y);

  y += 10;
  doc.setFont("helvetica", "normal");
  doc.text("Cher(e) collègue", LEFT_X + 5, y);
  y += 8;
  drawInline(doc, LEFT_X + 5, y, [{ text: "L'élève  " }, { text: info.fullName, bold: true }]);
  y += 8;
  drawInline(doc, LEFT_X, y, [
    { text: "Né(e) le  " },
    { text: orBlank(formatBirthDate(info.bday)), bold: true },
    { text: "  à  " },
    { text: orBlank(info.bplace), bold: true },
  ]);
  y += 8;
  drawInline(doc, LEFT_X, y, [
    { text: "Régulièrement inscrit (e) dans mon établissement sous le N° Mle  " },
    { text: orBlank(info.matricule), bold: true },
  ]);
  y += 8;
  drawInline(doc, LEFT_X, y, [
    { text: "en classe de  " },
    { text: info.classeName, bold: true },
    { text: "  au cours de l'année scolaire  " },
    { text: info.schoolYear, bold: true },
  ]);
  y += 8;
  drawInline(doc, LEFT_X, y, [
    { text: `sollicite son transfert dans votre établissement en classe de ${toClasse}`, bold: true },
  ]);
  y += 8;
  doc.text("pour les motifs suivants :", LEFT_X, y);
  y += 8;
  doc.setFont("helvetica", "bold");
  const reasonLines = doc.splitTextToSize(`__${reason.trim() || "____"}__`, rightX - LEFT_X) as string[];
  doc.text(reasonLines, LEFT_X, y);
  y += reasonLines.length * 5.5 + 6;

  drawInline(doc, LEFT_X, y, [{ text: "Extrait relevé de notes pour l'année scolaire" }]);
  doc.setFont("helvetica", "bold");
  doc.text(info.schoolYear, LEFT_X + 100, y);

  const avg = (value: string): string => (value ? `${value} / 20` : "-");
  autoTable(doc, {
    startY: y + 4,
    margin: { left: LEFT_X },
    tableWidth: 80,
    theme: "grid",
    head: [["Période", "Moyenne"]],
    body: [
      ["Trimestre 1", avg(marks.moyTrim[0])],
      ["Trimestre 2", avg(marks.moyTrim[1])],
      ["Trimestre 3", avg(marks.moyTrim[2])],
      ["Moyenne Annuelle", avg(marks.moyAnnuelle)],
      ["RANG ANNUEL", marks.rangAnnuel || "-"],
    ],
    styles: { lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0], fontSize: 10 },
    headStyles: { fillColor: [225, 238, 250], textColor: [0, 0, 0], halign: "center" },
    columnStyles: { 1: { halign: "center" } },
  });
  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  drawPdfSignature(doc, schoolHeader, finalY - 20);
  drawPdfFooters(doc, schoolHeader);
  await saveOrShareBlob(
    doc.output("blob"),
    buildTimestampedFilename("Fiche de transfert", [info.fullName], "pdf"),
  );
};
