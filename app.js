const KEY = "englishPath.v1";
const initial = {
  minutes: 0, completed: [], vocabulary: [
    {word:"hesitate",pos:"verb",meaning:"犹豫；迟疑",phrase:"hesitate to do sth.",example:"She hesitated to ask for help.",status:"模糊",due:0},
    {word:"significant",pos:"adjective",meaning:"重要的；显著的",phrase:"a significant change / difference",example:"Small changes can have a significant effect.",status:"陌生",due:0},
    {word:"maintain",pos:"verb",meaning:"维持；保持；维护",phrase:"maintain a habit / relationship",example:"It takes effort to maintain a healthy habit.",status:"陌生",due:0},
    {word:"approach",pos:"noun / verb",meaning:"方法；接近；处理",phrase:"an effective approach to learning",example:"We need a better approach to this problem.",status:"熟悉",due:0},
    {word:"evidence",pos:"noun",meaning:"证据；根据",phrase:"evidence of / provide evidence",example:"There is evidence that practice improves memory.",status:"熟悉",due:0},
    {word:"consistent",pos:"adjective",meaning:"持续的；始终如一的",phrase:"be consistent with / consistent practice",example:"Consistent practice is more useful than occasional effort.",status:"新学",due:0}
  ],
  errors: [], quizResults: [], lastStudy: null, courseProgress: {}, weeklyReports: []
};
let state = load();
let currentView = "home";
let activeArticle = "consistency";
function load(){try{return {...structuredClone(initial),...JSON.parse(localStorage.getItem(KEY)||"{}")}}catch(e){return structuredClone(initial)}}
function save(){localStorage.setItem(KEY,JSON.stringify(state));}
function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}
function sanitizeImport(raw){
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const out=structuredClone(initial);
  if(Number.isFinite(raw.minutes)&&raw.minutes>=0)out.minutes=Math.floor(raw.minutes);
  if(Array.isArray(raw.completed))out.completed=raw.completed.filter(x=>typeof x==="string").map(x=>x.slice(0,120)).slice(0,500);
  if(Array.isArray(raw.vocabulary))out.vocabulary=raw.vocabulary.filter(v=>v&&typeof v==="object"&&typeof v.word==="string"&&v.word.trim()).map(v=>({
    word:String(v.word).slice(0,80),
    pos:typeof v.pos==="string"?v.pos.slice(0,40):"",
    meaning:typeof v.meaning==="string"?v.meaning.slice(0,200):"",
    phrase:typeof v.phrase==="string"?v.phrase.slice(0,200):"",
    example:typeof v.example==="string"?v.example.slice(0,300):"",
    status:["新学","陌生","模糊","熟悉","掌握"].includes(v.status)?v.status:"新学",
    due:Number.isFinite(v.due)&&v.due>0?v.due:0
  })).slice(0,1000);
  if(Array.isArray(raw.errors))out.errors=raw.errors.filter(e=>e&&typeof e==="object").map(e=>({
    date:typeof e.date==="string"?e.date:new Date().toISOString(),
    type:typeof e.type==="string"?e.type.slice(0,40):"未分类",
    question:typeof e.question==="string"?e.question.slice(0,300):"",
    answer:typeof e.answer==="string"?e.answer.slice(0,200):"",
    correct:typeof e.correct==="string"?e.correct.slice(0,200):""
  })).slice(-300);
  if(Array.isArray(raw.quizResults))out.quizResults=raw.quizResults.filter(r=>r&&typeof r==="object"&&Number.isFinite(r.score)&&Number.isFinite(r.total)).map(r=>({
    date:typeof r.date==="string"?r.date:new Date().toISOString(),
    score:r.score,total:r.total
  })).slice(-200);
  if(typeof raw.lastStudy==="string")out.lastStudy=raw.lastStudy;
  const keepWeek=Array.isArray(state.weekCompleted)?state.weekCompleted.slice():[];
  out.weekCompleted=Array.isArray(raw.weekCompleted)?[...new Set(raw.weekCompleted.map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=7))]:keepWeek;
  const progressRaw=raw.courseProgress&&typeof raw.courseProgress==="object"&&!Array.isArray(raw.courseProgress)?raw.courseProgress:{};
  out.courseProgress={};
  for(const [courseId,value] of Object.entries(progressRaw).slice(0,50)){
    if(!/^[A-Za-z0-9_-]{3,40}$/.test(courseId))continue;
    const days=Array.isArray(value?.days)?[...new Set(value.days.map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=7))].sort((a,b)=>a-b):[];
    out.courseProgress[courseId]={days,updatedAt:typeof value?.updatedAt==="string"?value.updatedAt:null,version:Number.isFinite(value?.version)?value.version:null};
  }
  out.weeklyReports=Array.isArray(raw.weeklyReports)
    ? raw.weeklyReports
        .filter(r=>r&&typeof r==="object"&&Number.isInteger(r.week)&&r.week>=1&&r.week<=52&&r.payload&&typeof r.payload==="object")
        .map(r=>({week:r.week,payload:r.payload,createdAt:typeof r.createdAt==="string"?r.createdAt:null}))
        .slice(-20)
    : [];
  return out;
}
function today(){return new Date().toLocaleDateString("zh-CN",{year:"numeric",month:"long",day:"numeric",weekday:"long"})}
function toast(s){let t=document.getElementById("toast");t.textContent=s;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2200)}
function go(view){currentView=view;document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));render()}
document.getElementById("nav").addEventListener("click",e=>{let b=e.target.closest("[data-view]");if(b)go(b.dataset.view)});
document.getElementById("today").textContent=today();
const BACKUP_KEY="englishPath.backup.v1";
function backupLabel(){try{const value=localStorage.getItem(BACKUP_KEY);return value?new Date(value).toLocaleString("zh-CN"):"尚未发起过导出"}catch(e){return "无法读取"}}
function exportLearningRecord(){try{const blob=new Blob([JSON.stringify(state,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="english-path-learning-record-"+new Date().toISOString().slice(0,10)+".json";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);localStorage.setItem(BACKUP_KEY,new Date().toISOString());toast("已发起导出；请确认文件下载完成并妥善保存")}catch(e){toast("导出未能启动，请检查浏览器下载权限")}}
document.getElementById("exportBtn").onclick=exportLearningRecord;
document.getElementById("importInput").onchange=e=>{const input=e.target;const f=input.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{const next=sanitizeImport(JSON.parse(r.result));if(!next)throw new Error("invalid");state=next;practiceLastAnswer="";try{localStorage.removeItem(PRACTICE_KEY)}catch(err2){};save();render();toast("学习档案导入成功")}catch(err){toast("文件格式不正确，已取消导入")}input.value=""};r.readAsText(f)};
function shell(title,eyebrow="YOUR DAILY ENGLISH"){document.getElementById("pageTitle").textContent=title;document.getElementById("eyebrow").textContent=eyebrow}
function cardMetric(label,value,sub,icon,percent){return `<div class="card"><div class="metric"><div><small>${label}</small><strong>${value}</strong></div><div class="metric-icon">${icon}</div></div><div class="progress"><span style="width:${percent}%"></span></div><div class="small muted" style="margin-top:8px">${sub}</div></div>`}
function render(){if(currentView==="home")home();if(currentView==="articles")articles();if(currentView==="grammar")grammar();if(currentView==="practice")practice();if(currentView==="vocab")vocab();if(currentView==="records")records();backupReminderCard()}
function backupReminderCard(){const root=document.getElementById("content");if(!root||document.getElementById("backupReminder"))return;const card=document.createElement("section");card.id="backupReminder";card.className="card";card.style.marginTop="16px";card.innerHTML='<h3 class="card-title">学习档案保护</h3><p class="small">上次发起导出：<b>'+esc(backupLabel())+'</b></p><p class="muted small">学习记录保存在当前浏览器。建议每周导出一次；清理浏览器数据、卸载浏览器或更换设备前，请先导出并确认文件已保存到安全位置。</p><button class="secondary" type="button">导出学习档案</button>';card.querySelector("button").addEventListener("click",exportLearningRecord);root.appendChild(card)}

function home(){shell("学习首页");let learned=state.vocabulary.filter(v=>v.status==="掌握").length;let done=state.completed.length;document.getElementById("content").innerHTML=`
<section class="hero"><div><div class="hero-kicker">YOUR PERSONAL ENGLISH JOURNEY</div><h2>每天积累一点，<br>把英语变成真正的能力。</h2><p>从文章理解词汇，从句子掌握语法，再通过阅读、听力和表达完成迁移。今天不求学得多，只求真正学会。</p><div style="margin-top:20px"><button class="primary" onclick="go('articles')">开始今日学习 →</button></div></div><div class="hero-stat"><strong>${state.minutes}</strong><span>累计学习分钟</span></div></section>
<div class="section-head"><div><h2>学习概览</h2><p>你的学习数据会保存在当前浏览器中</p></div><span class="pill green">第一版已启用</span></div>
<div class="grid-3">${cardMetric("已完成课程",done+" 项","完成课程后自动累计","✓",Math.min(100,done*12))}${cardMetric("已掌握词汇",learned+" 个","通过词汇复习更新状态","Aa",Math.min(100,learned*12))}${cardMetric("待复习词汇",dueWords().length+" 个","根据复习日期安排","↻",Math.min(100,dueWords().length*15))}</div>
<div class="section-head"><div><h2>今日学习路径</h2><p>建议用时约 90 分钟，可按实际情况拆分</p></div></div>
<div class="grid-2">
<div class="card lesson-card"><div class="lesson-icon">▤</div><div style="flex:1"><span class="pill blue">30 分钟 · 词汇阅读</span><h3>文章：The Hidden Value of Consistency</h3><p>阅读文章，观察重点词汇在上下文中的含义与搭配。</p><button class="link-button" style="margin-top:12px;padding:0" onclick="openArticle()">进入文章 →</button></div></div>
<div class="card lesson-card"><div class="lesson-icon">◇</div><div style="flex:1"><span class="pill">20 分钟 · 语法</span><h3>基础课：英语五大基本句型</h3><p>先理解主干结构，再进入从句与长难句分析。</p><button class="link-button" style="margin-top:12px;padding:0" onclick="go('grammar')">进入课堂 →</button></div></div>
<div class="card lesson-card"><div class="lesson-icon">✎</div><div style="flex:1"><span class="pill">15 分钟 · 练习</span><h3>检查文章理解</h3><p>完成阅读理解与句子结构检测，记录错误类型。</p><button class="link-button" style="margin-top:12px;padding:0" onclick="go('practice')">开始练习 →</button></div></div>
<div class="card lesson-card"><div class="lesson-icon">Aa</div><div style="flex:1"><span class="pill">15 分钟 · 复习</span><h3>词汇复习</h3><p>复习陌生词和模糊词，尝试在新语境中理解。</p><button class="link-button" style="margin-top:12px;padding:0" onclick="go('vocab')">复习词汇 →</button></div></div></div>
<p class="source-note">课程说明：当前示例课程为定制原创教学内容，不是正式四级真题或外刊原文。听力音频与 AI 自动批改将在后续版本接入。</p>`}
function openArticle(){activeArticle="consistency";go("articles")}
const articleText=`<p class="lead">Many people believe that success depends on talent. However, daily habits often play a more significant role than natural ability.</p><p>When people begin learning something new, they usually feel excited. They may study for several hours and expect immediate results. But when progress becomes slow, some of them hesitate to continue.</p><p>A more effective approach is to build a small routine and maintain it over time. For example, reading one page every day may seem unimportant. Yet consistent effort can produce meaningful changes.</p><p>There is evidence that regular practice helps people remember information and develop useful skills. The key is not to work perfectly every day, but to return to the task after an occasional break.</p>`;
function articles(){shell("文章课堂","READING & VOCABULARY");document.getElementById("content").innerHTML=`
<div class="section-head" style="margin-top:8px"><div><h2>今日阅读</h2><p>原创定制 · 四级基础至标准四级过渡难度 · 约 116 词</p></div><span class="pill blue">原创材料</span></div>
<div class="two-col"><div class="card"><div class="article">${articleText}</div><div class="source-note">来源：[原创] English Path 定制文章。非真题、非外刊。训练主题：持续学习与习惯。</div><button class="primary" style="margin-top:18px" onclick="complete('文章阅读')">标记完成</button></div>
<div class="card"><h3 class="card-title">本篇重点词汇</h3><p class="muted small">先在句子里理解，再记忆搭配。</p><div class="vocab-list">
${["significant|adj.|重要的；显著的|a significant role / change","hesitate|v.|犹豫；迟疑|hesitate to continue","approach|n./v.|方法；处理|an effective approach to","maintain|v.|维持；保持|maintain a routine","consistent|adj.|持续的；始终如一的|consistent effort","evidence|n.|证据；根据|There is evidence that...","immediate|adj.|立即的；即时的|immediate results","occasional|adj.|偶尔的|an occasional break"].map(x=>{let [w,p,m,ph]=x.split("|");return `<div class="vocab-row"><div><strong>${w}</strong> <span class="pill">${p}</span><p>${m}<br><b>${ph}</b></p></div><button class="secondary" onclick="addOrReview('${w}')">加入复习</button></div>`}).join("")}
</div></div></div>
<div class="section-head"><div><h2>阅读理解</h2><p>先独立回答，再查看解析</p></div><button class="link-button" onclick="go('practice')">去练习中心 →</button></div>
<div class="card"><p class="card-title">阅读时请思考</p><ol class="small" style="line-height:2;color:#59657d"><li>作者认为成功只依赖天赋吗？</li><li>为什么有些人会停止学习？</li><li>文章用什么例子说明持续努力的价值？</li></ol></div>`}
function grammar(){shell("语法课堂","GRAMMAR & SENTENCE STRUCTURE");document.getElementById("content").innerHTML=`
<div class="section-head" style="margin-top:8px"><div><h2>第一课：英语五大基本句型</h2><p>先建立句子主干模型，再学习复杂结构</p></div><span class="pill green">基础课程</span></div>
<div class="card">
<div class="lesson-block"><h3>一、为什么先学基本句型？</h3><p>英语句子可以很长，但主干通常由主语、谓语以及必要的宾语或补语构成。长句分析不是从头到尾逐词翻译，而是先找出核心关系，再处理修饰成分。</p></div>
<div class="lesson-block"><h3>二、五大基本句型</h3>
<table class="table-like"><thead><tr><th>结构</th><th>含义</th><th>例句</th></tr></thead><tbody>
<tr><td>S + V</td><td>主语 + 不及物动词</td><td>Birds fly.</td></tr>
<tr><td>S + V + O</td><td>主语 + 谓语 + 宾语</td><td>She reads books.</td></tr>
<tr><td>S + V + C</td><td>主语 + 系动词 + 表语</td><td>He looks tired.</td></tr>
<tr><td>S + V + IO + DO</td><td>主语 + 谓语 + 间接宾语 + 直接宾语</td><td>She gave me a book.</td></tr>
<tr><td>S + V + O + C</td><td>主语 + 谓语 + 宾语 + 宾补</td><td>They made him happy.</td></tr>
</tbody></table><p class="small muted">S = 主语；V = 谓语动词；O = 宾语；C = 补语；IO = 间接宾语；DO = 直接宾语。</p></div>
<div class="lesson-block"><h3>三、老师示范：先找主干</h3><div class="example"><b>She reads books every evening.</b><br>She = 主语（谁）<br>reads = 谓语（做什么）<br>books = 宾语（读什么）<br>every evening = 时间状语（什么时候）<br><b>主干：She reads books.</b><br>句型：S + V + O。</div><p>注意：every evening 不是主干必需成分。删掉它，句子仍然完整。</p></div>
<div class="lesson-block"><h3>四、分析时的通用顺序</h3><ol><li>先找句子中表达动作或状态的谓语。</li><li>问“谁/什么”发出动作，找到主语。</li><li>检查动词后面是否需要宾语或补语。</li><li>最后识别时间、地点、原因等修饰信息。</li></ol></div>
<div class="lesson-block"><h3>五、重要提醒：不要把所有动词都当成谓语</h3><p>一个简单句通常只有一个限定谓语；复杂句中可能有多个分句，因此会有多个限定谓语。后续我们会专门学习非谓语动词与从句。</p></div>
<button class="primary" onclick="complete('五大基本句型教学')">完成本课学习</button>
</div>
<p class="source-note">教学依据：英语基础句法教学框架。当前为原创讲解示例；后续将逐课增加例句、变体和检测。</p>`}
const qs=[
 {q:"文章认为，成功通常不仅取决于什么？",opts:["自然天赋","日常习惯","考试成绩","运气"],a:1,why:"文章第一段对比 talent 与 daily habits，指出日常习惯往往发挥更重要的作用。"},
 {q:"为什么有些人开始学习一段时间后会犹豫？",opts:["他们没有时间吃饭","他们不喜欢所有知识","进步变慢，短期看不到结果","他们已经完全掌握"],a:2,why:"第二段说明，当进步变慢时，有些人会 hesitate to continue。"},
 {q:"文章建议采用什么方法？",opts:["每天学习很多小时","等待动力出现","建立小而稳定的日常习惯","只在考试前学习"],a:2,why:"第三段明确提出 build a small routine and maintain it over time。"},
 {q:"句子“She reads books every evening.”属于哪种基本句型？",opts:["S + V","S + V + O","S + V + C","S + V + IO + DO"],a:1,why:"She 是主语，reads 是谓语，books 是宾语；every evening 是时间状语。"}
];
const PRACTICE_KEY="englishPath.practice.v1";
let practiceLastAnswer="";
try{practiceLastAnswer=localStorage.getItem(PRACTICE_KEY)||""}catch(e){}
function practice(){shell("练习中心","PRACTICE & FEEDBACK");document.getElementById("content").innerHTML=`<div class="section-head" style="margin-top:8px"><div><h2>第一组：文章理解与基础句型</h2><p>共 ${qs.length} 题 · 建议先不查看文章，独立作答</p></div><span class="pill blue">学习检测</span></div><form class="card" id="quiz">${qs.map((q,i)=>`<div class="question"><h3>${i+1}. ${q.q}</h3>${q.opts.map((o,j)=>`<label class="option"><input type="radio" name="q${i}" value="${j}" required>${o}</label>`).join("")}<div id="fb${i}"></div></div>`).join("")}<button class="primary" style="margin-top:18px" type="submit">提交并查看详细解析</button></form>`;document.getElementById("quiz").onsubmit=e=>{e.preventDefault();const form=new FormData(e.target);const answers=qs.map((q,i)=>Number(form.get("q"+i)));const key=answers.join(",");const repeat=key===practiceLastAnswer;let score=0;qs.forEach((q,i)=>{const v=answers[i];const ok=v===q.a;if(ok)score++;document.getElementById("fb"+i).innerHTML=`<div class="feedback ${ok?"good":"bad"}"><b>${ok?"回答正确":"需要修正"}</b> · 正确答案：${q.opts[q.a]}<br>${q.why}</div>`;if(!ok&&!repeat)state.errors.push({date:new Date().toISOString(),type:i===3?"句型识别":"阅读理解",question:q.q,answer:q.opts[v]||"未作答",correct:q.opts[q.a]})});if(!repeat){practiceLastAnswer=key;try{localStorage.setItem(PRACTICE_KEY,key)}catch(e){};state.quizResults.push({date:new Date().toISOString(),score,total:qs.length});save();}toast(repeat?`答案未变化，本次不重复计分（${score}/${qs.length}）`:`本次得分：${score}/${qs.length}`);};}
function dueWords(){let now=Date.now();return state.vocabulary.filter(v=>!v.due||v.due<=now)}
function vocab(){shell("词汇复习","VOCABULARY REVIEW");let list=state.vocabulary;document.getElementById("content").innerHTML=`<div class="section-head" style="margin-top:8px"><div><h2>你的文章词汇库</h2><p>根据语境、搭配和掌握程度安排复习，不做孤立词表记忆</p></div><span class="pill blue">${dueWords().length} 个待复习</span></div><div class="card"><div class="vocab-list">${list.map((v,i)=>`<div class="vocab-row"><div><strong>${esc(v.word)}</strong> <span class="pill">${esc(v.pos)}</span> <span class="pill ${v.status==="掌握"?"green":"blue"}">${esc(v.status)}</span><p>${esc(v.meaning)}<br><b>${esc(v.phrase)}</b><br><i>${esc(v.example)}</i></p></div><div class="vocab-actions"><button onclick="markWord(${i},'模糊')">仍模糊</button><button onclick="markWord(${i},'熟悉')">熟悉</button><button onclick="markWord(${i},'掌握')">掌握</button></div></div>`).join("")}</div></div><p class="source-note">标记“掌握”会将下次复习安排在较远日期；“仍模糊”会更快再次出现。当前复习算法为简化版，后续可升级。</p>`}
function markWord(i,s){let v=state.vocabulary[i];v.status=s;let days=s==="掌握"?7:s==="熟悉"?2:1;v.due=Date.now()+days*86400000;save();vocab();toast(`${v.word}：已标记为${s}`)}
function addOrReview(word){let v=state.vocabulary.find(x=>x.word===word);if(v){v.due=0;save();toast(`${word} 已加入待复习`)}else toast("词汇条目稍后加入词库")}
function complete(name){if(!state.completed.includes(name))state.completed.push(name);state.lastStudy=new Date().toISOString();save();toast("已记录完成："+name);if(currentView==="home")home()}
function recordsBase(){shell("学习档案","YOUR LEARNING RECORD");let latest=state.quizResults.slice(-5).reverse();document.getElementById("content").innerHTML=`<div class="section-head" style="margin-top:8px"><div><h2>个人学习记录</h2><p>第一版采用本地存储，建议定期导出备份</p></div><button class="primary" onclick="document.getElementById('exportBtn').click()">导出档案</button></div><div class="grid-3">${cardMetric("累计学习分钟",state.minutes,"后续可增加计时器","◷",Math.min(100,state.minutes/9))}${cardMetric("完成课程",state.completed.length,"包括文章和语法课程","✓",Math.min(100,state.completed.length*12))}${cardMetric("错误记录",state.errors.length,"用于确定后续教学重点","!",Math.min(100,state.errors.length*10))}</div><div class="section-head"><div><h2>最近测验</h2><p>正确率会随着新测试逐步形成趋势</p></div></div><div class="card">${latest.length?latest.map(r=>`<div class="record-row"><span>${new Date(r.date).toLocaleString("zh-CN")}</span><b>${r.score}/${r.total}</b></div>`).join(""):'<div class="empty">还没有测验记录。完成练习后会显示在这里。</div>'}</div><div class="section-head"><div><h2>错误档案</h2><p>错题是调整教学的依据</p></div></div><div class="card">${state.errors.length?state.errors.slice(-8).reverse().map(e=>`<div class="record-row"><span><b>${esc(e.type)}</b><br><span class="muted">${esc(e.question)}</span></span><span class="muted">正确：${esc(e.correct)}</span></div>`).join(""):'<div class="empty">暂时没有错误记录。完成练习后，错误会自动归档。</div>'}</div>`}
const CLOUD_KEY="englishPath.cloud.v1";
function cloudCfg(){try{return JSON.parse(localStorage.getItem(CLOUD_KEY)||"{}")}catch(e){return {}}}
function cloudPersist(patch){const next={...cloudCfg(),...patch};try{localStorage.setItem(CLOUD_KEY,JSON.stringify(next))}catch(e){};return next}
async function cloudRequest(method,path,body,token){const cfg=cloudCfg();if(!cfg.base)throw new Error("请先填写后端地址");const res=await fetch(cfg.base.replace(/\/+$/,"")+path,{method,headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},body:body?JSON.stringify(body):undefined});const data=await res.json().catch(()=>({}));if(!res.ok){const err=new Error(data.message||data.error||("HTTP "+res.status));err.status=res.status;err.data=data;throw err}return data}
function cloudMarkup(){return '<div class="card" id="cloudCard"><h3 class="card-title">云端同步（可选）</h3><p class="muted small">本页数据默认只保存在当前浏览器。填写你自己的 English Path 后端地址并登录后，可把进度同步到服务器、在多设备使用。不连接时网站功能完全不受影响。</p><div id="cloudBody"></div></div>'}
function renderCloud(){const body=document.getElementById("cloudBody");if(!body)return;const cfg=cloudCfg();if(cfg.token){const conflict=cfg.conflict?`<div class="card" style="margin-top:10px;background:#fff7ed;border-color:#fed7aa"><p class="small"><b>同步冲突</b>：云端已被其他设备更新到 revision ${cfg.conflict.serverRevision}。请选择保留哪一份：</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="primary" onclick="cloudForcePush()">用本机覆盖云端</button><button class="secondary" onclick="cloudPull()">用云端覆盖本机</button></div></div>`:"";body.innerHTML=`<p class="small">已连接：<b>${esc(cfg.email||"")}</b>　服务器 revision：<b>${cfg.revision??"—"}</b></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="primary" onclick="cloudPush()">上传本机进度</button><button class="secondary" onclick="cloudPull()">从云端恢复</button><button class="secondary" onclick="cloudRefresh()">刷新状态</button><button class="secondary" onclick="cloudLogout()">退出登录</button></div><label class="small" style="display:flex;gap:6px;align-items:center;margin-top:10px"><input type="checkbox" ${cfg.autoSync?"checked":""} onchange="cloudToggleAuto(this.checked)"> 自动同步（本机改动后约 8 秒自动上传）</label><p class="muted small">上传会覆盖云端记录；恢复会覆盖本机记录。操作前建议先导出备份。</p>${conflict}`;return}
body.innerHTML=`<div style="display:grid;gap:10px;max-width:440px"><label class="small">后端地址<input id="cloudBase" value="${esc(cfg.base||"")}" placeholder="例如 https://api.example.com" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"></label><label class="small">邮箱<input id="cloudEmail" autocomplete="username" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"></label><label class="small">密码<input id="cloudPassword" type="password" autocomplete="current-password" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"></label><div><button class="primary" onclick="cloudLogin()">登录并连接</button></div><p class="muted small">密码只发送到你自己的后端；本机只保存登录令牌，不保存密码。</p></div>`}
async function cloudLogin(){const base=document.getElementById("cloudBase").value.trim();const email=document.getElementById("cloudEmail").value.trim();const password=document.getElementById("cloudPassword").value;if(!base||!email||!password){toast("请填写后端地址、邮箱和密码");return}try{cloudPersist({base:base.replace(/\/+$/,""),email});const data=await cloudRequest("POST","/api/auth/login",{email,password},null);cloudPersist({token:data.token,expiresAt:data.expiresAt,revision:null});toast("已登录云端");renderCloud()}catch(e){toast("登录失败："+e.message)}}
async function cloudPush(){const cfg=cloudCfg();if(!cfg.token){toast("请先登录");return}try{const data=await cloudRequest("PUT","/api/progress",{payload:state,baseRevision:cfg.revision??null},cfg.token);cloudPersist({revision:data.revision,conflict:null});toast("已上传，云端 revision "+data.revision);renderCloud()}catch(e){if(e.status===409&&e.data&&e.data.details){cloudPersist({revision:e.data.details.currentRevision});toast("云端已被其他设备更新（revision "+e.data.details.currentRevision+"），请先恢复再上传");renderCloud();return}toast("上传失败："+e.message)}}
async function cloudPull(){const cfg=cloudCfg();if(!cfg.token){toast("请先登录");return}try{const data=await cloudRequest("GET","/api/progress",null,cfg.token);if(!data.progress){toast("云端还没有学习记录");return}const next=sanitizeImport(data.progress.payload);if(!next)throw new Error("云端数据格式不正确");state=next;save();cloudPersist({revision:data.progress.revision,conflict:null});render();toast("已从云端恢复 revision "+data.progress.revision)}catch(e){toast("恢复失败："+e.message)}}
async function cloudRefresh(){const cfg=cloudCfg();if(!cfg.token){toast("请先登录");return}try{const me=await cloudRequest("GET","/api/me",null,cfg.token);const data=await cloudRequest("GET","/api/progress",null,cfg.token);cloudPersist({email:me.user.email,revision:data.progress?data.progress.revision:null,conflict:null});toast("云端状态已刷新");renderCloud()}catch(e){toast("刷新失败："+e.message)}}
function cloudLogout(){const cfg=cloudCfg();cloudPersist({token:null,expiresAt:null,revision:null});toast("已退出云端，本机数据保留");renderCloud()}
const WEEKLY_DEFAULT_WEEK=1;
function weeklyMarkup(){return '<div class="card" id="weeklyCard" style="margin-top:12px"><h3 class="card-title">本周学习反馈</h3><p class="muted small">提交后，AI 生成下一周课程时会读取这些真实数据来调整难度与词量。必须先登录后端；未登录时不需要填。</p><div id="weeklyBody"></div><div id="weeklyList" style="margin-top:10px"></div></div>'}
function renderWeekly(){const body=document.getElementById("weeklyBody");if(!body)return;const cfg=cloudCfg();if(!cfg.token){body.innerHTML='<p class="muted small">登录后端后即可提交周学习反馈（在上方「云端同步」登录）。</p>';const list=document.getElementById("weeklyList");if(list)list.innerHTML="";return}
 body.innerHTML=`<div style="display:grid;gap:10px;max-width:520px"><label class="small">周次<input id="wkWeek" type="number" min="1" max="52" value="${WEEKLY_DEFAULT_WEEK}" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"></label><div style="display:flex;gap:10px;flex-wrap:wrap"><label class="small" style="flex:1;min-width:120px">实际学习分钟<input id="wkMinutes" type="number" min="0" max="10000" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"></label><label class="small" style="flex:1;min-width:100px">周测得分<input id="wkScore" type="number" min="0" max="1000" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"></label><label class="small" style="flex:1;min-width:100px">满分<input id="wkTotal" type="number" min="1" max="1000" value="100" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"></label></div><label class="small">困难词（逗号分隔）<input id="wkWords" placeholder="如：consistency, hesitate" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"></label><label class="small">语法问题<textarea id="wkGrammar" rows="2" style="width:100%;margin-top:5px;padding:9px 11px;border:1px solid var(--line);border-radius:9px"></textarea></label><div style="display:flex;gap:10px;flex-wrap:wrap"><label class="small" style="flex:1;min-width:120px">阅读难度<select id="wkReading" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"><option>容易</option><option selected>适中</option><option>吃力</option></select></label><label class="small" style="flex:1;min-width:120px">听力难度<select id="wkListening" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"><option>容易</option><option selected>适中</option><option>吃力</option></select></label></div><label class="small">口语/复述反馈<input id="wkSpeaking" style="width:100%;padding:9px 11px;border:1px solid var(--line);border-radius:9px;margin-top:5px"></label><div><button class="primary" onclick="submitWeekly()">提交本周反馈</button> <button class="secondary" onclick="loadWeeklyReports()">刷新记录</button></div></div>`;
 loadWeeklyReports()}
async function submitWeekly(){const cfg=cloudCfg();if(!cfg.token){toast("请先在云端同步登录");return}
 const number=(id,fallback)=>{const el=document.getElementById(id);const v=Number(el&&el.value);return Number.isFinite(v)?v:fallback};
 const text=(id)=>{const el=document.getElementById(id);return el?String(el.value||"").trim():""};
 const week=number("wkWeek",0);if(!Number.isInteger(week)||week<1||week>52){toast("周次必须是 1—52");return}
 const minutes=number("wkMinutes",0);const score=number("wkScore",0);const total=number("wkTotal",100);
 const payload={actualStudyMinutes:Math.max(0,Math.floor(minutes)),quiz:{score:Math.max(0,Math.floor(score)),total:Math.max(1,Math.floor(total))},learnerFeedback:{difficultWords:text("wkWords").split(/[,，;；\s]+/).filter(Boolean).slice(0,30),grammarProblems:text("wkGrammar"),readingDifficulty:text("wkReading"),listeningDifficulty:text("wkListening"),speakingFeedback:text("wkSpeaking")}};
 try{const res=await cloudRequest("POST","/api/progress/weekly",{week,payload},cfg.token);const entry={week,payload,createdAt:res.createdAt||new Date().toISOString()};state.weeklyReports=[...(Array.isArray(state.weeklyReports)?state.weeklyReports:[]),entry].slice(-20);save();cloudPersist({lastWeekReport:week});toast("已提交第 "+week+" 周学习反馈");loadWeeklyReports()}catch(e){toast("提交失败："+e.message)}}
function sameReport(a,b){if(!a||!b||a.week!==b.week)return false;if(a.createdAt&&b.createdAt)return String(a.createdAt)===String(b.createdAt);try{return JSON.stringify(a.payload||{})===JSON.stringify(b.payload||{})}catch(e){return false}}
function weeklyRows(rows){const list=(rows||[]).slice().sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||""))).slice(0,6);return list.length?list.map(r=>{const p=r.payload||{};const quiz=p.quiz||{};const when=r.createdAt?new Date(r.createdAt).toLocaleString("zh-CN"):"本机记录";return `<div class="record-row"><span><b>第 ${r.week} 周</b><br><span class="muted small">${esc(when)}</span></span><span class="muted">得分 ${quiz.score??"—"}/${quiz.total??"—"} · ${p.actualStudyMinutes??"—"} 分钟</span></div>`}).join(""):'<div class="empty">还没有周反馈记录。</div>'}
async function loadWeeklyReports(){const cfg=cloudCfg();const list=document.getElementById("weeklyList");if(!list)return;const local=Array.isArray(state.weeklyReports)?state.weeklyReports:[];
 if(!cfg.token){list.innerHTML=local.length?weeklyRows(local):'<p class="muted small">登录后端后可提交与查看周反馈。</p>';return}
 try{const data=await cloudRequest("GET","/api/progress/weekly",null,cfg.token);const merged=[...local];let added=false;for(const r of data.reports||[]){const entry={week:r.week,payload:r.payload,createdAt:r.createdAt};if(!merged.some(m=>sameReport(m,entry))){merged.push(entry);added=true}}if(added){state.weeklyReports=merged.slice(-20);save()}list.innerHTML=weeklyRows(merged)}catch(e){list.innerHTML=(local.length?weeklyRows(local):"")+`<p class="muted small">读取服务器记录失败：${esc(e.message)}</p>`}}
function cloudToggleAuto(checked){cloudPersist({autoSync:Boolean(checked)});toast(checked?"已开启自动同步":"已关闭自动同步");renderCloud()}
const originalSave=save;
let autoSyncTimer=null;
save=function(){originalSave();const cfg=cloudCfg();if(cfg.token&&cfg.autoSync){clearTimeout(autoSyncTimer);autoSyncTimer=setTimeout(()=>{cloudPushSilent()},8000)}}
async function cloudPushSilent(){const cfg=cloudCfg();if(!cfg.token)return;try{const data=await cloudRequest("PUT","/api/progress",{payload:state,baseRevision:cfg.revision??null},cfg.token);cloudPersist({revision:data.revision,conflict:null});if(currentView==="records")renderCloud()}catch(e){if(e.status===409&&e.data&&e.data.details){cloudPersist({conflict:{serverRevision:e.data.details.currentRevision,at:new Date().toISOString()}});if(currentView==="records")renderCloud();toast("自动同步冲突：云端 revision "+e.data.details.currentRevision+"，请选择覆盖方向")}}}
async function cloudForcePush(){const cfg=cloudCfg();if(!cfg.token){toast("请先登录");return}try{const data=await cloudRequest("PUT","/api/progress",{payload:state},cfg.token);cloudPersist({revision:data.revision,conflict:null});toast("已用本机数据覆盖云端（revision "+data.revision+"）");renderCloud()}catch(e){toast("覆盖失败："+e.message)}}
function progressMarkup(){const map=state.courseProgress&&typeof state.courseProgress==="object"?state.courseProgress:{};const entries=Object.entries(map).filter(([,v])=>Array.isArray(v?.days)&&v.days.length);const rows=entries.length?entries.sort((a,b)=>a[0].localeCompare(b[0])).map(([id,v])=>`<div class="record-row"><span><b>${esc(id)}</b><br><span class="muted small">${esc(v.updatedAt?new Date(v.updatedAt).toLocaleString("zh-CN"):"")}</span></span><span class="muted">${v.days.length}/7 天</span></div>`).join(""):'<div class="empty">还没有课程完成记录。到「课程库」或「第一周课程」里标记完成。</div>';return `<div class="card" style="margin-top:12px"><h3 class="card-title">课程学习进度</h3>${rows}</div>`}
function records(){recordsBase();const content=document.getElementById("content");if(!content)return;content.insertAdjacentHTML("beforeend",cloudMarkup());content.insertAdjacentHTML("beforeend",weeklyMarkup());content.insertAdjacentHTML("beforeend",progressMarkup());renderCloud();renderWeekly()}
function showUpdateBanner(){if(document.getElementById("updateBanner"))return;const el=document.createElement("div");el.id="updateBanner";el.className="toast show";el.style.top="18px";el.style.bottom="auto";el.style.cursor="pointer";el.textContent="发现新版本，点此刷新";el.onclick=()=>{try{navigator.serviceWorker.getRegistration().then(r=>{if(r&&r.waiting)r.waiting.postMessage({type:"SKIP_WAITING"});setTimeout(()=>location.reload(),400)}).catch(()=>location.reload())}catch(e){location.reload()}};document.body.appendChild(el)}
if("serviceWorker" in navigator && location.protocol.startsWith("http")){navigator.serviceWorker.register("./sw.js").then(registration=>{const notify=()=>showUpdateBanner();if(registration.waiting&&navigator.serviceWorker.controller)notify();registration.addEventListener("updatefound",()=>{const worker=registration.installing;if(!worker)return;worker.addEventListener("statechange",()=>{if(worker.state==="installed"&&navigator.serviceWorker.controller)notify()})});setInterval(()=>{registration.update().catch(()=>{})},3600000)}).catch(()=>{});}
render();
