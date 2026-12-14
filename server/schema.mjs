const COURSE_ID_RE = /^EP-S1-W\d{2}$/;

function isNonEmptyString(value, minLength = 1) {
  return typeof value === "string" && value.trim().length >= minLength;
}

function pushError(errors, path, message) {
  errors.push({ path, message });
}

/**
 * 校验 AI 生成的课程 JSON。
 * 目标是「结构可渲染 + 答案是自洽的」，不判断教学内容质量（那需要人工审核）。
 */
export function validateCourse(course, { expectedWeek, expectedCourseId, minCoreWords = 108 } = {}) {
  const errors = [];
  const warnings = [];

  if (!course || typeof course !== "object" || Array.isArray(course)) {
    return { ok: false, errors: [{ path: "$", message: "课程必须是一个 JSON 对象" }], warnings };
  }

  if (!COURSE_ID_RE.test(String(course.courseId || ""))) {
    pushError(errors, "courseId", "课程编号必须形如 EP-S1-W03");
  }
  if (expectedCourseId && course.courseId !== expectedCourseId) {
    pushError(errors, "courseId", `课程编号应为 ${expectedCourseId}，实际为 ${course.courseId}`);
  }
  if (!Number.isInteger(course.week)) {
    pushError(errors, "week", "week 必须是整数");
  } else if (expectedWeek && course.week !== expectedWeek) {
    pushError(errors, "week", `week 应为 ${expectedWeek}，实际为 ${course.week}`);
  }
  if (!isNonEmptyString(course.title, 4)) pushError(errors, "title", "缺少课程标题");
  if (!Number.isInteger(course.stage)) warnings.push({ path: "stage", message: "建议提供 stage（阶段编号）" });
  if (!isNonEmptyString(course.difficulty, 2)) warnings.push({ path: "difficulty", message: "建议提供难度说明" });
  if (!Number.isFinite(course.estimatedMinutes)) {
    warnings.push({ path: "estimatedMinutes", message: "建议提供预计学习分钟数" });
  }

  if (!Array.isArray(course.weeklyGoals) || course.weeklyGoals.length < 3) {
    pushError(errors, "weeklyGoals", "至少需要 3 条本周目标");
  } else if (course.weeklyGoals.some((goal) => !isNonEmptyString(goal, 2))) {
    pushError(errors, "weeklyGoals", "本周目标不能为空");
  }

  if (!Array.isArray(course.vocabulary)) {
    pushError(errors, "vocabulary", "缺少核心词汇数组");
  } else {
    if (course.vocabulary.length < minCoreWords) {
      pushError(errors, "vocabulary", `核心新词至少 ${minCoreWords} 个，当前 ${course.vocabulary.length} 个`);
    }
    const seen = new Set();
    const recognitionTotal = course.vocabulary.filter((entry) => entry?.focus === "recognition").length;
    const activeTotal = course.vocabulary.filter((entry) => entry?.focus === "active").length;
    if (recognitionTotal !== 72 || activeTotal !== 36) pushError(errors, "vocabulary", "全周必须有 72 个阅读识别词和 36 个主动运用词");
    course.vocabulary.forEach((entry, index) => {
      const path = `vocabulary[${index}]`;
      if (!isNonEmptyString(entry?.word, 2)) {
        pushError(errors, path, "缺少 word");
        return;
      }
      const key = entry.word.trim().toLowerCase();
      if (seen.has(key)) pushError(errors, path, `核心词重复：${entry.word}`);
      seen.add(key);
      for (const field of ["pos", "meaning", "phrase", "example"]) {
        if (!isNonEmptyString(entry[field], 2)) pushError(errors, `${path}.${field}`, `缺少 ${field}`);
      }
    });
  }

  const courseVocabulary = new Set((Array.isArray(course.vocabulary) ? course.vocabulary : []).map((entry) => String(entry?.word || "").trim().toLowerCase()).filter(Boolean));
  const scheduledVocabulary = new Set();
  if (!Array.isArray(course.days) || course.days.length !== 7) {
    pushError(errors, "days", "必须包含 Day 1—Day 7 共 7 天");
  } else {
    course.days.forEach((day, index) => {
      const path = `days[${index}]`;
      const expectedDay = index + 1;
      if (day?.day !== expectedDay) pushError(errors, `${path}.day`, `第 ${index + 1} 个元素应为 Day ${expectedDay}`);
      if (!isNonEmptyString(day?.title, 3)) pushError(errors, `${path}.title`, "缺少当天标题");

      if (index < 6 && (!Array.isArray(day?.vocabulary) || day.vocabulary.length !== 18)) {
        pushError(errors, `days[${index}].vocabulary`, "Day 1—Day 6 每天必须恰好包含 18 个新词条");
      }
      if (index < 6 && Array.isArray(day?.vocabulary) && day.vocabulary.length === 18) {
        const recognition = day.vocabulary.filter((entry) => entry?.focus === "recognition").length;
        const active = day.vocabulary.filter((entry) => entry?.focus === "active").length;
        if (recognition !== 12 || active !== 6) pushError(errors, `days[${index}].vocabulary`, "每天必须分为 12 个阅读识别词和 6 个主动运用词");
      }
      if (Array.isArray(day?.vocabulary) && day.vocabulary.length > 0) {
        const dailySeen = new Set();
        day.vocabulary.forEach((entry, wordIndex) => {
          const key = String(entry?.word || "").trim().toLowerCase();
          if (!key) pushError(errors, `days[${index}].vocabulary[${wordIndex}].word`, "当天词汇缺少 word");
          else if (dailySeen.has(key)) pushError(errors, `days[${index}].vocabulary[${wordIndex}].word`, "当天词汇重复");
          else dailySeen.add(key);
          if (key && !courseVocabulary.has(key)) pushError(errors, `days[${index}].vocabulary[${wordIndex}].word`, "当天词汇必须存在于全周词汇总表");
          if (index < 6 && key && scheduledVocabulary.has(key)) pushError(errors, `days[${index}].vocabulary[${wordIndex}].word`, "新词不得在不同学习日重复分配");
          if (index < 6 && key) scheduledVocabulary.add(key);
        });
      }

      const reading = day?.reading;
      if (!reading || !isNonEmptyString(reading.text, 120)) {
        pushError(errors, `${path}.reading.text`, "阅读正文至少 120 个字符");
      }
      if (!reading || !isNonEmptyString(reading.source, 4)) {
        pushError(errors, `${path}.reading.source`, "必须标明材料来源（原创/真题/外刊）");
      }
      if (reading && isNonEmptyString(reading.source, 4) && /真题|外刊/.test(reading.source) && !/\d{4}|原创/.test(reading.source)) {
        warnings.push({ path: `${path}.reading.source`, message: "声称真题/外刊来源时应给出可核实信息" });
      }

      const grammar = day?.grammar;
      if (!grammar || !isNonEmptyString(grammar.point, 3)) pushError(errors, `${path}.grammar.point`, "缺少语法知识点");
      if (!grammar || !isNonEmptyString(grammar.explanation, 40)) {
        pushError(errors, `${path}.grammar.explanation`, "规则讲解至少 40 个字符（先讲规则）");
      }
      if (!grammar || !isNonEmptyString(grammar.demonstration, 40)) {
        pushError(errors, `${path}.grammar.demonstration`, "教师完整示范至少 40 个字符");
      }

      if (!Array.isArray(day?.guidedPractice) || day.guidedPractice.length < 1) {
        pushError(errors, `${path}.guidedPractice`, "至少 1 道引导练习");
      }
      const questions = day?.independentTest?.questions;
      if (!Array.isArray(questions) || questions.length < 2) {
        pushError(errors, `${path}.independentTest.questions`, "独立检测至少 2 题");
      } else {
        questions.forEach((question, questionIndex) => {
          const qPath = `${path}.independentTest.questions[${questionIndex}]`;
          if (!isNonEmptyString(question?.q, 5)) pushError(errors, `${qPath}.q`, "缺少题干");
          if (!Array.isArray(question?.options) || question.options.length < 2) {
            pushError(errors, `${qPath}.options`, "至少 2 个选项");
          }
          if (!Number.isInteger(question?.answer) || question.answer < 0 || question.answer >= (question?.options?.length || 0)) {
            pushError(errors, `${qPath}.answer`, "answer 必须是合法选项下标");
          }
          if (!isNonEmptyString(question?.explanation, 10)) {
            pushError(errors, `${qPath}.explanation`, "每题必须有解析");
          }
        });
      }

      for (const field of ["listening", "speaking", "review"]) {
        if (!isNonEmptyString(day?.[field], 10)) {
          pushError(errors, `${path}.${field}`, `缺少 ${field} 任务（至少 10 个字符）`);
        }
      }
    });

    const day6 = course.days[5];
    if (!isNonEmptyString(day6?.migration, 20)) {
      pushError(errors, "days[5].migration", "Day 6 必须有陌生材料迁移任务");
    }
    const day7 = course.days[6];
    if (!isNonEmptyString(day7?.reflection, 10)) {
      pushError(errors, "days[6].reflection", "Day 7 必须有反思任务");
    }
    const weeklyTest = day7?.weeklyTest;
    if (!weeklyTest || !Number.isFinite(weeklyTest.totalScore) || !Array.isArray(weeklyTest.sections) || weeklyTest.sections.length < 3) {
      pushError(errors, "days[6].weeklyTest", "Day 7 必须有周测结构（totalScore + 至少 3 个部分）");
    }
  }

  if (!isNonEmptyString(course.sourceNotes, 10)) {
    pushError(errors, "sourceNotes", "必须说明全部材料的来源");
  }

  return { ok: errors.length === 0, errors, warnings };
}

function escapeCell(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** 把课程 JSON 渲染成与现有 week.js 兼容的 Markdown（# Day N｜标题）。 */
export function renderCourseMarkdown(course) {
  const lines = [];
  lines.push(`# English Path｜阶段一·第 ${course.week} 周课程包（AI 草稿，需审核后发布）`);
  lines.push("");
  lines.push(`> 课程编号：${course.courseId}　版本：${course.version || "draft"}　状态：DRAFT`);
  lines.push(`> 难度：${course.difficulty || "待评估"}　预计用时：${course.estimatedMinutes || "约 90"} 分钟/天`);
  lines.push("");
  lines.push("## 本周学习目标");
  lines.push("");
  for (const goal of course.weeklyGoals || []) lines.push(`- ${goal}`);
  lines.push("");
  lines.push("## 本周核心新词");
  lines.push("");
  lines.push("| 词汇 | 词性 | 语境义 | 常见搭配 | 例句 |");
  lines.push("|---|---|---|---|---|");
  for (const word of course.vocabulary || []) {
    lines.push(
      `| ${escapeCell(word.word)} | ${escapeCell(word.pos)} | ${escapeCell(word.meaning)} | ${escapeCell(word.phrase)} | ${escapeCell(word.example)} |`
    );
  }
  lines.push("");

  for (const day of course.days || []) {
    lines.push(`# Day ${day.day}｜${day.title}`);
    lines.push("");
    lines.push("## A. 阅读材料");
    lines.push("");
    lines.push(`来源：${day.reading?.source || "未标注"}`);
    lines.push("");
    lines.push(day.reading?.text || "");
    lines.push("");
    lines.push("## B. 重点词汇");
    lines.push("");
    lines.push("| 词汇 | 词性 | 语境义 | 常见搭配 | 例句 |");
    lines.push("|---|---|---|---|---|");
    for (const word of day.vocabulary || course.vocabulary || []) {
      lines.push(
        `| ${escapeCell(word.word)} | ${escapeCell(word.pos)} | ${escapeCell(word.meaning)} | ${escapeCell(word.phrase)} | ${escapeCell(word.example)} |`
      );
    }
    lines.push("");
    lines.push("## C. 语法教学");
    lines.push("");
    lines.push(`**知识点：** ${day.grammar?.point || ""}`);
    lines.push("");
    lines.push(day.grammar?.explanation || "");
    lines.push("");
    lines.push("**教师示范：**");
    lines.push("");
    lines.push(day.grammar?.demonstration || "");
    lines.push("");
    lines.push("## D. 引导练习");
    lines.push("");
    for (const item of day.guidedPractice || []) {
      lines.push(`- ${typeof item === "string" ? item : item.q || JSON.stringify(item)}`);
    }
    lines.push("");
    lines.push("## E. 独立检测与答案");
    lines.push("");
    const questions = day.independentTest?.questions || [];
    questions.forEach((question, index) => {
      lines.push(`${index + 1}. ${question.q}`);
      (question.options || []).forEach((option, optionIndex) => {
        const letter = String.fromCharCode(65 + optionIndex);
        lines.push(`   - ${letter}. ${option}`);
      });
      const answerLetter = String.fromCharCode(65 + question.answer);
      lines.push(`   - 答案：${answerLetter}｜解析：${question.explanation}`);
      lines.push("");
    });
    lines.push("## F. 听力与口语");
    lines.push("");
    lines.push(`**听力/朗读：** ${day.listening || ""}`);
    lines.push("");
    lines.push(`**口语输出：** ${day.speaking || ""}`);
    lines.push("");
    lines.push(`**复习安排：** ${day.review || ""}`);
    lines.push("");
    if (day.migration) {
      lines.push("**迁移任务：**");
      lines.push("");
      lines.push(day.migration);
      lines.push("");
    }
    if (day.reflection) {
      lines.push("**学习反思：**");
      lines.push("");
      lines.push(day.reflection);
      lines.push("");
    }
    if (day.weeklyTest) {
      lines.push("## 周测结构");
      lines.push("");
      lines.push(`总分：${day.weeklyTest.totalScore}`);
      lines.push("");
      for (const section of day.weeklyTest.sections) {
        lines.push(`- ${section.name || section.title || "部分"}：${section.score ?? ""} 分`);
      }
      lines.push("");
    }
  }

  lines.push("## 课程来源说明");
  lines.push("");
  lines.push(course.sourceNotes || "");
  lines.push("");
  return lines.join("\n");
}
