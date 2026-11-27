import {buildScene, colors, stages, titles} from "./models.mjs";

const $=id=>document.getElementById(id);
const studio=$("studio"), source=$("source-code"), host=$("v-canvas");
const tabs=[...studio.querySelectorAll("[data-vtab]")];
const reduce=matchMedia("(prefers-reduced-motion: reduce)");
const collapsed=new Set();
let page, phase="pipeline", tab="scene", mode="3d", model, renderer, loading;
let data=null, states={}, livePhase=null, records=[], logs=[];
let status="Ready", diagnostic="", runPhase=null, busy=false;
let index=0, selected=null, paused=false, labels=true, speed=1, replay=-1;
let visible=false, timer=null, queued=false, fallbackReason="", disposed=false;
let previousInputs=[];
const strip=document.createElement("code");
strip.className="v-source-strip";strip.hidden=true;
document.querySelector(".v-screen").append(strip);
const jsonView=document.createElement("button");
jsonView.type="button";jsonView.textContent="JSON";jsonView.title="Show AST as JSON";
jsonView.hidden=true;jsonView.onclick=()=>switchTab("output");
document.querySelector(".v-mode").append(jsonView);
const motion=()=>!reduce.matches && !document.documentElement.classList.contains("motion-off");
const stageFor=p=>["dashboard","editor"].includes(p)?"pipeline":stages.includes(p)?p:null;
const el=(tag,value)=>Object.assign(document.createElement(tag),{textContent:value});
const allowedPage=()=>!!stageFor(page);
function log(message){
    logs.push(message);
    $("v-log").append(el("li",message));
    $("v-last-event").textContent=message;
}
function setStatus(message,failed=false){
    status=message;
    $("v-state").textContent=message;
    $("v-state").dataset.status=failed?"error":"normal";
}
function stopReplay(){
    clearTimeout(timer);timer=null;replay=-1;
}
function reset(){
    stopReplay();
    data=null;states={};livePhase=null;records=[];logs=[];index=0;selected=null;
    diagnostic="";runPhase=null;busy=false;collapsed.clear();
    $("v-log").replaceChildren();
    $("v-last-event").textContent="Waiting for a compiler run.";
    $("v-source").readOnly=false;
    setStatus("Ready");
    queue();
}
function docking(){
    const next=document.querySelector(".page:not([hidden])")?.dataset.page;
    if(page!==next){stopReplay();index=0;selected=null;phase=stageFor(next) || "pipeline";}
    page=next;
    studio.hidden=!allowedPage();
    if(!studio.hidden){
        const section=document.querySelector(`[data-page="${page}"]`);
        const before=section.querySelector(page==="dashboard"?".section-title":".panel.output");
        if(studio.parentElement!==section)section.insertBefore(studio,before);
    }
    queue();
}
function queue(){
    if(queued)return;
    queued=true;queueMicrotask(()=>{queued=false;if(!disposed)render();});
}
function switchTab(key){
    tab=key;
    for(const button of tabs){
        const active=button.dataset.vtab===key;
        button.setAttribute("aria-selected",String(active));button.tabIndex=active?0:-1;
        $("vp-"+button.dataset.vtab).hidden=!active;
    }
    if(key==="code")$("v-source").value=source.value;
    render();
}
function shownStates(){
    if(replay<0 || phase!=="pipeline")return states;
    const snapshot={};
    for(const rec of records.slice(0,replay+1))snapshot[rec.phase]=rec.state;
    return snapshot;
}
function payload(){
    if(diagnostic && !data?.ok)return {error:diagnostic,...data};
    if(!data)return null;
    return {pipeline:data,lexer:data.tokens,parser:data.ast,ast:data.ast,ir:data.ir,optimizer:data.optimization,simulator:data.simulation}[phase];
}
function inspect(id){
    const node=model?.nodes.find(n=>n.id===id) || model?.nodes[0];
    selected=node?.id || null;
    $("v-object").value=selected || "";
    $("v-fields").replaceChildren();
    for(const [key,value] of node?.fields || [])$("v-fields").append(el("dt",key),el("dd",value));
    $("v-branch").hidden=!node?.expandable;
    $("v-branch").textContent=collapsed.has(selected)?"Expand branch":"Collapse branch";
    renderer?.select(selected);
    for(const item of $("v-flat").querySelectorAll("g[data-id]")){
        const active=item.dataset.id===selected;
        const related=model.edges.some(e=>e.a===selected && e.b===item.dataset.id || e.b===selected && e.a===item.dataset.id);
        item.querySelector("rect").setAttribute("stroke-width",active?"3.5":related?"2.5":"1");
    }
}
const svgNS="http://www.w3.org/2000/svg";
function svgElement(tag,attrs){
    const result=document.createElementNS(svgNS,tag);
    for(const [k,v] of Object.entries(attrs))result.setAttribute(k,String(v));
    return result;
}
function flat(){
    const parent=$("v-flat");parent.replaceChildren();
    const svg=svgElement("svg",{viewBox:"0 0 760 340",role:"img","aria-label":model.title+" schematic"});
    parent.append(svg);
    const raw=model.nodes.map(n=>[n.position[0]+n.position[2]*.25,n.position[2]*.62-n.position[1]]);
    const xs=raw.map(p=>p[0]),ys=raw.map(p=>p[1]);
    const minX=Math.min(...xs),minY=Math.min(...ys);
    const scale=(a,min,max)=>max===min?.5:(a-min)/(max-min);
    const points=new Map(model.nodes.map((n,i)=>[n.id,[65+630*scale(raw[i][0],minX,Math.max(...xs)),71+210*scale(raw[i][1],minY,Math.max(...ys))]]));
    for(const e of model.edges){
        const [x1,y1]=points.get(e.a),[x2,y2]=points.get(e.b);
        svg.append(svgElement("line",{x1,y1,x2,y2,stroke:e.color,opacity:.6,"stroke-width":2}));
    }
    for(const n of model.nodes){
        const [x,y]=points.get(n.id);
        const g=svgElement("g",{"data-id":n.id,transform:`translate(${x} ${y})`});
        g.append(svgElement("rect",{x:-32,y:-13,width:64,height:26,rx:6,fill:"#162b3d",stroke:n.status==="Failed"?colors.error:n.color}));
        if(labels){
            const text=svgElement("text",{"text-anchor":"middle",y:4,fill:"#e3f2f8","font-size":12});
            text.textContent=n.label.length>12?n.label.slice(0,10)+"…":n.label;g.append(text);
        }
        g.onclick=()=>pick(n.id);svg.append(g);
    }
}
function configure(){
    if(!renderer)return;
    renderer.motion=motion();renderer.rate=speed;renderer.play=!paused;renderer.showLabels=labels;
    renderer.setActive(visible && !document.hidden && !studio.hidden && tab==="scene" && mode==="3d");
    renderer.invalidate();
}
function fallback(message){
    renderer?.dispose();renderer=null;mode="2d";fallbackReason=message;
    queue();
}
async function ensureRenderer(){
    if(renderer || loading || disposed || mode!=="3d" || studio.hidden || tab!=="scene" || !visible)return;
    loading=true;
    try{
        const {Viewport}=await import("./renderer.mjs");
        if(disposed || mode!=="3d" || studio.hidden)return;
        renderer=new Viewport(host,pick,()=>fallback("Graphics context lost. Showing the 2D schematic."));
        renderer.load(model,phase,true);renderer.model=model;renderer.select(selected);configure();
    }catch{
        fallback("WebGL 2 is unavailable. Showing the interactive 2D schematic.");
    }finally{loading=false;}
}
function scheduleStep(){
    clearTimeout(timer);timer=null;
    if(paused || !motion() || phase==="ast" || tab!=="scene" || !visible || studio.hidden || document.hidden || busy)return;
    const pipeline=phase==="pipeline";
    if(pipeline ? replay<0 || replay>=records.length-1 : index>=model.total-1 || !data)return;
    timer=setTimeout(()=>{
        if(pipeline)replay++;else index++;
        selected=null;render();
    },(pipeline?800:2350)/speed);
}
function render(){
    if(!allowedPage() || studio.hidden){configure();clearTimeout(timer);return;}
    const current=phase==="pipeline" && replay>=0?records[replay]?.phase:livePhase;
    const previous=renderer?.phase;
    const snapshot=shownStates();
    const inputs=[phase,data,source.value,index,[...collapsed].join(","),JSON.stringify(snapshot),current];
    if(inputs.some((value,i)=>value!==previousInputs[i])){
        model=buildScene(phase,data,source.value,index,collapsed,snapshot,current);
        previousInputs=inputs;
    }
    const isReplay=phase==="pipeline" && replay>=0;
    $("v-title").textContent=model.title;
    jsonView.hidden=phase!=="ast";
    $("v-canvas").hidden=mode!=="3d";$("v-flat").hidden=mode!=="2d";
    $("v-3d").setAttribute("aria-pressed",String(mode==="3d"));
    $("v-2d").setAttribute("aria-pressed",String(mode==="2d"));
    for(const id of ["in","out","home","rotate"])$("v-"+id).disabled=mode!=="3d";
    $("v-labels").setAttribute("aria-label",labels?"Hide labels":"Show labels");
    $("v-labels").title=$("v-labels").getAttribute("aria-label");
    $("v-labels").setAttribute("aria-pressed",String(labels));
    $("v-play").textContent=motion()?(paused?"Resume":"Pause"):"Reduced motion";
    $("v-play").disabled=!motion();
    $("v-play").setAttribute("aria-pressed",String(paused || !motion()));
    $("v-source").readOnly=busy;
    if(tab==="output"){
        const out=payload();
        $("v-output").textContent=out?JSON.stringify(out,null,2):"Run a compiler stage to inspect its output.";
    }
    const nodes=$("v-object");nodes.replaceChildren();
    for(const n of model.nodes)nodes.add(new Option(n.label,n.id));
    nodes.disabled=!model.nodes.length;
    if(mode==="2d")flat();else $("v-flat").replaceChildren();
    if(renderer && mode==="3d" && tab==="scene" && renderer.model!==model){
        renderer.load(model,phase,previous!==phase);renderer.model=model;
        if(paused)renderer.clock=12;
    }
    strip.hidden=!model.sourceStrip;
    if(model.sourceStrip){
        const {prefix,value,suffix}=model.sourceStrip;
        strip.replaceChildren(prefix,el("mark",value),suffix);
    }
    inspect(model.nodes.some(n=>n.id===selected)?selected:model.focus);
    if(phase==="pipeline" && current && (busy || isReplay))renderer?.aim(current);
    $("v-facts").replaceChildren();
    for(const [label,value] of model.facts){
        const row=el("div","");row.append(el("span",label),el("b",value));$("v-facts").append(row);
    }
    $("v-index").max=Math.max(0,model.total-1);$("v-index").value=index;
    $("v-prev").disabled=index<=0;$("v-next").disabled=index>=model.total-1;
    $("v-scrub").hidden=model.total<2;
    $("v-position").textContent=isReplay?`Recorded event ${replay+1} / ${records.length}`:
        model.total?`${model.unit[0].toUpperCase()+model.unit.slice(1)} · ${index+1} / ${model.total}`:titles[phase];
    $("v-note").textContent=[fallbackReason, isReplay?`${titles[current]} · ${records[replay].state}`:model.note].filter(Boolean).join(" ");
    $("v-replay").disabled=busy || (phase==="pipeline"?!records.length:!model.nodes.length);
    $("v-replay").textContent=phase==="pipeline" && !motion()?"Step recorded run":"Replay";
    $("v-empty").hidden=!!model.nodes.length;
    const emptyResult={optimizer:"This policy contains no rules to optimize.",lexer:"The lexer returned no tokens.",simulator:"No packets were evaluated."};
    $("v-empty").textContent=diagnostic || (busy?"Waiting for compiler output…":payload() && emptyResult[phase] || "Run this phase to visualize its output.");
    configure();ensureRenderer();scheduleStep();
}
document.addEventListener("compiler:status",({detail})=>{
    if(detail.state==="idle")reset();
    if(detail.state==="error"){
        busy=false;diagnostic=detail.message;setStatus("Run failed",true);queue();
        if(detail.message==="Source code is empty.")log(detail.message);
    }
});
document.addEventListener("compiler:start",({detail})=>{
    runPhase=detail.endpoint==="/compile"?"pipeline":detail.phase;
    phase=runPhase;busy=true;paused=false;setStatus("Request in progress");
    log(titles[runPhase]+" requested.");switchTab("scene");
});
document.addEventListener("compiler:phase",({detail})=>{
    states[detail.phase]=detail.state;livePhase=detail.phase;
    records.push({...detail});log(titles[detail.phase]+" · "+detail.state);selected=null;queue();
});
document.addEventListener("compiler:finish",({detail})=>{
    busy=false;data=detail.result;diagnostic=detail.error;
    const returned={lexer:data?.tokens,parser:data?.ast,ast:data?.ast,ir:data?.ir,
        optimizer:data?.optimization,simulator:data?.simulation};
    for(const [id,output] of Object.entries(returned)){
        if(output)states[id]="Completed";
    }
    if(data?.ok){
        setStatus("Run complete");
        log(titles[runPhase]+" completed.");
    }else{
        setStatus("Run failed",true);
        const failed=data?.phase || data?.stage;
        if(stages.includes(failed)){
            states[failed]="Failed";livePhase=failed;
            if(runPhase==="pipeline")records.push({phase:failed,state:"Failed"});
        }else if(states[livePhase]==="Running"){
            states[livePhase]="Interrupted";
            records.push({phase:livePhase,state:"Interrupted"});
        }
        log(diagnostic || "No result returned.");
    }
    selected=null;queue();
});
function seek(i){
    index=Math.min(model.total-1,Math.max(0,i));selected=null;paused=true;render();
}
$("v-prev").onclick=()=>seek(index-1);$("v-next").onclick=()=>seek(index+1);
$("v-index").oninput=e=>seek(Number(e.target.value));
function pick(id){
    paused=true;clearTimeout(timer);inspect(id);configure();
    $("v-play").textContent=motion()?"Resume":"Reduced motion";
    $("v-play").setAttribute("aria-pressed","true");
}
$("v-object").onchange=e=>pick(e.target.value);
$("v-branch").onclick=()=>{
    if(collapsed.has(selected))collapsed.delete(selected);else collapsed.add(selected);
    paused=true;render();
};
$("v-source").oninput=e=>{source.value=e.target.value;source.dispatchEvent(new Event("input"));};
source.addEventListener("input",()=>{$("v-source").value=source.value;});
$("v-labels").onclick=()=>{labels=!labels;render();};
$("v-2d").onclick=()=>{mode="2d";fallbackReason="";render();};
$("v-3d").onclick=()=>{mode="3d";fallbackReason="";render();};
$("v-replay").onclick=()=>{
    if(phase==="pipeline"){
        replay=motion()?0:(replay+1)%records.length;
    }else {
        index=0;
        if(renderer)renderer.model=null;
    }
    selected=null;paused=false;render();
};
$("v-play").onclick=()=>{
    paused=!paused;configure();scheduleStep();
    $("v-play").textContent=paused?"Resume":"Pause";$("v-play").setAttribute("aria-pressed",String(paused));
};
$("v-speed").onchange=e=>{speed=Number(e.target.value);configure();scheduleStep();};
for(const action of ["rotate","home","in","out"])$("v-"+action).onclick=()=>renderer?.command(action);
$("v-full").disabled=!document.fullscreenEnabled;
$("v-full").onclick=async()=>{
    try{if(document.fullscreenElement===studio)await document.exitFullscreen();else await studio.requestFullscreen();}
    catch{log("Fullscreen is unavailable in this browser window.");}
};
document.addEventListener("fullscreenchange",()=>{
    const name=document.fullscreenElement===studio?"Exit fullscreen":"Fullscreen";
    $("v-full").title=name;$("v-full").setAttribute("aria-label",name);
});
$("v-open-log").onclick=()=>switchTab("log");
$("v-compile").onclick=()=>$("compile-all-btn").click();
for(const [i,t] of tabs.entries()){
    t.onclick=()=>switchTab(t.dataset.vtab);
    t.onkeydown=e=>{
        const next={ArrowLeft:(i+3)%4,ArrowRight:(i+1)%4,Home:0,End:3}[e.key];
        if(next!==undefined){e.preventDefault();tabs[next].focus();tabs[next].click();}
    };
}
document.addEventListener("click",event=>{
    if(event.target.closest("[data-v-open]")){
        mode="3d";fallbackReason="";switchTab("scene");studio.scrollIntoView({block:"start"});
    }
});
const intersection=new IntersectionObserver(entries=>{
    visible=entries.at(-1).isIntersecting;
    configure();ensureRenderer();if(model)scheduleStep();
});
intersection.observe(document.querySelector(".v-screen"));
document.addEventListener("visibilitychange",()=>{configure();if(model)scheduleStep();});
const preferences=new MutationObserver(()=>{if(model)render();});
preferences.observe(document.documentElement,{attributes:true,attributeFilter:["class"]});
reduce.addEventListener("change",queue);
document.addEventListener("workspace:page",docking);
// workspace.js initializes the existing hash route during DOMContentLoaded.
if(document.readyState==="complete")docking();else window.addEventListener("load",docking,{once:true});
window.addEventListener("pagehide",()=>{disposed=true;clearTimeout(timer);renderer?.dispose();renderer=null;});
window.addEventListener("pageshow",()=>{disposed=false;docking();});

