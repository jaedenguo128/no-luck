'use strict';
const $=id=>document.getElementById(id),canvas=$('road'),g=canvas.getContext('2d'),H=550,LANE=148;let W=1000;
let client,state=null,busy=false,displayLane=0,last=0,raf=0,authId=null,motion=null,preview=false;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
function sizeRoad(){W=window.innerWidth<=700?720:1000;canvas.width=W;canvas.height=H}sizeRoad();window.addEventListener('resize',sizeRoad);
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const fmt=n=>Number(n||0).toLocaleString();
const difficultyBase={easy:.88,medium:.77,hard:.65,daredevil:.52};
function previewRoad(){const mode=$('mode').value||'easy',base=difficultyBase[mode]||.88;return {state:'idle',lane:0,stake:Math.max(0,Number($('stake').value)||0),ladder:Array.from({length:10},(_,i)=>Math.floor(.96/Math.pow(base,i+1)*100)/100)}}
function roadState(){return preview||!state||state.state==='idle'?previewRoad():state}
function ellipse(x,y,rx,ry,color,rot=0){g.beginPath();g.ellipse(x,y,rx,ry,rot,0,Math.PI*2);g.fillStyle=color;g.fill()}
function poly(points,color){g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();g.fillStyle=color;g.fill()}
function rect(x,y,w,h,r,color){g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=color;g.fill()}
function gradient(x,y,w,h,a,b){const d=g.createLinearGradient(x,y,x+w,y+h);d.addColorStop(0,a);d.addColorStop(1,b);return d}
function car(x,y,flip,color){g.save();g.translate(x,y);if(flip)g.rotate(Math.PI);ellipse(7,10,40,76,'#0007');rect(-32,-62,64,124,12,'#111916');rect(-29,-61,58,122,10,gradient(-30,0,60,0,color,'#181e1d'));rect(-22,-37,44,65,9,'#364644');rect(-20,-31,40,24,7,gradient(0,-30,0,26,'#93bbbc','#223334'));rect(-20,12,40,13,4,'#172a2a');rect(-25,-59,15,6,3,'#fcebc1');rect(10,-59,15,6,3,'#fcebc1');rect(-25,52,13,6,3,'#f05649');rect(12,52,13,6,3,'#f05649');g.globalAlpha=.10;poly([[-25,-62],[-10,-62],[-40,-160],[-100,-160]],'#fff6bf');poly([[10,-62],[25,-62],[100,-160],[40,-160]],'#fff6bf');g.restore()}
function chicken(x,y,t,lean=0){g.save();g.translate(x,y);g.rotate(lean);const bob=reduce?0:Math.sin(t/120)*2;ellipse(3,32,44,13,'#0009');g.translate(0,bob);
 // Sculpted gold feet and dark outlines, layered feathered body.
 for(const dx of [-13,18]){g.strokeStyle='#cc7a29';g.lineWidth=7;g.lineCap='round';g.beginPath();g.moveTo(dx,13);g.lineTo(dx+2,31);g.lineTo(dx+12,33);g.stroke();g.lineWidth=4;g.beginPath();g.moveTo(dx+2,31);g.lineTo(dx-5,35);g.stroke()}
 poly([[-27,5],[-55,-14],[-49,-25],[-23,-17],[-14,7]],'#aa9b79');poly([[-30,0],[-53,-19],[-55,-31],[-39,-21],[-18,-7]],'#eee5c7');
 ellipse(-7,2,39,34,gradient(-40,-27,75,62,'#fff4d7','#95876a'),-.17);ellipse(-11,2,24,21,gradient(-32,-15,46,37,'#f7e5ba','#a89877'),-.2);
 g.lineWidth=1.5;g.strokeStyle='#a8977277';for(let i=0;i<3;i++){g.beginPath();g.arc(-20+i*9,2+i*3,10,.25,1.55);g.stroke()}
 ellipse(21,-25,25,28,gradient(4,-49,38,48,'#fff8e4','#b9a481'));ellipse(33,-23,5,6,'#1b1e19');ellipse(34,-25,1.7,1.7,'#fff');
 poly([[41,-21],[65,-13],[42,-6]],'#e99b37');poly([[43,-13],[63,-13],[42,-6]],'#a25420');
 ellipse(19,-49,7,11,'#a4352e',-.3);ellipse(27,-51,7,12,'#ce4d3c',.1);ellipse(35,-46,6,8,'#a73328',.3);ellipse(35,-2,8,10,'#ad3b32',-.2);
 g.restore()}
function cone(x,y,scale=1){g.save();g.translate(x,y);g.scale(scale,scale);ellipse(4,5,20,8,'#03070688');poly([[-18,-2],[18,-2],[22,9],[-22,9]],'#2b302a');poly([[-16,-6],[16,-6],[18,2],[-18,2]],'#cf6d29');poly([[-13,-7],[-4,-34],[4,-34],[13,-7]],gradient(-14,-30,28,0,'#ffb053','#a84620'));poly([[-8,-20],[8,-20],[10,-14],[-10,-14]],'#f4e9cc');ellipse(0,-34,4,2,'#f9bf7b');g.restore()}
function safetyCones(x,now){for(let i=-1;i<=1;i++)cone(x+i*36,201,0.90);g.fillStyle='#8fd29b';g.fillRect(x-44,213,88,2)}
function coinMark(x,lane,s,now,selected){
 const y=321,value=s?.ladder?.[lane-1],safe=lane<=(s?.lane||0),failed=s?.state==='crashed'&&lane===s.lane+1,hot=selected&&!safe&&!failed;
 const base=failed?'#9a4737':safe?'#4d8968':'#c78e45',glint=failed?'#ffb38d':safe?'#a8efbe':'#ffe4a3';
 ellipse(x+3,y+7,56,35,'#04090788');
 ellipse(x,y+3,48,29,base);g.lineWidth=2;g.strokeStyle='#382818';g.beginPath();g.ellipse(x,y+3,48,29,0,0,Math.PI*2);g.stroke();
 ellipse(x,y-4,48,29,gradient(x-48,y-30,96,55,glint,base));
 ellipse(x,y-4,39,22,gradient(x-40,y-26,80,45,safe?'#476f50':'#9c662b',safe?'#85c59a':'#f1c06f'));
 g.strokeStyle=glint;g.lineWidth=1.4;g.beginPath();g.ellipse(x,y-4,42,24,0,0,Math.PI*2);g.stroke();
 for(let i=0;i<14;i++){const a=i*Math.PI*2/14;g.strokeStyle='#59462888';g.beginPath();g.moveTo(x+44*Math.cos(a),y+25*Math.sin(a));g.lineTo(x+48*Math.cos(a),y+29*Math.sin(a));g.stroke()}
 if(hot){g.strokeStyle='rgba(255,215,134,'+(.6+.2*Math.sin(now/180))+')';g.lineWidth=3;g.beginPath();g.ellipse(x,y-4,53,33,0,0,Math.PI*2);g.stroke()}
 g.textAlign='center';g.font='950 26px system-ui';g.fillStyle=failed?'#fee0c1':'#14231c';g.fillText(value!=null?Number(value).toFixed(2)+'×':'—',x,y+3);
}
function coinCaption(x,lane,s){const value=s?.ladder?.[lane-1];if(value==null)return;const safe=lane<=(s?.lane||0),failed=s?.state==='crashed'&&lane===s.lane+1;const y=371;rect(x-55,y-12,110,35,6,failed?'#55281fed':safe?'#234e39ed':'#101915ed');g.textAlign='center';g.font='900 18px system-ui';g.fillStyle=failed?'#ffbbae':safe?'#c9f0c9':'#ffe6a9';g.fillText(Number(value).toFixed(2)+'×',x,y+3);g.font='700 11px system-ui';g.fillStyle='#e1d4b1';g.fillText(failed?'HIT':safe?'CLEARED':fmt(Math.floor((s.stake||0)*value))+' tokens',x,y+17)
}
function draw(now){const dt=Math.min(50,now-last||16);last=now;const view=roadState(),goal=(view?.lane||0)+(view?.state==='crashed'?1:0);let hop=0,impact=0,carY=null;let activeMotion=motion;const playerAnchor=W<=720?205:245;
 if(activeMotion){const t=clamp((now-activeMotion.start)/activeMotion.duration,0,1),move=activeMotion.hit?clamp(t/.40,0,1):clamp((t-.40)/.60,0,1);displayLane=activeMotion.from+(activeMotion.to-activeMotion.from)*(move*move*(3-2*move));hop=Math.sin(Math.PI*move)*37;if(activeMotion.hit){carY=-95+(H+180)*clamp((t-.15)/.85,0,1);if(carY>=254&&carY<=380)impact=Math.sin(clamp((carY-254)/126,0,1)*Math.PI)}else carY=-95+(H+180)*clamp(t/.44,0,1)}else displayLane=reduce?goal:displayLane+(goal-displayLane)*Math.min(1,dt/100);
 const cam=displayLane*LANE-playerAnchor;const xp=n=>n*LANE-cam;
 g.fillStyle=gradient(0,0,0,H,'#162421','#28302b');g.fillRect(0,0,W,H);
 g.fillStyle='#222e2a';g.fillRect(0,0,W,100);g.fillRect(0,H-80,W,80);
 for(let k=-2;k<12;k++){const x=xp(k);if(x<-200||x>W+200)continue;
  if(k<1||k>10){g.fillStyle=k<1?'#344132':'#31493b';g.fillRect(x-LANE/2,100,LANE,H-180);for(let i=0;i<7;i++){const y=110+i*55;ellipse(x-42,y,15,7,'#4b6044');ellipse(x+45,y+19,11,6,'#43573a')}continue}
  g.fillStyle=k%2?'#272f2f':'#303737';g.fillRect(x-LANE/2,100,LANE,H-180);g.fillStyle='#8494811b';for(let i=0;i<18;i++)g.fillRect(x-60+((i*37+k*13)%120),105+(i*79)%350,2,3);
  if(k<10){g.strokeStyle='#b7b19899';g.lineWidth=4;g.setLineDash([24,24]);g.beginPath();g.moveTo(x+LANE/2,108);g.lineTo(x+LANE/2,H-85);g.stroke();g.setLineDash([])}
  const clear=k<=(view?.lane||0);g.fillStyle=clear?'#87c99e':'#dbc08a';g.font='bold 16px monospace';g.textAlign='center';g.fillText(clear?'✓ '+k:'LANE '+k,x,94);if(clear){g.fillStyle='#427f5430';g.fillRect(x-LANE/2+3,101,LANE-6,H-181)}
  coinMark(x,k,view,now,activeMotion?.to===k||(!activeMotion&&k===(view?.lane||0)+1&&(view?.state==='active'||view?.state==='idle')));
  // All traffic travels down the road. The chosen lane is resolved separately by the server.
  const speed=.075+(k%3)*.012;if(clear){safetyCones(x,now)}else if(activeMotion?.to!==k&&!(view?.state==='crashed'&&k===view.lane+1)){const y=((now*speed+k*227)%1450)-260;if(y>-95&&y<H+95){const near=Math.abs(y-321)<95;g.save();if(near)g.globalAlpha=.65;car(x+35,y,true,['#b66e43','#738d84','#9e5447','#b6a077'][k%4]);g.restore()}}
  coinCaption(x,k,view);
  // Street lamps in perspective, soft amber pools.
  ellipse(x,115,54,14,'#e5c47b14');ellipse(x,H-85,54,14,'#e5c47b14');g.strokeStyle='#776e4d';g.lineWidth=3;g.beginPath();g.moveTo(x-51,82);g.lineTo(x-51,104);g.stroke();rect(x-61,76,20,6,2,'#dfc88d');
 }
 g.fillStyle='#c7a66e';g.fillRect(0,100,W,4);g.fillRect(0,H-84,W,4);g.fillStyle='#141b18';g.fillRect(0,H-65,W,65);
 g.strokeStyle='#756343';g.lineWidth=1;for(let k=0;k<14;k++){let x=xp(k);g.beginPath();g.moveTo(x,H-63);g.lineTo(x,H);g.stroke()}
 g.font='900 19px monospace';g.fillStyle='#d8c398';g.textAlign='center';g.fillText('NO LUCK  /  MIDNIGHT EXPRESS',W/2,H-23);
 const chickenX=xp(displayLane),failed=view?.state==='crashed';if(activeMotion&&!activeMotion.hit&&carY!=null&&carY<H+100)car(xp(activeMotion.to),carY,true,'#667f73');
 chicken(chickenX,284-hop,now,failed?1.12:impact*.9);
 if(activeMotion?.hit&&carY!=null&&carY<H+100)car(xp(activeMotion.to),carY,true,'#b24e38');
 if(impact>0){g.fillStyle='rgba(218,62,37,'+(.26*impact)+')';g.fillRect(0,0,W,H);g.fillStyle='#fff0b1';for(let i=0;i<7;i++){let a=i*2*Math.PI/7;ellipse(chickenX+Math.cos(a)*impact*55,290+Math.sin(a)*impact*40,4,2,'#ffce7c')}}
 raf=requestAnimationFrame(draw)}
function show(s){state=s;$('credits').textContent=fmt(s.credits);$('lane').textContent=s.lane+' / 10';$('multi').textContent=Number(s.multiplier).toFixed(2)+'×';$('collect').textContent=fmt(s.state==='active'?s.cashout:s.payout);const active=s.state==='active';$('stake').disabled=active||busy;$('mode').disabled=active||busy;$('demo').disabled=active||busy;$('start').hidden=active;$('start').disabled=busy||active;$('step').disabled=busy||!active;$('cash').disabled=busy||!active||s.lane===0;$('stage').textContent=active?'CROSSING':s.state==='crashed'?'CRASHED':s.state==='finished'?'FINISH':s.state==='cashed'?'COLLECTED':'STANDBY';if(active){$('stake').value=s.stake;$('mode').value=s.mode}$('outcome').hidden=active||s.state==='idle';$('outcome').className='outcome '+(s.state==='crashed'?'bad':'good');$('outcome').textContent=s.state==='crashed'?'RUN ENDED':s.state==='cashed'||s.state==='finished'?'COLLECTED '+fmt(s.payout)+' TOKENS':''}
async function rpc(action,payload={}){const{data,error}=await client.rpc('nl_chicken',{action,payload});if(error)throw error;return data}
async function act(action){if(busy||!state||!authId)return;busy=true;show(state);const old=state;try{const payload={version:old.version};if(action==='start'){const n=Number($('stake').value);if(!Number.isInteger(n)||n<0||n>10000)throw Error('Enter 0–10000 tokens.');payload.stake=n;payload.mode=$('mode').value}
 const data=await rpc(action,payload);if(action==='start'&&data.state==='active'){displayLane=0;preview=false;}
 if(action==='step'&&data.version>old.version&&!reduce){const hit=data.state==='crashed',duration=hit?1050:850;motion={from:old.lane,to:old.lane+1,start:performance.now(),duration,hit};$('status').textContent='Crossing lane '+(old.lane+1)+'…';await new Promise(r=>setTimeout(r,duration));displayLane=old.lane+1;motion=null;}
 show(data);$('status').textContent=data.state==='active'?(data.lane?'Coin landed: '+Number(data.multiplier).toFixed(2)+'×. Cash out or cross again.':'Choose your first multiplier coin.'):(data.state==='crashed'?'Traffic hit the chicken. The run ended.':data.state==='finished'?'All ten multiplier coins cleared!':'Tokens collected. Start another run when ready.');
 }catch(e){$('status').textContent=e.message||'Connection interrupted. Try again.';try{show(await rpc('status'))}catch{}}finally{busy=false;if(state)show(state)}}
$('start').onclick=()=>act('start');$('step').onclick=()=>act('step');$('cash').onclick=()=>act('cashout');$('demo').onclick=()=>{$('stake').value=0;if(state?.state!=='active'){preview=true;displayLane=0;$('outcome').hidden=true;$('stage').textContent='PREVIEW'}$('status').textContent='Demo selected: no tokens spent or earned.'};
function refreshPreview(){if(busy||state?.state==='active')return;preview=true;displayLane=0;$('outcome').hidden=true;$('stage').textContent='PREVIEW';$('lane').textContent='0 / 10';$('multi').textContent='1.00×';$('collect').textContent='0';$('status').textContent='Preview multipliers. Exact coin values are set when the run starts.'}
$('mode').addEventListener('change',refreshPreview);$('stake').addEventListener('input',refreshPreview);
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!e.repeat&&state?.state==='active'&&!['INPUT','SELECT','BUTTON','A'].includes(document.activeElement?.tagName)){e.preventDefault();act('step')}});
async function boot(){try{client=window.supabase.createClient(NO_LUCK_CONFIG.url,NO_LUCK_CONFIG.key);const {data,error}=await client.auth.getUser();if(error||!data.user)throw Error('Sign in from the arcade first.');authId=data.user.id;const s=await rpc('status');displayLane=s.lane+(s.state==='crashed'?1:0);show(s);$('status').textContent=s.state==='active'?'Your saved run is ready.':s.state==='idle'?'Preview multipliers. Choose a stake and difficulty to start.':'Choose a stake and difficulty to start another run.';if(s.state==='idle')$('stage').textContent='PREVIEW';client.auth.onAuthStateChange((_,session)=>{if(session?.user?.id!==authId){authId=null;location.replace('index.html')}})}catch(e){$('status').textContent=e.message||'Unable to connect.'}}
raf=requestAnimationFrame(draw);boot();