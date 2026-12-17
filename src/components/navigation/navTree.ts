import {
  accountHubTranslations,
  adminMenuTranslations,
  fillRateHubTranslations,
  settingsHubTranslations,
  subjectsHubTranslations,
  timetableSettingsHubTranslations,
  type Language,
} from "../../i18n/translations";
import { ADMIN_MENU_ITEMS, NON_ADMIN_MENU_ITEMS, type AdminMenuKey } from "../dashboard/menuItems";
import { isAdminRole } from "../../utils/roles";

import iconSettingsMenu from "../../assets/menu/Settings.svg";
import iconCourse from "../../assets/compo/group/course.png";
import iconGroup from "../../assets/compo/group/group.png";
import iconSubjectsOfClass from "../../assets/compo/group/subjects_of_class.png";
import iconCompetence from "../../assets/compo/group/competence.png";
import iconClassifiedParam from "../../assets/compo/settings/classified_settings.svg";
import iconAnnualRcAvgParam from "../../assets/compo/settings/bulletin_settings.svg";
import iconThParam from "../../assets/compo/settings/th_settings.svg";
import iconPromotionSettings from "../../assets/compo/promotion/promo_settings.svg";
import iconSchoolYears from "../../assets/compo/settings/school_year_settings.svg";
import iconGlobalView from "../../assets/compo/fill_rate/global_view.png";
import iconClassView from "../../assets/compo/fill_rate/class_view.png";
import iconEffectifs from "../../assets/compo/stat/effectifs.svg";
import iconPv from "../../assets/compo/stat/pv.svg";
import iconStatGroupees from "../../assets/compo/stat/stat_groupees.svg";
import iconSyntheseGlobale from "../../assets/compo/stat/synthese_globale.svg";
import iconSyntheseResultats from "../../assets/compo/stat/synthese_resultats.svg";
import iconStatMatiere from "../../assets/compo/stat/stat_par_matiere.svg";
import iconClassement from "../../assets/compo/stat/champion.svg";
import iconStatParClasse from "../../assets/compo/stat/stat_par_classe.svg";
import iconAllCredentials from "../../assets/compo/account/all_credentials.png";
import iconCredential from "../../assets/compo/account/credential.png";
import iconSubAdmin from "../../assets/compo/account/subadmin.png";
import iconStaffLoad from "../../assets/compo/timetable/staff_load_settings.svg";
import iconTtConfig from "../../assets/compo/timetable/tt_config_settings.svg";
import iconJours from "../../assets/compo/timetable/jours_settings.svg";
import iconTimetableSubjects from "../../assets/compo/timetable/subject_settings.svg";

export interface NavNode {
  id: string;
  label: string;
  icon: string;
  to: string;
  children?: NavNode[];
}

// The sub-menus below mirror the tiles of the matching hub page (SubjectsHub, SettingsHub,
// FillRateHub, EffectifsHub, AccountHub, TimetableSettingsHub) - same labels, icons and routes. The
// hubs keep their own tile lists; when a tile is added there, add it here too.
const buildChildren = (key: AdminMenuKey, language: Language): NavNode[] | undefined => {
  switch (key) {
    case "subjects": {
      const t = subjectsHubTranslations[language];
      return [
        { id: "subjects.matieres", label: t.matieres, icon: iconCourse, to: "/admin/subjects/matieres" },
        { id: "subjects.groupes", label: t.groupes, icon: iconGroup, to: "/admin/subjects/groupes" },
        {
          id: "subjects.matieresClasses",
          label: t.matieresClasses,
          icon: iconSubjectsOfClass,
          to: "/admin/subjects/matieres-classes",
        },
        {
          id: "subjects.matieresCompetences",
          label: t.matieresCompetences,
          icon: iconCompetence,
          to: "/admin/subjects/matieres-competences",
        },
      ];
    }
    case "settings": {
      const t = settingsHubTranslations[language];
      return [
        { id: "settings.classified", label: t.classifiedParam, icon: iconClassifiedParam, to: "/admin/settings/classified-param" },
        { id: "settings.annualRc", label: t.annualRcAvgParam, icon: iconAnnualRcAvgParam, to: "/admin/settings/annual-rc-avg" },
        { id: "settings.th", label: t.thParam, icon: iconThParam, to: "/admin/settings/th-param" },
        { id: "settings.promotion", label: t.promotionSettings, icon: iconPromotionSettings, to: "/admin/settings/promotion" },
        { id: "settings.years", label: t.schoolYears, icon: iconSchoolYears, to: "/admin/settings/school-years" },
      ];
    }
    case "fillRate": {
      const t = fillRateHubTranslations[language];
      return [
        { id: "fillRate.global", label: t.global, icon: iconGlobalView, to: "/admin/fill-rate/global" },
        { id: "fillRate.class", label: t.class, icon: iconClassView, to: "/admin/fill-rate/class" },
      ];
    }
    case "summary":
      // EffectifsHub's labels are fixed French text (no dictionary), reproduced as-is.
      return [
        { id: "summary.par-classe", label: "Effectifs par classe", icon: iconEffectifs, to: "/admin/effectifs/par-classe" },
        { id: "summary.pv", label: "Procès Verbaux", icon: iconPv, to: "/admin/effectifs/pv" },
        { id: "summary.stat-groupees", label: "Statistiques Groupées", icon: iconStatGroupees, to: "/admin/effectifs/stat-groupees" },
        { id: "summary.synthese-globale", label: "Synthèse globale", icon: iconSyntheseGlobale, to: "/admin/effectifs/synthese-globale" },
        { id: "summary.synthese-resultats", label: "Synthèse des résultats", icon: iconSyntheseResultats, to: "/admin/effectifs/synthese-resultats" },
        { id: "summary.stat-matiere", label: "Statistiques par matière", icon: iconStatMatiere, to: "/admin/effectifs/stats-matiere" },
        { id: "summary.classement", label: "Classement", icon: iconClassement, to: "/admin/effectifs/classement" },
        { id: "summary.stat-par-classe", label: "Statistiques par classe", icon: iconStatParClasse, to: "/admin/effectifs/stat-par-classe" },
      ];
    case "manageAccount": {
      const t = accountHubTranslations[language];
      return [
        { id: "account.all", label: t.allCredentials, icon: iconAllCredentials, to: "/admin/manage-accounts/all" },
        { id: "account.mine", label: t.myCredential, icon: iconCredential, to: "/account/credentials" },
        { id: "account.sub", label: t.subAdmins, icon: iconSubAdmin, to: "/admin/manage-accounts/subadmins" },
      ];
    }
    case "timetable": {
      const t = timetableSettingsHubTranslations[language];
      return [
        {
          id: "timetable.settings",
          label: t.title,
          icon: iconSettingsMenu,
          to: "/admin/timetable/settings",
          children: [
            { id: "timetable.staffLoad", label: t.staffLoad, icon: iconStaffLoad, to: "/admin/timetable/settings/staff-load" },
            { id: "timetable.config", label: t.ttConfig, icon: iconTtConfig, to: "/admin/timetable/settings/config" },
            { id: "timetable.days", label: t.jours, icon: iconJours, to: "/admin/timetable/settings/days" },
            { id: "timetable.subjects", label: t.subjects, icon: iconTimetableSubjects, to: "/admin/timetable/settings/subjects" },
          ],
        },
      ];
    }
    default:
      return undefined;
  }
};

// The menu entries the connected role can reach - same lists the dashboard cards use (ADMIN-level
// roles: ADMIN_MENU_ITEMS with their sub-menus; SG/CENSEUR/TEACHER: NON_ADMIN_MENU_ITEMS). Cards
// without a route (not built yet) are left out: there is nothing to open.
const sortNodes = (nodes: NavNode[], language: Language): NavNode[] =>
  [...nodes]
    .sort((a, b) => a.label.localeCompare(b.label, language, { sensitivity: "base" }))
    .map((node) => (node.children ? { ...node, children: sortNodes(node.children, language) } : node));

export const buildNavTree = (role: string | undefined, language: Language): NavNode[] => {
  const menuT = adminMenuTranslations[language];
  if (isAdminRole(role)) {
    return sortNodes(
      ADMIN_MENU_ITEMS.filter((item) => item.to).map((item) => ({
        id: item.key,
        label: menuT[item.key],
        icon: item.icon,
        to: item.to as string,
        children: buildChildren(item.key, language),
      })),
      language,
    );
  }
  return sortNodes(
    (NON_ADMIN_MENU_ITEMS[role ?? ""] ?? []).map((item) => ({
      id: item.key,
      label: menuT[item.key],
      icon: item.icon,
      to: item.to,
    })),
    language,
  );
};
