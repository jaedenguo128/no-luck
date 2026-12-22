'use strict';
const $=id=>document.getElementById(id),canvas=$('road'),g=canvas.getContext('2d'),H=550,LANE=148;let W=1000;
let client,state=null,busy=false,displayLane=0,last=0,raf=0,authId=null,motion=null,preview=false;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
function sizeRoad(){W=window.innerWidth<=700?720:1000;canvas.width=W;canvas.height=H}sizeRoad();window.addEventListener('resize',sizeRoad);
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const fmt=n=>Number(n||0).toLocaleString();
const difficultyBase={easy:.88,medium:.77,hard:.65,daredevil:.52};
function previewRoad(){const mode=$('mode').value||'easy',base=difficultyBase[mode]||.88;return {state:'idle',lane:0,stake:Math.max(1,Number($('stake').value)||1),ladder:Array.from({length:10},(_,i)=>Math.floor(.96/Math.pow(base,i+1)*100)/100)}}
function roadState(){return preview||!state||state.state==='idle'?previewRoad():state}
function ellipse(x,y,rx,ry,color,rot=0){g.beginPath();g.ellipse(x,y,rx,ry,rot,0,Math.PI*2);g.fillStyle=color;g.fill()}
function poly(points,color){g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();g.fillStyle=color;g.fill()}
function rect(x,y,w,h,r,color){g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=color;g.fill()}
function car(x,y,color){rect(x-28,y-53,56,106,8,color);rect(x-20,y-30,40,24,4,'#283f43')}
function chicken(x,y,t,lean=0){g.save();g.translate(x,y);g.rotate(lean);
 rect(-18,18,7,21,3,'#d1903c');rect(13,18,7,21,3,'#d1903c');
 poly([[-30,5],[-53,-18],[-23,-10]],'#e7d8b3');
 ellipse(-7,2,39,31,'#f2e7cf');ellipse(-12,4,24,17,'#d8c7a5');ellipse(22,-23,24,26,'#f8eedb');ellipse(34,-24,4,5,'#242222');
 poly([[39,-20],[62,-12],[40,-6]],'#d9953c');ellipse(20,-47,7,10,'#b94a3b');ellipse(29,-47,7,10,'#b94a3b');g.restore()}
function cone(x,y){rect(x-16,y-2,32,6,1,'#c76c38');poly([[x-12,y-2],[x,y-29],[x+12,y-2]],'#e48a3e');poly([[x-6,y-16],[x+6,y-16],[x+8,y-11],[x-8,y-11]],'#e8e1ce')}
function safetyCones(x){for(let i=-1;i<=1;i++)cone(x+i*35,201)}
function coinMark(x,lane,s,selected){
 const y=321,value=s?.ladder?.[lane-1],safe=lane<=(s?.lane||0),failed=s?.state==='crashed'&&lane===s.lane+1,hot=selected&&!safe&&!failed;
 const base=failed?'#b57060':safe?'#7ca88a':'#d4ac5c';
 ellipse(x,y+4,48,30,'#171d1a');ellipse(x,y,48,29,base);
 if(hot){g.strokeStyle='#f6e1ad';g.lineWidth=2;g.beginPath();g.ellipse(x,y,51,32,0,0,Math.PI*2);g.stroke()}
 g.textAlign='center';g.font='900 25px system-ui';g.fillStyle='#17221d';g.fillText(value!=null?Number(value).toFixed(2)+'×':'—',x,y+8);
}
function draw(now){if(last&&now-last<33){raf=requestAnimationFrame(draw);return}const dt=Math.min(50,now-last||16);last=now;const view=roadState(),goal=(view?.lane||0)+(view?.state==='crashed'?1:0);let hop=0,impact=0,carY=null;let activeMotion=motion;const playerAnchor=W<=720?205:245;
 if(activeMotion){const t=clamp((now-activeMotion.start)/activeMotion.duration,0,1),move=activeMotion.hit?clamp(t/.40,0,1):t;displayLane=activeMotion.from+(activeMotion.to-activeMotion.from)*(move*move*(3-2*move));hop=Math.sin(Math.PI*move)*37;if(activeMotion.hit){carY=-95+(H+180)*clamp((t-.15)/.85,0,1);if(carY>=254&&carY<=380)impact=Math.sin(clamp((carY-254)/126,0,1)*Math.PI)}}else displayLane=reduce?goal:displayLane+(goal-displayLane)*Math.min(1,dt/100);
 const cam=displayLane*LANE-playerAnchor;const xp=n=>n*LANE-cam;const visible=[];for(let k=1;k<=10;k++)if(k>(view?.lane||0)&&xp(k)>-50&&xp(k)<W+50)visible.push(k);const trafficCycle=11000,trafficLane=visible[Math.floor(now/trafficCycle)%Math.max(1,visible.length)];
 g.fillStyle='#202925';g.fillRect(0,0,W,H);
 g.fillStyle='#222e2a';g.fillRect(0,0,W,100);g.fillRect(0,H-80,W,80);
 for(let k=-2;k<12;k++){const x=xp(k);if(x<-200||x>W+200)continue;
  if(k<1||k>10){g.fillStyle=k<1?'#344132':'#31493b';g.fillRect(x-LANE/2,100,LANE,H-180);continue}
  g.fillStyle=k%2?'#272f2f':'#303737';g.fillRect(x-LANE/2,100,LANE,H-180);
  if(k<10){g.strokeStyle='#b7b19899';g.lineWidth=2;g.setLineDash([26,38]);g.beginPath();g.moveTo(x+LANE/2,108);g.lineTo(x+LANE/2,H-85);g.stroke();g.setLineDash([])}
  const clear=k<=(view?.lane||0);g.fillStyle=clear?'#87c99e':'#dbc08a';g.font='bold 16px monospace';g.textAlign='center';g.fillText(clear?'✓ '+k:'LANE '+k,x,94);if(clear){g.fillStyle='#427f5430';g.fillRect(x-LANE/2+3,101,LANE-6,H-181)}
  coinMark(x,k,view,activeMotion?.to===k||(!activeMotion&&k===(view?.lane||0)+1&&(view?.state==='active'||view?.state==='idle')));
  if(clear){safetyCones(x)}else if(!activeMotion&&k===trafficLane&&!(view?.state==='crashed'&&k===view.lane+1)){const y=(now%trafficCycle)*.16-100;if(y<H+100)car(x,y,'#748c83')}
 }
 g.fillStyle='#c7a66e';g.fillRect(0,100,W,4);g.fillRect(0,H-84,W,4);g.fillStyle='#141b18';g.fillRect(0,H-65,W,65);
 
 const chickenX=xp(displayLane),failed=view?.state==='crashed';
 chicken(chickenX,284-hop,now,failed?1.12:impact*.9);
 if(activeMotion?.hit&&carY!=null&&carY<H+100)car(xp(activeMotion.to),carY,'#b24e38');
 if(impact>0){g.fillStyle='rgba(218,62,37,'+(.2*impact)+')';g.fillRect(0,0,W,H)}
 raf=requestAnimationFrame(draw)}
function show(s){state=s;$('credits').textContent=fmt(s.credits);$('lane').textContent=s.lane+' / 10';$('multi').textContent=Number(s.multiplier).toFixed(2)+'×';$('collect').textContent=fmt(s.state==='active'?s.cashout:s.payout);const active=s.state==='active';$('stake').disabled=active||busy;$('mode').disabled=active||busy;$('start').hidden=active;$('start').disabled=busy||active;$('step').disabled=busy||!active;$('cash').disabled=busy||!active||s.lane===0;$('stage').textContent=active?'CROSSING':s.state==='crashed'?'CRASHED':s.state==='finished'?'FINISH':s.state==='cashed'?'COLLECTED':'STANDBY';if(active){$('stake').value=s.stake;$('mode').value=s.mode}$('outcome').hidden=active||s.state==='idle';$('outcome').className='outcome '+(s.state==='crashed'?'bad':'good');$('outcome').textContent=s.state==='crashed'?'RUN ENDED':s.state==='cashed'||s.state==='finished'?'COLLECTED '+fmt(s.payout)+' TOKENS':''}
async function rpc(action,payload={}){const{data,error}=await client.rpc('nl_chicken',{action,payload});if(error)throw error;return data}
async function act(action){if(busy||!state||!authId)return;busy=true;show(state);const old=state;try{const payload={version:old.version};if(action==='start'){const n=Number($('stake').value);if(!Number.isInteger(n)||n<1||n>10000)throw Error('Enter 1–10000 tokens.');payload.stake=n;payload.mode=$('mode').value}
 const data=await rpc(action,payload);if(action==='start'&&data.state==='active'){displayLane=0;preview=false;}
 if(action==='step'&&data.version>old.version&&!reduce){const hit=data.state==='crashed',duration=hit?1050:570;motion={from:old.lane,to:old.lane+1,start:performance.now(),duration,hit};$('status').textContent='Crossing lane '+(old.lane+1)+'…';await new Promise(r=>setTimeout(r,duration));displayLane=old.lane+1;motion=null;}
 show(data);$('status').textContent=data.state==='active'?(data.lane?'Coin landed: '+Number(data.multiplier).toFixed(2)+'×. Cash out or cross again.':'Choose your first multiplier coin.'):(data.state==='crashed'?'Traffic hit the chicken. The run ended.':data.state==='finished'?'All ten multiplier coins cleared!':'Tokens collected. Start another run when ready.');
 }catch(e){$('status').textContent=e.message||'Connection interrupted. Try again.';try{show(await rpc('status'))}catch{}}finally{busy=false;if(state)show(state)}}
$('start').onclick=()=>act('start');$('step').onclick=()=>act('step');$('cash').onclick=()=>act('cashout');
function refreshPreview(){if(busy||state?.state==='active')return;preview=true;displayLane=0;$('outcome').hidden=true;$('stage').textContent='PREVIEW';$('lane').textContent='0 / 10';$('multi').textContent='1.00×';$('collect').textContent='0';$('status').textContent='Preview multipliers. Exact coin values are set when the run starts.'}
$('mode').addEventListener('change',refreshPreview);$('stake').addEventListener('input',refreshPreview);
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!e.repeat&&state?.state==='active'&&!['INPUT','SELECT','BUTTON','A'].includes(document.activeElement?.tagName)){e.preventDefault();act('step')}});
async function boot(){try{client=window.supabase.createClient(NO_LUCK_CONFIG.url,NO_LUCK_CONFIG.key);const {data,error}=await client.auth.getUser();if(error||!data.user)throw Error('Sign in from the arcade first.');authId=data.user.id;const s=await rpc('status');displayLane=s.lane+(s.state==='crashed'?1:0);show(s);$('status').textContent=s.state==='active'?'Your saved run is ready.':s.state==='idle'?'Preview multipliers. Choose a stake and difficulty to start.':'Choose a stake and difficulty to start another run.';if(s.state==='idle')$('stage').textContent='PREVIEW';client.auth.onAuthStateChange((_,session)=>{if(session?.user?.id!==authId){authId=null;location.replace('index.html')}})}catch(e){$('status').textContent=e.message||'Unable to connect.'}}
raf=requestAnimationFrame(draw);boot();