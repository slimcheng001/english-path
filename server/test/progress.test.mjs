import test from "node:test";
import assert from "node:assert/strict";
import { startTestServer, bootstrapOwner } from "./helpers.mjs";

test("学习进度：首次写入、读取、版本冲突检测", async () => {
  const server = await startTestServer();
  try {
    const token = await bootstrapOwner(server);

    const empty = await server.request("GET", "/api/progress", { token });
    assert.equal(empty.status, 200);
    assert.equal(empty.body.progress, null);

    const first = await server.request("PUT", "/api/progress", {
      token,
      body: { payload: { minutes: 30, vocabulary: [] } }
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.revision, 1);

    const read = await server.request("GET", "/api/progress", { token });
    assert.equal(read.body.progress.revision, 1);
    assert.equal(read.body.progress.payload.minutes, 30);

    const conflict = await server.request("PUT", "/api/progress", {
      token,
      body: { payload: { minutes: 60 }, baseRevision: 0 }
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error, "revision_conflict");
    assert.equal(conflict.body.details.currentRevision, 1);
    assert.equal(conflict.body.details.currentPayload.minutes, 30);

    const updated = await server.request("PUT", "/api/progress", {
      token,
      body: { payload: { minutes: 60 }, baseRevision: 1 }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.revision, 2);

    const badPayload = await server.request("PUT", "/api/progress", {
      token,
      body: { payload: [1, 2, 3] }
    });
    assert.equal(badPayload.status, 400);
    assert.equal(badPayload.body.error, "invalid_payload");
  } finally {
    await server.close();
  }
});

test("周学习记录提交与读取", async () => {
  const server = await startTestServer();
  try {
    const token = await bootstrapOwner(server);

    const created = await server.request("POST", "/api/progress/weekly", {
      token,
      body: {
        week: 1,
        payload: {
          actualStudyMinutes: 420,
          quiz: { score: 78, total: 100 },
          learnerFeedback: { difficultWords: ["consistency"], readingDifficulty: "中等" }
        }
      }
    });
    assert.equal(created.status, 201);

    const invalid = await server.request("POST", "/api/progress/weekly", {
      token,
      body: { week: 99, payload: {} }
    });
    assert.equal(invalid.status, 400);

    const list = await server.request("GET", "/api/progress/weekly?week=1", { token });
    assert.equal(list.status, 200);
    assert.equal(list.body.reports.length, 1);
    assert.equal(list.body.reports[0].payload.quiz.score, 78);
  } finally {
    await server.close();
  }
});
