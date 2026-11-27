// Scene descriptions contain only returned compiler values and workflow topology.
export const colors = {
    source: "#9bd6d3", lexer: "#49e3ef", parser: "#b09aff", ast: "#fa9dce",
    ir: "#70adff", optimizer: "#ffb66d", simulator: "#6ae3ac", error: "#ff727e"
};
export const stages = ["source", "lexer", "parser", "ast", "ir", "optimizer", "simulator"];
export const titles = {
    pipeline: "Compiler pipeline", source: "Source code", lexer: "Lexer", parser: "Parser",
    ast: "Abstract syntax tree", ir: "Intermediate representation", optimizer: "Optimizer", simulator: "Traffic simulator"
};
const tokenColors = { KEYWORD: colors.lexer, PROTOCOL: colors.ir, IDENTIFIER: colors.parser,
    NUMBER: colors.optimizer, IP_ADDRESS: colors.simulator };
const tokenLane = { KEYWORD: 0, PROTOCOL: 1, IDENTIFIER: 2, NUMBER: 3, IP_ADDRESS: 4 };
const tokenInk = type => tokenColors[type] || colors.ast;
export function ruleText(rule) {
    return rule.type === "IP" || rule.rule_kind === "ip" ? `${rule.action} IP ${rule.ip ?? rule.ip_address}` :
        `${rule.action} ${rule.protocol} PORT ${rule.port}`;
}
const field = (label, value) => [label, String(value ?? "—")];
function model(title, total = 0, unit = "items") {
    return {title, total, unit, nodes:[], edges:[], facts:[], note:"", focus:null};
}
function add(m, id, label, shape, position, color, fields = [], motion = {}) {
    m.nodes.push({id, label:String(label), shape, position, color, fields, ...motion});
    return id;
}
function edge(m, a, b, color, flow = false) { m.edges.push({a,b,color,flow}); }
function block(index, count, size) {
    const start = Math.floor(index / size) * size;
    return Array.from({length:Math.min(size, count-start)}, (_,i)=>start+i);
}
function pipeline(states, source, current) {
    const m = model(titles.pipeline);
    const positions = [[-6,0,1.8],[-4,0,-1],[-2,0,1.5],[0,0,-1.2],[2,0,1.5],[4,0,-1],[6,0,1.5]];
    const names = ["Source","Lexer","Parser","AST","IR","Optimizer","Simulator"];
    stages.forEach((id,i) => {
        const status = id === "source" ? (source.trim() ? "Loaded" : "Empty") : states[id] || "Waiting";
        add(m,id,names[i],id,positions[i],colors[id],[field("Station",titles[id]),field("Status",status)],{status});
        if(i) edge(m,stages[i-1],id,colors[id],status === "Running");
    });
    const done = stages.slice(1).filter(id=>states[id]==="Completed").length;
    m.facts = [field("Completed stages",done+" / 6"),field("Source lines",source ? source.split(/\r\n|\r|\n/).length : 0)];
    m.focus = current || "source";
    return m;
}
function lexer(data, source, index) {
    const tokens = data.tokens;
    const m = model("Token scanner",tokens.length,"tokens");
    const token = tokens[index];
    if (!token) return m;
    const line = source.split(/\r\n|\r|\n/)[token.line-1] || "";
    const excerpt = line.slice(Math.max(0,token.column-13),token.column+30);
    m.sourceStrip={prefix:line.slice(Math.max(0,token.column-35),token.column-1),
        value:token.value,suffix:line.slice(token.column-1+token.value.length,token.column+48)};
    add(m,"scan",excerpt.trim() || token.value,"scan",[-4,0,0],colors.lexer,
        [field("Source line",line),field("Line",token.line),field("Column",token.column)]);
    const byLane = new Map();
    for (const i of block(index,tokens.length,12)) {
        const t=tokens[i], lane=tokenLane[t.type] ?? 5;
        const row = byLane.get(lane) || 0;
        byLane.set(lane,row+1);
        const id=add(m,"t"+i,t.value,"token",[.3+(lane%3)*2.1,.15+row*.65,Math.floor(lane/3)*3-1.5],tokenInk(t.type),
            [field("Type",t.type),field("Value",t.value),field("Position",`Line ${t.line}, column ${t.column}`),field("Token",i+1)],
            {from:[-4,.65,0],delay:(i%12)*.06});
        if(i===index) edge(m,"scan",id,tokenInk(t.type),true);
    }
    m.focus="t"+index;
    m.facts=[field("Token count",tokens.length),field("Scanning",token.value),field("Type",token.type)];
    m.note=`Line ${token.line}, column ${token.column} · ${excerpt}`;
    return m;
}
function tree(phase, data, index, collapsed) {
    const ast=data.ast;
    const m=model(phase==="parser"?"Syntax analysis":"Syntax tree",ast.rules.length,"rules");
    let sequence=0;
    const branch=(id,parent,label,shape,pos,color,fields,expandable=false)=>{
        if(parent && (!m.nodes.some(n=>n.id===parent) || collapsed.has(parent))) return;
        add(m,id,label,shape,pos,color,fields,{expandable, delay:sequence++*.038, grow:true});
        if(parent)edge(m,parent,id,color);
    };
    branch("program",null,"Program","ast",[0,3.4,-2],colors.parser,[field("Node",ast.type)],true);
    branch("declaration","program",ast.firewall_name,"hub",[0,2,-.8],colors.ast,[field("Firewall",ast.firewall_name)],true);
    const group=block(index,ast.rules.length,3);
    group.forEach((i,j)=>{
        const r=ast.rules[i],id="r"+i,x=(j-(group.length-1)/2)*4.5;
        branch(id,"declaration","Rule "+(i+1),"orb",[x,.8,.35],colors.ir,[field("Rule",ruleText(r)),field("Kind",r.rule_kind),field("Position",`${r.line}:${r.column}`)],true);
        const attrs = r.rule_kind==="ip" ? [["Action",r.action],["IP",r.ip_address]] : [["Action",r.action],["Protocol",r.protocol],["Port",r.port]];
        attrs.forEach(([k,v],a)=>branch(id+k,id,String(v),"leaf",[x+(a-(attrs.length-1)/2)*1.3,0,2.5+(.4*(a%2))],a===0?colors.ast:colors.lexer,[field("Field",k),field("Value",v)]));
    });
    if(ast.default_policy)branch("default","declaration","Default "+ast.default_policy,"leaf",[4.9,2,-2.8],colors.optimizer,[field("Node","Default policy"),field("Action",ast.default_policy)]);
    if(phase==="parser"){
        const r=ast.rules[index];
        const start = r ? data.tokens.findIndex(t=>t.line===r.line && t.column===r.column) : 0;
        const tokens = start<0 ? [] : data.tokens.slice(start,start+5);
        const end=tokens.findIndex(t=>t.value===";");
        tokens.slice(0,Math.min(5,end<0?5:end+1)).forEach((t,i)=>{
            add(m,"in"+i,t.value,"token",[-4.8+i*.88,2.3,-3],tokenInk(t.type),[field("Input token",t.type),field("Value",t.value)],{to:[0,3.4,-2],delay:i*.09});
        });
    }
    m.focus=m.nodes.some(n=>n.id==="r"+index)?"r"+index:"program";
    m.facts=[field("Firewall",ast.firewall_name),field("Rule nodes",ast.rules.length),field("Default",ast.default_policy || "Implicit DENY")];
    m.note=group.length?`Rules ${group[0]+1}–${group.at(-1)+1} of ${ast.rules.length}`:"Policy contains no explicit rules.";
    return m;
}
function ir(data,index) {
    const rules=data.ir.rules, m=model("IR transformation",rules.length,"instructions");
    const group=block(index,rules.length,5);
    add(m,"chamber","Transform","ir",[0,.65,-1],colors.parser,[field("Firewall",data.ir.firewall),field("Input","Abstract syntax tree")]);
    group.forEach((i,j)=>{
        const z=(j-(group.length-1)/2)*1.65;
        const a=add(m,"a"+i,"AST "+(i+1),"leaf",[-3.7,.4,z],colors.ast,[field("AST node",ruleText(data.ast.rules[i]))],{to:[0,.65,-1],delay:j*.1});
        const id=add(m,"ir"+i,(i+1)+" · "+ruleText(rules[i]),"card",[3.6,.15,z],colors.ir,Object.entries(rules[i]).map(([k,v])=>field(k,v)),{from:[0,.65,-1],delay:.5+j*.1});
        edge(m,a,"chamber",colors.ast,i===index);edge(m,"chamber",id,colors.ir,i===index);
        if(j)edge(m,"ir"+(i-1),id,colors.ir);
    });
    m.focus=rules.length?"ir"+index:"chamber";
    m.facts=[field("Firewall",data.ir.firewall),field("Instructions",rules.length),field("Input nodes",data.ast.rules.length)];
    return m;
}
function optimizer(data,index) {
    const {original_ir,optimized_ir,report}=data.optimization;
    const m=model("Rule optimization",original_ir.rules.length,"rules");
    const dup=new Map(report.duplicate_rules.map(x=>[x.rule_number,x]));
    const warnings=new Map(report.shadowed_rules.map(x=>[x.rule_number,x]));
    let kept=0;
    const mapped=original_ir.rules.map((_,i)=>dup.has(i+1)?null:kept++);
    const group=block(index,m.total,5);
    for(const [j,i] of group.entries()){
        const num=i+1, d=dup.get(num), warning=warnings.get(num), z=(j-(group.length-1)/2)*1.7;
        const pos=[-3.1,.2,z], color=d?colors.optimizer:warning?colors.error:colors.ir;
        const id=add(m,"orig"+i,"#"+num+" "+ruleText(original_ir.rules[i]),"card",pos,color,
            [field("Original rule",num),field("Rule",ruleText(original_ir.rules[i])),field("Finding",d?.message || warning?.message || "Retained")]);
        if(d){
            const targetIndex=group.indexOf(d.duplicate_of-1);
            const targetZ=targetIndex<0?z:(targetIndex-(group.length-1)/2)*1.7;
            const target=add(m,"dup"+i,"Duplicate of #"+d.duplicate_of,"token",[0,.2,targetZ],colors.optimizer,[field("Removed",d.rule)],{from:pos,shrink:true,delay:.2});
            edge(m,id,target,colors.optimizer,true);
        }else{
            const k=mapped[i], target=add(m,"kept"+i,"#"+(k+1)+" "+ruleText(optimized_ir.rules[k]),"card",[3.1,.2,z],colors.simulator,[field("Output rule",k+1),field("Original index",num),field("Rule",ruleText(optimized_ir.rules[k]))],{from:pos,delay:.15+j*.09});
            edge(m,id,target,warning?colors.error:colors.simulator);
        }
    }
    m.focus="orig"+index;
    m.facts=[field("Original",report.original_rule_count),field("Optimized",report.optimized_rule_count),field("Duplicates removed",report.duplicate_rules_removed),field("Shadow warnings",report.shadowed_rules_detected)];
    m.note="Original sequence on the left · retained rules on the right";
    return m;
}
function simulator(data,index){
    const rows=data.simulation, m=model("Packet evaluation",rows.length,"packets");
    const packet=rows[index];
    if(!packet)return m;
    const allowed=packet.decision==="ALLOW", ink=allowed?colors.simulator:colors.error;
    const match=packet.matching_rule.match(/^Rule #(\d+):/);
    const tested=match?Number(match[1]):data.simulated_ir.rules.length;
    const ruleInfo=match?ruleText(data.simulated_ir.rules[tested-1]):"Default policy";
    add(m,"input","Source","source",[-5,0,0],colors.ir,[field("IPv4 address",packet.source_ip)]);
    add(m,"wall","Firewall","wall",[0,0,0],colors.ir,[field("Evaluation","First match"),field("Rules checked",tested),field("Matched",ruleInfo)]);
    add(m,"allow","Allow","gate",[4.7,0,-1.7],colors.simulator,[field("Decision","ALLOW")]);
    add(m,"deny","Deny","barrier",[1.5,0,2.4],colors.error,[field("Decision","DENY")]);
    const end=allowed?[5.4,.8,-2]:[1.1,.8,2.1];
    add(m,"packet",packet.protocol+" / "+packet.port,"packet",end,ink,
        [field("Source IP",packet.source_ip),field("Protocol",packet.protocol),field("Destination port",packet.port),field("Matched rule",packet.matching_rule),field("Decision",packet.decision),field("Explanation",packet.explanation)],
        {path:[[-5,1.1,0],[-1,1.1,0],...(allowed ? [[0,1.1,0]] : []),end]});
    // The backend identifies the first matching rule. Only the prefix through
    // that index was examined. For a default decision every rule was examined.
    const checked=[...new Set([0,1,2,tested-1])].filter(i=>i>=0 && i<tested);
    checked.forEach((i,j)=>{
        const hit=!!match && i===tested-1;
        const id=add(m,"check"+i,"Rule "+(i+1),"leaf",[-4+j*2.3,.12,-2.7],hit?ink:colors.ir,
            [field("Evaluation order",i+1),field("Rule",ruleText(data.simulated_ir.rules[i])),field("Result",hit?"First match":"No match")]);
        if(j)edge(m,"check"+checked[j-1],id,colors.ir);
    });
    edge(m,"input","wall",colors.ir,true);edge(m,"wall",allowed?"allow":"deny",ink,true);
    m.focus="packet";m.facts=[field("Packet",packet.packet_number),field("Rule set",data.mode),field("Rules checked",tested),field("Decision",packet.decision)];
    m.note=packet.explanation;
    return m;
}
export function buildScene(phase,data,source,index=0,collapsed=new Set(),states={},current=null){
    if(phase==="pipeline")return pipeline(states,source,current);
    const key={lexer:"tokens",parser:"ast",ast:"ast",ir:"ir",optimizer:"optimization",simulator:"simulation"}[phase];
    if(!data?.[key])return model(titles[phase]);
    switch(phase){
        case "lexer":return lexer(data,source,index);
        case "parser":case "ast":return tree(phase,data,index,collapsed);
        case "ir":return ir(data,index);
        case "optimizer":return optimizer(data,index);
        case "simulator":return simulator(data,index);
    }
}

