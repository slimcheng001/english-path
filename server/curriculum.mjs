import fs from "node:fs";
import path from "node:path";

const WORD_RE = /^[A-Za-z][A-Za-z'’-]{1,40}$/;

export function normalizeWord(raw) {
  return String(raw || "")
    .trim()
    .replace(/[*_`]/g, "")
    .replace(/[.,;:!?]+$/, "")
    .trim();
}

function splitTableCells(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isSeparatorRow(line) {
  return /^\|?\s*:?-{2,}/.test(line.trim());
}

/** 解析 Markdown 中的词汇表格：表头首列含「词汇/单词」的表视为词汇表。 */
export function extractVocabularyTables(markdownText) {
  const lines = String(markdownText).split(/\r?\n/);
  const rows = [];
  let header = null;
  let section = "";
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const heading = /^#{1,4}\s+(.+)$/.exec(line);
    if (heading) {
      section = heading[1].trim();
      header = null;
      continue;
    }
    if (!line.trim().startsWith("|")) {
      header = null;
      continue;
    }
    if (header === null) {
      const cells = splitTableCells(line);
      if (cells.length >= 2 && /词汇|单词|单词表|核心词/.test(cells[0])) {
        header = cells;
      }
      continue;
    }
    if (isSeparatorRow(line)) continue;
    const cells = splitTableCells(line);
    const word = normalizeWord(cells[0]);
    if (!WORD_RE.test(word)) continue;
    rows.push({
      word,
      pos: cells[1] || "",
      meaning: cells[2] || "",
      phrase: cells[3] || "",
      status: cells[cells.length - 1] || "",
      section
    });
  }
  return rows;
}

/** 返回 {kind, word} 列表：formal / candidate / review。 */
export function parseVocabularyLedger(markdownText) {
  const sections = String(markdownText).split(/\r?\n(?=##\s)/);
  const entries = [];
  for (const section of sections) {
    const heading = /^##\s+(.+)$/m.exec(section);
    if (!heading) continue;
    const title = heading[1];
    let kind = "formal";
    if (/候选|DRAFT|待审核/.test(title)) kind = "candidate";
    else if (/拓展|旧词|复现/.test(title)) kind = "review";
    for (const row of extractVocabularyTables(section)) {
      entries.push({ word: row.word, kind, note: row.meaning || row.pos || "" });
    }
  }
  return entries;
}

export function courseWeekFromFilename(filename) {
  const match = /第\s*(\d+)\s*周/.exec(filename);
  return match ? Number(match[1]) : null;
}

export function parseCoursePackage(markdownText) {
  // 兼容 `# Day 1｜`（W01）与 `## Day 1｜`（W02 草稿）两种写法。
  const dayMatches = [...String(markdownText).matchAll(/^#{1,3}\s*Day\s*([1-7])\s*[｜|]\s*(.+)$/gm)];
  const days = dayMatches.map((match) => ({ day: Number(match[1]), title: match[2].trim() }));
  return { days, vocabulary: extractVocabularyTables(markdownText) };
}

function walkMarkdownFiles(dir) {
  const results = [];
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
        stack.push(full);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        results.push(full);
      }
    }
  }
  return results.sort();
}

/**
 * 读取全部课程资料，构建历史词汇索引。
 * 历史来源：核心词汇总表（正式/候选/旧词）+ 所有课程包内词汇表。
 */
export function loadCurriculumSnapshot(curriculumDir) {
  if (!fs.existsSync(curriculumDir)) {
    throw new Error(`课程资料目录不存在：${curriculumDir}`);
  }
  const files = walkMarkdownFiles(curriculumDir);
  const courses = [];
  const ledgerEntries = [];
  const historyIndex = new Map();

  const addHistory = (word, kind, source) => {
    const normalized = normalizeWord(word).toLowerCase();
    if (!normalized) return;
    if (!historyIndex.has(normalized)) {
      historyIndex.set(normalized, { word: normalized, kinds: new Set(), sources: new Set() });
    }
    const record = historyIndex.get(normalized);
    record.kinds.add(kind);
    record.sources.add(source);
  };

  for (const file of files) {
    const rel = path.relative(curriculumDir, file).replace(/\\/g, "/");
    const text = fs.readFileSync(file, "utf8");
    if (path.basename(file).includes("核心词汇总表")) {
      const entries = parseVocabularyLedger(text);
      for (const entry of entries) {
        ledgerEntries.push({ ...entry, source: rel });
        addHistory(entry.word, entry.kind, rel);
      }
      continue;
    }
    if (/学习记录表|质量复核|进度总表|路线图|总纲|手册|模板|检查清单|提示词|能力档案/.test(path.basename(file))) {
      continue;
    }
    const week = courseWeekFromFilename(path.basename(file));
    const parsed = parseCoursePackage(text);
    if (!parsed.days.length) continue;
    courses.push({
      file: rel,
      week,
      days: parsed.days,
      vocabulary: parsed.vocabulary.map((row) => row.word)
    });
    for (const row of parsed.vocabulary) {
      const kind = week ? "course" : "course";
      addHistory(row.word, kind, rel);
    }
  }

  const serializedHistory = new Map();
  for (const [word, record] of historyIndex) {
    serializedHistory.set(word, {
      word,
      kinds: [...record.kinds],
      sources: [...record.sources]
    });
  }

  const weeks = [...new Set(courses.map((course) => course.week).filter((week) => Number.isInteger(week)))].sort(
    (a, b) => a - b
  );

  return {
    curriculumDir,
    files,
    courses: courses.sort((a, b) => (a.week || 0) - (b.week || 0)),
    ledgerEntries,
    history: serializedHistory,
    historyWords: [...serializedHistory.keys()],
    weeks,
    lastWeek: weeks.length ? weeks[weeks.length - 1] : 0
  };
}

/** 生成一份可放进模型提示词的精简历史摘要。 */
export function historySummary(snapshot) {
  const formal = snapshot.ledgerEntries.filter((entry) => entry.kind === "formal");
  const candidates = snapshot.ledgerEntries.filter((entry) => entry.kind === "candidate");
  const review = snapshot.ledgerEntries.filter((entry) => entry.kind === "review");
  return {
    weeks: snapshot.weeks,
    courseFiles: snapshot.courses.map((course) => ({ week: course.week, file: course.file, days: course.days.length })),
    formalWords: formal.map((entry) => entry.word),
    candidateWords: candidates.map((entry) => entry.word),
    reviewWords: review.map((entry) => entry.word),
    allHistoryWords: snapshot.historyWords
  };
}
