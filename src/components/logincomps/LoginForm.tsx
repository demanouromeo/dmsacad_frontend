import {
  Eye,
  EyeOff,
  UsersRound,
  Cloud,
  Moon,
  Server,
  Settings,
  Sun,
  X,
  ChevronDown,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import LoginFeatureShowcase from "./LoginFeatureShowcase";
import Title from "../Title";
import React, { useEffect, useRef, useState } from "react";
import { MyReader } from "../../dbmanger/MyReader";
import { useCookies } from "react-cookie";
import Loading from "../sharedcomp/Loading";
import { useNavigate } from "react-router-dom";
import type { SchoolYear } from "../../interfaces/SchoolYear";
import { MyConstants, type BackendTarget } from "../../dbmanger/MyConstants";
import { FlagFR, FlagGB } from "../sharedcomp/Flags";
import { loginTranslations } from "../../i18n/translations";
import { useLanguage } from "../../i18n/useLanguage";
import { useTheme } from "../../theme/useTheme";
import { useAuth } from "../../auth/useAuth";
import { useToast } from "../../toast/useToast";
import { SERVER_UNREACHABLE_TOAST_GROUP } from "../../toast/toastGroups";

// Packaged Android/iOS builds, and a browser window narrowed to phone width, only ever talk to
// the remote backend - the "Local" target (http://localhost/dmsacad_backend_dev/) points at the
// developer's own XAMPP machine, unreachable from a real device or from a phone's browser either.
// Hide the Remote/Local toggle in both cases rather than showing a choice that can't work.
// Matches this app's existing sm: (640px) breakpoint convention (see e.g. MagicAssistant.tsx).
const MOBILE_WIDTH_QUERY = "(max-width: 639px)";
const isNativeApp = Capacitor.isNativePlatform();
const shouldForceRemoteOnly = () =>
  isNativeApp || window.matchMedia(MOBILE_WIDTH_QUERY).matches;

const LoginForm = () => {
  const [loginVal, setLoginVal] = useState("");
  const [passwordVal, setPasswordVal] = useState("");
  const [selectedSchool, setSelectedSchool] = useState<string>(() =>
    !shouldForceRemoteOnly() && MyConstants.getBackendTarget() === "local"
      ? MyConstants.gLocalSchoolCode
      : MyConstants.getSelectionStorage().getItem(MyConstants.SCHOOL_NAME_KEY) ||
        (shouldForceRemoteOnly() ? MyConstants.gMobileDefaultSchoolCode : ""),
  );
  const [remoteSchool, setRemoteSchool] = useState<string>(() =>
    !shouldForceRemoteOnly() && MyConstants.getBackendTarget() === "local"
      ? ""
      : MyConstants.getSelectionStorage().getItem(MyConstants.SCHOOL_NAME_KEY) ||
        (shouldForceRemoteOnly() ? MyConstants.gMobileDefaultSchoolCode : ""),
  );
  const [schoolList, setSchoolList] = useState<string[]>([]);
  const [schoolDropdownOpen, setSchoolDropdownOpen] = useState(false);
  const [schoolSearch, setSchoolSearch] = useState("");
  const schoolDropdownRef = useRef<HTMLDivElement>(null);
  const [selectedSchoolYear, setSelectedSchoolYear] = useState(
    () =>
      MyConstants.getSelectionStorage().getItem(MyConstants.SCHOOL_YEAR_KEY) ||
      (shouldForceRemoteOnly() ? MyConstants.gMobileDefaultSchoolYear : ""),
  );
  const [selectedSection, setSelectedSection] = useState(
    () =>
      MyConstants.getSelectionStorage().getItem(MyConstants.SECTION_KEY) ||
      "francophone",
  );
  const [schoolYearList, setSchoolYearList] = useState<SchoolYear[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [language, setLanguage] = useLanguage();
  const [theme, setTheme] = useTheme();
  const [backendTarget, setBackendTargetState] = useState<BackendTarget>(() =>
    shouldForceRemoteOnly() ? "remote" : MyConstants.getBackendTarget(),
  );
  const [isMobileWidth, setIsMobileWidth] = useState<boolean>(() =>
    window.matchMedia(MOBILE_WIDTH_QUERY).matches,
  );
  const hideBackendToggle = isNativeApp || isMobileWidth;
  const [, setCookie] = useCookies(["schoolName"]);
  const navigate = useNavigate();
  const t = loginTranslations[language];
  const settingsDialogRef = useRef<HTMLDialogElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const { login } = useAuth();
  const showToast = useToast();
  const missingSchool = selectedSchool === "";
  const missingSchoolYear = selectedSchoolYear === "";

  const openSettings = () => {
    settingsDialogRef.current?.showModal();
  };

  const closeSettings = () => {
    settingsDialogRef.current?.close();
  };

  const handleSettingsDialogClose = () => {
    setSchoolDropdownOpen(false);
    setSchoolSearch("");
    settingsButtonRef.current?.focus();
  };

  const loadSchools = async () => {
    const list = await MyReader.fetchSchools();
    if (list === null) {
      showToast(t.fetchSchoolsError, { type: "danger", group: SERVER_UNREACHABLE_TOAST_GROUP });
      setSchoolList([]);
    } else {
      // Alphabetical, whatever order the backend lists them in.
      setSchoolList([...list].sort((a, b) => a.localeCompare(b)));
    }
    setIsLoading(false);
  };

  const loadSchoolYears = async (connection = "") => {
    const list = await MyReader.fetchSchoolYears(connection);
    if (list === null) {
      showToast(t.fetchSchoolYearsError, { type: "danger", group: SERVER_UNREACHABLE_TOAST_GROUP });
      setSchoolYearList([]);
    } else {
      setSchoolYearList(list);
    }
  };

  const handleBackendTargetChange = (target: BackendTarget) => {
    setBackendTargetState(target);
    MyConstants.setBackendTarget(target);
    setSelectedSchoolYear("");
    setSchoolYearList([]);

    if (target === "local") {
      setRemoteSchool(selectedSchool);
      setSelectedSchool(MyConstants.gLocalSchoolCode);
      loadSchoolYears(MyConstants.gLocalSchoolCode);
    } else {
      setSelectedSchool(remoteSchool);
      loadSchools();
      if (remoteSchool) {
        loadSchoolYears(remoteSchool);
      }
    }
  };

  const selectSchool = (school: string) => {
    setSelectedSchool(school);
    setCookie("schoolName", school, { path: "/", maxAge: 604800 });

    setSelectedSchoolYear("");
    setSchoolYearList([]);
    if (school && school !== "") {
      loadSchoolYears(school);
    }

    setSchoolDropdownOpen(false);
    setSchoolSearch("");
  };

  const filteredSchoolList = schoolList.filter((school) =>
    school.toLowerCase().includes(schoolSearch.trim().toLowerCase()),
  );

  useEffect(() => {
    if (!schoolDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        schoolDropdownRef.current &&
        !schoolDropdownRef.current.contains(e.target as Node)
      ) {
        setSchoolDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [schoolDropdownOpen]);

  const handleSchoolYearChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedSchoolYear(e.target.value);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    //setCookie("schoolName", selectedSchool, { path: "/", maxAge: 604800 });
    const storage = MyConstants.getSelectionStorage();
    storage.setItem(MyConstants.SCHOOL_NAME_KEY, selectedSchool);
    storage.setItem(MyConstants.SCHOOL_YEAR_KEY, selectedSchoolYear);
    storage.setItem(MyConstants.SECTION_KEY, selectedSection);
    if (missingSchool || missingSchoolYear) {
      showToast(t.settingsPrompt(missingSchool, missingSchoolYear), {
        type: "warning",
      });
      return;
    }

    connectUser();
  };

  const connectUser = async () => {
    setLoginError("");
    setIsLoading(true);
    const success = await login(
      loginVal,
      passwordVal,
      selectedSchool,
      selectedSchoolYear,
      selectedSection,
    );
    setIsLoading(false);
    if (!success) {
      setLoginError(t.invalidCredentials);
      return;
    }
    navigate("/dashboard");
  };

  useEffect(() => {
    if (backendTarget === "local") {
      loadSchoolYears(MyConstants.gLocalSchoolCode);
      return;
    }

    setIsLoading(true);
    loadSchools();
    if (selectedSchool) {
      loadSchoolYears(selectedSchool);
    }
  }, []);

  useEffect(() => {
    const mql = window.matchMedia(MOBILE_WIDTH_QUERY);
    const handleChange = (e: MediaQueryListEvent) => setIsMobileWidth(e.matches);
    mql.addEventListener("change", handleChange);
    return () => mql.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    if (hideBackendToggle && backendTarget === "local") {
      handleBackendTargetChange("remote");
    }
    // Only needs to react to hideBackendToggle turning on; backendTarget/handleBackendTargetChange
    // are read fresh via closure and don't need to retrigger this effect on their own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hideBackendToggle]);

  return (
    <div
      className="relative min-h-screen overflow-hidden bg-base-300 px-6 max-sm:px-15 py-6 md:p-10 flex flex-col"
      id="About"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 -left-40 w-96 h-96 rounded-full bg-primary/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 -right-40 w-96 h-96 rounded-full bg-accent/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/3 right-1/4 w-72 h-72 rounded-full bg-secondary/10 blur-3xl"
      />

      {/* Keeps the flow space the toolbar used to take, now that the toolbar itself is fixed. */}
      <div aria-hidden="true" className="h-6 mb-2 shrink-0" />
      {/* Fixed (does not scroll with the page) and pushed below the Android status bar by --safe-top. */}
      <div className="fixed z-30 right-[calc(0.75rem+var(--safe-right))] top-[calc(0.5rem+var(--safe-top))] flex justify-end items-center gap-2 rounded-full bg-base-100/70 backdrop-blur px-2 py-1">
        <button
          type="button"
          aria-label={theme === "dark" ? t.themeHintToLight : t.themeHintToDark}
          title={theme === "dark" ? t.themeHintToLight : t.themeHintToDark}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          className="btn btn-xs btn-ghost btn-circle hover:text-primary"
        >
          {theme === "dark" ? (
            <Sun className="w-4 h-4" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>
        <button
          type="button"
          aria-label="Français"
          title="Français"
          onClick={() => setLanguage("fr")}
          className={`w-8 h-6 rounded-sm overflow-hidden border-2 cursor-pointer transition-colors ${
            language === "fr"
              ? "border-primary"
              : "border-transparent opacity-60 hover:opacity-100"
          }`}
        >
          <FlagFR className="w-full h-full" />
        </button>
        <button
          type="button"
          aria-label="English"
          title="English"
          onClick={() => setLanguage("en")}
          className={`w-8 h-6 rounded-sm overflow-hidden border-2 cursor-pointer transition-colors ${
            language === "en"
              ? "border-primary"
              : "border-transparent opacity-60 hover:opacity-100"
          }`}
        >
          <FlagGB className="w-full h-full" />
        </button>
        <button
          ref={settingsButtonRef}
          type="button"
          aria-label={t.settingsBtn}
          title={t.settingsBtn}
          onClick={openSettings}
          className={`btn btn-xs btn-ghost btn-circle hover:text-primary ${
            missingSchool || missingSchoolYear ? "text-warning animate-pulse" : ""
          }`}
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      {(missingSchool || missingSchoolYear) && (
        <div className="relative z-10 flex justify-end mb-2">
          <p className="text-warning text-xs text-right max-w-xs">
            {t.settingsPrompt(missingSchool, missingSchoolYear)}
          </p>
        </div>
      )}

      <div className="relative z-10 flex-1 flex flex-col justify-center">
        <Title title={t.title} />
        <div className="flex flex-wrap justify-center items-center">
          <div className="hidden md:block md:h-120 w-96">
            <LoginFeatureShowcase />
          </div>

          <form
            onSubmit={handleSubmit}
            autoComplete="off"
            className="w-full max-w-106 md:w-auto md:max-w-none"
          >
            <div className="flex items-center md:h-120 bg-base-100/95 backdrop-blur border border-base-content/10 shadow-2xl rounded-2xl md:rounded-l-none w-full md:w-95 p-6">
              <div className="w-full">
                <label className="label" htmlFor="login">
                  {t.loginLabel}
                </label>
                <label className="input w-full">
                  <input
                    type="text"
                    placeholder={t.loginPlaceholder}
                    required
                    id="login"
                    autoComplete="off"
                    value={loginVal}
                    onChange={(e) => setLoginVal(e.target.value)}
                  />
                  <UsersRound className="w-5 h-5 text-base-content/40" />
                </label>

                <label className="label mt-5" htmlFor="password">
                  {t.passwordLabel}
                </label>
                <label className="input w-full">
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder={t.passwordPlaceholder}
                    required
                    id="password"
                    autoComplete="new-password"
                    value={passwordVal}
                    onChange={(e) => setPasswordVal(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    tabIndex={-1}
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    className="text-base-content/40 hover:text-base-content cursor-pointer transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-5 h-5" />
                    ) : (
                      <Eye className="w-5 h-5" />
                    )}
                  </button>
                </label>

                <label className="label mt-5">{t.sectionLabel}</label>
                <div className="flex gap-4">
                  <label className="label gap-2">
                    <input
                      type="radio"
                      name="section"
                      className="radio radio-primary"
                      value="francophone"
                      checked={selectedSection === "francophone"}
                      onChange={(e) => setSelectedSection(e.target.value)}
                    />
                    {t.francoLabel}
                  </label>
                  <label className="label gap-2">
                    <input
                      type="radio"
                      name="section"
                      className="radio radio-primary"
                      value="anglophone"
                      checked={selectedSection === "anglophone"}
                      onChange={(e) => setSelectedSection(e.target.value)}
                    />
                    {t.anglophoneLabel}
                  </label>
                </div>

                <div className="flex justify-center mt-2">
                  {isLoading ? <Loading /> : <p></p>}
                </div>
                <button
                  className="btn btn-primary mb-4 w-full mt-6 shadow-lg shadow-primary/20"
                  type="submit"
                >
                  {t.submitBtn}
                </button>
                {loginError && (
                  <p className="text-error text-sm text-center -mt-2 mb-4">
                    {loginError}
                  </p>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>

      <dialog
        ref={settingsDialogRef}
        className="modal"
        onClose={handleSettingsDialogClose}
      >
        <div className="modal-box border border-base-content/10">
          <button
            type="button"
            aria-label={t.closeBtn}
            title={t.closeBtn}
            onClick={closeSettings}
            className="btn btn-sm btn-circle btn-ghost absolute right-2 top-2"
          >
            <X className="w-4 h-4" />
          </button>

          <h3 className="font-bold text-lg mb-4">{t.settingsTitle}</h3>

          {!hideBackendToggle && (
            <div className="flex gap-2 mb-4">
              <button
                type="button"
                aria-label="Remote server"
                title="Remote server"
                onClick={() => handleBackendTargetChange("remote")}
                className={`btn btn-sm gap-1 ${
                  backendTarget === "remote" ? "btn-primary" : "btn-ghost"
                }`}
              >
                <Cloud className="w-4 h-4" />
                {t.remoteBtn}
              </button>
              <button
                type="button"
                aria-label="Local server"
                title="Local server"
                onClick={() => handleBackendTargetChange("local")}
                className={`btn btn-sm gap-1 ${
                  backendTarget === "local" ? "btn-primary" : "btn-ghost"
                }`}
              >
                <Server className="w-4 h-4" />
                {t.localBtn}
              </button>
            </div>
          )}

          {backendTarget !== "local" && (
            <>
              <label htmlFor="schoolList" className="label mt-5">
                {t.schoolLabel}
              </label>
              <div className="relative" ref={schoolDropdownRef}>
                <button
                  type="button"
                  id="schoolList"
                  className="select w-full flex items-center justify-between"
                  onClick={() => setSchoolDropdownOpen((open) => !open)}
                >
                  <span className={selectedSchool ? "" : "opacity-50"}>
                    {selectedSchool || t.schoolLabel}
                  </span>
                  <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
                </button>
                {schoolDropdownOpen && (
                  <div className="mt-1 border border-base-content/10 rounded-box bg-base-100 shadow-lg overflow-hidden">
                    <input
                      type="text"
                      autoFocus
                      placeholder={t.schoolSearchPlaceholder}
                      className="input input-sm w-full rounded-none border-0 border-b border-base-content/10 focus:outline-none"
                      value={schoolSearch}
                      onChange={(e) => setSchoolSearch(e.target.value)}
                    />
                    <ul className="max-h-[35vh] overflow-y-auto py-1">
                      {filteredSchoolList.map((school) => (
                        <li key={school}>
                          <button
                            type="button"
                            className={`w-full text-left px-3 py-2 text-sm hover:bg-base-200 cursor-pointer ${
                              school === selectedSchool
                                ? "bg-primary/10 font-medium"
                                : ""
                            }`}
                            onClick={() => selectSchool(school)}
                          >
                            {school}
                          </button>
                        </li>
                      ))}
                      {filteredSchoolList.length === 0 && (
                        <li className="px-3 py-2 text-sm opacity-60">
                          {t.noSchoolResults}
                        </li>
                      )}
                    </ul>
                  </div>
                )}
              </div>
              <label className="label mt-1 mb-3 w-full">
                {selectedSchool ? t.currentSchool + selectedSchool : ""}
              </label>
            </>
          )}

          <label htmlFor="schoolYearList" className="label mt-5">
            {t.schoolYearLabel}
          </label>
          <select
            id="schoolYearList"
            className="select w-full"
            onChange={handleSchoolYearChange}
            value={selectedSchoolYear}
            disabled={schoolYearList.length === 0}
          >
            <option value="" disabled>
              {t.schoolYearLabel}
            </option>
            {schoolYearList.map((schoolYear) => (
              <option key={schoolYear.sy_id} value={schoolYear.year}>
                {schoolYear.year}
                {schoolYear.is_current ? " *" : ""}
              </option>
            ))}
          </select>
          <label className="label mt-1 mb-3">
            {selectedSchoolYear
              ? t.currentSchoolYear + selectedSchoolYear
              : ""}
          </label>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>{t.closeBtn}</button>
        </form>
      </dialog>
    </div>
  );
};

export default LoginForm;
