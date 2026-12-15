// In-memory cache of every mark of the school year, filled one classe at a time.
//
// Why: report cards, honor rolls, PV, classement, statistics... used to fire one request per
// (subject x sequence/competence) for every classe (up to ~90 per annual bulletin), which overloads the
// shared-hosting server as soon as several users work at once. Two backend endpoints now return ALL
// the marks of a classe for the year in one request each (allSeqMarksOfClasse / allCompMarksOfClasse);
// MarkReader.fetchSeqMarks / fetchCompMarks read from this cache transparently, so every module
// benefits without changes.
//
// Freshness:
//  - saveSeqMarks / saveCompMarks write through: once the server accepted the rows, the cached
//    entries are patched locally (no reload of the year).
//  - Mark entry's own explicit loads bypass the cache ("fresh") and refresh the matching entry, so
//    a teacher always sees the server state of the grid being edited.
//  - Anything that can change which students/subjects/competences belong to a classe (student,
//    subject, classe writes) invalidates the whole cache; it is reloaded lazily.
//  - Entries older than MAX_AGE_MS are reloaded on next use (marks entered by other users).
import { MyConstants } from "../dbmanger/MyConstants";
import { fetchGetWithRetry } from "../dbmanger/fetchWithRetry";
import type { Mark } from "../interfaces/Mark";

interface SeqRow {
  stud_id: number;
  subject_id: number;
  sequence: number;
  mark: number | string;
  isEmpty: number;
}

interface CompRow {
  stud_id: number;
  subject_id: number;
  term_id: number;
  subject_competence_id: number;
  mark: number | string;
  isEmpty: number;
}

interface ClasseMarks {
  // key "subjectId|dbsequence" -> stud_id -> Mark
  seq: Map<string, Map<number, Mark>>;
  // key "subjectId|termId|competenceId" -> stud_id -> Mark
  comp: Map<string, Map<number, Mark>>;
  loadedAt: number;
}

const MAX_AGE_MS = 15 * 60 * 1000;

const store = new Map<string, Map<number, ClasseMarks>>();
const inflight = new Map<string, Promise<ClasseMarks | null>>();
// Bumped on every invalidation so a load that was already in flight can't re-insert stale data.
let generation = 0;

const scopeKey = (connection: string, year: string): string => `${connection}|${year}`;
const seqKey = (subjectId: number, dbsequence: number): string => `${subjectId}|${dbsequence}`;
const compKey = (subjectId: number, termId: number, competenceId: number): string =>
  `${subjectId}|${termId}|${competenceId}`;

const getJsonArray = async <T>(url: string, accessToken: string | null): Promise<T[] | null> => {
  try {
    const response = await fetchGetWithRetry(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
    });
    if (!response.ok) {
      return null;
    }
    const data = await response.json();
    return Array.isArray(data) ? (data as T[]) : null;
  } catch {
    return null;
  }
};

const upsert = (bucket: Map<string, Map<number, Mark>>, key: string, mark: Mark): void => {
  let byStudent = bucket.get(key);
  if (!byStudent) {
    byStudent = new Map<number, Mark>();
    bucket.set(key, byStudent);
  }
  byStudent.set(mark.stud_id, mark);
};

const loadClasse = async (
  accessToken: string | null,
  connection: string,
  year: string,
  classeId: number,
): Promise<ClasseMarks | null> => {
  const base = `${MyConstants.getBaseUrl()}api/students/`;
  const query =
    `?connection=${encodeURIComponent(connection)}` +
    `&year=${encodeURIComponent(year)}` +
    `&classe_id=${classeId}`;
  const [seqRows, compRows] = await Promise.all([
    getJsonArray<SeqRow>(`${base}allSeqMarksOfClasse${query}`, accessToken),
    getJsonArray<CompRow>(`${base}allCompMarksOfClasse${query}`, accessToken),
  ]);
  // Never cache a partial/failed load: the caller falls back to the per-subject requests.
  if (seqRows === null || compRows === null) {
    return null;
  }
  const entry: ClasseMarks = { seq: new Map(), comp: new Map(), loadedAt: Date.now() };
  for (const row of seqRows) {
    upsert(entry.seq, seqKey(Number(row.subject_id), Number(row.sequence)), {
      stud_id: Number(row.stud_id),
      mark: row.mark,
      isEmpty: Number(row.isEmpty),
    });
  }
  for (const row of compRows) {
    upsert(
      entry.comp,
      compKey(Number(row.subject_id), Number(row.term_id), Number(row.subject_competence_id)),
      { stud_id: Number(row.stud_id), mark: row.mark, isEmpty: Number(row.isEmpty) },
    );
  }
  return entry;
};

// Resolves to the cached classe entry, loading it (once, even under concurrent callers) if missing
// or too old. Null means the bulk load failed - callers must fall back to the legacy requests.
const ensureClasse = async (
  accessToken: string | null,
  connection: string,
  year: string,
  classeId: number,
): Promise<ClasseMarks | null> => {
  const scope = scopeKey(connection, year);
  const existing = store.get(scope)?.get(classeId);
  if (existing && Date.now() - existing.loadedAt < MAX_AGE_MS) {
    return existing;
  }
  const flightKey = `${scope}|${classeId}`;
  const pending = inflight.get(flightKey);
  if (pending) {
    return pending;
  }
  const startedGeneration = generation;
  const promise = loadClasse(accessToken, connection, year, classeId)
    .then((entry) => {
      if (entry && startedGeneration === generation) {
        let classes = store.get(scope);
        if (!classes) {
          classes = new Map();
          store.set(scope, classes);
        }
        classes.set(classeId, entry);
      }
      return entry;
    })
    .finally(() => {
      inflight.delete(flightKey);
    });
  inflight.set(flightKey, promise);
  return promise;
};

const toList = (byStudent: Map<number, Mark> | undefined): Mark[] =>
  byStudent ? Array.from(byStudent.values(), (m) => ({ ...m })) : [];

export const markCache = {
  // Marks of one (classe, subject, dbsequence), or null if the cache couldn't be filled.
  getSeqMarks: async (
    accessToken: string | null,
    connection: string,
    year: string,
    classeId: number,
    subjectId: number,
    dbsequence: number,
  ): Promise<Mark[] | null> => {
    const entry = await ensureClasse(accessToken, connection, year, classeId);
    return entry ? toList(entry.seq.get(seqKey(subjectId, dbsequence))) : null;
  },

  getCompMarks: async (
    accessToken: string | null,
    connection: string,
    year: string,
    classeId: number,
    subjectId: number,
    termId: number,
    competenceId: number,
  ): Promise<Mark[] | null> => {
    const entry = await ensureClasse(accessToken, connection, year, classeId);
    return entry ? toList(entry.comp.get(compKey(subjectId, termId, competenceId))) : null;
  },

  // A fresh single-grid server read replaces the matching cache entry (only if the classe is cached).
  replaceSeqMarks: (
    connection: string,
    year: string,
    classeId: number,
    subjectId: number,
    dbsequence: number,
    marks: Mark[],
  ): void => {
    const entry = store.get(scopeKey(connection, year))?.get(classeId);
    if (!entry) {
      return;
    }
    const byStudent = new Map<number, Mark>();
    marks.forEach((m) => byStudent.set(Number(m.stud_id), { ...m, stud_id: Number(m.stud_id) }));
    entry.seq.set(seqKey(subjectId, dbsequence), byStudent);
  },

  replaceCompMarks: (
    connection: string,
    year: string,
    classeId: number,
    subjectId: number,
    termId: number,
    competenceId: number,
    marks: Mark[],
  ): void => {
    const entry = store.get(scopeKey(connection, year))?.get(classeId);
    if (!entry) {
      return;
    }
    const byStudent = new Map<number, Mark>();
    marks.forEach((m) => byStudent.set(Number(m.stud_id), { ...m, stud_id: Number(m.stud_id) }));
    entry.comp.set(compKey(subjectId, termId, competenceId), byStudent);
  },

  // Write-through after the server accepted a save. With an unknown classe, every cached classe of
  // the year is dropped instead (reloaded lazily) rather than risking stale numbers.
  applySeqSave: (
    connection: string,
    year: string,
    classeId: number | undefined,
    subjectId: number,
    dbsequence: number,
    rows: { stud_id: number; mark: number; isEmpty: number }[],
  ): void => {
    if (classeId === undefined) {
      markCache.invalidateYear(connection, year);
      return;
    }
    const entry = store.get(scopeKey(connection, year))?.get(classeId);
    if (!entry) {
      return;
    }
    const key = seqKey(subjectId, dbsequence);
    for (const row of rows) {
      upsert(entry.seq, key, {
        stud_id: Number(row.stud_id),
        mark: row.isEmpty === 1 ? 0 : row.mark,
        isEmpty: row.isEmpty,
      });
    }
  },

  applyCompSave: (
    connection: string,
    year: string,
    classeId: number | undefined,
    subjectId: number,
    termId: number,
    competenceId: number,
    rows: { stud_id: number; mark: number; isEmpty: number }[],
  ): void => {
    if (classeId === undefined) {
      markCache.invalidateYear(connection, year);
      return;
    }
    const entry = store.get(scopeKey(connection, year))?.get(classeId);
    if (!entry) {
      return;
    }
    const key = compKey(subjectId, termId, competenceId);
    for (const row of rows) {
      upsert(entry.comp, key, {
        stud_id: Number(row.stud_id),
        mark: row.isEmpty === 1 ? 0 : row.mark,
        isEmpty: row.isEmpty,
      });
    }
  },

  // Fills the cache of the given classes in the background (bounded concurrency), e.g. right after
  // login, so that later report cards / honor rolls / PV / statistics need no mark request at all.
  preload: async (
    accessToken: string | null,
    connection: string,
    year: string,
    classeIds: number[],
    concurrency = 2,
  ): Promise<void> => {
    let next = 0;
    const worker = async (): Promise<void> => {
      for (;;) {
        const i = next++;
        if (i >= classeIds.length) {
          return;
        }
        await ensureClasse(accessToken, connection, year, classeIds[i]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, classeIds.length) }, worker));
  },

  invalidateYear: (connection: string, year: string): void => {
    generation += 1;
    store.delete(scopeKey(connection, year));
  },

  invalidateAll: (): void => {
    generation += 1;
    store.clear();
  },
};
