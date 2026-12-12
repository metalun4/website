// Production Next.js actions against a disposable SQLite database and Better Auth identity.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { homedir } from "node:os";
import { createRequire } from "node:module";
import { hash } from "../src/lib/auth-config.ts";
import { readAdminPasswordHash } from "../src/lib/db/admin-account.ts";
import { readStudyCatalog } from "../src/lib/db/topic-study.ts";
import { createIsolatedAdapter, isolatedAdmin } from "./isolated-adapter.mjs";
const require = createRequire(import.meta.url);
const { encodeReply } = require("next/dist/compiled/react-server-dom-turbopack/client.browser");
const dist = process.env.YKS_ISOLATED === "1" ? ".next-isolated" : ".next";
const manifest=JSON.parse(await readFile(join(dist,"server/server-reference-manifest.json"),"utf8"));
const actionId=Object.entries(manifest.node).find(([,v])=>v.exportedName==="importPdf")?.[0];assert.ok(actionId);
const reservation=createServer();reservation.listen(0,"127.0.0.1");await once(reservation,"listening");const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const origin=`http://localhost:${port}`;
const isolated = await createIsolatedAdapter(origin, { legacy: true });
const { db, env } = isolated;
const child=spawn(process.execPath,["--import","./scripts/without-dotenv.mjs","node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","-p",String(port)],
  {env:{...process.env,...env},stdio:["ignore","pipe","pipe"],windowsHide:true});
let logs="";child.stdout.on("data",c=>{logs+=c});child.stderr.on("data",c=>{logs+=c});
const get=(path,cookie="")=>fetch(origin+path,{headers:{cookie},redirect:"manual"});
const post=(path,data,cookie="",extraHeaders={})=>fetch(origin+path,{method:"POST",body:data,headers:{cookie,Origin:origin,...extraHeaders},redirect:"manual"});
const decode=s=>s.replaceAll("&quot;",'"').replaceAll("&amp;","&").replaceAll("&#x27;","'").replaceAll("&lt;","<").replaceAll("&gt;",">");
// Loading boundaries can flush the shell before an auth redirect. Next.js then
// sends a refresh meta tag instead of a Location header; verify both forms.
async function redirectOf(response) {
  const location=response.headers.get("location");if(location)return location;
  const html=await response.text();
  assert.doesNotMatch(html,/data-question=|data-result=/,"Unauthenticated responses must not contain report data");
  const meta=[...html.matchAll(/<meta\b[^>]*>/g)].find(m=>/http-equiv="refresh"/i.test(m[0]))?.[0];
  return meta ? decode(meta.match(/content="[^";]*;url=([^\"]+)"/)?.[1]??"") : null;
}
function form(html,marker){
  const match=[...html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/g)].find(m=>m[1].includes(marker));assert.ok(match,`Form containing ${marker}`);
  const data=new FormData();for(const input of match[1].matchAll(/<input\b[^>]*>/g)){
    const name=input[0].match(/name="([^"]*)"/)?.[1],value=input[0].match(/value="([^"]*)"/)?.[1];
    if(name&&input[0].includes('type="hidden"'))data.append(decode(name),decode(value??""));
  }return data;
}
const adminCookieName = "__Secure-better-auth.session_token";
const viewerCookieName = "yks_viewer_session";
const sessionHeader=(response,name)=>response.headers.getSetCookie().find(value=>value.startsWith(`${name}=`)&&!value.startsWith(`${name}=;`));
const cookieOf=(response,name)=>sessionHeader(response,name)?.split(";",1)[0];
const clearedCookie=(response,name)=>response.headers.getSetCookie().find(value=>value.startsWith(`${name}=;`));
const studyPath="/yks27/tyt/study";
async function studyAction(name,data,cookie="") {
  const id=Object.entries(manifest.node).find(([,v])=>v.exportedName===name)?.[0];assert.ok(id,`Built action ${name}`);
  return fetch(origin+studyPath,{method:"POST",headers:{cookie,Origin:origin,"Next-Action":id},body:await encodeReply([{},data]),redirect:"manual"});
}
async function upload(file,cookie,mode="preview",receipt="",requestOrigin=origin){
  const path=join(process.env.YKS_PDF_FIXTURE_DIR??join(homedir(),"Documents","ykspdf"),file);
  return uploadPath(path,cookie,mode,receipt,requestOrigin);
}
async function uploadPath(path,cookie,mode="preview",receipt="",requestOrigin=origin){
  const bytes=await readFile(path);
  const data=new FormData();data.set("pdf",new File([bytes],basename(path),{type:"application/pdf"}));data.set("mode",mode);data.set("receipt",receipt);
  return fetch(origin+"/yks27/admin",{method:"POST",headers:{cookie,Origin:requestOrigin,"Next-Action":actionId},body:await encodeReply([data]),redirect:"manual"});
}
// React streams late content as hidden segments (<tr id="S:n"> cells, <div hidden id="S:n"> sections). Each segment is
// followed by a $RS("S:n","P:n") call that moves its content into <template id="P:n">. Apply those moves so the markup
// matches what the browser displays.
function settleStreaming(html){
  let settled=html;
  // Segments can contain other segments, so each one is located in the working copy after earlier moves.
  for(const [,segment,placeholder] of html.matchAll(/\$RS\("(S:[0-9a-z]+)","(P:[0-9a-z]+)"\)/g)){
    const open=html.match(new RegExp(`<(?:tr|div)[^>]*id="${segment}"[^>]*>`))?.[0];
    const start=open===undefined?-1:settled.indexOf(open);
    const call=start<0?-1:settled.indexOf(`$RS("${segment}","${placeholder}")`,start);
    // The call may share a script element with the $RS definition, so the segment ends at the nearest preceding <script>.
    const end=call<0?-1:settled.lastIndexOf("<script>",call);
    if(start<0||end<start+open.length)continue;
    const body=settled.slice(start+open.length,end).replace(/(<\/tr><\/table>|<\/div>)$/,"");
    settled=settled.slice(0,start)+settled.slice(end);
    settled=settled.replace(`<template id="${placeholder}"></template>`,()=>body);
  }
  return settled;
}
function actionResult(text){
  for(const line of text.split("\n")){
    const i=line.indexOf(":");if(i<0)continue;
    try{const v=JSON.parse(line.slice(i+1));if(v?.preview||v?.success||v?.error)return v;if(v?.a&&typeof v.a==="object")return v.a;}catch{/* Other Flight chunks are module references. */}
  }throw new Error("No action result in production response");
}
const examCount=()=>Number(db.prepare("SELECT count(*) AS n FROM exams").get().n);
const adminSession=()=>db.prepare("SELECT id,userId,createdAt,expiresAt,updatedAt FROM auth_session WHERE userId = ?").get(env.ADMIN_USER_ID);
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
let failedDetail = false;
function setFailure(enabled) {
  if (failedDetail === enabled) return;
  db.exec(enabled ? "ALTER TABLE exam_questions RENAME TO isolated_exam_questions" : "ALTER TABLE isolated_exam_questions RENAME TO exam_questions");
  failedDetail = enabled;
}
try{
  let started=false;for(let i=0;i<100;i++){try{if((await get("/yks27/login")).status===200){started=true;break}}catch{/* starting */}await wait(100);}assert.ok(started);
  const loginTarget = path => path === "/yks27" || path === "/yks27/tyt/invalid" ? "/yks27/login" : `/yks27/login?returnTo=${encodeURIComponent(path)}`;
  for(const path of ["/yks27","/yks27/ayt?track=say","/yks27/ayt?track=ea","/yks27/tyt","/yks27/tyt/dashboard",studyPath,"/yks27/admin","/yks27/tyt/invalid",`/yks27/tyt/${randomUUID()}`])assert.equal(await redirectOf(await get(path)),loginTarget(path));
  const loginHtml=await(await get("/yks27/login")).text();
  const credentials=form(loginHtml,'name="mode"');credentials.set("mode","admin");credentials.set("email",isolatedAdmin.email);credentials.set("password","wrong");
  assert.ok(!cookieOf(await post("/yks27/login",credentials,"",{"X-Forwarded-For":"192.0.2.1","X-Real-IP":"192.0.2.2"}),adminCookieName));
  credentials.set("password",isolatedAdmin.password);
  const signedIn=await post("/yks27/login",credentials);
  let admin=cookieOf(signedIn,adminCookieName);
  assert.ok(admin,"Admin receives a Better Auth cookie");
  const adminHeader=sessionHeader(signedIn,adminCookieName);
  assert.ok(/HttpOnly/i.test(adminHeader) && /Secure/i.test(adminHeader) && /SameSite=Lax/i.test(adminHeader) && /Max-Age=43200/i.test(adminHeader),"Admin cookie must have fixed lifetime and secure options");
  assert.ok(!signedIn.headers.getSetCookie().some(value=>value.includes("session_data")),"No admin session cache cookie");
  const originalSession=adminSession();
  assert.equal(originalSession.userId,env.ADMIN_USER_ID);
  assert.ok(Math.abs(Date.parse(originalSession.expiresAt)-Date.parse(originalSession.createdAt)-43_200_000)<1000);
  assert.ok(/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(readAdminPasswordHash(db,env.ADMIN_USER_ID)),"Successful legacy login upgrades the stored hash");
  const globalBucket=hash("login:global",env.SESSION_SECRET);
  const counters=db.prepare("SELECT key,attempts FROM login_attempts").all();
  assert.ok(counters.length===1 && counters[0].key===globalBucket && counters[0].attempts===2,"Self-hosted login ignores all client-supplied forwarding headers by default");
  for (const path of ["/sign-up/email","/sign-in/email","/change-password","/request-password-reset","/update-user"]) {
    const denied=await post(`/api/auth${path}`,new URLSearchParams(),admin);
    assert.equal(denied.status,404,`Public auth endpoint blocked: ${path}`);
  }
  assert.equal((await get("/api/auth/get-session",admin)).status,404);
  let html=await(await get("/yks27/admin",admin)).text();assert.match(html,/PDF’den deneme ekle/);assert.doesNotMatch(html,/name="turkce.correct"|name="pdf_url"/);
  const pinData=form(html,'name="label"');pinData.set("label","Test viewer");pinData.set("days","30");
  const pinHtml=await(await post("/yks27/admin",pinData,admin)).text(),pin=pinHtml.match(/<output[^>]*>(\d{10})<\/output>/)?.[1];assert.ok(pin);
  const viewerData=form(loginHtml,'name="mode"');viewerData.set("mode","viewer");viewerData.set("pin",pin);
  const viewerLogin=await post("/yks27/login",viewerData);
  let viewer=cookieOf(viewerLogin,viewerCookieName);assert.ok(viewer);
  const viewerHeader=sessionHeader(viewerLogin,viewerCookieName);
  assert.ok(/HttpOnly/i.test(viewerHeader) && /Secure/i.test(viewerHeader) && /SameSite=Lax/i.test(viewerHeader) && /Max-Age=86400/i.test(viewerHeader),"Viewer cookie must have fixed lifetime and secure options");
  assert.equal(await redirectOf(await get("/yks27/tyt",viewer.replace(viewerCookieName,"yks_session"))),loginTarget("/yks27/tyt"));
  assert.equal(await redirectOf(await get("/yks27/admin",viewer)),"/yks27/tyt");
  assert.deepEqual(adminSession(),originalSession,"Admin reads do not refresh expiry or mutate the session");
  const viewerRows=()=>db.prepare("SELECT token_hash FROM viewer_sessions").all();
  const originalViewer=viewerRows()[0].token_hash;
  const dualCookies=`${admin}; ${viewer}`;
  const logoutData=form(html,"Çıkış yap");
  db.exec("CREATE TRIGGER block_admin_session_delete BEFORE DELETE ON auth_session BEGIN SELECT RAISE(ABORT, 'isolated revocation failure'); END;");
  try {
    const failedLogout=await post("/yks27/admin",logoutData,dualCookies);
    assert.equal(failedLogout.status,500,"Logout surfaces a revocation failure");
    assert.ok(!clearedCookie(failedLogout,adminCookieName) && !clearedCookie(failedLogout,viewerCookieName),"Failed logout leaves both cookies available for retry");
    await failedLogout.text();
    const failedSwitch=await post("/yks27/login",viewerData,dualCookies);
    assert.ok(!cookieOf(failedSwitch,viewerCookieName) && !clearedCookie(failedSwitch,adminCookieName),"A failed switch neither issues viewer access nor clears the administrator cookie");
    await failedSwitch.text();
    assert.equal(adminSession()?.id,originalSession.id);
    const remaining=viewerRows();
    assert.ok(remaining.length===1 && remaining[0].token_hash===originalViewer,"Both failed operations preserve the original viewer session");
  } finally {
    db.exec("DROP TRIGGER block_admin_session_delete;");
  }
  const switchingAdmin=cookieOf(await post("/yks27/login",credentials),adminCookieName);
  assert.ok(switchingAdmin);
  const switched=await post("/yks27/login",viewerData,`${switchingAdmin}; ${viewer}`);
  viewer=cookieOf(switched,viewerCookieName);
  assert.ok(viewer && /Secure/i.test(clearedCookie(switched,adminCookieName) ?? ""),"The successful switch issues viewer access and clears the secure administrator cookie");
  assert.equal(await redirectOf(await get("/yks27/admin",switchingAdmin)),loginTarget("/yks27/admin"),"Switching invalidates the old administrator cookie at the database");
  assert.equal(await redirectOf(await get("/yks27/admin",viewer)),"/yks27/tyt");
  assert.ok(viewerRows().length===1 && viewerRows()[0].token_hash!==originalViewer,"The successful switch rotates the viewer session");
  const absentLogout=await post("/yks27/admin",logoutData,switchingAdmin);
  assert.equal(absentLogout.headers.get("location"),"/yks27/login","Logout can clear an already revoked session cookie");
  assert.ok(clearedCookie(absentLogout,adminCookieName));
  // Actual built Server Actions, including forged requests from clients that
  // never received mutation controls. All records live only in the fixture DB.
  const studyCatalog=readStudyCatalog(db);
  const mathGroups=studyCatalog.groups.filter(group=>group.subjectId==="tyt_math");assert.ok(mathGroups.length>=21);
  const firstGroup=mathGroups[0].id;
  const studyData=(ids=[firstGroup],date="2020-11-10")=>{
    const data=new FormData();data.set("groupId",ids[0]);data.set("subjectId","tyt_math");data.set("completedOn",date);
    for(const id of ids)data.append("groupIds",id);return data;
  };
  const studyRows=()=>db.prepare("SELECT group_id,completed_on FROM topic_group_study ORDER BY group_id").all();
  const adminStudy=await(await get(studyPath,admin)).text();
  assert.match(adminStudy,/İşlenen konular/);assert.match(adminStudy,/Bitirdiğim tarih/);
  const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const todayPart=type=>todayParts.find(part=>part.type===type).value;
  const studyToday=`${todayPart("year")}-${todayPart("month")}-${todayPart("day")}`;
  assert.ok(adminStudy.includes(`max="${studyToday}"`),"Completion inputs use today in Istanbul");
  for(const group of studyCatalog.groups)assert.ok(adminStudy.includes(`id="grup-${group.id}"`),"All groups, even before any exam, are listed");
  const viewerStudy=await(await get(studyPath,viewer)).text();
  assert.match(viewerStudy,/Salt okunur/);assert.doesNotMatch(viewerStudy.match(/<main\b[\s\S]*?<\/main>/)?.[0]??"",/<form\b|type="checkbox"|type="date"|name="groupIds"/);
  for(const cookie of ["",viewer])for(const name of ["saveStudyGroup","saveStudyGroups","clearStudyGroup"]){
    const denied=await studyAction(name,studyData(),cookie);
    assert.ok([200,303].includes(denied.status));
    assert.ok(denied.headers.get("x-action-redirect")?.startsWith(cookie?"/yks27/tyt;":`${loginTarget("/yks27/admin")};`));
    assert.deepEqual(await studyRows(),[]);
  }
  const saved=actionResult(await(await studyAction("saveStudyGroup",studyData(),admin)).text());assert.equal(saved.saved,1);assert.ok(!saved.error);
  assert.equal((await studyRows())[0].completed_on,"2020-11-10");
  const batch=studyData(mathGroups.slice(0,21).map(group=>group.id),"2020-11-08");
  const batched=actionResult(await(await studyAction("saveStudyGroups",batch,admin)).text());assert.equal(batched.saved,20);assert.equal(batched.skipped,1);
  assert.equal((await studyRows()).find(group=>group.group_id===firstGroup).completed_on,"2020-11-10","Batch cannot overwrite existing dates");
  for(const data of [studyData(["invalid"]),studyData([randomUUID()]),studyData([firstGroup],"2026-02-30"),studyData([firstGroup],"2999-01-01"),studyData([firstGroup],"")]){
    const before=await studyRows();const failed=actionResult(await(await studyAction("saveStudyGroup",data,admin)).text());assert.ok(failed.error);assert.ok(!failed.success);assert.deepEqual(await studyRows(),before);
  }
  const badBatch=studyData([mathGroups[21]?.id??randomUUID(),randomUUID()]);
  const beforeBadBatch=await studyRows();assert.ok(actionResult(await(await studyAction("saveStudyGroups",badBatch,admin)).text()).error);assert.deepEqual(await studyRows(),beforeBadBatch,"Invalid batch writes nothing");
  const otherSubject=studyCatalog.groups.find(group=>group.subjectId!=="tyt_math");assert.ok(otherSubject);
  for(const invalidBatch of [new FormData(),studyData([otherSubject.id]),studyData([mathGroups[21].id],"2999-01-01")]){
    const before=await studyRows();assert.ok(actionResult(await(await studyAction("saveStudyGroups",invalidBatch,admin)).text()).error);assert.deepEqual(await studyRows(),before);
  }
  const changed=actionResult(await(await studyAction("saveStudyGroup",studyData([firstGroup],"2020-11-12"),admin)).text());assert.ok(changed.success);assert.equal((await studyRows()).find(group=>group.group_id===firstGroup).completed_on,"2020-11-12");
  const markedViewer=await(await get(studyPath,viewer)).text();assert.match(markedViewer,/İşlendi/);assert.match(markedViewer,/datetime="2020-11-12"/i);
  for(const name of ["saveStudyGroup","saveStudyGroups","clearStudyGroup"])for(const cookie of ["",viewer]){
    const before=await studyRows();const denied=await studyAction(name,studyData(),cookie);assert.ok(denied.headers.get("x-action-redirect"));assert.deepEqual(await studyRows(),before,"Unauthorized action cannot change marked groups");
  }
  assert.ok(actionResult(await(await studyAction("saveStudyGroup",studyData([firstGroup],studyToday),admin)).text()).success,"Today in Istanbul is accepted by the action");
  const cleared=actionResult(await(await studyAction("clearStudyGroup",studyData(),admin)).text());assert.ok(cleared.success);assert.ok(!(await studyRows()).some(group=>group.group_id===firstGroup));
  assert.ok(actionResult(await(await studyAction("clearStudyGroup",studyData(),admin)).text()).success,"Clear is idempotent");
  // Simulate a SQLite persistence failure after valid server-side validation.
  db.exec("CREATE TRIGGER reject_study_test BEFORE INSERT ON topic_group_study BEGIN SELECT RAISE(ABORT, 'isolated write failure'); END;");
  try {
    const before=await studyRows();const failed=actionResult(await(await studyAction("saveStudyGroup",studyData(),admin)).text());assert.ok(failed.error);assert.ok(!failed.success);assert.deepEqual(await studyRows(),before);
  }finally{db.exec("DROP TRIGGER reject_study_test; DELETE FROM topic_group_study;");}
  for(const cookie of ["",viewer]){const r=await upload("qksssu3nm_.pdf",cookie);assert.ok([200,303].includes(r.status));assert.ok(r.headers.get("x-action-redirect")?.startsWith(cookie ? "/yks27/tyt;" : `${loginTarget("/yks27/admin")};`));assert.equal(await examCount(),0);}
  const previewResult = actionResult(await (await upload("qksssu3nm_.pdf", admin)).text());
  assert.ok(previewResult.preview, previewResult.error);
  const original = previewResult.preview;
  assert.equal(original.exam.total_net,67.25);assert.equal(original.questionCount,120);assert.ok(original.receipt);assert.equal(examCount(),0);assert.equal(Number(db.prepare("SELECT count(*) AS n FROM topics").get().n),0,"Preview creates no topics");
  // The persisted counter is consumed after the initial auth check and before the worker.
  // Expire the admitted session while the request is in flight and require the post-parse check to deny the write.
  const pdfBucket=hash(`pdf-import:${originalSession.id}`,env.SESSION_SECRET);
  const pdfAttempts=()=>db.prepare("SELECT attempts FROM login_attempts WHERE key = ?").get(pdfBucket)?.attempts ?? 0;
  const beforeExpiry=pdfAttempts();
  let settled=false;
  const expiring=upload("qksssu3nm_.pdf",admin,"confirm",original.receipt).finally(()=>{settled=true;});
  for (let i=0; i<200 && !settled && pdfAttempts()<=beforeExpiry; i++) await wait(5);
  const confirmedInFlight=!settled && pdfAttempts()>beforeExpiry;
  if (confirmedInFlight) db.prepare("UPDATE auth_session SET expiresAt = ? WHERE id = ?").run(new Date(Date.now()-1000).toISOString(),originalSession.id);
  const deniedExpired=actionResult(await(await expiring).text());
  assert.ok(confirmedInFlight,"Waited for confirmation to pass initial authorization");
  assert.match(deniedExpired.error,/Oturumunuz sona erdi/);
  assert.equal(examCount(),0,"Expiry during PDF confirmation leaves the database untouched");
  assert.equal(await redirectOf(await get("/yks27/admin",admin)),loginTarget("/yks27/admin"));
  const staleLogout=await post("/yks27/admin",logoutData,admin);
  assert.equal(staleLogout.headers.get("location"),"/yks27/login","Logout can clear an expired administrator cookie");
  assert.ok(clearedCookie(staleLogout,adminCookieName));
  admin=cookieOf(await post("/yks27/login",credentials),adminCookieName);assert.ok(admin);
  assert.notEqual(adminSession().id,originalSession.id);
  const staleReceipt=actionResult(await(await upload("qksssu3nm_.pdf",admin,"confirm",original.receipt)).text());
  assert.match(staleReceipt.error,/Önizleme/);
  const { preview }=actionResult(await(await upload("qksssu3nm_.pdf",admin)).text());
  assert.ok(preview);
  const forged=actionResult(await(await upload("u6krt_69xh.pdf",admin,"confirm",preview.receipt)).text());assert.match(forged.error,/Önizleme/);assert.equal(await examCount(),0);
  const confirmed=actionResult(await(await upload("qksssu3nm_.pdf",admin,"confirm",preview.receipt)).text());assert.match(confirmed.success,/120 soru/);assert.ok(confirmed.reviewTopics.length);assert.equal(await examCount(),1);
  assert.match(actionResult(await(await upload("qksssu3nm_.pdf",admin,"confirm",preview.receipt)).text()).success,/zaten kayıtlı/);assert.equal(await examCount(),1);
  const cancelledPreview=actionResult(await(await upload("5ade3e51cd986a20854fff3770ec091034061db5.pdf",admin)).text()).preview;
  assert.equal(cancelledPreview.exam.total_net,62.75);assert.equal(cancelledPreview.warnings.filter(w=>w.includes("İPTAL")).length,2);assert.equal(await examCount(),1);
  assert.equal((await upload("qksssu3nm_.pdf",admin,"confirm",preview.receipt,"https://untrusted.example")).status,500);assert.equal(await examCount(),1);
  for(const cookie of [admin,viewer]){const listing=await(await get("/yks27/tyt",cookie)).text();assert.match(listing,/HIZ VE RENK/);assert.match(listing,/67,25/);assert.match(listing,/66,24/);assert.doesNotMatch(listing,/PDF’yi görüntüle/);assert.match(await(await get("/yks27/tyt/dashboard",cookie)).text(),/67,25/);}
  const row=db.prepare("SELECT id FROM exams").get();html=await(await get("/yks27/admin",admin)).text();
  const detailPath=`/yks27/tyt/${row.id}`;
  const goldens=JSON.parse(await readFile("tests/fixtures/tyt/goldens.json","utf8"));
  const expected=goldens.find(g=>g.file==="qksssu3nm_.pdf");assert.ok(expected);
  const dashboard=await(await get("/yks27/tyt/dashboard",viewer)).text();
  assert.match(dashboard,/YKS26 TYT ile net farkı/);
  assert.match(dashboard,/YKS 2026: 56,25 net/);
  assert.match(dashboard,/Puan gelişimi/);
  assert.doesNotMatch(dashboard,/Puan farkı/);
  // Coach context: exam notes, trend exclusion and the target are written only by admin Server Actions.
  const coachAction=async(name,path,data,cookie="")=>{
    const id=Object.entries(manifest.node).find(([,v])=>v.exportedName===name)?.[0];assert.ok(id,`Built action ${name}`);
    return fetch(origin+path,{method:"POST",headers:{cookie,Origin:origin,"Next-Action":id},body:await encodeReply([{},data]),redirect:"manual"});
  };
  const annotationRows=()=>db.prepare("SELECT exam_id,note,exclude_from_trend FROM exam_annotations ORDER BY exam_id").all().map(r=>({...r}));
  const targetRows=()=>db.prepare("SELECT id,target_net FROM tyt_goals ORDER BY id").all().map(r=>({...r}));
  const noteData=(note,exclude=true)=>{const data=new FormData();data.set("examId",row.id);data.set("note",note);if(exclude)data.set("exclude","on");return data;};
  const targetData=value=>{const data=new FormData();data.set("targetNet",value);return data;};
  const examPath=`/yks27/tyt/${row.id}`;
  const dashboardPath="/yks27/tyt/dashboard";
  for(const cookie of ["",viewer]){
    const deniedNote=await coachAction("saveExamNote",examPath,noteData("Yetkisiz not"),cookie);
    assert.ok(deniedNote.headers.get("x-action-redirect")?.startsWith(cookie?"/yks27/tyt;":`${loginTarget("/yks27/admin")};`),"Viewer and anonymous note writes are redirected");
    await deniedNote.text();
    const deniedTarget=await coachAction("saveTarget",dashboardPath,targetData("90"),cookie);
    assert.ok(deniedTarget.headers.get("x-action-redirect")?.startsWith(cookie?"/yks27/tyt;":`${loginTarget("/yks27/admin")};`),"Viewer and anonymous target writes are redirected");
    await deniedTarget.text();
  }
  assert.deepEqual(annotationRows(),[],"Denied note writes leave exam_annotations unchanged");
  assert.deepEqual(targetRows(),[],"Denied target writes leave tyt_goals unchanged");
  const noted=actionResult(await(await coachAction("saveExamNote",examPath,noteData("Hasta girdim, süre yetmedi."),admin)).text());
  assert.ok(noted.success,noted.error);
  assert.deepEqual(annotationRows(),[{exam_id:row.id,note:"Hasta girdim, süre yetmedi.",exclude_from_trend:1}]);
  assert.equal(actionResult(await(await coachAction("saveExamNote",examPath,noteData("a".repeat(2001)),admin)).text()).error,"Not en fazla 2000 karakter olabilir.");
  assert.equal(annotationRows()[0].note,"Hasta girdim, süre yetmedi.","A rejected note leaves the stored note");
  const coachView=await(await get(examPath,viewer)).text();
  assert.match(coachView,/Koç notu/);assert.match(coachView,/Hasta girdim, süre yetmedi\./);assert.match(coachView,/Trendden hariç/);
  assert.doesNotMatch(coachView,/name="note"/,"Viewers never receive the note form");
  assert.match(await(await get(examPath,admin)).text(),/name="note"/);
  const targetSaved=actionResult(await(await coachAction("saveTarget",dashboardPath,targetData("80,5"),admin)).text());
  assert.ok(targetSaved.success,targetSaved.error);
  assert.deepEqual(targetRows(),[{id:1,target_net:80.5}]);
  assert.equal(actionResult(await(await coachAction("saveTarget",dashboardPath,targetData("121"),admin)).text()).error,"Hedef net 0 ile 120 arasında olmalı.");
  assert.deepEqual(targetRows(),[{id:1,target_net:80.5}],"An out-of-range target changes nothing");
  const viewerDashboard=await(await get(dashboardPath,viewer)).text();
  assert.match(viewerDashboard,/Kesikli çizgi hedef toplam netini \(80,50\)/);
  assert.doesNotMatch(viewerDashboard,/name="targetNet"/);
  assert.match(await(await get(dashboardPath,admin)).text(),/name="targetNet"/);
  // Clearing removes the stored rows again, so later checks see the fixture as before.
  assert.ok(actionResult(await(await coachAction("saveExamNote",examPath,noteData("",false),admin)).text()).success);
  assert.deepEqual(annotationRows(),[]);
  assert.ok(actionResult(await(await coachAction("saveTarget",dashboardPath,targetData(""),admin)).text()).success);
  assert.deepEqual(targetRows(),[]);
  assert.ok(dashboard.includes(new Intl.NumberFormat("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:"exceptZero"}).format(expected.exam.total_net-56.25)),"The YKS TYT comparison keeps the net difference");
  const writesBefore=db.prepare("PRAGMA data_version").get().data_version;
  for(const cookie of [admin,viewer]) {
    const response=await get(detailPath,cookie);assert.equal(response.status,200);
    const report=settleStreaming(await response.text());
    assert.match(report,/noindex/);assert.match(report,/Ders sonuçları/);assert.match(report,/Konu analizi/);
    assert.ok(report.includes('href="#islenen-konularda-kacirilanlar"'));
    assert.ok(report.includes('id="islenen-konularda-kacirilanlar"'));
    assert.ok(report.indexOf('id="ders-analizi"') < report.indexOf('id="siralamalar"'));
    assert.ok(report.indexOf('id="siralamalar"') < report.indexOf('id="konu-analizi"'));
    assert.doesNotMatch(report,/<details[^>]*id="siralamalar"|review-heading/);
    const questionKeys=[...report.matchAll(/data-question="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(questionKeys.length,120);assert.equal(new Set(questionKeys).size,120);
    const resultKeys=[...report.matchAll(/data-result="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(resultKeys.length,13);assert.equal(new Set(resultKeys).size,13);
    const format=(value,digits=2)=>value===null?"Veri yok":new Intl.NumberFormat("tr-TR",{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(value);
    for(const result of expected.subjects) {
      const rendered=report.match(new RegExp(`<tr[^>]*data-result="${result.subject_id}-${result.result_scope}"[^>]*>([\\s\\S]*?)</tr>`))?.[1];
      assert.ok(rendered);
      assert.deepEqual([...rendered.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(m=>m[1]),[result.question_count,result.correct_count,result.wrong_count,result.blank_count,result.net,result.average_net].map((value,i)=>format(value,i<4?0:2)));
    }
    for(const [label,field,digits] of [["Puan","score",2],["Toplam net","total_net",2],["Ortalama net","average_net",2],["Soru","total_questions",0],["Doğru","total_correct",0],["Yanlış","total_wrong",0],["Boş","total_blank",0]]) {
      const metric=report.match(new RegExp(`<dt[^>]*>${label}</dt><dd[^>]*>(.*?)</dd>`))?.[1];
      assert.equal(metric,format(expected.exam[field],digits));
    }
    for(const ranking of expected.rankings) {
      const label={general:"Genel",institution:"Kurum",branch:"Şube",class:"Sınıf"}[ranking.scope];
      const rendered=report.match(new RegExp(`<dt[^>]*>${label}</dt><dd[^>]*>([\\s\\S]*?)</dd>`))?.[1];
      assert.ok(rendered?.includes(format(ranking.rank,0)));assert.ok(rendered?.includes(format(ranking.participant_count,0)));
    }
    for(const q of expected.questions) {
      const rendered=report.match(new RegExp(`<tr[^>]*data-question="${q.subject_id}-${q.question_number}"[^>]*>([\\s\\S]*?)</tr>`))?.[1];
      assert.ok(rendered);assert.ok(decode(rendered).includes(q.topic_label));
    }
    for(const label of ["Genel","Kurum","Şube","Sınıf"])assert.ok(report.includes(label));
    assert.match(await(await get("/yks27/tyt",cookie)).text(),new RegExp(`href="${detailPath}"`));
    for(const id of ["invalid",randomUUID()]) {
      const missing=await get(`/yks27/tyt/${id}`,cookie);assert.ok([200,404].includes(missing.status));const notFoundHtml=await missing.text();assert.match(notFoundHtml,/TYT denemesi bulunamadı/);assert.match(notFoundHtml,/noindex/);assert.doesNotMatch(notFoundHtml,/data-question=/);
    }
  }
  assert.equal(db.prepare("PRAGMA data_version").get().data_version,writesBefore,"Detail viewing never writes to SQLite");
  const aytId=randomUUID();
  db.prepare("INSERT INTO exams (id, exam_type, name, exam_date, total_questions, total_correct, total_wrong, total_blank, total_net) VALUES (?, 'AYT', 'AYT sentinel', '2026-10-01', 1, 1, 0, 0, 1)").run(aytId);
  const aytReport=await get(`/yks27/tyt/${aytId}`,viewer);assert.ok([200,404].includes(aytReport.status));assert.match(await aytReport.text(),/TYT denemesi bulunamadı/);
  db.prepare("DELETE FROM exams WHERE id = ?").run(aytId);
  // A streamed shell may already have status 200; the segment's Client Component
  // boundary renders recovery UI after hydration. No report data may be emitted.
  setFailure(true);
  const failed=await get(detailPath,viewer);assert.ok([200,500].includes(failed.status));const failedHtml=await failed.text();assert.doesNotMatch(failedHtml,/data-question=/);assert.match(failedHtml,/digest/);
  setFailure(false);
  const cancelledFile="5ade3e51cd986a20854fff3770ec091034061db5.pdf";
  assert.match(actionResult(await(await upload(cancelledFile,admin,"confirm",cancelledPreview.receipt)).text()).success,/120 soru/);
  const cancelledRow=db.prepare("SELECT id,name FROM exams WHERE id <> ?").get(row.id);
  const cancelledHtml=await(await get(`/yks27/tyt/${cancelledRow.id}`,viewer)).text();
  assert.equal([...cancelledHtml.matchAll(/data-question="/g)].length,120);
  assert.equal([...cancelledHtml.matchAll(/İptal · Doğru sayıldı<\/td>/g)].length,2);
  assert.match(cancelledHtml,/62,75/);
  if(process.env.YKS_UI_PREVIEW) {
    const linkedPreview=actionResult(await(await upload("4xsy3iur3t.pdf",admin)).text()).preview;
    assert.ok(linkedPreview);assert.equal(linkedPreview.linkCount,120);
    assert.match(actionResult(await(await upload("4xsy3iur3t.pdf",admin,"confirm",linkedPreview.receipt)).text()).success,/120 soru/);
    const linkedRow=db.prepare("SELECT id FROM exams WHERE exam_date = ?").get(linkedPreview.exam.exam_date);assert.ok(linkedRow);
    console.log("UI_PREVIEW_READY " + JSON.stringify({ origin, detailPath, cancelledPath: `/yks27/tyt/${cancelledRow.id}`, linkedPath: `/yks27/tyt/${linkedRow.id}` }));
    console.log("Send Enter to finish the isolated access checks and clean up.");
    process.stdin.resume();await once(process.stdin,"data");process.stdin.pause();
    db.prepare("DELETE FROM exams WHERE id = ?").run(linkedRow.id);
  }
  if(process.env.YKS_RUN_BROWSER==="1" || process.env.YKS_PLAYWRIGHT_MODULE) {
    const { testDetailBrowser }=await import("./test-detail-browser.mjs");
    await testDetailBrowser({origin,cookie:viewer,detailPath,cancelledPath:`/yks27/tyt/${cancelledRow.id}`,expected,setFailure});
    const { testAdminBrowser }=await import("./test-admin-browser.mjs");
    await testAdminBrowser({origin,cookie:admin,examId:cancelledRow.id,examName:cancelledRow.name});
  }
  db.prepare("DELETE FROM exams WHERE id = ?").run(cancelledRow.id);
  const remove=form(html,`value="${row.id}"`);assert.equal((await post("/yks27/admin",remove,viewer)).headers.get("location"),"/yks27/tyt");assert.equal(await examCount(),1);assert.equal((await post("/yks27/admin",remove)).headers.get("location"),loginTarget("/yks27/admin"));
  await post("/yks27/admin",remove,admin);assert.equal(examCount(),0);assert.equal(Number(db.prepare("SELECT count(*) AS n FROM exam_questions").get().n),0);
  const aytFixture=process.env.YKS_AYT_PDF_FIXTURE;
  if(aytFixture) {
    const uploadAyt=async (cookie,mode="preview",receipt="")=>uploadPath(aytFixture,cookie,mode,receipt);
    for(const cookie of ["",viewer]) {
      const denied=await uploadAyt(cookie);
      assert.ok(denied.headers.get("x-action-redirect")?.startsWith(cookie?"/yks27/tyt;":`${loginTarget("/yks27/admin")};`));
    }
    const previewResult=actionResult(await(await uploadAyt(admin)).text());
    const aytPreview=previewResult.preview;
    assert.ok(aytPreview,previewResult.error);
    assert.equal(aytPreview.exam.exam_type,"AYT");
    assert.deepEqual([aytPreview.questionCount,aytPreview.linkCount,aytPreview.exam.total_net],[120,120,21.25]);
    assert.deepEqual(aytPreview.ayt_tracks?.map(track=>[track.track,track.score,track.rankings[0].rank]),[["SAY",154.87,1753],["EA",174.29,1548]]);
    assert.equal(examCount(),0,"AYT preview does not write an exam");
    if (process.env.YKS_RUN_BROWSER === "1" || process.env.YKS_PLAYWRIGHT_MODULE) {
      const { testAytUpload } = await import("./test-admin-browser.mjs");
      await testAytUpload({ origin, cookie: admin, fixture: aytFixture });
    } else {
      const imported = actionResult(await (await uploadAyt(admin, "confirm", aytPreview.receipt)).text());
      assert.match(imported.success ?? imported.error, /120 soru/);
    }
    assert.equal(examCount(),1,"Both AYT tracks share one exam");
    const ayt=db.prepare("SELECT id, name FROM exams WHERE exam_type = 'AYT'").get();
    assert.ok(ayt);
    assert.deepEqual(db.prepare("SELECT track, score FROM ayt_exam_tracks WHERE exam_id = ? ORDER BY track").all(ayt.id).map(row=>[row.track,row.score]),[["EA",174.29],["SAY",154.87]]);
    assert.equal(db.prepare("SELECT count(*) AS n FROM ayt_exam_rankings WHERE exam_id = ?").get(ayt.id).n,8);
    assert.equal(db.prepare("SELECT count(*) AS n FROM exam_questions WHERE exam_id = ? AND solution_url IS NOT NULL").get(ayt.id).n,120);
    const duplicate=actionResult(await(await uploadAyt(admin,"confirm",aytPreview.receipt)).text());
    assert.match(duplicate.success??duplicate.error,/zaten kayıtlı/);
    assert.equal(examCount(),1);
    for(const [track,net,score,rank,subject,other] of [
      ["say","11,50","154,87","1.753","ayt_physics","ayt_literature"],
      ["ea","17,75","174,29","1.548","ayt_literature","ayt_physics"],
    ]) {
      const listingPath=`/yks27/ayt?track=${track}`;
      const aytPath=`/yks27/ayt/${ayt.id}?track=${track}`;
      const listing=await(await get(listingPath,viewer)).text();
      assert.ok(listing.includes(net) && listing.includes(aytPath));
      const aytDashboard=await(await get(`/yks27/ayt/dashboard?track=${track}`,viewer)).text();
      assert.match(aytDashboard,/Puan gelişimi/);
      assert.doesNotMatch(aytDashboard,/Puan farkı/);
      const report=settleStreaming(await(await get(aytPath,viewer)).text());
      assert.ok(report.includes(net) && report.includes(score) && report.includes(rank));
      assert.equal([...report.matchAll(/data-question="/g)].length,80);
      assert.ok(report.includes(`data-question="${subject}-`) && !report.includes(`data-question="${other}-`));
      assert.doesNotMatch(report,/name="note"/);
      assert.equal(await redirectOf(await get(aytPath)),loginTarget(aytPath));
    }
    assert.doesNotMatch(await(await get("/yks27/tyt",viewer)).text(),/VİP AYT-3/);
    if(process.env.YKS_RUN_BROWSER==="1" || process.env.YKS_PLAYWRIGHT_MODULE) {
      const {testAytBrowser}=await import("./test-detail-browser.mjs");
      await testAytBrowser({origin,cookie:viewer,examId:ayt.id});
    }
    db.prepare("DELETE FROM exams WHERE id = ?").run(ayt.id);
    assert.equal(db.prepare("SELECT count(*) AS n FROM ayt_exam_rankings").get().n,0);
    console.log("PASS: original AYT upload, single-record replay, track-specific scores, question views, and access.");
  }

  // Use independent dates for the two tracks, including a selected track without any practice exam.
  const comparisonIds=[];
  const addComparisonExam=(track,date,math,other)=>{
    const id=randomUUID();
    comparisonIds.push(id);
    const correct=math+other;
    db.prepare(`INSERT INTO exams (id,exam_type,name,exam_date,total_questions,total_correct,total_wrong,total_blank,total_net)
      VALUES (?,'AYT','Karşılaştırma denemesi',?,80,?,0,?,?)`).run(id,date,correct,80-correct,correct);
    db.prepare("INSERT INTO ayt_exam_tracks (exam_id,track) VALUES (?,?)").run(id,track);
    const insertSection=db.prepare(`INSERT INTO exam_subject_results (exam_id,subject_id,result_scope,question_count,correct_count,wrong_count,blank_count,net)
      VALUES (?,?,'aggregate',40,?,0,?,?)`);
    for(const [subject,count] of [["ayt_math",math],[track==="SAY"?"ayt_science":"ayt_literature_social",other]]) {
      insertSection.run(id,subject,count,40-count,count);
    }
  };
  const sayLabel="YKS 2026 AYT · Sayısal net farkı";
  const eaLabel="YKS 2026 AYT · Eşit Ağırlık net farkı";
  const firstLabel="İlk denemeyle net farkı";
  const readComparisons=async track=>{
    const response=await get(`/yks27/ayt/dashboard?track=${track}&range=5`,viewer);
    assert.equal(response.status,200);
    const html=settleStreaming(await response.text());
    const summary=html.match(/<dl[^>]*aria-label="Sınav karşılaştırmaları"[^>]*>([\s\S]*?)<\/dl>/)?.[1];
    assert.ok(summary);
    assert.doesNotMatch(summary,/Puan farkı/);
    return new Map([...summary.replaceAll("<!-- -->","").matchAll(/<dt>([^<]+)<\/dt><dd[^>]*>([^<]+)<\/dd><p>([\s\S]*?)<\/p>/g)]
      .map(([,label,difference,detail])=>[label,{difference,detail}]));
  };
  try {
    const empty=await readComparisons("ea");
    assert.deepEqual(empty.get(sayLabel),{difference:"—",detail:"YKS 2026: 13,50 net<br/>Son deneme yok"});
    assert.deepEqual(empty.get(eaLabel),{difference:"—",detail:"YKS 2026: 21,25 net<br/>Son deneme yok"});
    addComparisonExam("SAY","2026-09-01",12,8);
    addComparisonExam("SAY","2026-11-25",15,10);
    const emptyTrack=await readComparisons("ea");
    assert.equal(emptyTrack.has(firstLabel),false);
    assert.equal(emptyTrack.get(sayLabel)?.difference,"+11,50");
    assert.deepEqual(emptyTrack.get(eaLabel),empty.get(eaLabel));
    addComparisonExam("EA","2026-12-05",9,9);
    for(const [track,initialDifference] of [["say","+5,00"],["ea","0,00"]]) {
      const comparisons=await readComparisons(track);
      assert.equal(comparisons.get(firstLabel)?.difference,initialDifference);
      assert.equal(comparisons.get(sayLabel)?.difference,"+11,50");
      assert.match(comparisons.get(sayLabel)?.detail,/YKS 2026: 13,50 net<br\/>Son deneme: 25,00 net<br\/><time dateTime="2026-11-25"/i);
      assert.equal(comparisons.get(eaLabel)?.difference,"-3,25");
      assert.match(comparisons.get(eaLabel)?.detail,/YKS 2026: 21,25 net<br\/>Son deneme: 18,00 net<br\/><time dateTime="2026-12-05"/i);
    }
  } finally {
    for(const id of comparisonIds) db.prepare("DELETE FROM exams WHERE id = ?").run(id);
  }

  const expiredAt=new Date(Date.now()-3_600_000).toISOString();
  const futureExpiry=new Date(Date.now()+3_600_000).toISOString();
  db.prepare("UPDATE viewer_sessions SET expires_at = ?").run(expiredAt);
  assert.equal(await redirectOf(await get(detailPath,viewer)),loginTarget(detailPath));
  assert.equal(await redirectOf(await get("/yks27/tyt",viewer)),loginTarget("/yks27/tyt"));
  db.prepare("UPDATE viewer_sessions SET expires_at = ?").run(futureExpiry);
  db.prepare("UPDATE viewer_pins SET expires_at = ?").run(expiredAt);
  assert.equal(await redirectOf(await get("/yks27/tyt",viewer)),loginTarget("/yks27/tyt"));
  db.prepare("UPDATE viewer_pins SET expires_at = ?").run(futureExpiry);
  const pinRow=db.prepare("SELECT id FROM viewer_pins LIMIT 1").get();
  await post("/yks27/admin",form(html,`value="${pinRow.id}"`),admin);assert.equal(await redirectOf(await get("/yks27/tyt",viewer)),loginTarget("/yks27/tyt"));
  assert.equal(await redirectOf(await get(detailPath,viewer)),loginTarget(detailPath));
  assert.equal(db.prepare("SELECT count(*) AS n FROM viewer_sessions").get().n,0,"Revocation deletes existing viewer sessions");
  db.prepare("UPDATE login_attempts SET attempts = 299 WHERE key = ?").run(globalBucket);
  const invalidLogin=form(loginHtml,'name="mode"');
  invalidLogin.set("mode","admin");invalidLogin.set("email",isolatedAdmin.email);invalidLogin.set("password","wrong");
  const concurrent=await Promise.all([0,1].map(async()=>await(await post("/yks27/login",invalidLogin)).text()));
  assert.equal(concurrent.filter(body=>/Çok fazla/.test(body)).length,1,"Only one concurrent request is throttled at the final available attempt");
  assert.equal(concurrent.filter(body=>/E-posta adresini ve şifreni kontrol et/.test(body)).length,1,"Only one concurrent request reaches credential verification");
  assert.ok(/Çok fazla/.test(await(await post("/yks27/login",credentials)).text()),"Administrator sign-in is throttled at the global cap");
  assert.ok(/Çok fazla/.test(await(await post("/yks27/login",viewerData)).text()),"Viewer sign-in shares the same global cap");
  const loggedOut=await post("/yks27/admin",form(html,"Çıkış yap"),admin);
  assert.ok(/Secure/i.test(clearedCookie(loggedOut,adminCookieName) ?? ""),"Logout clears the secure administrator cookie after revocation");
  assert.equal(await redirectOf(await get("/yks27/admin",admin)),loginTarget("/yks27/admin"));
  assert.ok(!adminSession(),"Admin sign-out deletes the server-side session");
  async function inspect(dir){for(const e of await readdir(dir,{withFileTypes:true})){const path=join(dir,e.name);if(e.isDirectory())await inspect(path);else if(path.endsWith(".js")){const content=await readFile(path,"utf8");assert.ok(![env.BETTER_AUTH_SECRET,env.SESSION_SECRET].some(secret=>content.includes(secret)),"Server credential in client bundle");}}}
  await inspect(join(dist,"static"));
  console.log("PASS: SQLite access, fixed Better Auth sessions, legacy bcrypt upgrade, blocked auth endpoints, shared login throttle, viewer expiry and revocation, PDF confirmation expiry, reporting, study actions, coach notes and target, database failures, and client secret check.");
}catch(error){console.error(logs);throw error;}finally{
  if (child.exitCode===null && child.signalCode===null) {
    const exited=once(child,"exit");child.kill();await exited;
  }
  await isolated.close();
}
