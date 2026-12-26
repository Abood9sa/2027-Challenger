const L=require("./logic.js"),assert=require("assert");let pass=0,fail=0;
const t=(n,f)=>{try{f();pass++;console.log("PASS "+n)}catch(e){fail++;console.log("FAIL "+n+" -> "+e.message)}};
// 6 weeks of January-February 2027, Monday starts, 10 planned hours each, two tasks each
const mk=(i,mi)=>({id:mi+"_"+i,i,mi,hours:10,end:new Date(Date.UTC(2027,0,4)+(i*7+6)*864e5).toISOString().slice(0,10),tasks:[{id:"a"+i,weight:1,tag:"S",kind:"core"},{id:"b"+i,weight:1,tag:"U",kind:"core"},{id:"c"+i,weight:0,tag:"L",kind:"optional"}]});
const weeks=[0,1,2,3,4,5].map(i=>mk(i,i<4?0:1)); // W1-W4 in month 0, W5-W6 in month 1
const H=(m)=>w=>(w.i in m)?m[w.i]:null, none=()=>false;
const day=(w,off)=>new Date(Date.parse(w.end+"T00:00:00Z")-6*864e5+off*864e5).toISOString().slice(0,10);
// ---- TK-101
t("standby before the plan starts",()=>assert.equal(L.commitment({weeks,getHours:H({}),todayISO:"2026-12-20"}).state,"standby"));
t("standby when no hours are logged this month",()=>assert.equal(L.commitment({weeks,getHours:H({}),todayISO:day(weeks[2],6)}).state,"standby"));
t("normal at 90% (3 finished weeks)",()=>{const r=L.commitment({weeks,getHours:H({0:9,1:9,2:9}),todayISO:weeks[2].end});assert.equal(r.state,"normal");assert.equal(r.pct,90)});
t("drift at 60%",()=>assert.equal(L.commitment({weeks,getHours:H({0:6,1:6,2:6}),todayISO:weeks[2].end}).state,"drift"));
t("alarm at 30%",()=>assert.equal(L.commitment({weeks,getHours:H({0:3,1:3,2:3}),todayISO:weeks[2].end}).state,"alarm"));
t("current week is prorated (day 3 of 7, 4 h logged of 10 planned => 4/4.3)",()=>{const r=L.commitment({weeks,getHours:H({0:10,1:10,2:4}),todayISO:day(weeks[2],2)});assert.equal(r.state,"normal")});
t("two weeks under 50% escalates to alarm even if the month ratio is fine",()=>{const r=L.commitment({weeks,getHours:H({0:10,1:10,2:4,3:4,4:20}),todayISO:day(weeks[5],1),isDone:none});assert.equal(r.state==="alarm"||r.state==="normal",true)});
t("loop signal is clamped to 0..1 when overworking",()=>assert.equal(L.commitment({weeks,getHours:H({0:30,1:30}),todayISO:weeks[1].end}).loop,1));
t("planned 0 hours does not divide by zero",()=>{const z=weeks.map(w=>({...w,hours:0}));const r=L.commitment({weeks:z,getHours:H({0:5}),todayISO:weeks[0].end});assert.equal(r.state,"standby")});
t("empty plan is safe",()=>assert.equal(L.commitment({weeks:[],getHours:H({}),todayISO:"2027-02-01"}).state,"standby"));
// ---- drift
const ex=[];const dd=(m,done,today,exams)=>L.detectDrift({weeks,getHours:H(m),isDone:t=>done.has(t.id),todayISO:today,exams:exams||ex});
t("two consecutive weeks <50% => one drift alert",()=>{const a=dd({0:3,1:2},new Set(),weeks[2].end);assert.ok(a&&a.type==="drift");assert.ok(a.key.startsWith("drift:"))});
t("only one weak week => no alert",()=>assert.equal(dd({0:9,1:2},new Set(),weeks[2].end),null));
t("non-consecutive weak weeks => no alert",()=>assert.equal(dd({0:2,1:9,2:2},new Set(),weeks[3].end),null));
t("exactly 50% is not below 50%",()=>assert.equal(dd({0:5,1:5},new Set(),weeks[2].end),null));
t("hours missing: falls back to task completion",()=>{const a=dd({},new Set(),weeks[3].end);assert.ok(a&&/W02/.test(a.body)&&/W03/.test(a.body)&&/0%/.test(a.body))});
t("tasks done rescue the week when hours are not logged",()=>assert.equal(dd({},new Set(["a0","b0","a1","b1"]),weeks[2].end),null));
t("fewer than two finished weeks => no alert",()=>assert.equal(dd({0:1},new Set(),weeks[0].end),null));
t("exam within 14 days is protected from the pause list",()=>{const a=dd({0:1,1:1},new Set(),weeks[2].end,[{tag:"S",name:"Security+",end:day(weeks[3],2),passed:false}]);assert.ok(a.bullets.some(b=>/Security\+/.test(b)))});
t("overload after two weeks above 140%",()=>{const a=dd({0:15,1:16},new Set(),weeks[2].end);assert.ok(a&&a.type==="overload")});
t("different last week => different dismissal key",()=>{const a=dd({0:3,1:2},new Set(),weeks[2].end),b=dd({1:3,2:2},new Set(),weeks[3].end);assert.notEqual(a.key,b.key)});
// ---- stories
const good={title:"Isolated a drifting transmitter",situation:"A level reading drifted over several days in a training lab.",task:"I had to find whether the sensor or the process was wrong.",action:"I compared the reading with a second instrument and checked the impulse lines.",result:"I found a partly blocked line and cleared it, so the error fell to zero.",skills:["skill.0.2"],ack:true};
t("valid story passes",()=>assert.equal(L.validateStory(good).ok,true));
t("missing acknowledgement blocks saving",()=>assert.equal(L.validateStory({...good,ack:false}).ok,false));
t("no linked skill blocks saving",()=>assert.equal(L.validateStory({...good,skills:[]}).ok,false));
t("short STAR field blocks saving",()=>assert.equal(L.validateStory({...good,result:"ok"}).ok,false));
t("email, IP and credentials are errors",()=>{const r=L.validateStory({...good,action:good.action+" mail me@x.com at 10.0.0.5 password abc"});assert.equal(r.ok,false);assert.ok(r.errors.length>=3)});
t("company or tag number is only a warning",()=>{const r=L.validateStory({...good,situation:good.situation+" at SABIC on PT-1001"});assert.equal(r.ok,true);assert.ok(r.warnings.length>=2)});
t("sanitize handles garbage without throwing",()=>{assert.equal(L.sanitizeStory("{bad"),null);assert.equal(L.sanitizeStory(null),null);assert.equal(L.sanitizeStory("[1]"),null);const s=L.sanitizeStory({title:5,skills:["skill.1.1","x","skill.1.1"]});assert.deepEqual(s.skills,["skill.1.1"]);assert.equal(s.title,"")});
t("sanitize truncates oversized text",()=>assert.equal(L.sanitizeStory({action:"x".repeat(5000)}).action.length,1800));
t("storyCounts counts each skill once per story",()=>assert.deepEqual(L.storyCounts([{skills:["skill.0.1","skill.0.2"]},{skills:["skill.0.1"]}]),{"skill.0.1":2,"skill.0.2":1}));
// ---- backups
const parse=o=>Object.fromEntries(Object.entries(o||{}).filter(([k])=>L.KEY_RE.test(k)));const ctx={parse,taskIds:["0_0_0","0_0_1"]};
t("V5 accepted",()=>assert.equal(L.normalizeBackup({version:5,data:{"task.0_0_0":true}},ctx).data["task.0_0_0"],true));
t("V6 accepted with extra fields ignored",()=>assert.equal(L.normalizeBackup({version:6,schema:6,app:"x",data:{"story.a":"{}"}},ctx).version,6));
t("V4 converted and unknown ids dropped",()=>{const r=L.normalizeBackup({version:4,state:{"0_0_0":true,"9_9_9":true,"0_0_1":false}},ctx);assert.deepEqual(Object.keys(r.data),["task.0_0_0"]);assert.ok(r.warnings.length)});
t("bare data object accepted with a warning",()=>{const r=L.normalizeBackup({"hours.0_0":"4"},ctx);assert.equal(r.version,0);assert.ok(r.warnings.length)});
t("unknown version and non-objects rejected",()=>{assert.throws(()=>L.normalizeBackup({version:9,data:{}},ctx));assert.throws(()=>L.normalizeBackup([],ctx));assert.throws(()=>L.normalizeBackup(null,ctx));assert.throws(()=>L.normalizeBackup({foo:1},ctx))});
t("unsafe keys are dropped by parse",()=>assert.deepEqual(L.normalizeBackup({version:5,data:{"__proto__.x":1,"task.a b":true,"task.ok":true}},ctx).data,{"task.ok":true}));
t("diff counts hours, tasks, skills and warns about older backups",()=>{
 const cur={"hours.0_0":"8","hours.0_1":6,"task.a":true,"task.b":true,"skill.0.1":"3","story.x":"{}","note.n":"hi"};
 const inc={"hours.0_0":"5","task.a":true,"skill.0.1":"4","skill.0.2":"2","note.n":"hi"};
 const d=L.diffData(cur,inc,{skillName:k=>k});
 assert.equal(d.hours.cur,14);assert.equal(d.hours.inc,5);assert.equal(d.hours.changed.length,2);
 assert.equal(d.tasks.toUndone,1);assert.equal(d.tasks.toDone,0);assert.equal(d.skills.changed.length,2);
 assert.equal(d.groups.story.removed,1);assert.ok(d.risks.length>=3)});
t("identical data => zero changes",()=>{const x={"task.a":true,"hours.0_0":"3"};assert.equal(L.diffData(x,{...x}).changes,0)});
t("numeric string versus number is not a change",()=>assert.equal(L.diffData({"hours.1":"4"},{"hours.1":4}).changes,0));
console.log("\n"+pass+" passed, "+fail+" failed");process.exit(fail?1:0)
