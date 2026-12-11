import test from "node:test";
import assert from "node:assert/strict";
import { startTestServer, bootstrapOwner, generateMockCourseText } from "./helpers.mjs";

test("完整课程流水线：生成 → 审核 → 发布 → 版本 → 回滚", async () => {
  const server = await startTestServer();
  try {
    const token = await bootstrapOwner(server);

    const generated = await server.request("POST", "/api/courses/generate", { token, body: {} });
    assert.equal(generated.status, 201, JSON.stringify(generated.body).slice(0, 500));
    const { draft, validation, dedupe, status } = generated.body;
    assert.equal(status, "REVIEW");
    assert.equal(validation.ok, true);
    assert.equal(draft.courseId, "EP-S1-W03");
    assert.equal(draft.week, 3);
    assert.equal(draft.payload.vocabulary.length, 25);
    assert.equal(dedupe.byStatus.NEW, 25);
    assert.equal(dedupe.byStatus.DUPLICATE, 0);
    assert.ok(draft.markdown.includes("# Day 1｜"));
    assert.ok(draft.markdown.includes("# Day 7｜"));

    const early = await server.request("POST", `/api/courses/drafts/${draft.id}/publish`, {
      token,
      body: { confirm: true }
    });
    assert.equal(early.status, 409);
    assert.equal(early.body.error, "not_approved");

    const approved = await server.request("POST", `/api/courses/drafts/${draft.id}/review`, {
      token,
      body: { approve: true, feedback: "结构与词汇审计通过（测试）" }
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.draft.status, "APPROVED");

    const noConfirm = await server.request("POST", `/api/courses/drafts/${draft.id}/publish`, {
      token,
      body: {}
    });
    assert.equal(noConfirm.status, 400);
    assert.equal(noConfirm.body.error, "confirmation_required");

    const published = await server.request("POST", `/api/courses/drafts/${draft.id}/publish`, {
      token,
      body: { confirm: true }
    });
    assert.equal(published.status, 201);
    assert.equal(published.body.published.version, 1);
    assert.match(published.body.published.checksum, /^[0-9a-f]{64}$/);

    const list = await server.request("GET", "/api/courses");
    assert.equal(list.status, 200);
    assert.equal(list.body.courses.length, 1);
    assert.equal(list.body.courses[0].week, 3);
    assert.equal(list.body.courses[0].version, 1);

    const course = await server.request("GET", "/api/courses/EP-S1-W03");
    assert.equal(course.status, 200);
    assert.equal(course.body.course.version, 1);
    assert.ok(course.body.course.markdown.includes("# Day 7｜"));

    const missing = await server.request("GET", "/api/courses/EP-S1-W09");
    assert.equal(missing.status, 404);

    // 第二批：同一课程发布第二版
    const generated2 = await server.request("POST", "/api/courses/generate", { token, body: { week: 3 } });
    assert.equal(generated2.status, 201);
    const draft2 = generated2.body.draft;
    await server.request("POST", `/api/courses/drafts/${draft2.id}/review`, { token, body: { approve: true } });
    const published2 = await server.request("POST", `/api/courses/drafts/${draft2.id}/publish`, {
      token,
      body: { confirm: true }
    });
    assert.equal(published2.status, 201);
    assert.equal(published2.body.published.version, 2);

    const versions = await server.request("GET", "/api/courses/EP-S1-W03/versions", { token });
    assert.deepEqual(
      versions.body.versions.map((entry) => entry.version),
      [2, 1]
    );
    assert.equal(versions.body.versions[0].status, "PUBLISHED");
    assert.equal(versions.body.versions[1].status, "SUPERSEDED");

    const rollback = await server.request("POST", "/api/courses/EP-S1-W03/rollback", {
      token,
      body: { version: 1 }
    });
    assert.equal(rollback.status, 200);
    const afterRollback = await server.request("GET", "/api/courses/EP-S1-W03");
    assert.equal(afterRollback.body.course.version, 1);

    const rollbackAgain = await server.request("POST", "/api/courses/EP-S1-W03/rollback", {
      token,
      body: { version: 2 }
    });
    assert.equal(rollbackAgain.status, 200);
    const restored = await server.request("GET", "/api/courses/EP-S1-W03");
    assert.equal(restored.body.course.version, 2);

    const dupRollback = await server.request("POST", "/api/courses/EP-S1-W03/rollback", {
      token,
      body: { version: 2 }
    });
    assert.equal(dupRollback.status, 409);
  } finally {
    await server.close();
  }
});

test("跨周去重包含数据库已发布课程（同周自身除外）", async () => {
  let scripted = null;
  const provider = {
    name: "scripted",
    model: "test-model",
    async generateCourse({ week, courseId, bannedWords }) {
      if (scripted) {
        const clone = structuredClone(scripted);
        clone.courseId = courseId;
        clone.week = week;
        return { text: JSON.stringify(clone), model: "test-model" };
      }
      const base = await generateMockCourseText(week, bannedWords);
      base.courseId = courseId;
      base.week = week;
      return { text: JSON.stringify(base), model: "test-model" };
    }
  };
  const server = await startTestServer({ provider });
  try {
    const token = await bootstrapOwner(server);

    const gen3 = await server.request("POST", "/api/courses/generate", { token, body: { week: 3 } });
    assert.equal(gen3.body.status, "REVIEW");
    const draft3 = gen3.body.draft;
    await server.request("POST", `/api/courses/drafts/${draft3.id}/review`, { token, body: { approve: true } });
    const published = await server.request("POST", `/api/courses/drafts/${draft3.id}/publish`, {
      token,
      body: { confirm: true }
    });
    assert.equal(published.status, 201);

    const course = await server.request("GET", "/api/courses/EP-S1-W03");
    assert.equal(course.status, 200);

    // 同一门课重新生成时，必须排除它自身的历史版本，否则任何修订都会被误判重复
    const gen3b = await server.request("POST", "/api/courses/generate", { token, body: { week: 3 } });
    assert.equal(gen3b.body.status, "REVIEW");
    assert.equal(gen3b.body.dedupe.byStatus.DUPLICATE, 0);

    scripted = course.body.course.payload;
    // 用 W03 已发布的同一批词生成 W04：必须被数据库历史识别为重复
    const gen4 = await server.request("POST", "/api/courses/generate", { token, body: { week: 4 } });
    assert.equal(gen4.body.status, "NEEDS_REVISION");
    assert.equal(gen4.body.dedupe.byStatus.NEW, 0);
    assert.ok(gen4.body.dedupe.conflicts.length >= 20);
  } finally {
    await server.close();
  }
});

test("与历史词汇重复的课程会被标为 NEEDS_REVISION 且无法批准", async () => {
  const conflictProvider = {
    name: "conflict",
    model: "test-model",
    async generateCourse({ week, courseId, bannedWords }) {
      const course = await generateMockCourseText(week, bannedWords);
      course.courseId = courseId;
      course.week = week;
      // consistency 是 W01 已登记的核心词，且不在 mock 词库里，避免「课程内部重复」干扰断言。
      course.vocabulary[0].word = "consistency";
      if (course.days?.[0]?.vocabulary?.[0]) course.days[0].vocabulary[0].word = "consistency";
      return { text: JSON.stringify(course), model: "test-model" };
    }
  };
  const server = await startTestServer({ provider: conflictProvider });
  try {
    const token = await bootstrapOwner(server);
    const generated = await server.request("POST", "/api/courses/generate", { token, body: { week: 3 } });
    assert.equal(generated.status, 201);
    assert.equal(generated.body.status, "NEEDS_REVISION");
    assert.ok(generated.body.dedupe.conflicts.length >= 1);
    const conflictWords = generated.body.dedupe.conflicts.map((row) => row.word);
    assert.ok(conflictWords.includes("consistency"));

    const approve = await server.request("POST", `/api/courses/drafts/${generated.body.draft.id}/review`, {
      token,
      body: { approve: true }
    });
    assert.equal(approve.status, 422);
    assert.equal(approve.body.error, "vocabulary_conflict");
  } finally {
    await server.close();
  }
});

test("结构不完整的课程被拒绝且返回具体错误", async () => {
  const brokenProvider = {
    name: "broken",
    model: "test-model",
    async generateCourse({ week, courseId }) {
      return {
        text: JSON.stringify({
          courseId,
          week,
          title: "不完整课程",
          weeklyGoals: ["目标"],
          vocabulary: [],
          days: [],
          sourceNotes: "无"
        }),
        model: "test-model"
      };
    }
  };
  const server = await startTestServer({ provider: brokenProvider });
  try {
    const token = await bootstrapOwner(server);
    const generated = await server.request("POST", "/api/courses/generate", { token, body: { week: 3 } });
    assert.equal(generated.status, 201);
    assert.equal(generated.body.status, "NEEDS_REVISION");
    assert.equal(generated.body.validation.ok, false);
    assert.ok(generated.body.validation.errors.length >= 3);
    assert.ok(generated.body.validation.errors.some((error) => error.path === "days"));
    assert.ok(generated.body.validation.errors.some((error) => error.path === "vocabulary"));

    const approve = await server.request("POST", `/api/courses/drafts/${generated.body.draft.id}/review`, {
      token,
      body: { approve: true }
    });
    assert.equal(approve.status, 422);
    assert.equal(approve.body.error, "validation_failed");
  } finally {
    await server.close();
  }
});

test("未知 week 与非法参数被拒绝", async () => {
  const server = await startTestServer();
  try {
    const token = await bootstrapOwner(server);
    const badWeek = await server.request("POST", "/api/courses/generate", { token, body: { week: "abc" } });
    assert.equal(badWeek.status, 400);
    const badRollback = await server.request("POST", "/api/courses/EP-S1-W03/rollback", {
      token,
      body: { version: 0 }
    });
    assert.equal(badRollback.status, 400);
  } finally {
    await server.close();
  }
});
