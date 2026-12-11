import { normalizeWord } from "./curriculum.mjs";

/**
 * 词族判定。规则故意保守：宁可多判成冲突（让审核者确认），
 * 也不要把「同一个词的变形/派生」当成新核心词。
 */
const FAMILY_GROUPS = [
  ["attend", "attention", "attentive", "attentively"],
  ["consist", "consistent", "consistency", "consistently"],
  ["signify", "significant", "significance", "significantly"],
  ["maintain", "maintenance"],
  ["hesitate", "hesitation", "hesitant"],
  ["prove", "proof", "proven"],
  ["provide", "provision"],
  ["recognize", "recognition", "recognizable"],
  ["communicate", "communication", "communicative"],
  ["interrupt", "interruption"],
  ["solve", "solution", "solvable"],
  ["expect", "expectation", "expected"],
  ["disappear", "disappearance"],
  ["realize", "realistic", "reality", "realistically"],
  ["divide", "division", "divisible"],
  ["complete", "completion", "completed"],
  ["prepare", "preparation", "prepared"],
  ["participate", "participation", "participant"],
  ["discuss", "discussion"],
  ["explain", "explanation", "explanatory"],
  ["arrange", "arrangement"],
  ["remind", "reminder"],
  ["apply", "application", "applicant"],
  ["appoint", "appointment"],
  ["facilitate", "facility", "facilities"],
  ["crowd", "crowded", "crowding"],
  ["commute", "commuter", "commuting"],
  ["borrow", "borrowing"],
  ["prioritize", "priority", "prioritization"],
  ["submit", "submission"],
  ["postpone", "postponement"],
  ["delay", "delayed"],
  ["availability", "available"],
  ["campus", "campuses"],
  ["semester", "semesters"],
  ["lecture", "lecturer", "lectures"],
  ["timetable", "timetables"],
  ["deadline", "deadlines"],
  ["assignment", "assignments", "assign"],
  ["focus", "focused", "focusing"],
  ["submit", "submitted", "submitting"]
];

const FAMILY_LOOKUP = new Map();
for (const group of FAMILY_GROUPS) {
  const key = group[0];
  for (const word of group) {
    if (!FAMILY_LOOKUP.has(word)) FAMILY_LOOKUP.set(word, key);
  }
}

const SUFFIX_RULES = [
  { pattern: /(ical|ically)$/, strip: 5 },
  { pattern: /(ations?|ation)$/, strip: 5 },
  { pattern: /(itions?)$/, strip: 5 },
  { pattern: /(ments?)$/, strip: 4 },
  { pattern: /(ness|less|ful)$/, strip: 4 },
  { pattern: /(ance|ence)$/, strip: 4 },
  { pattern: /(ity|ety)$/, strip: 3 },
  { pattern: /(ive|ous|able|ible|al)$/, strip: 3 },
  { pattern: /(ize|ise)$/, strip: 3 },
  { pattern: /(ing)$/, strip: 3 },
  { pattern: /(ers?|ors?)$/, strip: 2 },
  { pattern: /(ly)$/, strip: 2 },
  { pattern: /(ed)$/, strip: 2 },
  { pattern: /(ies)$/, strip: 3 },
  { pattern: /(es)$/, strip: 2 },
  { pattern: /(s)$/, strip: 1 }
];

function stem(word) {
  let current = word;
  for (const rule of SUFFIX_RULES) {
    const match = rule.pattern.exec(current);
    if (!match) continue;
    const stripped = current.slice(0, current.length - rule.strip);
    if (stripped.length >= 3 && stripped !== current) {
      current = stripped;
      break;
    }
  }
  return current;
}

export function familyKey(rawWord) {
  const word = normalizeWord(rawWord).toLowerCase();
  if (!word) return "";
  if (FAMILY_LOOKUP.has(word)) return FAMILY_LOOKUP.get(word);
  const base = stem(word);
  // 双写辅音回退：submitted -> submit
  const deduped = base.replace(/([bcdfghjklmnpqrstvwxz])\1$/, "$1");
  return deduped.length >= 3 ? deduped : word;
}

/**
 * 候选词全历史审计。
 * @param {string[]} candidates 待审核的新核心词
 * @param {Map<string, {word:string,kinds:string[],sources:string[]}>} history
 */
export function auditCandidates(candidates, history) {
  const historyByFamily = new Map();
  for (const [word, record] of history) {
    const family = familyKey(word);
    if (!historyByFamily.has(family)) historyByFamily.set(family, []);
    historyByFamily.get(family).push({ word, record });
  }

  return candidates.map((rawCandidate) => {
    const word = normalizeWord(rawCandidate).toLowerCase();
    const exact = history.get(word);
    if (exact) {
      return {
        word,
        family: familyKey(word),
        status: "DUPLICATE",
        matchedWith: word,
        matchedKinds: exact.kinds,
        action: "replace",
        reason: `该词已出现在历史资料（${exact.sources.slice(0, 3).join("；")}）`
      };
    }
    const family = familyKey(word);
    const related = (historyByFamily.get(family) || []).filter((item) => item.word !== word);
    if (related.length) {
      return {
        word,
        family,
        status: "FAMILY_CONFLICT",
        matchedWith: related.map((item) => item.word).slice(0, 5),
        matchedKinds: [...new Set(related.flatMap((item) => item.record.kinds))],
        action: "review",
        reason: `与已教学词同词族：${related.map((item) => item.word).join("、")}`
      };
    }
    return { word, family, status: "NEW", matchedWith: [], matchedKinds: [], action: "keep", reason: "" };
  });
}

export function summarizeAudit(report) {
  const byStatus = { NEW: 0, DUPLICATE: 0, FAMILY_CONFLICT: 0 };
  for (const row of report) byStatus[row.status] = (byStatus[row.status] || 0) + 1;
  return {
    total: report.length,
    byStatus,
    conflicts: report.filter((row) => row.status !== "NEW").map((row) => ({
      word: row.word,
      status: row.status,
      matchedWith: row.matchedWith,
      action: row.action,
      reason: row.reason
    }))
  };
}
