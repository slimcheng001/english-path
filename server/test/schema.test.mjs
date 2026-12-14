import test from "node:test";
import assert from "node:assert/strict";
import { validateCourse, renderCourseMarkdown } from "../schema.mjs";
import { generateMockCourseText } from "./helpers.mjs";

const META = { expectedWeek: 3, expectedCourseId: "EP-S1-W03" };

test("mock 生成的课程能通过结构校验", async () => {
  const course = await generateMockCourseText(3);
  const result = validateCourse(course, META);
  assert.equal(result.ok, true, JSON.stringify(result.errors).slice(0, 800));
  assert.equal(course.vocabulary.length, 108);
  for (const day of course.days.slice(0, 6)) {
    assert.equal(day.vocabulary.length, 18);
    assert.equal(day.vocabulary.filter((entry) => entry.focus === "recognition").length, 12);
    assert.equal(day.vocabulary.filter((entry) => entry.focus === "active").length, 6);
  }
  assert.equal(result.errors.length, 0);
});

test("缺少 Day 或天数不足会被拒绝", async () => {
  const course = await generateMockCourseText(3);
  course.days = course.days.slice(0, 5);
  const result = validateCourse(course, META);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.path === "days"));
});

test("答案下标越界会被拒绝", async () => {
  const course = await generateMockCourseText(3);
  course.days[0].independentTest.questions[0].answer = 99;
  const result = validateCourse(course, META);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.path.includes("answer")));
});

test("缺少解析会被拒绝", async () => {
  const course = await generateMockCourseText(3);
  course.days[1].independentTest.questions[0].explanation = "";
  const result = validateCourse(course, META);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.path.includes("explanation")));
});

test("核心词重复会被拒绝", async () => {
  const course = await generateMockCourseText(3);
  course.vocabulary[1].word = course.vocabulary[0].word;
  const result = validateCourse(course, META);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => /核心词重复/.test(error.message)));
});

test("课程编号与周次不匹配会被拒绝", async () => {
  const course = await generateMockCourseText(4);
  const result = validateCourse(course, META);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.path === "courseId"));
  assert.ok(result.errors.some((error) => error.path === "week"));
});

test("缺少材料来源会被拒绝", async () => {
  const course = await generateMockCourseText(3);
  course.days[0].reading.source = "";
  const result = validateCourse(course, META);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.path.includes("source")));
});

test("课程 JSON 能渲染成兼容现有前端的 Markdown", async () => {
  const course = await generateMockCourseText(3);
  const markdown = renderCourseMarkdown(course);
  assert.ok(markdown.startsWith("# English Path"));
  assert.ok(markdown.includes("# Day 1｜"));
  assert.ok(markdown.includes("# Day 7｜"));
  assert.ok(markdown.includes("## A. 阅读材料"));
  assert.ok(markdown.includes("答案："));
  assert.ok(markdown.includes("## 课程来源说明"));

  const dayTitles = [...markdown.matchAll(/^#\s*Day\s*([1-7])\s*[｜|]\s*(.+)$/gm)].map((match) => Number(match[1]));
  assert.deepEqual(dayTitles, [1, 2, 3, 4, 5, 6, 7]);
});
