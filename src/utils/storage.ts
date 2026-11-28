import { AcademicEvent, DailyBriefing, SourceDocument } from '../types';

const KEYS = {
  DOCUMENTS: 'smartcampus_v3_source_documents',
  EVENTS: 'smartcampus_v3_academic_events',
  BRIEFINGS: 'smartcampus_v3_daily_briefings',
} as const;

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
}

export function loadSourceDocuments(): SourceDocument[] {
  const docs = safeReadJson<SourceDocument[]>(KEYS.DOCUMENTS, []);
  return Array.isArray(docs) ? docs : [];
}

export function saveSourceDocuments(documents: SourceDocument[]): void {
  safeWriteJson(KEYS.DOCUMENTS, documents);
}

export function loadAcademicEvents(): AcademicEvent[] {
  const events = safeReadJson<AcademicEvent[]>(KEYS.EVENTS, []);
  return Array.isArray(events) ? events.filter((e) => e.status === 'CONFIRMED') : [];
}

export function saveAcademicEvents(events: AcademicEvent[]): void {
  const confirmedOnly = events.filter((e) => e.status === 'CONFIRMED');
  safeWriteJson(KEYS.EVENTS, confirmedOnly);
}

export function loadDailyBriefings(): DailyBriefing[] {
  const briefings = safeReadJson<DailyBriefing[]>(KEYS.BRIEFINGS, []);
  return Array.isArray(briefings) ? briefings : [];
}

export function saveDailyBriefings(briefings: DailyBriefing[]): void {
  safeWriteJson(KEYS.BRIEFINGS, briefings);
}

/**
 * Upserts a single DailyBriefing keyed uniquely by briefingDate (YYYY-MM-DD).
 */
export function upsertDailyBriefing(
  existing: DailyBriefing[],
  nextBriefing: DailyBriefing
): DailyBriefing[] {
  const filtered = existing.filter((b) => b.briefingDate !== nextBriefing.briefingDate);
  const updated = [nextBriefing, ...filtered].sort((a, b) =>
    b.briefingDate.localeCompare(a.briefingDate)
  );
  saveDailyBriefings(updated);
  return updated;
}

/**
 * Deduplicates incoming draft events against existing confirmed events on:
 * (normalized title, eventDate, startTime || null)
 */
export function confirmAndDeduplicateEvents(
  existingConfirmed: AcademicEvent[],
  drafts: AcademicEvent[]
): {
  merged: AcademicEvent[];
  addedCount: number;
  skippedCount: number;
} {
  const buildKey = (title: string, eventDate: string, startTime: string | null) =>
    `${title.trim().toLowerCase()}|${eventDate.trim()}|${(startTime ?? '').trim()}`;

  const seenKeys = new Set<string>(
    existingConfirmed.map((evt) => buildKey(evt.title, evt.eventDate, evt.startTime))
  );

  const nowIso = new Date().toISOString();
  const newlyConfirmed: AcademicEvent[] = [];
  let skippedCount = 0;

  for (const draft of drafts) {
    const cleanTitle = draft.title.trim();
    if (!cleanTitle || !draft.eventDate) continue;

    const key = buildKey(cleanTitle, draft.eventDate, draft.startTime);
    if (seenKeys.has(key)) {
      skippedCount += 1;
      continue;
    }

    seenKeys.add(key);
    newlyConfirmed.push({
      ...draft,
      title: cleanTitle,
      status: 'CONFIRMED',
      updatedAt: nowIso,
    });
  }

  return {
    merged: [...existingConfirmed, ...newlyConfirmed],
    addedCount: newlyConfirmed.length,
    skippedCount,
  };
}

/**
 * GDPR Permanent Purge: wipes all SourceDocuments, AcademicEvents, and DailyBriefings.
 */
export function purgeAllLocalData(): void {
  localStorage.removeItem(KEYS.DOCUMENTS);
  localStorage.removeItem(KEYS.EVENTS);
  localStorage.removeItem(KEYS.BRIEFINGS);
}
