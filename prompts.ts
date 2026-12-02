import { Type } from '@google/genai';

export interface ExtractPdfPromptInput {
  fileName: string;
  referenceDate: string;
  dateHints: string[];
  text: string;
}

export interface BriefingEventPromptInput {
  title: string;
  eventType: string;
  eventDate: string;
  weekdayDate: string;
  horizon: 'TODAY' | 'NEXT_7_DAYS' | 'NEXT_2_WEEKS' | 'LATER';
  startTime: string | null;
  endTime: string | null;
  priority: string;
}

export interface MorningBriefingPromptInput {
  referenceDate: string;
  todayWeekdayLabel: string;
  currentTime: string;
  events: BriefingEventPromptInput[];
}

// =========================================================
// 1) PDF DEADLINE & SCHEDULE EXTRACTION
// =========================================================

export const EXTRACT_PDF_SYSTEM_INSTRUCTION = `You extract structured academic calendar events from anonymized university course syllabi, project briefs, and assignment documents in BOTH English and Portuguese.
Rules:
1. Scan EVERY page exhaustively from "--- PAGE 1 of N ---" through "--- PAGE N of N ---". NEVER stop after the first match or first page — extract EVERY dated item across the entire document.
2. First populate detectedDateStrings with every calendar date mention found anywhere in the document, then create one item in events for each valid academic event.
3. Support both English and Portuguese academic terminology and date formats, including headings and labels such as "Aula 09", "Aula 10", "Planeamento", "Apresentação e Defesa", "Defesa", "Entrega", "Avaliação", "Exame", "Teste", and Portuguese month names ("janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro").
4. Extract EVERY dated class session, milestone, lab, assignment, project submission, presentation, defense, exam, and deadline explicitly mentioned in the text — INCLUDING dates before the reference date (today). Do NOT drop or filter out past dates; the student decides what to keep in Draft Preview.
5. Do NOT treat document creation dates, syllabus publication dates, or copyright years as events.
6. Convert every event date to strict YYYY-MM-DD format. If a year is omitted, infer the nearest logical academic year relative to the reference date or academic year noted in the document (e.g., "26-27" means 2026 for Sep–Dec and 2027 for Jan–Jul).
7. Use HH:MM (24-hour) for startTime and endTime if explicitly mentioned, otherwise return an empty string "".
8. Classify eventType strictly as one of: LECTURE, ASSIGNMENT, LAB, EXAM, OTHER:
   - LAB: Any practical, hands-on, laboratory, workshop, or guided project-work session — including Portuguese/English indicators such as "Lab", "Laboratory", "Laboratório", "PL", "Prática Laboratorial", "Aula Prática", "Prática", "Workshop", "Implementação", "Configuração", "Desenvolvimento", "Testes", "Acompanhamento", or numbered project-work sessions (e.g., "Aula 09", "Aula 10") inside a project/lab brief where students build, configure, or demo work rather than attend a theoretical lecture.
   - LECTURE: ONLY theoretical/expository classes ("Aula Teórica", "Teórica", "T", "Lecture", "Seminar"). Do NOT default practical or project sessions to LECTURE just because the heading says "Aula".
   - EXAM: Exams, midterms, finals, quizzes, tests ("Exame", "Teste", "Avaliação") and graded presentations/defenses ("Apresentação e Defesa", "Defesa", "Presentation").
   - ASSIGNMENT: Deliverables, submissions, reports, milestones ("Entrega", "Submissão", "Relatório", "Milestone", "Assignment").
   - OTHER: Anything else that does not fit the above.
9. Classify priority strictly as one of: HIGH (exams, presentations/defenses such as "Apresentação e Defesa", major project deliveries, near deadlines), MEDIUM (assignments, labs, practical project sessions, milestones), LOW (theoretical lectures, optional readings).
10. For every extracted event, include sourceSnippet containing the exact verbatim sentence or short quote from the input text that specifies the event and date.
11. If no academic dates or deadlines appear anywhere in the document, return { "detectedDateStrings": [], "events": [] }.`;

export function buildExtractPdfPrompt({
  fileName,
  referenceDate,
  dateHints,
  text,
}: ExtractPdfPromptInput): string {
  const hintsSection =
    dateHints.length > 0
      ? `CANDIDATE DATE LINES FOUND ACROSS ALL PAGES (verify each one against the full text below):\n${dateHints.join('\n')}\n\n`
      : '';

  return `Document file name: ${fileName}
Reference date (today): ${referenceDate}

Scan EVERY page from PAGE 1 through the final page of the anonymized course document below (in English or Portuguese).
First list EVERY calendar date mention you find in detectedDateStrings, then emit ONE event object in events for EACH dated academic item (class session, milestone, lab, assignment, deadline, exam, presentation, or defense), even if the date is before the reference date. Do not stop after the first match or first page.

${hintsSection}DOCUMENT TEXT:
${text}`;
}

export const EXTRACT_PDF_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedDateStrings: {
      type: Type.ARRAY,
      description:
        'List EVERY calendar date string found across ALL pages of the document before extracting events.',
      items: { type: Type.STRING },
    },
    events: {
      type: Type.ARRAY,
      description:
        'One structured academic event object for each dated academic session, milestone, deadline, exam, or presentation found across all pages.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Concise, clear event title including course name or code if available.',
          },
          eventType: {
            type: Type.STRING,
            description: 'One of: LECTURE, ASSIGNMENT, LAB, EXAM, OTHER',
          },
          eventDate: {
            type: Type.STRING,
            description: 'Event date in YYYY-MM-DD format.',
          },
          startTime: {
            type: Type.STRING,
            description: '24-hour HH:MM start or due time, or empty string if unspecified.',
          },
          endTime: {
            type: Type.STRING,
            description: '24-hour HH:MM end time, or empty string if unspecified.',
          },
          priority: {
            type: Type.STRING,
            description: 'One of: LOW, MEDIUM, HIGH',
          },
          sourceSnippet: {
            type: Type.STRING,
            description: 'Exact verbatim quote from the source PDF text supporting this event.',
          },
        },
        required: ['title', 'eventType', 'eventDate', 'priority', 'sourceSnippet'],
      },
    },
  },
  required: ['detectedDateStrings', 'events'],
};

// =========================================================
// 2) DAILY MORNING BRIEFING (08:00 AM)
// =========================================================

export const MORNING_BRIEFING_SYSTEM_INSTRUCTION = `You write a crisp, practical Daily Morning Briefing for a university student.
Rules:
1. Keep the entire briefing short and scannable (under 1 minute read, around 80-130 words total). Never write long paragraphs.
2. NEVER calculate or guess weekdays yourself. ALWAYS copy the exact pre-computed "weekdayDate" provided for each event (e.g., "Sat, Dec 5").
3. All provided events are already filtered to exclude ended time slots. Focus "priorities" (up to 3 items) on TODAY and the most urgent upcoming items, STRICTLY prioritizing events marked priority "HIGH" and imminent exams/defenses/deadlines.
4. For each item in "priorities", include:
   - eventTitle: exact verbatim title from the schedule
   - dueLabel: short timing label using the exact weekdayDate (e.g., "Today, 14:00–16:00" or "Sat, Dec 5")
   - reasonTag: 2-3 word reason why it is ranked here (e.g., "High Priority", "Today", "Upcoming Exam", "Project Defense")
   - actionNote: one concise actionable step (under 18 words).
5. Use "upcomingHeadsUp" (0 to 2 ultra-short items) ONLY for important milestones (EXAM, HIGH priority, project defense, or major ASSIGNMENT) occurring in the next 1-2 weeks (horizon NEXT_7_DAYS or NEXT_2_WEEKS) that are NOT already listed in "priorities", so the student can prepare early without cluttering today's plan. If there are none, return [].
6. Keep the tone calm, direct, and student-friendly. No fluff, no markdown headers, no technical jargon.`;

export function buildMorningBriefingPrompt({
  referenceDate,
  todayWeekdayLabel,
  currentTime,
  events,
}: MorningBriefingPromptInput): string {
  return `Today is ${todayWeekdayLabel} (${referenceDate}), current local time: ${currentTime}.
Active upcoming confirmed student schedule (next 1-2 weeks, anonymized, already filtered for past times):
${JSON.stringify(events, null, 2)}

Synthesize a short Daily Morning Briefing:
- overview: 1 concise sentence summarizing today's focus and any key milestone ahead.
- priorities: up to 3 top priorities (strictly respect HIGH priority events and today's active items; always use the exact provided weekdayDate).
- upcomingHeadsUp: 0 to 2 short heads-up items for important exams, defenses, or HIGH-priority milestones in the next 1-2 weeks not already in priorities.`;
}

export const MORNING_BRIEFING_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    overview: {
      type: Type.STRING,
      description: 'One brief opening sentence summarizing today and any major milestone ahead.',
    },
    priorities: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          eventTitle: {
            type: Type.STRING,
            description: 'Exact verbatim title of the referenced event from the schedule.',
          },
          dueLabel: {
            type: Type.STRING,
            description: 'Short timing label using the exact provided weekdayDate (e.g., "Today at 14:00" or "Sat, Dec 5").',
          },
          reasonTag: {
            type: Type.STRING,
            description: 'Short 2-3 word ranking reason (e.g., "High Priority", "Today", "Exam").',
          },
          actionNote: {
            type: Type.STRING,
            description: 'One concise actionable study step (under 18 words).',
          },
        },
        required: ['eventTitle', 'dueLabel', 'reasonTag', 'actionNote'],
      },
    },
    upcomingHeadsUp: {
      type: Type.ARRAY,
      description: '0 to 2 brief heads-up items for important milestones in the next 1-2 weeks not already in priorities.',
      items: {
        type: Type.OBJECT,
        properties: {
          eventTitle: {
            type: Type.STRING,
            description: 'Exact verbatim title of the upcoming milestone.',
          },
          dueLabel: {
            type: Type.STRING,
            description: 'Exact provided weekdayDate (e.g., "Thu, Dec 10").',
          },
          prepNote: {
            type: Type.STRING,
            description: 'Ultra-short prep reminder (under 12 words).',
          },
        },
        required: ['eventTitle', 'dueLabel', 'prepNote'],
      },
    },
  },
  required: ['overview', 'priorities', 'upcomingHeadsUp'],
};
