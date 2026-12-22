'use strict';
const $=id=>document.getElementById(id),canvas=$('road'),g=canvas.getContext('2d'),W=1000,H=550,LANE=135;
let client,state=null,busy=false,displayLane=0,crash=0,last=0,raf=0,authId=null;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const fmt=n=>Number(n||0).toLocaleString();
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
function draw(now){const dt=Math.min(50,now-last||16);last=now;const goal=(state?.lane||0)+(state?.state==='crashed'?1:0);displayLane=reduce?goal:displayLane+(goal-displayLane)*Math.min(1,dt/100);const cam=displayLane*LANE-235;const xp=n=>n*LANE-cam;
 g.fillStyle=gradient(0,0,0,H,'#162421','#28302b');g.fillRect(0,0,W,H);
 g.fillStyle='#222e2a';g.fillRect(0,0,W,100);g.fillRect(0,H-80,W,80);
 for(let k=-2;k<12;k++){const x=xp(k);if(x<-200||x>W+200)continue;
  if(k<1||k>10){g.fillStyle=k<1?'#344132':'#31493b';g.fillRect(x-LANE/2,100,LANE,H-180);for(let i=0;i<7;i++){const y=110+i*55;ellipse(x-42,y,15,7,'#4b6044');ellipse(x+45,y+19,11,6,'#43573a')}continue}
  g.fillStyle=k%2?'#272f2f':'#303737';g.fillRect(x-LANE/2,100,LANE,H-180);g.fillStyle='#8494811b';for(let i=0;i<18;i++)g.fillRect(x-60+((i*37+k*13)%120),105+(i*79)%350,2,3);
  if(k<10){g.strokeStyle='#b7b19899';g.lineWidth=4;g.setLineDash([24,24]);g.beginPath();g.moveTo(x+LANE/2,108);g.lineTo(x+LANE/2,H-85);g.stroke();g.setLineDash([])}
  const clear=k<=(state?.lane||0);g.fillStyle=clear?'#659d78':'#dbc08a';g.font='bold 15px monospace';g.textAlign='center';g.fillText(clear?'✓ '+k:'LANE '+k,x,94);if(clear){g.fillStyle='#427f5430';g.fillRect(x-LANE/2+3,101,LANE-6,H-181)}
  const speed=0.115+(k%3)*.025,flip=k%2===0;for(let j=0;j<2;j++){let y=((now*speed+j*330+k*97)%740)-95;if(flip)y=H-y;if(Math.abs(k-displayLane)<.78&&Math.abs(y-290)<115)continue;car(x,y,flip,['#b66e43','#738d84','#9e5447','#b6a077'][k%4])}
  // Street lamps in perspective, soft amber pools.
  ellipse(x,115,54,14,'#e5c47b14');ellipse(x,H-85,54,14,'#e5c47b14');g.strokeStyle='#776e4d';g.lineWidth=3;g.beginPath();g.moveTo(x-51,82);g.lineTo(x-51,104);g.stroke();rect(x-61,76,20,6,2,'#dfc88d');
 }
 g.fillStyle='#c7a66e';g.fillRect(0,100,W,4);g.fillRect(0,H-84,W,4);g.fillStyle='#141b18';g.fillRect(0,H-65,W,65);
 g.strokeStyle='#756343';g.lineWidth=1;for(let k=0;k<14;k++){let x=xp(k);g.beginPath();g.moveTo(x,H-63);g.lineTo(x,H);g.stroke()}
 g.font='900 19px monospace';g.fillStyle='#d8c398';g.textAlign='center';g.fillText('NO LUCK  /  MIDNIGHT EXPRESS',W/2,H-23);
 const chickenX=xp(displayLane);if(state?.state==='crashed'){const t=clamp((now-crash)/450,0,1);chicken(chickenX,290,now,t*1.1);car(chickenX,-80+(H+180)*t,false,'#b24e38');if(t<.7){g.fillStyle='rgba(222,66,45,'+(.20*(1-t))+')';g.fillRect(0,0,W,H)}}else chicken(chickenX,290,now,0);
 raf=requestAnimationFrame(draw)}
function show(s){state=s;$('credits').textContent=fmt(s.credits);$('lane').textContent=s.lane+' / 10';$('multi').textContent=Number(s.multiplier).toFixed(2)+'×';$('collect').textContent=fmt(s.state==='active'?s.cashout:s.payout);const active=s.state==='active';$('stake').disabled=active||busy;$('mode').disabled=active||busy;$('demo').disabled=active||busy;$('start').hidden=active;$('start').disabled=busy||active;$('step').disabled=busy||!active;$('cash').disabled=busy||!active||s.lane===0;$('stage').textContent=active?'CROSSING':s.state==='crashed'?'CRASHED':s.state==='finished'?'FINISH':s.state==='cashed'?'COLLECTED':'STANDBY';if(active){$('stake').value=s.stake;$('mode').value=s.mode}$('outcome').hidden=active||s.state==='idle';$('outcome').className='outcome '+(s.state==='crashed'?'bad':'good');$('outcome').textContent=s.state==='crashed'?'RUN ENDED':s.state==='cashed'||s.state==='finished'?'COLLECTED '+fmt(s.payout)+' TOKENS':''}
async function rpc(action,payload={}){const{data,error}=await client.rpc('nl_chicken',{action,payload});if(error)throw error;return data}
async function act(action){if(busy||!state||!authId)return;busy=true;show(state);const old=state;try{const payload={version:old.version};if(action==='start'){const n=Number($('stake').value);if(!Number.isInteger(n)||n<0||n>10000)throw Error('Enter 0–10000 tokens.');payload.stake=n;payload.mode=$('mode').value}
 const data=await rpc(action,payload);if(action==='start'&&data.state==='active')displayLane=0;if(data.state==='crashed'&&old.state!=='crashed')crash=performance.now();show(data);$('status').textContent=data.state==='active'?(data.lane?'Safe lane. Collect now or cross again.':'Choose your first lane.'):(data.state==='crashed'?'Traffic hit the chicken. The run ended.':data.state==='finished'?'The chicken crossed all ten lanes!':'Tokens collected. Start another run when ready.');if(action==='step'&&!reduce)await new Promise(r=>setTimeout(r,480));
 }catch(e){$('status').textContent=e.message||'Connection interrupted. Try again.';try{show(await rpc('status'))}catch{}}finally{busy=false;if(state)show(state)}}
$('start').onclick=()=>act('start');$('step').onclick=()=>act('step');$('cash').onclick=()=>act('cashout');$('demo').onclick=()=>{$('stake').value=0;$('status').textContent='Demo selected: no tokens spent or earned.'};
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!e.repeat&&state?.state==='active'&&!['INPUT','SELECT','BUTTON','A'].includes(document.activeElement?.tagName)){e.preventDefault();act('step')}});
async function boot(){try{client=window.supabase.createClient(NO_LUCK_CONFIG.url,NO_LUCK_CONFIG.key);const {data,error}=await client.auth.getUser();if(error||!data.user)throw Error('Sign in from the arcade first.');authId=data.user.id;const s=await rpc('status');displayLane=s.lane;show(s);$('status').textContent=s.state==='active'?'Your saved run is ready.':'Set a stake and difficulty to start.';client.auth.onAuthStateChange((_,session)=>{if(session?.user?.id!==authId){authId=null;location.replace('index.html')}})}catch(e){$('status').textContent=e.message||'Unable to connect.'}}
raf=requestAnimationFrame(draw);boot();