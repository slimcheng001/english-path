import crypto from "node:crypto";
import { HttpError } from "./http.mjs";
import { audit, nowIso } from "./db.mjs";
import { loadCurriculumSnapshot, historySummary } from "./curriculum.mjs";
import { auditCandidates, summarizeAudit } from "./dedupe.mjs";
import { validateCourse, renderCourseMarkdown } from "./schema.mjs";

export const PROMPT_VERSION = "course-gen-v1";
export const DRAFT_STATUS = {
  DRAFT: "DRAFT",
  NEEDS_REVISION: "NEEDS_REVISION",
  REVIEW: "REVIEW",
  APPROVED: "APPROVED",
  PUBLISHED: "PUBLISHED",
  DISCARDED: "DISCARDED"
};

export function courseIdForWeek(week) {
  return `EP-S1-W${String(week).padStart(2, "0")}`;
}

function rowToDraft(row) {  if (!row) return null;
  return {
    id: row.id,
    courseId: row.course_id,
    week: row.week,
    status: row.status,
    markdown: row.markdown,
    payload: safeParse(row.payload, {}),
    audit: safeParse(row.audit, {}),
    provider: row.provider,
    model: row.model,
    promptVersion: row.prompt_version,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function safeParse(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

/**
 * 数据库里已发布版本与草稿中的核心词，也必须计入「历史词汇」。
 * 否则跨周去重只查仓库 Markdown 文件，会漏掉网页里生成/发布过的课程。
 * excludeCourseId 用于排除正在生成/发布的同一门课程自身的历史版本。
 */
function collectDatabaseVocabulary(db, excludeCourseId) {
  const sentinel = excludeCourseId || "";
  const rows = db
    .prepare(
      `SELECT payload FROM course_versions WHERE course_id <> ?
       UNION ALL
       SELECT payload FROM course_drafts WHERE course_id <> ?`
    )
    .all(sentinel, sentinel);
  const extra = new Map();
  for (const row of rows) {
    const payload = safeParse(row.payload, null);
    const list = Array.isArray(payload?.vocabulary) ? payload.vocabulary : [];
    for (const entry of list) {
      const word = String(entry?.word || "").trim().toLowerCase();
      if (!word) continue;
      if (extra.has(word)) continue;
      extra.set(word, { word, kinds: ["database"], sources: ["后端已发布课程/草稿"] });
    }
  }
  return extra;
}

function mergeDatabaseHistory(snapshot, db, excludeCourseId) {
  const extra = collectDatabaseVocabulary(db, excludeCourseId);
  for (const [word, record] of extra) {
    const existing = snapshot.history.get(word);
    if (existing) {
      existing.kinds = [...new Set([...existing.kinds, ...record.kinds])];
      existing.sources = [...new Set([...existing.sources, ...record.sources])];
    } else {
      snapshot.history.set(word, { word, kinds: [...record.kinds], sources: [...record.sources] });
    }
  }
  snapshot.historyWords = [...snapshot.history.keys()];
  return snapshot;
}

export function nextWeekNumber(db, snapshot) {
  const published = db.prepare("SELECT MAX(week) AS week FROM course_versions WHERE status = 'PUBLISHED'").get();
  const drafts = db.prepare("SELECT MAX(week) AS week FROM course_drafts").get();
  const maxKnown = Math.max(snapshot.lastWeek || 0, published?.week || 0, drafts?.week || 0);
  return maxKnown + 1;
}

export function buildGenerationPrompt({ snapshot, week, courseId, feedback = "", previous = null, learner = null }) {
  const summary = historySummary(snapshot);
  const system = [
    "你是 English Path 的课程设计助手。你必须严格遵守仓库中的课程生产规则。",
    "只输出一个 JSON 对象，不要输出 Markdown 代码围栏、解释或多余文字。",
    "不要虚构真题、外刊出处或日期；原创材料必须标注为原创。",
    "长难句必须先讲规则、给示范，再引导练习和独立检测。",
    "每题必须有唯一正确答案和解析；题干、选项、答案、解析必须一致。",
    "AI 生成的内容只是草稿，会被人工审核后才可能发布。"
  ].join("\n");

  const banned = summary.allHistoryWords.join(", ");
  const user = [
    `请生成 ${courseId}（阶段一第 ${week} 周）的完整七天课程 JSON。`,
    "",
    "【硬性约束】",
    `1. 课程编号必须是 ${courseId}，week 必须是 ${week}。`,
    "2. 必须包含 108 个核心候选新词：Day 1—6 每天 18 个（12 个阅读识别 + 6 个主动运用），总表 vocabulary 必须完整列出 108 个；不得与历史词汇或同词族重复。",
    "3. 必须包含 days[0..6]，对应 Day 1—Day 7；Day 1—6 每天 vocabulary 至少 18 个并与总表一致，Day 6 含迁移任务，Day 7 含周测结构与反思。",
    "4. 每天必须有：标题、阅读正文（>=120 字符且自然覆盖当天目标词）、材料来源、语法知识点+规则讲解+教师示范、至少 1 道引导练习、至少 2 道带答案与解析的独立检测题、听力/朗读任务、口语任务、复习安排。",
    "5. Day 7 的 weeklyTest 必须 totalScore=100 且至少 3 个部分。",
    "",
    "【历史已教学/已候选词（禁止重复，禁止同词族）】",
    banned || "（当前历史为空）",
    "",
    "【本周之前已完成的周】",
    summary.weeks.length ? summary.weeks.join(", ") : "（无）",
    ...(learner
      ? [
          "",
          "【学习者最近真实表现（来自网页提交，必须据此调整难度、词量与练习量）】",
          JSON.stringify(learner).slice(0, 2500),
          "规则：阅读正确率低于 60% 时降低新词密度与句法复杂度；60—80% 维持；高于 80% 可提高难度。不得编造未提供的数据。"
        ]
      : []),
    "",
    "【JSON 结构】",
    JSON.stringify(
      {
        courseId,
        stage: 1,
        week,
        title: "string",
        difficulty: "string",
        estimatedMinutes: 90,
        weeklyGoals: ["string", "string", "string"],
        vocabulary: [{ word: "string", pos: "string", meaning: "string", phrase: "string", example: "string", focus: "recognition|active" }],
        days: [
          {
            day: 1,
            title: "string",
            reading: { title: "string", text: "string", source: "English Path 原创" },
            vocabulary: [{ word: "string", pos: "string", meaning: "string", phrase: "string", example: "string", focus: "recognition|active" }],
            grammar: { point: "string", explanation: "string", demonstration: "string" },
            guidedPractice: ["string"],
            independentTest: { questions: [{ q: "string", options: ["A", "B", "C", "D"], answer: 0, explanation: "string" }] },
            listening: "string",
            speaking: "string",
            review: "string"
          }
        ],
        sourceNotes: "string"
      },
      null,
      2
    ),
    "",
    "只输出上述 JSON。"
  ].join("\n");

  if (!feedback) return { system, user };

  const issues = [];
  const errors = previous?.audit?.validation?.errors || [];
  for (const error of errors.slice(0, 15)) issues.push(`- 结构问题 ${error.path}：${error.message}`);
  const conflicts = previous?.audit?.dedupe?.summary?.conflicts || [];
  for (const conflict of conflicts.slice(0, 15)) {
    issues.push(`- 词汇冲突：${conflict.word}（${conflict.status}）${conflict.reason || ""}`);
  }

  const revisedUser = [
    user,
    "",
    "【这是对上一版草稿的修订】",
    issues.length ? "上一版存在的具体问题：" : "上一版需要按审核意见改进。",
    ...issues,
    "",
    "审核意见（必须逐条处理）：",
    feedback,
    "",
    "请输出修正后的完整 JSON（不要只输出改动片段）：保持七天完整结构、108 个候选词和每日 18 词分配、每题有答案与解析，",
    "核心新词不得与历史词重复或同词族；如果确实无法满足，请减少新词数量但保持结构完整。"
  ].join("\n");

  return { system, user: revisedUser };

  return { system, user };
}

export function parseModelJson(text) {
  let raw = String(text || "").trim();
  if (raw.startsWith("```")) {
    raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  }
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new HttpError(502, "invalid_model_output", "模型输出中找不到 JSON 对象");
  }
  const candidate = raw.slice(start, end + 1);
  try {
    return JSON.parse(candidate);
  } catch (error) {
    throw new HttpError(502, "invalid_model_output", "模型输出的 JSON 无法解析", { parseError: String(error.message) });
  }
}

function insertDraft(db, { courseId, week, status, markdown, payload, auditReport, provider, model }) {
  const at = nowIso();
  const result = db
    .prepare(
      `INSERT INTO course_drafts(course_id, week, status, markdown, payload, audit, provider, model, prompt_version, revision, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      courseId,
      week,
      status,
      markdown,
      JSON.stringify(payload),
      JSON.stringify(auditReport),
      provider,
      model,
      PROMPT_VERSION,
      at,
      at
    );
  return Number(result.lastInsertRowid);
}

function updateDraftStatus(db, draftId, status, patch = {}) {
  const current = db.prepare("SELECT * FROM course_drafts WHERE id = ?").get(draftId);
  if (!current) throw new HttpError(404, "draft_not_found", "草稿不存在");
  const next = {
    status,
    markdown: patch.markdown ?? current.markdown,
    payload: patch.payload !== undefined ? JSON.stringify(patch.payload) : current.payload,
    audit: patch.audit !== undefined ? JSON.stringify(patch.audit) : current.audit,
    revision: current.revision + 1
  };
  db.prepare("UPDATE course_drafts SET status = ?, markdown = ?, payload = ?, audit = ?, revision = ?, updated_at = ? WHERE id = ?").run(
    next.status,
    next.markdown,
    next.payload,
    next.audit,
    next.revision,
    nowIso(),
    draftId
  );
  return rowToDraft(db.prepare("SELECT * FROM course_drafts WHERE id = ?").get(draftId));
}

export function getDraft(db, draftId) {
  return rowToDraft(db.prepare("SELECT * FROM course_drafts WHERE id = ?").get(Number(draftId)));
}

export function listDrafts(db, limit = 20) {
  return db
    .prepare("SELECT * FROM course_drafts ORDER BY id DESC LIMIT ?")
    .all(limit)
    .map(rowToDraft);
}

function todayStartIso() {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  return day.toISOString();
}

/** 每日模型调用预算：按 audit_log 中的 provider.call 记录计数，进程重启也不会丢。 */
function enforceDailyBudget(db, config) {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action = 'provider.call' AND at >= ?")
    .get(todayStartIso());
  const used = Number(row?.count || 0);
  if (used >= config.ai.dailyCallLimit) {
    throw new HttpError(
      429,
      "ai_budget_exceeded",
      `今日模型调用次数已达上限（${config.ai.dailyCallLimit} 次），请明天再试或调整 AI_DAILY_CALL_LIMIT`,
      { limit: config.ai.dailyCallLimit, used }
    );
  }
}

function recordProviderCall(db, provider, result) {
  audit(db, {
    action: "provider.call",
    target: provider.name,
    detail: { model: result?.model || provider.model }
  });
}

function loadLearnerContext(db, userId) {
  if (!userId) return null;
  const reports = db
    .prepare("SELECT week, payload, created_at FROM weekly_reports WHERE user_id = ? ORDER BY id DESC LIMIT 3")
    .all(userId);
  const progress = db.prepare("SELECT payload, updated_at FROM progress_snapshots WHERE user_id = ?").get(userId);

  const weeklyReports = [];
  for (const row of reports) {
    const payload = safeParse(row.payload, {});
    const feedback = payload.learnerFeedback || {};
    weeklyReports.push({
      week: row.week,
      quiz: payload.quiz || null,
      actualStudyMinutes: Number.isFinite(payload.actualStudyMinutes) ? payload.actualStudyMinutes : null,
      difficultWords: Array.isArray(feedback.difficultWords) ? feedback.difficultWords.slice(0, 20).map(String) : [],
      notes: [feedback.grammarProblems, feedback.readingDifficulty, feedback.listeningDifficulty, feedback.speakingFeedback]
        .filter(Boolean)
        .map((item) => String(item).slice(0, 120))
    });
  }

  let progressSummary = null;
  if (progress) {
    const payload = safeParse(progress.payload, {});
    progressSummary = {
      minutes: Number.isFinite(payload.minutes) ? payload.minutes : null,
      completedCourses: Array.isArray(payload.completed) ? payload.completed.length : 0,
      masteredWords: Array.isArray(payload.vocabulary)
        ? payload.vocabulary.filter((item) => item?.status === "掌握").length
        : 0,
      errorCount: Array.isArray(payload.errors) ? payload.errors.length : 0,
      latestQuiz:
        Array.isArray(payload.quizResults) && payload.quizResults.length
          ? payload.quizResults[payload.quizResults.length - 1]
          : null
    };
  }

  if (!weeklyReports.length && !progressSummary) return null;
  return { weeklyReports, progress: progressSummary };
}

function evaluateCourse({ db, config, course, targetWeek, courseId, provider, result, learner = null }) {
  const snapshot = loadCurriculumSnapshot(config.curriculumDir);
  mergeDatabaseHistory(snapshot, db, courseId);
  const validation = validateCourse(course, { expectedWeek: targetWeek, expectedCourseId: courseId });
  const candidates = Array.isArray(course.vocabulary) ? course.vocabulary.map((entry) => entry.word) : [];
  const dedupeReport = auditCandidates(candidates, snapshot.history);
  const dedupeSummary = summarizeAudit(dedupeReport);
  const auditReport = {
    promptVersion: PROMPT_VERSION,
    provider: provider.name,
    model: result?.model || provider.model,
    generatedAt: nowIso(),
    validation,
    dedupe: { summary: dedupeSummary, rows: dedupeReport },
    historyCovered: {
      curriculumFiles: snapshot.files.length,
      historyWords: snapshot.historyWords.length,
      weeks: snapshot.weeks
    },
    learnerIncluded: Boolean(learner)
  };
  const status =
    !validation.ok || dedupeSummary.conflicts.length > 0 ? DRAFT_STATUS.NEEDS_REVISION : DRAFT_STATUS.REVIEW;
  return { validation, dedupeSummary, auditReport, status };
}

/**
 * 生成课程草稿。任何结构/去重失败都会落成 NEEDS_REVISION 草稿并返回问题清单，
 * 绝不自动发布。
 */
export async function generateDraft({ db, config, provider, week, actor = "system", userId = null }) {
  const snapshot = loadCurriculumSnapshot(config.curriculumDir);
  const targetWeek = Number.isInteger(week) ? week : nextWeekNumber(db, snapshot);
  if (targetWeek < 1 || targetWeek > 52) {
    throw new HttpError(400, "invalid_week", "week 必须在 1—52 之间");
  }
  const courseId = courseIdForWeek(targetWeek);
  mergeDatabaseHistory(snapshot, db, courseId);
  const learner = loadLearnerContext(db, userId);
  const prompt = buildGenerationPrompt({ snapshot, week: targetWeek, courseId, learner });

  enforceDailyBudget(db, config);
  const result = await provider.generateCourse({
    system: prompt.system,
    user: prompt.user,
    week: targetWeek,
    courseId,
    bannedWords: new Set(snapshot.historyWords)
  });

  if (!result || typeof result.text !== "string") {
    throw new HttpError(500, "provider_contract", "Provider 返回结构不合法");
  }
  recordProviderCall(db, provider, result);

  const course = parseModelJson(result.text);
  const evaluated = evaluateCourse({ db, config, course, targetWeek, courseId, provider, result, learner });
  const markdown = evaluated.validation.ok ? renderCourseMarkdown(course) : "";

  const draftId = insertDraft(db, {
    courseId,
    week: targetWeek,
    status: evaluated.status,
    markdown,
    payload: course,
    auditReport: evaluated.auditReport,
    provider: provider.name,
    model: result.model || provider.model
  });

  audit(db, {
    actor,
    action: "course.generate",
    target: courseId,
    detail: {
      draftId,
      status: evaluated.status,
      errors: evaluated.validation.errors.length,
      conflicts: evaluated.dedupeSummary.conflicts.length
    }
  });

  return {
    draft: getDraft(db, draftId),
    validation: evaluated.validation,
    dedupe: evaluated.dedupeSummary,
    status: evaluated.status
  };
}

/**
 * 按人工审核意见修订草稿：重新调用模型，用同一份历史做结构校验与去重，
 * 更新原草稿（revision +1），不会自动批准或发布。
 */
export async function reviseDraft({ db, config, provider, draftId, feedback, actor = "user", userId = null }) {
  const draft = getDraft(db, draftId);
  if (!draft) throw new HttpError(404, "draft_not_found", "草稿不存在");
  if (![DRAFT_STATUS.NEEDS_REVISION, DRAFT_STATUS.REVIEW].includes(draft.status)) {
    throw new HttpError(409, "invalid_status", `当前状态 ${draft.status} 不能修订（只有待审核/需要修订的草稿可以）`);
  }
  if (typeof feedback !== "string" || feedback.trim().length < 5) {
    throw new HttpError(400, "feedback_required", "修订意见至少需要 5 个字");
  }
  if (draft.revision >= 6) {
    throw new HttpError(409, "revision_limit", "这份草稿已修订 6 次，请重新生成新草稿");
  }

  const snapshot = loadCurriculumSnapshot(config.curriculumDir);
  mergeDatabaseHistory(snapshot, db, draft.courseId);
  const learner = loadLearnerContext(db, userId);
  const prompt = buildGenerationPrompt({
    snapshot,
    week: draft.week,
    courseId: draft.courseId,
    feedback: feedback.trim(),
    previous: draft,
    learner
  });

  enforceDailyBudget(db, config);
  const result = await provider.generateCourse({
    system: prompt.system,
    user: prompt.user,
    week: draft.week,
    courseId: draft.courseId,
    bannedWords: new Set(snapshot.historyWords),
    feedback: feedback.trim()
  });
  if (!result || typeof result.text !== "string") {
    throw new HttpError(500, "provider_contract", "Provider 返回结构不合法");
  }
  recordProviderCall(db, provider, result);

  const course = parseModelJson(result.text);
  const evaluated = evaluateCourse({
    db,
    config,
    course,
    targetWeek: draft.week,
    courseId: draft.courseId,
    provider,
    result,
    learner
  });
  const history = [
    ...(Array.isArray(draft.audit?.revisions) ? draft.audit.revisions : []),
    {
      at: nowIso(),
      actor,
      feedback: feedback.trim(),
      status: evaluated.status,
      errors: evaluated.validation.errors.length,
      conflicts: evaluated.dedupeSummary.conflicts.length
    }
  ];
  const nextAudit = { ...evaluated.auditReport, revisions: history };
  if (draft.audit?.review) nextAudit.review = draft.audit.review;

  updateDraftStatus(db, draftId, evaluated.status, {
    markdown: evaluated.validation.ok ? renderCourseMarkdown(course) : "",
    payload: course,
    audit: nextAudit
  });

  audit(db, {
    actor,
    action: "course.revise",
    target: draft.courseId,
    detail: {
      draftId: Number(draftId),
      status: evaluated.status,
      errors: evaluated.validation.errors.length,
      conflicts: evaluated.dedupeSummary.conflicts.length
    }
  });

  return {
    draft: getDraft(db, draftId),
    validation: evaluated.validation,
    dedupe: evaluated.dedupeSummary,
    status: evaluated.status
  };
}

function assertVocabularyClean(config, course, db) {
  const snapshot = loadCurriculumSnapshot(config.curriculumDir);
  mergeDatabaseHistory(snapshot, db, course?.courseId);
  const candidates = Array.isArray(course.vocabulary) ? course.vocabulary.map((entry) => entry.word) : [];
  const report = auditCandidates(candidates, snapshot.history);
  const summary = summarizeAudit(report);
  if (summary.conflicts.length > 0) {
    throw new HttpError(422, "vocabulary_conflict", "课程核心词与历史词汇冲突，不能批准或发布", {
      conflicts: summary.conflicts,
      historyWords: snapshot.historyWords.length
    });
  }
  return summary;
}

export function reviewDraft({ db, config, draftId, approve, feedback = "", actor = "user" }) {
  const draft = getDraft(db, draftId);
  if (!draft) throw new HttpError(404, "draft_not_found", "草稿不存在");
  if (draft.status === DRAFT_STATUS.PUBLISHED) {
    throw new HttpError(409, "already_published", "已发布的草稿不能再审核");
  }
  if (approve === true) {
    if (!["REVIEW", "NEEDS_REVISION"].includes(draft.status)) {
      throw new HttpError(409, "invalid_status", `当前状态 ${draft.status} 不能批准`);
    }
    const validation = validateCourse(draft.payload, {
      expectedWeek: draft.week,
      expectedCourseId: draft.courseId
    });
    if (!validation.ok) {
      throw new HttpError(422, "validation_failed", "课程结构仍有问题，不能批准", validation.errors);
    }
    const dedupe = assertVocabularyClean(config, draft.payload, db);
    const nextDraft = updateDraftStatus(db, draftId, DRAFT_STATUS.APPROVED, {
      markdown: renderCourseMarkdown(draft.payload),
      audit: { ...draft.audit, review: { approvedAt: nowIso(), approvedBy: actor, feedback }, dedupe: { summary: dedupe } }
    });
    audit(db, { actor, action: "course.review.approve", target: draft.courseId, detail: { draftId } });
    return nextDraft;
  }

  if (draft.status !== "NEEDS_REVISION") {
    updateDraftStatus(db, draftId, DRAFT_STATUS.NEEDS_REVISION, {
      audit: { ...draft.audit, review: { rejectedAt: nowIso(), rejectedBy: actor, feedback } }
    });
  } else {
    updateDraftStatus(db, draftId, DRAFT_STATUS.NEEDS_REVISION, {
      audit: { ...draft.audit, review: { rejectedAt: nowIso(), rejectedBy: actor, feedback } }
    });
  }
  audit(db, { actor, action: "course.review.reject", target: draft.courseId, detail: { draftId, feedback } });
  return getDraft(db, draftId);
}

export function publishDraft({ db, config, draftId, confirm, actor = "user" }) {
  if (confirm !== true) {
    throw new HttpError(400, "confirmation_required", "发布必须显式确认（confirm 必须为 true）");
  }
  const draft = getDraft(db, draftId);
  if (!draft) throw new HttpError(404, "draft_not_found", "草稿不存在");
  if (draft.status !== DRAFT_STATUS.APPROVED) {
    throw new HttpError(409, "not_approved", `只有已批准的草稿才能发布，当前状态 ${draft.status}`);
  }
  const validation = validateCourse(draft.payload, {
    expectedWeek: draft.week,
    expectedCourseId: draft.courseId
  });
  if (!validation.ok) {
    throw new HttpError(422, "validation_failed", "发布前复检失败", validation.errors);
  }
  // 发布前再查一次历史词汇：防止批准后又出现新的历史课程导致重复。
  const dedupe = assertVocabularyClean(config, draft.payload, db);

  const previous = db
    .prepare("SELECT MAX(version) AS version FROM course_versions WHERE course_id = ?")
    .get(draft.courseId);
  const version = (previous?.version || 0) + 1;
  const markdown = renderCourseMarkdown(draft.payload);
  const checksum = crypto.createHash("sha256").update(markdown).digest("hex");
  const at = nowIso();

  db.exec("BEGIN");
  try {
    db.prepare("UPDATE course_versions SET status = 'SUPERSEDED' WHERE course_id = ? AND status = 'PUBLISHED'").run(
      draft.courseId
    );
    db.prepare(
      `INSERT INTO course_versions(course_id, week, version, status, markdown, payload, audit, model, prompt_version, checksum, created_at, published_at, published_by)
       VALUES(?, ?, ?, 'PUBLISHED', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      draft.courseId,
      draft.week,
      version,
      markdown,
      JSON.stringify(draft.payload),
      JSON.stringify(draft.audit),
      draft.model,
      draft.promptVersion,
      checksum,
      at,
      at,
      actor
    );
    db.prepare("UPDATE course_drafts SET status = 'PUBLISHED', revision = revision + 1, updated_at = ? WHERE id = ?").run(
      at,
      draft.id
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  audit(db, {
    actor,
    action: "course.publish",
    target: draft.courseId,
    detail: { draftId: draft.id, version, checksum, dedupe: dedupe.byStatus }
  });

  return { courseId: draft.courseId, week: draft.week, version, checksum, publishedAt: at, markdown };
}

export function listPublished(db) {
  return db
    .prepare(
      `SELECT course_id AS courseId, week, version, status, checksum, published_at AS publishedAt
       FROM course_versions WHERE status = 'PUBLISHED' ORDER BY week ASC`
    )
    .all();
}

export function getPublished(db, courseId) {
  const row = db
    .prepare(
      `SELECT course_id AS courseId, week, version, markdown, payload, audit, checksum, published_at AS publishedAt
       FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED'`
    )
    .get(String(courseId));
  if (!row) return null;
  return { ...row, payload: safeParse(row.payload, {}), audit: safeParse(row.audit, {}) };
}

export function listVersions(db, courseId) {
  return db
    .prepare(
      `SELECT version, status, checksum, published_at AS publishedAt, created_at AS createdAt
       FROM course_versions WHERE course_id = ? ORDER BY version DESC`
    )
    .all(String(courseId));
}

export function rollbackCourse({ db, courseId, version, actor = "user" }) {
  const target = db
    .prepare("SELECT * FROM course_versions WHERE course_id = ? AND version = ?")
    .get(String(courseId), Number(version));
  if (!target) throw new HttpError(404, "version_not_found", "指定版本不存在");
  if (target.status === "PUBLISHED") {
    throw new HttpError(409, "already_current", "该版本已经是当前发布版本");
  }
  const at = nowIso();
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE course_versions SET status = 'SUPERSEDED' WHERE course_id = ? AND status = 'PUBLISHED'").run(
      String(courseId)
    );
    db.prepare("UPDATE course_versions SET status = 'PUBLISHED', published_at = ? WHERE id = ?").run(at, target.id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  audit(db, { actor, action: "course.rollback", target: courseId, detail: { version: Number(version) } });
  return { courseId, version: Number(version), publishedAt: at };
}
