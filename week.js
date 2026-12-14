(() => {
  const COURSES = [
    {week:1,id:"EP-S1-W01",title:"从建立习惯到独立迁移",url:"./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC1%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md"},
    {week:2,id:"EP-S1-W02",title:"校园生活与时间管理",url:"./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC2%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md"},
    {week:3,id:"EP-S1-W03",title:"信息检索与阅读方法",url:"./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC3%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md"},
    {week:4,id:"EP-S1-W04",title:"健康饮食与环境保护",url:"./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC4%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md"},
    {week:5,id:"EP-S1-W05",title:"城市生活与公共服务",url:"./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC5%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md"},
    {week:6,id:"EP-S1-W06",title:"选择、观点与决策",url:"./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC6%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md"}
  ];
  const cache = new Map();
  let selectedCourse = 0, selectedDay = 0, loading = false, loadError = "";
  const esc = s => String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  function inline(s){return esc(s).replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>").replace(/\*(.+?)\*/g,"<em>$1</em>").replace(/\x60([^\x60]+)\x60/g,"<code>$1</code>");}
  function markdown(src){
    const lines=src.split(/\r?\n/);let out="",para=[],list="",table=false;
    const flush=()=>{if(para.length){out+="<p>"+para.map(inline).join("<br>")+"</p>";para=[];}};
    const endList=()=>{if(list){out+="</"+list+">";list="";}};
    for(const line of lines){const t=line.trim();if(!t){flush();endList();if(table){out+="</tbody></table>";table=false;}continue;}
      if(/^\|.*\|$/.test(t)){flush();endList();if(/^\|\s*:?-+/.test(t))continue;const cells=t.split("|").slice(1,-1).map(x=>x.trim());if(!table){out+='<table class="table-like"><tbody><tr>'+cells.map(x=>"<th>"+inline(x)+"</th>").join("")+"</tr>";table=true;}else out+="<tr>"+cells.map(x=>"<td>"+inline(x)+"</td>").join("")+"</tr>";continue;}else if(table){out+="</tbody></table>";table=false;}
      const h=t.match(/^(#{1,4})\s+(.+)$/);if(h){flush();endList();const n=h[1].length+1;out+="<h"+n+">"+inline(h[2])+"</h"+n+">";continue;}
      const ol=t.match(/^\d+\.\s+(.+)$/),ul=t.match(/^[-*]\s+(.+)$/);if(ol||ul){flush();const tag=ol?"ol":"ul";if(list!==tag){endList();list=tag;out+="<"+tag+">";}out+="<li>"+inline((ol||ul)[1])+"</li>";continue;}
      if(/^---+$/.test(t)){flush();endList();out+="<hr>";continue;}endList();para.push(t);
    }flush();endList();if(table)out+="</tbody></table>";return out;
  }
  function daysFor(week){const src=cache.get(week)||"";const ms=[...src.matchAll(/^# Day ([1-7])｜([^\n]+)\n/gm)];return ms.map((m,i)=>({day:Number(m[1]),title:m[2].trim(),body:src.slice(m.index+m[0].length,ms[i+1]?.index??src.length).trim()}));}
  function progress(course){const v=state.courseProgress?.[course.id];return Array.isArray(v?.days)?v.days:[];}
  function markDay(course,day){if(!state.courseProgress||typeof state.courseProgress!=="object")state.courseProgress={};const done=new Set(progress(course));done.add(day);state.courseProgress[course.id]={days:[...done].sort((a,b)=>a-b),updatedAt:new Date().toISOString(),version:1};state.lastStudy=new Date().toISOString();save();toast("第 "+course.week+" 周 Day "+day+" 已标记完成");render();}
  function addNav(){const nav=document.getElementById("nav");if(!nav||nav.querySelector('[data-view="week"]'))return;const b=document.createElement("button");b.className="nav-item";b.dataset.view="week";b.innerHTML="<span>▦</span>课程计划";nav.appendChild(b);}
  async function loadCourse(week){if(cache.has(week)||loading)return;const c=COURSES.find(x=>x.week===week);if(!c)return;loading=true;loadError="";render();try{const r=await fetch(c.url,{cache:"no-store"});if(!r.ok)throw new Error("课程文件读取失败（HTTP "+r.status+"）");const src=await r.text();const parsed=[...src.matchAll(/^# Day ([1-7])｜/gm)];if(parsed.length!==7)throw new Error("课程包必须包含完整 Day 1—Day 7");cache.set(week,src);}catch(e){loadError=e.message||"课程载入失败";}finally{loading=false;render();}}
  function render(){
    if(currentView!=="week")return;
    document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view==="week"));
    shell("课程计划","YOUR PERSONAL CURRICULUM");
    const root=document.getElementById("content");
    if(selectedCourse){
      const course=COURSES.find(x=>x.week===selectedCourse);
      if(!cache.has(selectedCourse)){
        root.innerHTML='<button class="back" onclick="EnglishWeek.home()">← 返回课程计划</button><div class="card"><h2>正在载入第 '+course.week+' 周课程…</h2><p class="muted">正在读取本地课程文件。</p>'+(loadError?'<p>'+esc(loadError)+'</p><button class="secondary" onclick="EnglishWeek.retry()">重新载入</button>':"")+'</div>';
        return;
      }
      const days=daysFor(selectedCourse),done=progress(course);
      if(selectedDay){
        const d=days.find(x=>x.day===selectedDay);
        if(!d){selectedDay=0;return render();}
        root.innerHTML='<button class="back" onclick="EnglishWeek.select('+course.week+')">← 返回本周七天</button><div class="section-head"><div><h2>第 '+course.week+' 周 · Day '+d.day+'｜'+esc(d.title)+'</h2><p>建议按课程包顺序完成当天任务，约 90 分钟。</p></div><span class="pill '+(done.includes(d.day)?'green':'blue')+'">'+(done.includes(d.day)?'已完成':'学习中')+'</span></div><div class="card week-lesson">'+markdown(d.body)+'</div><div class="week-controls"><button class="secondary" '+(d.day===1?'disabled':'')+' onclick="EnglishWeek.open('+course.week+','+(d.day-1)+')">← 前一天</button><button class="primary" onclick="EnglishWeek.done('+course.week+','+d.day+')">'+(done.includes(d.day)?'再次确认完成':'标记当天完成')+'</button><button class="secondary" '+(d.day===7?'disabled':'')+' onclick="EnglishWeek.open('+course.week+','+(d.day+1)+')">下一天 →</button></div>';
        return;
      }
      const cards=days.map(d=>'<article class="card week-day"><div class="week-day-top"><span class="pill '+(done.includes(d.day)?'green':'blue')+'">DAY '+d.day+'</span><span class="muted small">'+(done.includes(d.day)?'已完成':'待学习')+'</span></div><h3>'+esc(d.title)+'</h3><button class="primary" onclick="EnglishWeek.open('+course.week+','+d.day+')">进入 Day '+d.day+' →</button></article>').join("");
      root.innerHTML='<button class="back" onclick="EnglishWeek.home()">← 返回课程计划</button><div class="section-head"><div><h2>第 '+course.week+' 周｜'+esc(course.title)+'</h2><p>七天完整课程 · 每天约 90 分钟 · 学习进度保存在本机</p></div><span class="pill blue">'+done.length+'/7 天</span></div><div class="week-grid">'+cards+'</div>';
      return;
    }
    const cards=COURSES.map(course=>{const done=progress(course);return '<article class="card week-day"><div class="week-day-top"><span class="pill blue">第 '+course.week+' 周</span><span class="muted small">'+done.length+'/7 天</span></div><h3>'+esc(course.title)+'</h3><p class="muted small">七天完整课程 · 原创阅读 · 词汇 · 语法 · 练习 · 听说任务</p><button class="primary" onclick="EnglishWeek.select('+course.week+')">进入第 '+course.week+' 周 →</button></article>';}).join("");
    root.innerHTML='<section class="hero"><div><div class="hero-kicker">YOUR PERSONAL ENGLISH JOURNEY</div><h2>按周学习，稳步进阶。</h2><p>课程在本地读取，学习进度保存在当前设备。每周七天，先学方法，再练习、纠错和迁移。</p></div><div class="hero-stat"><strong>'+COURSES.length+'</strong><span>已完成课程包</span></div></section><div class="section-head"><div><h2>可学习课程</h2><p>已完成的课程包可以直接进入；后续周次正在补齐。</p></div></div><div class="week-grid">'+cards+'</div>'+(loadError?'<div class="card"><p>'+esc(loadError)+'</p><button class="secondary" onclick="EnglishWeek.retry()">重新载入</button></div>':"")+'<p class="source-note">目前已接入第 1、2 周完整课程。第 3—12 周完成内容审核后逐周加入，不显示空课程或虚假完成状态。</p>';
  }
  function select(week){selectedCourse=week;selectedDay=0;currentView="week";render();if(!cache.has(week))loadCourse(week);}
  function open(week,day){selectedCourse=week;selectedDay=day;currentView="week";render();if(!cache.has(week))loadCourse(week);}
  function home(){selectedCourse=0;selectedDay=0;currentView="week";render();}
  function done(week,day){const c=COURSES.find(x=>x.week===week);if(c)markDay(c,day);}
  function retry(){loadError="";loadCourse(selectedCourse);}
  window.EnglishWeek={home,select,open,done,retry,markdown};
  addNav();
  const originalRender=window.render;window.render=function(){if(currentView==="week"){render();return;}originalRender();};
  const originalGo=window.go;window.go=function(view){if(view==="week"){currentView="week";selectedCourse=0;selectedDay=0;render();return;}originalGo(view);};
  const nav=document.getElementById("nav");nav?.addEventListener("click",e=>{const b=e.target.closest('[data-view="week"]');if(b){currentView="week";selectedCourse=0;selectedDay=0;render();}});
})();
