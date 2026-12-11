(() => {
  const COURSE_URL = "./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC1%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md";
  let weekText = "";
  let weekError = "";
  let selectedDay = 0;
  let loading = false;
  const esc = s => String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  function inline(s){
    return esc(s).replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>")
      .replace(/\*(.+?)\*/g,"<em>$1</em>").replace(/`([^`]+)`/g,"<code>$1</code>");
  }
  function markdown(src){
    const lines=src.split(/\r?\n/); let out="", para=[], list="", table=false;
    const flush=()=>{if(para.length){out+="<p>"+para.map(inline).join("<br>")+"</p>";para=[];}};
    const endList=()=>{if(list){out+="</"+list+">";list="";}};
    for(let i=0;i<lines.length;i++){
      const line=lines[i], t=line.trim();
      if(!t){flush();endList();if(table){out+="</tbody></table>";table=false;}continue;}
      if(/^\|.*\|$/.test(t)){
        flush();endList();
        if(/^\|\s*:?-+/.test(t)) continue;
        const cells=t.split("|").slice(1,-1).map(x=>x.trim());
        if(!table){out+='<table class="table-like"><tbody>';table=true;out+="<tr>"+cells.map(x=>"<th>"+inline(x)+"</th>").join("")+"</tr>";}
        else out+="<tr>"+cells.map(x=>"<td>"+inline(x)+"</td>").join("")+"</tr>";
        continue;
      } else if(table){out+="</tbody></table>";table=false;}
      const h=t.match(/^(#{1,4})\s+(.+)$/);
      if(h){flush();endList();const n=h[1].length+1;out+="<h"+n+">"+inline(h[2])+"</h"+n+">";continue;}
      const ol=t.match(/^\d+\.\s+(.+)$/), ul=t.match(/^[-*]\s+(.+)$/);
      if(ol||ul){flush();const tag=ol?"ol":"ul";if(list!==tag){endList();list=tag;out+="<"+tag+">";}out+="<li>"+inline((ol||ul)[1])+"</li>";continue;}
      if(/^---+$/.test(t)){flush();endList();out+="<hr>";continue;}
      endList();para.push(t);
    }
    flush();endList();if(table)out+="</tbody></table>";return out;
  }
  function getDays(){
    if(!weekText)return [];
    const matches=[...weekText.matchAll(/^# Day ([1-7])｜([^\n]+)\n/gm)];
    return matches.map((m,i)=>({day:Number(m[1]),title:m[2].trim(),body:weekText.slice(m.index+m[0].length,matches[i+1]?.index??weekText.length).trim()}));
  }
  function doneSet(){return Array.isArray(state.weekCompleted)?state.weekCompleted:[];}
  function markDay(n){
    state.weekCompleted=doneSet();
    if(!state.weekCompleted.includes(n))state.weekCompleted.push(n);
    // 与「课程库」使用同一套进度结构，避免同一门课出现两套进度。
    if(!state.courseProgress||typeof state.courseProgress!=="object")state.courseProgress={};
    const entry=state.courseProgress["EP-S1-W01"]||{days:[]};
    const days=new Set(Array.isArray(entry.days)?entry.days:[]);
    days.add(n);
    state.courseProgress["EP-S1-W01"]={days:[...days].sort((a,b)=>a-b),updatedAt:new Date().toISOString(),version:null};
    state.lastStudy=new Date().toISOString();save();toast("Day "+n+" 已标记完成");renderWeek();
  }
  function openDay(n){selectedDay=n;currentView="week";renderWeek();}
  function renderWeek(){
    if(currentView!=="week")return;
    document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view==="week"));
    const days=getDays();const done=doneSet();
    shell("第一周课程","WEEK 01 · DAILY CURRICULUM");
    if(!weekText){
      const retry = weekError ? '<p>'+esc(weekError)+'</p><button class="secondary" onclick="EnglishWeek.load()">重新载入</button>' : '<p class="muted">正在读取仓库中的课程文件…</p>';
      document.getElementById("content").innerHTML='<div class="card"><h2>'+(weekError?"课程载入失败":"正在载入第一周课程…")+'</h2><p class="muted">课程内容来自仓库中的 v1.1 正式课程包。</p>'+retry+'</div>';
      return;
    }
    if(selectedDay){
      const d=days.find(x=>x.day===selectedDay);
      if(!d){selectedDay=0;return renderWeek();}
      document.getElementById("content").innerHTML=
        '<button class="back" onclick="EnglishWeek.home()">← 返回七天总览</button>'+
        '<div class="section-head"><div><h2>Day '+d.day+'｜'+esc(d.title)+'</h2><p>建议按课程包顺序完成当天任务，约 90 分钟。</p></div><span class="pill '+(done.includes(d.day)?'green':'blue')+'">'+(done.includes(d.day)?'已完成':'学习中')+'</span></div>'+
        '<div class="card week-lesson">'+markdown(d.body)+'</div>'+
        '<div class="week-controls"><button class="secondary" '+(d.day===1?'disabled':'')+' onclick="EnglishWeek.open('+(d.day-1)+')">← 前一天</button><button class="primary" onclick="EnglishWeek.done('+d.day+')">'+(done.includes(d.day)?'重新标记完成':'标记当天完成')+'</button><button class="secondary" '+(d.day===7?'disabled':'')+' onclick="EnglishWeek.open('+(d.day+1)+')">下一天 →</button></div>';
      return;
    }
    document.getElementById("content").innerHTML=
      '<section class="hero"><div><div class="hero-kicker">YOUR FIRST WEEK</div><h2>第一周：从建立习惯到独立迁移</h2><p>七天课程已经接入。每天进入对应课堂，完成阅读、词汇、语法、听力、口语与练习。Day 6 做迁移，Day 7 完成周测。</p></div><div class="hero-stat"><strong>'+done.length+'/7</strong><span>已完成天数</span></div></section>'+
      '<div class="section-head"><div><h2>七天学习安排</h2><p>建议每天约 90 分钟；进度保存在当前设备浏览器。</p></div><span class="pill blue">课程 v1.1</span></div>'+
      '<div class="week-grid">'+days.map(d=>'<article class="card week-day"><div class="week-day-top"><span class="pill '+(done.includes(d.day)?'green':'blue')+'">DAY '+d.day+'</span><span class="muted small">'+(done.includes(d.day)?'已完成':'待学习')+'</span></div><h3>'+esc(d.title)+'</h3><button class="primary" onclick="EnglishWeek.open('+d.day+')">进入 Day '+d.day+' →</button></article>').join("")+'</div>'+
      '<p class="source-note">课程来源：English Path《阶段一第1周-正式课程包》v1.1 学习者试学版。课程正文从仓库课程文件读取；学习进度仅保存在本机浏览器，不会自动同步到其他设备。</p>';
  }
  async function load(){
    if(loading)return;
    loading=true;
    try{
      const r=await fetch(COURSE_URL,{cache:"no-store"});
      if(!r.ok)throw new Error("课程文件读取失败（HTTP "+r.status+"）");
      const text=await r.text();
      weekText=text;
      if(getDays().length!==7)throw new Error("课程文件未识别出完整的 Day 1—Day 7");
      weekError="";
    }catch(e){
      weekText="";
      weekError=e.message||"课程文件读取失败";
    }finally{
      loading=false;
    }
    renderWeek();
  }
  function home(){selectedDay=0;currentView="week";renderWeek();if(!weekText&&!loading)load();}
  function addNav(){
    const nav=document.getElementById("nav");if(!nav||nav.querySelector('[data-view="week"]'))return;
    const b=document.createElement("button");b.className="nav-item";b.dataset.view="week";b.innerHTML="<span>▦</span>第一周课程";
    nav.appendChild(b);
  }
  window.EnglishWeek={home,open:openDay,done:markDay,load,markdown};
  addNav();
  const originalRender=window.render;
  window.render=function(){if(currentView==="week"){renderWeek();return;}originalRender();};
  const originalGo=window.go;
  window.go=function(view){
    if(view==="week"){
      currentView="week";selectedDay=0;renderWeek();
      if(!weekText&&!loading)load();
      return;
    }
    originalGo(view);
  };
})();
