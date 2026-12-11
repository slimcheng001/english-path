import test from "node:test";
import assert from "node:assert/strict";
import { buildGenerationPrompt } from "../pipeline.mjs";

const snapshot = {
  curriculumDir: "curriculum",
  files: [],
  courses: [],
  ledgerEntries: [],
  history: new Map(),
  historyWords: ["consistency", "significant"],
  weeks: [1, 2],
  lastWeek: 2
};

test("没有学习数据时提示词不含学习者段落", () => {
  const prompt = buildGenerationPrompt({ snapshot, week: 3, courseId: "EP-S1-W03" });
  assert.ok(!prompt.user.includes("学习者最近真实表现"));
  assert.ok(prompt.user.includes("EP-S1-W03"));
  assert.ok(prompt.user.includes("consistency"));
});

test("有学习数据时提示词包含真实表现并给出难度规则", () => {
  const learner = {
    weeklyReports: [
      {
        week: 1,
        quiz: { score: 55, total: 100 },
        actualStudyMinutes: 420,
        difficultWords: ["consistency"],
        notes: ["定语从句混淆"]
      }
    ],
    progress: { minutes: 420, completedCourses: 1, masteredWords: 2, errorCount: 3, latestQuiz: { score: 55, total: 100 } }
  };
  const prompt = buildGenerationPrompt({ snapshot, week: 3, courseId: "EP-S1-W03", learner });
  assert.ok(prompt.user.includes("学习者最近真实表现"));
  assert.ok(prompt.user.includes("55"));
  assert.ok(prompt.user.includes("定语从句混淆"));
  assert.ok(prompt.user.includes("低于 60%"));
  assert.ok(prompt.user.length < 20000, "提示词不应无限膨胀");
});

test("修订模式的提示词包含审核意见与上一版问题", () => {
  const prompt = buildGenerationPrompt({
    snapshot,
    week: 3,
    courseId: "EP-S1-W03",
    feedback: "请补齐七天结构与核心新词",
    previous: {
      audit: {
        validation: { ok: false, errors: [{ path: "days", message: "必须包含 Day 1—Day 7" }] },
        dedupe: { summary: { conflicts: [{ word: "consistency", status: "DUPLICATE", reason: "已教学" }] } }
      }
    }
  });
  assert.ok(prompt.user.includes("这是对上一版草稿的修订"));
  assert.ok(prompt.user.includes("请补齐七天结构与核心新词"));
  assert.ok(prompt.user.includes("days"));
  assert.ok(prompt.user.includes("consistency"));
});
