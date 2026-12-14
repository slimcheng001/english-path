(() => {
  const esc = (s) =>
    String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const contentEl = () => document.getElementById("content");
  const apiBase = () => String((cloudCfg().base || "")).replace(/\/+$/, "");
  const hasToken = () => Boolean(cloudCfg().token);
  const token = () => cloudCfg().token || null;

  function setActive(view) {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  }

  async function getPublic(path) {
    const base = apiBase();
    if (!base) throw new Error("尚未配置后端地址");
    const response = await fetch(base + path);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || "HTTP " + response.status);
    return data;
  }

  function splitDays(markdown) {
    const text = String(markdown || "");
    const matches = [...text.matchAll(/^#{1,3}\s*Day\s*([1-7])\s*[｜|]\s*([^\n]*)\n/gm)];
    return matches.map((match, index) => ({
      day: Number(match[1]),
      title: match[2].trim(),
      body: text.slice(match.index + match[0].length, matches[index + 1]?.index ?? text.length).trim()
    }));
  }

  function courseProgress(courseId) {
    const map = state.courseProgress && typeof state.courseProgress === "object" ? state.courseProgress : {};
    const entry = map[courseId];
    return Array.isArray(entry?.days) ? entry.days : [];
  }

  function toggleCourseDay(courseId, day, version) {
    if (!state.courseProgress || typeof state.courseProgress !== "object") state.courseProgress = {};
    const days = new Set(courseProgress(courseId));
    const wasDone = days.has(day);
    if (wasDone) days.delete(day);
    else days.add(day);
    state.courseProgress[courseId] = {
      days: [...days].sort((a, b) => a - b),
      updatedAt: new Date().toISOString(),
      version: Number.isFinite(version) ? version : null
    };
    state.lastStudy = new Date().toISOString();
    save();
    toast(wasDone ? `已取消 Day ${day} 的完成标记` : `Day ${day} 已标记完成`);
    renderReader();
  }

  function statusPill(status) {
    const map = {
      REVIEW: ["blue", "待审核"],
      NEEDS_REVISION: ["bad", "需要修订"],
      APPROVED: ["green", "已批准"],
      PUBLISHED: ["green", "已发布"],
      DISCARDED: ["bad", "已放弃"]
    };
    const [tone, label] = map[status] || ["blue", status];
    return `<span class="pill ${tone === "bad" ? "" : tone}" ${tone === "bad" ? 'style="background:#fdecec;color:#b42318"' : ""}>${esc(label)}</span>`;
  }

  // ---------- 课程库（公开） ----------
  const library = { data: null, error: "", loading: false, fetchedAt: 0 };
  const reader = { data: null, day: 0, error: "", loading: false };

  async function renderCourses() {
    setActive("courses");
    shell("课程库", "PUBLISHED COURSES");
    if (!apiBase()) {
      contentEl().innerHTML =
        '<div class="card"><h2>尚未连接后端</h2><p class="muted">当前显示的是仓库内置的第一周课程。若要让网页读取后端发布的课程，请到「学习档案 → 云端同步」填写后端地址并登录。</p><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="primary" onclick="EnglishWeek.home()">进入仓库内置第一周</button><button class="secondary" onclick="go(\'records\')">去配置后端</button></div></div>';
      return;
    }
    contentEl().innerHTML = '<div class="card"><h2>正在读取已发布课程…</h2></div>';
    try {
      const data = await getPublic("/api/courses");
      library.data = data.courses || [];
      library.error = "";
      library.fetchedAt = Date.now();
    } catch (error) {
      library.data = null;
      library.error = error.message;
    }
    if (currentView !== "courses") return;
    if (!library.data) {
      contentEl().innerHTML = `<div class="card"><h2>课程列表读取失败</h2><p>${esc(library.error)}</p><button class="secondary" onclick="EnglishHub.courses()">重试</button></div>`;
      return;
    }
    if (!library.data.length) {
      contentEl().innerHTML =
        '<div class="card"><h2>后端还没有已发布课程</h2><p class="muted">课程生成后会先进入草稿审核，只有你明确确认发布后才会出现在这里。</p><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="primary" onclick="EnglishHub.manage()">去课程管理生成草稿</button><button class="secondary" onclick="EnglishWeek.home()">先学仓库内置第一周</button></div></div>';
      return;
    }
    const cards = library.data
      .map(
        (course) => `<article class="card week-day"><div class="week-day-top"><span class="pill blue">第 ${course.week} 周</span><span class="muted small">v${course.version}</span></div><h3>${esc(course.courseId)}</h3><p class="muted small">发布时间：${esc(new Date(course.publishedAt).toLocaleString("zh-CN"))}</p><button class="primary" onclick="EnglishHub.openCourse('${esc(course.courseId)}')">打开课程 →</button></article>`
      )
      .join("");
    contentEl().innerHTML =
      `<div class="section-head"><div><h2>已发布课程</h2><p>课程正文由你的后端提供，可在任意登录设备同步学习进度。</p></div><span class="pill green">${library.data.length} 门</span></div><div class="week-grid">${cards}</div>`;
  }

  async function openCourse(courseId) {
    reader.data = null;
    reader.day = 0;
    reader.error = "";
    currentView = "courses";
    renderReader();
    try {
      const data = await getPublic("/api/courses/" + encodeURIComponent(courseId));
      reader.data = data.course;
      reader.days = splitDays(data.course.markdown);
    } catch (error) {
      reader.error = error.message;
    }
    if (currentView !== "courses") return;
    renderReader();
  }

  function renderReader() {
    setActive("courses");
    if (reader.error) {
      contentEl().innerHTML = `<div class="card"><h2>课程读取失败</h2><p>${esc(reader.error)}</p><button class="secondary" onclick="EnglishHub.courses()">返回课程库</button></div>`;
      return;
    }
    if (!reader.data) {
      shell("课程库", "PUBLISHED COURSES");
      contentEl().innerHTML = '<div class="card"><h2>正在读取课程正文…</h2></div>';
      return;
    }
    const course = reader.data;
    shell(`第 ${course.week} 周`, "PUBLISHED COURSES");
    const days = reader.days || [];
    if (reader.day) {
      const day = days.find((item) => item.day === reader.day);
      if (!day) {
        reader.day = 0;
        return renderReader();
      }
      const doneDays = courseProgress(course.courseId);
      const isDone = doneDays.includes(day.day);
      contentEl().innerHTML =
        '<button class="back" onclick="EnglishHub.readerList()">← 返回七天总览</button>' +
        `<div class="section-head"><div><h2>Day ${day.day}｜${esc(day.title)}</h2><p>来自后端已发布课程 v${course.version}　进度 ${doneDays.length}/7</p></div><span class="pill ${isDone ? "green" : "blue"}">${isDone ? "已完成" : "学习中"}</span></div>` +
        `<div class="card week-lesson">${EnglishWeek.markdown(day.body)}</div>` +
        `<div class="week-controls"><button class="secondary" ${day.day === 1 ? "disabled" : ""} onclick="EnglishHub.openDay(${day.day - 1})">← 前一天</button><button class="${isDone ? "secondary" : "primary"}" onclick="EnglishHub.toggleDay('${esc(course.courseId)}',${day.day},${course.version})">${isDone ? "取消完成标记" : `标记 Day ${day.day} 完成`}</button><button class="secondary" ${day.day === 7 ? "disabled" : ""} onclick="EnglishHub.openDay(${day.day + 1})">下一天 →</button></div>`;
      return;
    }
    const doneDays = courseProgress(course.courseId);
    const cards = days
      .map(
        (day) => `<article class="card week-day"><div class="week-day-top"><span class="pill blue">DAY ${day.day}</span><span class="muted small">${doneDays.includes(day.day) ? "已完成" : "待学习"}</span></div><h3>${esc(day.title)}</h3><button class="primary" onclick="EnglishHub.openDay(${day.day})">进入 Day ${day.day} →</button></article>`
      )
      .join("");
    contentEl().innerHTML =
      `<div class="section-head"><div><h2>${esc(course.courseId)} · 七天学习安排</h2><p>版本 v${course.version}　进度 ${doneDays.length}/7 天</p></div><span class="pill ${doneDays.length === 7 ? "green" : "blue"}">${doneDays.length}/7 已完成</span></div><div class="week-grid">${cards}</div><p class="source-note">课程正文由 English Path 后端提供。完成标记保存在当前浏览器，可在「学习档案 → 云端同步」上传到服务器。</p>`;
  }

  // ---------- 课程管理（需登录） ----------
  const manage = { drafts: null, error: "", loading: false, selected: null, versions: null, pendingPublish: false };

  function renderManage() {
    setActive("manage");
    shell("课程管理", "COURSE PIPELINE");
    if (!hasToken()) {
      contentEl().innerHTML =
        '<div class="card"><h2>需要先登录后端</h2><p class="muted">课程管理会调用你的后端接口（生成草稿、审核、发布、回滚），必须先登录。</p><button class="primary" onclick="go(\'records\')">去「学习档案 → 云端同步」登录</button></div>';
      return;
    }
    if (manage.selected) return renderDraftDetail();
    renderManageList();
  }

  async function loadDrafts() {
    if (!hasToken()) {
      manage.loading = false;
      if (currentView === "manage") renderManage();
      return;
    }
    manage.loading = true;
    manage.error = "";
    if (currentView === "manage") renderManageList();
    try {
      const data = await cloudRequest("GET", "/api/courses/drafts", null, token());
      manage.drafts = data.drafts || [];
    } catch (error) {
      manage.error = error.message;
    } finally {
      manage.loading = false;
    }
    if (currentView === "manage") renderManage();
  }

  async function loadPublishedForManage() {
    try {
      const data = await getPublic("/api/courses");
      manage.published = data.courses || [];
    } catch {
      manage.published = manage.published || [];
    }
    if (currentView === "manage") renderManageList();
  }

  function renderManageList() {
    setActive("manage");
    if (!hasToken()) return renderManage();
    if (manage.loading) {
      contentEl().innerHTML = '<div class="card"><h2>正在读取草稿…</h2></div>';
      return;
    }
    if (manage.error) {
      contentEl().innerHTML = `<div class="card"><h2>课程管理读取失败</h2><p>${esc(manage.error)}</p><p class="muted small">登录可能已过期，或后端暂时不可用。</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="secondary" onclick="EnglishHub.refreshManage()">重试</button><button class="primary" onclick="go('records')">重新登录</button></div></div>`;
      return;
    }
    const drafts = manage.drafts || [];
    const draftRows = drafts.length
      ? drafts
          .map(
            (draft) => `<div class="record-row"><span><b>${esc(draft.courseId)}</b><br><span class="muted small">第 ${draft.week} 周 · ${esc(new Date(draft.createdAt).toLocaleString("zh-CN"))}</span></span><span style="display:flex;gap:8px;align-items:center">${statusPill(draft.status)}<button class="secondary" onclick="EnglishHub.openDraft(${draft.id})">查看</button></span></div>`
          )
          .join("")
      : '<div class="empty">还没有草稿。点上面的按钮生成第一份。</div>';
    const published = (manage.published || [])
      .map(
        (course) => `<div class="record-row"><span><b>${esc(course.courseId)}</b><br><span class="muted small">第 ${course.week} 周 · v${course.version}</span></span><button class="secondary" onclick="EnglishHub.loadVersions('${esc(course.courseId)}')">版本 / 回滚</button></div>`
      )
      .join("");
    const versions = manage.versions
      ? `<div class="card" style="margin-top:12px"><h3 class="card-title">${esc(manage.versions.courseId)} 版本历史</h3>${(manage.versions.data || [])
          .map(
            (version) => `<div class="record-row"><span>v${version.version} · ${esc(version.status)}</span><span class="muted small">${esc(version.publishedAt || version.createdAt || "")}</span>${version.status === "PUBLISHED" ? '<span class="pill green">当前</span>' : `<button class="secondary" onclick="EnglishHub.rollback('${esc(manage.versions.courseId)}',${version.version})">回滚到此版本</button>`}</div>`
          )
          .join("")}</div>`
      : "";
    contentEl().innerHTML =
      `<div class="section-head"><div><h2>课程流水线</h2><p>生成只是草稿；必须你本人批准并再次确认，才会发布上线。</p></div><span class="pill green">已登录</span></div>` +
      '<div class="card"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="primary" onclick="EnglishHub.generate()">生成下一周草稿</button><button class="secondary" onclick="EnglishHub.refreshManage()">刷新</button><button class="secondary" onclick="EnglishHub.logoutAndLeave()">退出登录</button></div><p class="muted small" style="margin-top:10px">生成会读取仓库全部历史课程与全局词汇表做去重；重复词会让草稿停在「需要修订」。</p></div>' +
      `<div class="section-head"><div><h2>草稿</h2><p>共 ${drafts.length} 份</p></div></div><div class="card">${draftRows}</div>` +
      `<div class="section-head"><div><h2>已发布课程</h2><p>发布后的不可变版本，可回滚</p></div></div><div class="card">${published || '<div class="empty">还没有已发布课程。</div>'}</div>` +
      versions;
  }

  async function refreshManage() {
    if (!hasToken()) return renderManage();
    loadPublishedForManage();
    await loadDrafts();
  }

  async function generate() {
    try {
      toast("正在生成草稿，请稍候…");
      const data = await cloudRequest("POST", "/api/courses/generate", {}, token());
      manage.selected = data.draft;
      manage.pendingPublish = false;
      manage.drafts = null;
      toast(data.status === "REVIEW" ? "草稿已生成，等待你审核" : "草稿已生成，但存在问题需要修订");
      renderManage();
      refreshManage();
    } catch (error) {
      toast("生成失败：" + error.message);
      if (currentView === "manage") renderManage();
    }
  }

  async function openDraft(id) {
    manage.loading = true;
    manage.error = "";
    renderManage();
    try {
      const data = await cloudRequest("GET", "/api/courses/drafts/" + id, null, token());
      manage.selected = data.draft;
      manage.pendingPublish = false;
    } catch (error) {
      manage.error = error.message;
    } finally {
      manage.loading = false;
    }
    if (currentView === "manage") renderManage();
  }

  function renderDraftDetail() {
    const draft = manage.selected;
    const audit = draft.audit || {};
    const validation = audit.validation || { ok: true, errors: [] };
    const dedupe = audit.dedupe?.summary || { byStatus: {}, conflicts: [] };
    const conflicts = dedupe.conflicts || [];
    const canApprove = validation.ok && conflicts.length === 0 && ["REVIEW", "NEEDS_REVISION"].includes(draft.status);
    const errorList = (validation.errors || [])
      .slice(0, 30)
      .map((error) => `<li><code>${esc(error.path)}</code>：${esc(error.message)}</li>`)
      .join("");
    const conflictList = conflicts
      .slice(0, 30)
      .map((row) => `<li><b>${esc(row.word)}</b>（${esc(row.status)}）${esc(row.reason || "")}</li>`)
      .join("");
    const preview = esc(String(draft.markdown || "").slice(0, 4000));
    const fullPreview = String(draft.markdown || "")
      ? `<details style="margin-top:12px"><summary style="cursor:pointer;font-weight:600">展开完整课程渲染预览（${String(draft.markdown || "").length} 字符）</summary><div class="card week-lesson" style="margin-top:10px">${EnglishWeek.markdown(String(draft.markdown || ""))}</div></details>`
      : "";
    const canRevise = ["REVIEW", "NEEDS_REVISION"].includes(draft.status);
    const revisions = Array.isArray(audit.revisions) ? audit.revisions : [];
    const reviseCard = canRevise
      ? `<div class="card" style="margin-top:12px"><h3 class="card-title">按审核意见修订（剩余 ${Math.max(0, 6 - draft.revision)} 次）</h3><p class="muted small">修订会重新调用模型生成整份课程（计入每日调用预算），修订后需要你重新审核，不会自动发布。</p><label class="small">审核意见（至少 5 个字）<textarea id="reviseFeedback" rows="3" style="width:100%;margin-top:6px;padding:9px 11px;border:1px solid var(--line);border-radius:9px"></textarea></label><div style="margin-top:10px"><button class="primary" onclick="EnglishHub.revise()">按意见重新生成</button></div>${revisions.length ? `<div style="margin-top:12px"><p class="small"><b>修订记录</b></p>${revisions.slice(-5).map((item) => `<p class="muted small">${esc(new Date(item.at).toLocaleString("zh-CN"))} · ${esc(item.status)} · 结构问题 ${item.errors} / 词汇冲突 ${item.conflicts}｜${esc(item.feedback)}</p>`).join("")}</div>` : ""}</div>`
      : "";
    const actions = [];
    if (canApprove) actions.push('<button class="primary" onclick="EnglishHub.approve()">批准这份草稿</button>');
    if (draft.status === "REVIEW" || draft.status === "NEEDS_REVISION") actions.push('<button class="secondary" onclick="EnglishHub.reject()">驳回并留下意见</button>');
    if (draft.status === "APPROVED") {
      actions.push(
        manage.pendingPublish
          ? '<button class="primary" style="background:#b42318" onclick="EnglishHub.publish()">确认发布（将立即上线）</button><button class="secondary" onclick="EnglishHub.cancelPublish()">取消</button>'
          : '<button class="primary" onclick="EnglishHub.askPublish()">发布到网站</button>'
      );
    }
    contentEl().innerHTML =
      '<button class="back" onclick="EnglishHub.backToManage()">← 返回课程管理</button>' +
      `<div class="section-head"><div><h2>${esc(draft.courseId)} 草稿</h2><p>第 ${draft.week} 周 · 状态 ${esc(draft.status)} · 修订 ${draft.revision} 次</p></div>${statusPill(draft.status)}</div>` +
      `<div class="card"><h3 class="card-title">质量检查</h3><p>结构校验：${validation.ok ? '<b style="color:#18865c">通过</b>' : '<b style="color:#b42318">未通过</b>'}　词汇去重：新词 ${dedupe.byStatus?.NEW ?? 0}，重复 ${dedupe.byStatus?.DUPLICATE ?? 0}，词族冲突 ${dedupe.byStatus?.FAMILY_CONFLICT ?? 0}</p>${errorList ? `<p class="small"><b>结构问题：</b></p><ul class="small">${errorList}</ul>` : ""}${conflictList ? `<p class="small"><b>词汇冲突：</b></p><ul class="small">${conflictList}</ul>` : ""}<p class="muted small">AI 生成内容必须人工审核；发布后生成不可变版本，可回滚。</p></div>` +
      `<div class="card" style="margin-top:12px"><div style="display:flex;gap:8px;flex-wrap:wrap">${actions.join("") || '<span class="muted small">当前状态没有可执行操作。</span>'}</div></div>` +
      reviseCard +
      `<div class="section-head"><div><h2>课程正文预览</h2><p>下方可展开完整渲染预览；发布后由课程库读取</p></div></div><pre class="draft-preview" style="max-height:300px;overflow:auto;white-space:pre-wrap;background:#f7f9fc;border:1px solid var(--line);border-radius:10px;padding:14px;font-size:12px;line-height:1.7">${preview}</pre>` +
      fullPreview;
  }

  async function approve() {
    try {
      const data = await cloudRequest("POST", `/api/courses/drafts/${manage.selected.id}/review`, { approve: true, feedback: "网页审核通过" }, token());
      manage.selected = data.draft;
      toast("已批准，可以发布了");
      renderManage();
    } catch (error) {
      toast("批准失败：" + error.message + (error.data?.details ? "（" + (error.data.details.conflicts?.length ?? 0) + " 处词汇冲突）" : ""));
      renderManage();
    }
  }

  async function reject() {
    try {
      const data = await cloudRequest("POST", `/api/courses/drafts/${manage.selected.id}/review`, { approve: false, feedback: "网页驳回，需要修订" }, token());
      manage.selected = data.draft;
      toast("已驳回，草稿标记为需要修订");
      renderManage();
    } catch (error) {
      toast("驳回失败：" + error.message);
    }
  }

  async function revise() {
    const box = document.getElementById("reviseFeedback");
    const feedback = box ? box.value.trim() : "";
    if (feedback.length < 5) {
      toast("请先填写至少 5 个字的修订意见");
      return;
    }
    try {
      toast("正在按意见重新生成…");
      const data = await cloudRequest(
        "POST",
        `/api/courses/drafts/${manage.selected.id}/revise`,
        { feedback },
        token()
      );
      manage.selected = data.draft;
      toast(data.status === "REVIEW" ? "已按意见重新生成，请复核后批准" : "已重新生成，但仍存在问题，需要继续修订");
      renderManage();
      loadDrafts();
    } catch (error) {
      toast("修订失败：" + error.message);
      renderManage();
    }
  }

  function askPublish() {
    manage.pendingPublish = true;
    renderManage();
  }

  function cancelPublish() {
    manage.pendingPublish = false;
    renderManage();
  }

  async function publish() {
    try {
      const data = await cloudRequest("POST", `/api/courses/drafts/${manage.selected.id}/publish`, { confirm: true }, token());
      manage.pendingPublish = false;
      manage.selected = null;
      manage.drafts = null;
      library.data = null;
      toast(`已发布 ${data.published.courseId} v${data.published.version}`);
      renderManage();
      loadPublishedForManage();
      loadDrafts();
    } catch (error) {
      toast("发布失败：" + error.message);
      renderManage();
    }
  }

  async function loadVersions(courseId) {
    try {
      const data = await cloudRequest("GET", `/api/courses/${encodeURIComponent(courseId)}/versions`, null, token());
      manage.versions = { courseId, data: data.versions || [] };
      toast("已读取版本历史");
      renderManage();
    } catch (error) {
      toast("读取版本失败：" + error.message);
    }
  }

  async function rollback(courseId, version) {
    try {
      await cloudRequest("POST", `/api/courses/${encodeURIComponent(courseId)}/rollback`, { version }, token());
      library.data = null;
      toast(`已回滚 ${courseId} 到 v${version}`);
      await loadVersions(courseId);
      loadPublishedForManage();
    } catch (error) {
      toast("回滚失败：" + error.message);
    }
  }

  function backToManage() {
    manage.selected = null;
    manage.pendingPublish = false;
    renderManage();
  }

  function logoutAndLeave() {
    cloudLogout();
    renderManage();
  }

  // ---------- 导航与路由 ----------
  function addNav() {
    const nav = document.getElementById("nav");
    if (!nav) return;
    if (!nav.querySelector('[data-view="courses"]')) {
      const button = document.createElement("button");
      button.className = "nav-item";
      button.dataset.view = "courses";
      button.innerHTML = "<span>◈</span>课程库";
      nav.appendChild(button);
    }
    if (!nav.querySelector('[data-view="manage"]')) {
      const button = document.createElement("button");
      button.className = "nav-item";
      button.dataset.view = "manage";
      button.innerHTML = "<span>⚙</span>课程管理";
      nav.appendChild(button);
    }
  }

  window.EnglishHub = {
    courses: renderCourses,
    openCourse,
    openDay: (day) => {
      reader.day = day;
      renderReader();
    },
    toggleDay: toggleCourseDay,
    revise,
    readerList: () => {
      reader.day = 0;
      renderReader();
    },
    manage: () => {
      manage.selected = null;
      manage.pendingPublish = false;
      renderManage();
      if (hasToken()) refreshManage();
    },
    refreshManage,
    generate,
    openDraft,
    approve,
    reject,
    askPublish,
    cancelPublish,
    publish,
    loadVersions,
    rollback,
    backToManage,
    logoutAndLeave
  };

  // 个人本地版不展示云端课程库与课程管理入口。
  const previousRender = window.render;
  window.render = function () {
    if (currentView === "courses") return renderReader();
    if (currentView === "manage") return renderManage();
    return previousRender();
  };
  const previousGo = window.go;
  window.go = function (view) {
    if (view === "courses" || view === "manage") {
      currentView = view;
      if (view === "courses") {
        reader.day = 0;
        renderCourses();
      } else {
        renderManage();
        refreshManage();
      }
      return;
    }
    return previousGo(view);
  };
})();
