import * as T from "./vendor/three.mjs";

const V = (p) => new T.Vector3(...p);
const up = new T.Vector3(0,1,0);
const clamp = (x) => Math.min(1,Math.max(0,x));
const ease = x => x*x*(3-2*x);
const mix = (a,b,x) => a+(b-a)*x;
const palette = {white:"#def9ff", navy:"#17334c", dark:"#0e2834", ok:"#6ae3ac", red:"#ff727e"};

export class Viewport {
    constructor(host, onPick, onLost) {
        this.host=host;
        const canvas=document.createElement("canvas");
        const context=canvas.getContext("webgl2",{antialias:true,alpha:false,powerPreference:"low-power"});
        if(!context)throw new Error("WebGL 2 unavailable");
        this.renderer=new T.WebGLRenderer({canvas,context,antialias:true});
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,1.5));
        this.slowFrames=0;
        this.canvas=this.renderer.domElement;
        this.canvas.setAttribute("aria-label","Interactive compiler scene. Use the object inspector for keyboard selection.");
        host.prepend(this.canvas);
        this.labels=document.createElement("div");
        this.labels.className="v-label-layer";
        host.append(this.labels);
        this.scene=new T.Scene();
        this.scene.background=new T.Color("#0c1927");
        this.scene.fog=new T.FogExp2("#0c1927",.024);
        this.camera=new T.PerspectiveCamera(36,1,.1,150);
        this.controls=new T.OrbitControls(this.camera,this.canvas);
        this.controls.enableDamping=true;
        this.controls.dampingFactor=.13;
        this.controls.minDistance=3;
        this.controls.maxDistance=75;
        this.controls.maxPolarAngle=Math.PI*.48;
        this.controls.addEventListener("change",()=>this.invalidate());
        this.controls.addEventListener("start",()=>{this.goal=null;this.cameraGoal=null;});
        this.scene.add(new T.HemisphereLight(0xe4f8ff,0x50647c,2.6));
        const key=new T.DirectionalLight(0xe9fbff,3.5);
        key.position.set(-4,10,5);
        this.scene.add(key);
        const rim=new T.DirectionalLight(0x5497ff,2.4);
        rim.position.set(3,4,-6);
        this.scene.add(rim);
        this.grid=new T.GridHelper(72,72,0x365569,0x223649);
        this.grid.position.y=-.6;
        this.scene.add(this.grid);
        this.dynamic=new T.Group();
        this.scene.add(this.dynamic);
        this.geos=new Map();
        this.materials=new Map();
        const glow=document.createElement("canvas");glow.width=glow.height=64;
        const ctx=glow.getContext("2d");
        const gradient=ctx.createRadialGradient(32,32,0,32,32,32);
        gradient.addColorStop(0,"rgba(255,255,255,.85)");
        gradient.addColorStop(.4,"rgba(255,255,255,.35)");
        gradient.addColorStop(1,"rgba(255,255,255,0)");
        ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64);
        this.glowTexture=new T.CanvasTexture(glow);
        this.objects=new Map();
        this.dots=[];
        this.width=0;this.height=0;
        this.clock=0;this.rate=1;
        this.motion=true;this.play=true;this.active=false;
        this.valid=true;this.raf=0;
        this.onLost=e=>{e.preventDefault();onLost();};
        this.canvas.addEventListener("webglcontextlost",this.onLost);
        let start;
        this.canvas.onpointerdown=e=>{start=[e.clientX,e.clientY];};
        this.canvas.onpointerup=e=>{
            if(!start || Math.hypot(e.clientX-start[0],e.clientY-start[1])>5)return;
            const rect=this.canvas.getBoundingClientRect();
            const ray=new T.Raycaster();
            ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),this.camera);
            const hit=ray.intersectObjects(this.dynamic.children,true).find(h=>h.object.userData.pick);
            if(hit)onPick(hit.object.userData.pick);
        };
        this.resize=new ResizeObserver(()=>this.measure());
        this.resize.observe(host);
        this.measure();
    }
    geo(kind){
        if(!this.geos.has(kind)){
            const factories={
                box:()=>new T.BoxGeometry(1,1,1), orb:()=>new T.SphereGeometry(1,16,12),
                jewel:()=>new T.OctahedronGeometry(1), disk:()=>new T.CylinderGeometry(1,1,1,36),
                hex:()=>new T.CylinderGeometry(1,1,1,6), ring:()=>new T.TorusGeometry(1,.043,6,40)
            };
            this.geos.set(kind,factories[kind]());
        }
        return this.geos.get(kind);
    }
    material(color,kind="metal"){
        const id=kind+color;
        if(!this.materials.has(id)){
            let material;
            if(kind==="glow")material=new T.SpriteMaterial({color,map:this.glowTexture,transparent:true,opacity:.3,depthWrite:false,blending:T.AdditiveBlending});
            else if(kind==="line")material=new T.LineBasicMaterial({color,transparent:true,opacity:.66});
            else if(kind==="light")material=new T.MeshBasicMaterial({color});
            else if(kind==="haze")material=new T.MeshBasicMaterial({color,transparent:true,opacity:.13,depthWrite:false,blending:T.AdditiveBlending});
            else material=new T.MeshStandardMaterial({color,roughness:.4,metalness:.38,emissive:color,emissiveIntensity:.09});
            this.materials.set(id,material);
        }
        return this.materials.get(id);
    }
    part(group,shape,color,x,y,z,sx,sy,sz,kind="metal"){
        const mesh=new T.Mesh(this.geo(shape),this.material(color,kind));
        mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);
        mesh.userData.pick=group.userData.id;
        group.add(mesh);
        return mesh;
    }
    drawNode(n){
        const g=new T.Group(), c=n.color;
        g.userData.id=n.id;
        const p=(...args)=>this.part(g,...args);
        const bar=(x,y,z,w,h,d,material=c)=>p("box",material,x,y,z,w,h,d);
        const ring=(r,y,color=c)=>{
            const mesh=p("ring",color,0,y,0,r,r,r,"light");
            mesh.rotation.x=Math.PI/2;
            return mesh;
        };
        const station=["source","lexer","parser","ast","ir","optimizer","simulator","scan","wall","gate","barrier","hub"].includes(n.shape);
        if(station){
            const glow=new T.Sprite(this.material(c,"glow"));
            glow.position.y=.34;glow.scale.set(3.2,2.4,1);g.add(glow);
            p("disk","#08131e",0,-.53,.05,1.09,.055,.94);
            p("hex","#244153",0,-.28,0,.97,.4,.97);
            p("hex",c,0,-.05,0,.9,.07,.9,"light");
            p("hex",palette.dark,0,.05,0,.84,.16,.84);
            ring(.7,.16);
        }
        let moving;
        switch(n.shape){
            case "source":case "optimizer":
                for(let j=0;j<3;j++){bar(0,.34+j*.25,0,1.14,.15,.78);bar(-.26,.35+j*.25,.41,.4,.035,.03,palette.white);}
                break;
            case "lexer":case "scan":
                for(const x of [-.56,.56])bar(x,.62,0,.16,.97,.6);
                bar(0,1.13,0,1.23,.14,.6);
                moving=p("box",c,0,.6,0,.93,.8,.08,"haze");
                break;
            case "parser":case "ast":
                for(const [x,y,z] of [[0,1.18,0],[-.45,.51,.15],[.45,.51,.15],[0,.52,-.46]]){
                    p("jewel",c,x,y,z,.21,.21,.21);
                    if(x || z){
                        const delta=V([-x,1.18-y,-z]);
                        const stem=p("disk",c,x/2,(y+1.18)/2,z/2,.026,delta.length(),.026,"light");
                        stem.quaternion.setFromUnitVectors(up,delta.normalize());
                    }
                }break;
            case "ir":case "hub":
                moving=p("jewel",c,0,.85,0,.48,.63,.48);
                ring(.65,.53);ring(.62,1.09);
                break;
            case "wall":case "simulator":
                for(let j=0;j<3;j++)for(let k=0;k<(j%2?2:3);k++){
                    const count=j%2?2:3;
                    bar((k-(count-1)/2)*.46,.34+j*.29,0,.43,.26,.56,j%2?palette.navy:c);
                }break;
            case "gate":case "barrier":
                for(const x of [-.57,.57])bar(x,.69,0,.18,1.17,.4);
                bar(0,1.26,0,1.32,.17,.4);
                if(n.shape==="barrier")for(let y=.4;y<1.2;y+=.25)bar(0,y,0,1,.09,.15);
                break;
            case "packet":case "orb":
                p("orb",c,0,.25,0,.34,.34,.34);
                if(n.shape==="packet")p("orb",c,0,.25,0,.46,.46,.46,"haze");
                break;
            case "leaf":p("jewel",c,0,.25,0,.33,.38,.33);break;
            default:{
                const wide=n.shape==="card"?2:1;
                bar(0,.25,0,wide,.45,.7);
                p("box",palette.white,-wide*.3,.49,0,wide*.22,.025,.22,"light");
            }
        }
        const halo=ring(station?1.02:.6,station?-.1:.04,c);
        halo.visible=false;
        let lamp,signal;
        if(n.status){
            const ink=({Completed:palette.ok,Failed:palette.red,Running:c,Loaded:palette.ok})[n.status] || "#47586a";
            lamp=p("orb",ink,.52,.21,.53,.1,.1,.1,"light");
            if(["Running","Completed","Failed"].includes(n.status))signal=ring(.91,.12,ink);
        }
        g.position.copy(V(n.position));
        const label=document.createElement("span");
        label.textContent=n.label;
        if(n.status)label.dataset.status=n.status;
        label.style.setProperty("--ink",c);
        this.labels.append(label);
        this.dynamic.add(g);
        this.objects.set(n.id,{g,n,moving,halo,lamp,signal,label,height:station?1.6:.85,
            origin:V(n.position),from:n.from && V(n.from),to:n.to && V(n.to),path:n.path?.map(V)});
    }
    clear(){
        // Node geometry/materials are pooled. Each edge owns its path buffer.
        for(const obj of this.dynamic.children)if(obj.isLine)obj.geometry.dispose();
        this.dynamic.clear();this.objects.clear();this.dots=[];this.labels.replaceChildren();
    }
    load(model,phase,resetCamera=true){
        const previousPhase=this.phase;
        this.clear();this.phase=phase;this.clock=0;
        for(const n of model.nodes)this.drawNode(n);
        for(const e of model.edges){
            const start=this.objects.get(e.a),end=this.objects.get(e.b);
            if(!start || !end)continue;
            const a=V(start.n.position), b=V(end.n.position);
            a.y+=.27;b.y+=.27;
            const mid=a.clone().lerp(b,.5);
            mid.y+=phase==="pipeline"?.38:.15;
            const line=new T.Line(new T.BufferGeometry().setFromPoints([a,mid,b]),this.material(e.color,"line"));
            line.userData.ends=[e.a,e.b];
            this.dynamic.add(line);
            if(e.flow){
                const dot=new T.Mesh(this.geo("orb"),this.material(e.color,"light"));
                dot.scale.setScalar(.1);
                this.dynamic.add(dot);this.dots.push({dot,a,b,mid});
            }
        }
        if(resetCamera)this.home(!!previousPhase && this.active && this.motion && this.play);
        this.continuous=this.dots.length>0 || phase==="parser" ||
            [...this.objects.values()].some(item=>item.moving || item.n.status==="Running");
        this.settledAt=model.nodes.reduce((end,n)=>Math.max(end,(n.delay||0)+1.3),0);
        this.select(model.focus);
        this.invalidate();
    }
    select(id){
        this.selected=id;
        const related=new Set();
        for(const o of this.dynamic.children){
            if(o.isLine && o.userData.ends?.includes(id))o.userData.ends.forEach(key=>related.add(key));
        }
        for(const [key,item] of this.objects){
            item.halo.visible=key===id || related.has(key);
            item.label.classList.toggle("chosen",key===id);
        }
        this.invalidate();
    }
    aim(id){
        const point=this.objects.get(id)?.g.position;
        if(point && this.motion && this.play){this.goal=point.clone().multiplyScalar(.32);this.goal.y=.5;this.invalidate();}
    }
    home(transition=false){
        const distance=this.phase==="pipeline"?16:14;
        const fit=Math.max(1,1.85/Math.max(this.camera.aspect,.25));
        const position=new T.Vector3(3*fit,.55+distance*.54*fit,distance*.88*fit);
        if(transition){this.cameraGoal=position;this.goal=new T.Vector3(0,.55,0);this.invalidate();return;}
        this.cameraGoal=null;this.controls.target.set(0,.55,0);
        this.camera.position.copy(position);
        this.goal=null;this.controls.update();this.invalidate();
    }
    command(action){
        this.goal=null;this.cameraGoal=null;
        if(action==="home")return this.home();
        const offset=this.camera.position.clone().sub(this.controls.target);
        if(action==="rotate")offset.applyAxisAngle(up,Math.PI/8);
        else offset.setLength(Math.min(this.controls.maxDistance,Math.max(this.controls.minDistance,offset.length()*(action==="in"?.8:1.25))));
        this.camera.position.copy(this.controls.target).add(offset);
        this.controls.update();this.invalidate();
    }
    measure(){
        const {width,height}=this.host.getBoundingClientRect();
        if(width<1 || height<1 || (width===this.width && height===this.height))return;
        this.width=width;this.height=height;
        this.camera.aspect=width/height;this.camera.updateProjectionMatrix();
        this.renderer.setSize(width,height,false);this.home();
    }
    setActive(active){
        this.active=active;
        if(active){this.last=performance.now();this.measure();this.invalidate();}
        else {cancelAnimationFrame(this.raf);this.raf=0;}
    }
    invalidate(){
        if(this.active && this.valid && !this.raf)this.raf=requestAnimationFrame(ts=>this.frame(ts));
    }
    frame(ts){
        this.raf=0;
        if(!this.active || !this.valid)return;
        const elapsed=Math.max(0,ts-this.last);
        const dt=Math.min(.2,elapsed/1000);this.last=ts;
        const animate=this.motion && this.play;
        if(animate && elapsed>50 && elapsed<450)this.slowFrames++;
        else this.slowFrames=Math.max(0,this.slowFrames-1);
        if(this.slowFrames>=12){
            const ratio=this.renderer.getPixelRatio();
            if(ratio>.65)this.renderer.setPixelRatio(Math.max(.65,ratio*.78));
            this.slowFrames=0;
        }
        if(animate)this.clock+=dt*this.rate;
        const t=this.motion?this.clock:12;
        if(this.goal && animate){
            const delta=this.goal.clone().sub(this.controls.target).multiplyScalar(Math.min(1,dt*5));
            this.controls.target.add(delta);this.camera.position.add(delta);
            if(delta.lengthSq()<.0000001)this.goal=null;
        }
        if(this.cameraGoal && animate){
            this.camera.position.lerp(this.cameraGoal,Math.min(1,dt*6));
            if(this.camera.position.distanceToSquared(this.cameraGoal)<.0005)this.cameraGoal=null;
        }
        this.controls.autoRotate=animate && this.phase==="parser";
        this.controls.autoRotateSpeed=.45*this.rate;
        this.controls.update(dt);
        this.camera.updateMatrixWorld();
        const world=new T.Vector3();
        for(const {n,g,moving,label,height,lamp,signal,origin,from,to,path} of this.objects.values()){
            const p=ease(clamp((t-(n.delay||0))/1.3));
            if(from)g.position.lerpVectors(from,origin,p);
            if(to)g.position.lerpVectors(origin,to,p);
            if(path){
                const k=p*(path.length-1),i=Math.min(path.length-2,Math.floor(k));
                g.position.lerpVectors(path[i],path[i+1],k-i);
            }
            if(n.grow)g.scale.setScalar(mix(.04,1,p));
            if(n.shrink)g.scale.setScalar(1-p);
            if(moving){
                if(n.shape==="lexer" || n.shape==="scan")moving.position.z=Math.sin(t*3)*.38;
                else moving.rotation.y=t*.75;
            }
            if(lamp && n.status==="Running"){
                lamp.scale.setScalar(.15+Math.sin(t*6)*.045);
                signal.scale.setScalar(1.05+Math.sin(t*6)*.12);
            }
            world.copy(g.position);world.y+=height*g.scale.y;world.project(this.camera);
            label.hidden=(!this.showLabels || world.z>1 || world.z< -1 || g.scale.y<.2 || (n.to && p>.93));
            if(!label.hidden) label.style.transform=`translate(${(world.x*.5+.5)*this.width}px,${(-world.y*.5+.5)*this.height}px) translate(-50%,-100%)`;
        }
        for(const [i,{dot,a,b,mid}] of this.dots.entries()){
            const p=(t*.65+i*.24)%1;
            dot.position.lerpVectors(p<.5?a:mid,p<.5?mid:b,(p*2)%1);
        }
        this.renderer.render(this.scene,this.camera);
        this.host.dataset.geometries=String(this.renderer.info.memory.geometries);
        this.host.dataset.drawCalls=String(this.renderer.info.render.calls);
        if(animate && this.objects.size && (this.continuous || this.clock<this.settledAt || this.cameraGoal || this.goal))this.invalidate();
    }
    dispose(){
        this.valid=false;this.setActive(false);
        this.resize.disconnect();this.controls.dispose();this.clear();
        this.grid.geometry.dispose();this.grid.material.dispose();
        this.glowTexture.dispose();
        for(const item of [...this.geos.values(),...this.materials.values()])item.dispose();
        this.canvas.removeEventListener("webglcontextlost",this.onLost);
        this.renderer.dispose();this.renderer.forceContextLoss();
        this.canvas.remove();this.labels.remove();
    }
}

