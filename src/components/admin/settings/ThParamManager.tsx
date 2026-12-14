import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { HelpCircle, Save, X } from "lucide-react";
import { useAuth } from "../../../auth/useAuth";
import { useToast } from "../../../toast/useToast";
import { useLanguage } from "../../../i18n/useLanguage";
import { thParamManagerTranslations } from "../../../i18n/translations";
import { ThParamReader } from "../../../dbmanger/ThParamReader";
import FormSkeleton from "../../sharedcomp/skeletons/FormSkeleton";
import LoadingOverlay from "../../sharedcomp/LoadingOverlay";
import CloseButton from "../../sharedcomp/CloseButton";

const DEFAULT_A1 = 12;
const DEFAULT_B1 = 14.5;
const DEFAULT_B2 = 16;
const DEFAULT_SEUIL_ABS = 10;
const DEFAULT_VAL1 = 2;
const MIN_AVG = 0;
const MAX_AVG = 20;
const B3 = 20; // constant, not editable
const MAX_SEUIL_ABS = 100;

// "Paramètres du tableau d'honneur" - three average intervals [a1,b1[ (honor roll), [a2,b2[
// (encouragement), [a3,b3] (félicitations) with b1 = a2 and b2 = a3 (typing one copies it into its
// twin), b3 = 20 fixed. Stored as thparam.lb_default = a1, thparam.lb = b1 = a2, thparam.ub = b2 = a3.
// Values are kept as strings while typing so partial input ("1", "14.") stays editable; every
// condition (0 <= x <= 20, a1 <= b1, a2 <= b2, a3 <= b3) is re-checked live and offending fields turn red.
const toNum = (s: string): number => (s.trim() === "" ? NaN : Number(s));
const inRange = (n: number): boolean => Number.isFinite(n) && n >= MIN_AVG && n <= MAX_AVG;

const ThParamManager = () => {
  const { connection, schoolYear, accessToken } = useAuth();
  const showToast = useToast();
  const navigate = useNavigate();
  const [language] = useLanguage();
  const t = thParamManagerTranslations[language];

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [a1, setA1] = useState(String(DEFAULT_A1));
  const [b1, setB1] = useState(String(DEFAULT_B1)); // also a2
  const [b2, setB2] = useState(String(DEFAULT_B2)); // also a3
  const [seuilAbs, setSeuilAbs] = useState(DEFAULT_SEUIL_ABS);
  const [val1, setVal1] = useState(DEFAULT_VAL1);

  const nA1 = toNum(a1);
  const nB1 = toNum(b1);
  const nB2 = toNum(b2);
  const a1B1Broken = Number.isFinite(nA1) && Number.isFinite(nB1) && nA1 > nB1;
  const b1B2Broken = Number.isFinite(nB1) && Number.isFinite(nB2) && nB1 > nB2;
  const a1Invalid = !inRange(nA1) || a1B1Broken;
  const b1Invalid = !inRange(nB1) || a1B1Broken || b1B2Broken; // b1 and a2 share this state
  const b2Invalid = !inRange(nB2) || b1B2Broken; // b2 and a3 share this state
  const hasError = a1Invalid || b1Invalid || b2Invalid;

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      const param = await ThParamReader.fetchThParamOfYear(accessToken, connection, schoolYear);
      if (param) {
        setA1(String(param.lb_default));
        setB1(String(param.lb));
        setB2(String(param.ub));
        setSeuilAbs(param.seuil_abs);
        setVal1(param.val1);
      } else {
        setA1(String(DEFAULT_A1));
        setB1(String(DEFAULT_B1));
        setB2(String(DEFAULT_B2));
        setSeuilAbs(DEFAULT_SEUIL_ABS);
        setVal1(DEFAULT_VAL1);
      }
      setIsLoading(false);
    };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, schoolYear]);

  const handleSave = async () => {
    if (hasError) {
      showToast(t.fixErrors, { type: "warning" });
      return;
    }
    setIsSaving(true);
    const result = await ThParamReader.saveThParam(
      accessToken,
      connection,
      schoolYear,
      nA1,
      nB1,
      nB2,
      seuilAbs,
      val1,
    );
    setIsSaving(false);

    showToast(result.status ? t.saveSuccess : t.saveFailure, {
      type: result.status ? "info" : "danger",
    });
  };

  const field = (
    name: string,
    value: string,
    onChange: (v: string) => void,
    invalid: boolean,
    disabled = false,
  ) => (
    <label className="form-control w-24">
      <span className="text-xs opacity-60">{name}</span>
      <input
        type="number"
        className={`input input-bordered input-sm w-full ${invalid ? "input-error" : ""}`}
        min={MIN_AVG}
        max={MAX_AVG}
        step={0.25}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );

  const row = (
    label: string,
    left: React.ReactNode,
    right: React.ReactNode,
    closing: string,
    help: string,
  ) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-full sm:w-64">{label}</span>
      <span className="text-2xl opacity-60">[</span>
      {left}
      <span className="opacity-60">-</span>
      {right}
      <span className="text-2xl opacity-60">{closing}</span>
      <button
        type="button"
        className="btn btn-ghost btn-circle btn-sm"
        aria-label={t.helpAria}
        onClick={() => showToast(help, { type: "info" })}
      >
        <HelpCircle className="w-5 h-5" />
      </button>
    </div>
  );

  const show = (s: string): string => (Number.isFinite(toNum(s)) ? String(toNum(s)) : "?");

  return (
    <div className="page-shell flex flex-col items-center">
      {isSaving && <LoadingOverlay />}
      <div className="page-header w-full max-w-2xl">
        <h1 className="page-title">{t.title}</h1>
        <CloseButton />
      </div>

      {isLoading ? (
        <FormSkeleton fields={4} className="w-full max-w-2xl" />
      ) : (
        <div className="w-full max-w-2xl surface-card p-6 md:p-8 flex flex-col gap-6">
          <p className="text-sm opacity-70">{t.description}</p>

          <div className="flex flex-col gap-4">
            <p className="font-semibold text-primary">{t.intervalsTitle}</p>
            {row(
              t.honorRowLabel,
              field("a1", a1, setA1, a1Invalid),
              field("b1", b1, setB1, b1Invalid),
              "[",
              t.honorHelp(show(a1), show(b1)),
            )}
            {row(
              t.encouragementRowLabel,
              field("a2", b1, setB1, b1Invalid),
              field("b2", b2, setB2, b2Invalid),
              "[",
              t.encouragementHelp(show(b1), show(b2)),
            )}
            {row(
              t.felicitationRowLabel,
              field("a3", b2, setB2, b2Invalid),
              field("b3", String(B3), () => undefined, false, true),
              "]",
              t.felicitationHelp(show(b2), String(B3)),
            )}
          </div>

          <label className="form-control">
            <span className="label-text mb-1">{t.seuilAbsLabel}</span>
            <input
              type="number"
              className="input input-bordered w-full sm:w-1/2"
              min={0}
              max={MAX_SEUIL_ABS}
              step={1}
              title={t.seuilAbsTooltip}
              value={seuilAbs}
              onChange={(e) => {
                const raw = Number(e.target.value);
                setSeuilAbs(Math.min(Math.max(raw, 0), MAX_SEUIL_ABS));
              }}
            />
          </label>

          <div>
            <p className="font-semibold text-primary mb-2">{t.resolutionTitle}</p>
            <div className="flex flex-col gap-2">
              {[
                { v: 1, label: t.resolutionLow },
                { v: 2, label: t.resolutionMedium },
                { v: 3, label: t.resolutionHigh },
              ].map(({ v, label }) => (
                <label
                  key={v}
                  className={`flex items-center gap-3 p-3 rounded-lg cursor-pointer ${
                    val1 === v ? "bg-base-200" : ""
                  }`}
                >
                  <input
                    type="radio"
                    className="radio radio-primary"
                    checked={val1 === v}
                    onChange={() => setVal1(v)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div className="flex gap-3 justify-center mt-2">
            <button type="button" className="btn btn-primary gap-2" disabled={isSaving} onClick={handleSave}>
              <Save className="w-4 h-4" />
              {t.saveBtn}
            </button>
            <button
              type="button"
              className="btn btn-ghost gap-2"
              disabled={isSaving}
              onClick={() => navigate(-1)}
            >
              <X className="w-4 h-4" />
              {t.closeBtn}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ThParamManager;
