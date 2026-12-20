'use strict';
const $=id=>document.getElementById(id), canvas=$('view'); let ctx=canvas.getContext('2d'),baseCanvas=null;
const W=900,H=820, glyph={skull:'☠',diamond:'◆',crown:'♛',seven:'7',black:'✦'};
let client,account=null,state=null,entered=false,busy=false,aim=3.5,visibleCoins=[],plate=.1,pegBall=null,falling=[],raf=0,idleRaf=0,idleLast=0,autoTimer=0,toastTimer=0,epoch=0,audio=null,sound=true,sweepStart=0,dropQueue=[],activeKind=null,confirmedInFlight=false,queuedTimer=0;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
try{sound=localStorage.getItem('nlSound')!=='false'}catch{}
function text(id,s){$(id).textContent=s}
function status(s){text('status',s)}
function projection(x,y,z){const dy=y-15,dz=z-10.5,depth=-.83*dy-.55*dz,up=-.55*dy+.83*dz;return [450+1000*(x-3.5)/depth,340-1000*up/depth]}
function path(points){ctx.beginPath();points.forEach((p,i)=>{const q=projection(...p);if(i===0)ctx.moveTo(...q);else ctx.lineTo(...q)});ctx.closePath()}
function poly(points,fill,stroke,line=1){path(points);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke()}}
function line3(a,b,color,width=1){const p=projection(...a),q=projection(...b);ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(...q);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()}
function box(x1,x2,y1,y2,z1,z2,colors){poly([[x1,y1,z1],[x2,y1,z1],[x2,y2,z1],[x1,y2,z1]],colors[0]);poly([[x2,y1,z1],[x2,y2,z1],[x2,y2,z2],[x2,y1,z2]],colors[1]);poly([[x1,y1,z1],[x1,y2,z1],[x1,y2,z2],[x1,y1,z2]],colors[1]);poly([[x1,y2,z1],[x2,y2,z1],[x2,y2,z2],[x1,y2,z2]],colors[2], '#0b0c0c');poly([[x1,y1,z2],[x2,y1,z2],[x2,y2,z2],[x1,y2,z2]],colors[3],'#645139')}
function disk(x,y,z,r,thick,tilt=0,angle=0){const n=24,ring=(h,rr=r)=>Array.from({length:n},(_,i)=>{const a=i*Math.PI*2/n;return [x+Math.cos(a)*rr,y+Math.sin(a)*rr,h+Math.cos(a+angle)*tilt*(rr/r)]});const bot=ring(z),top=ring(z+thick);
 for(let i=0;i<n;i++){const j=(i+1)%n;if(Math.sin((i+.5)*Math.PI*2/n)<-.05)continue;poly([bot[i],bot[j],top[j],top[i]],i%2?'#8f682c':'#bd8b43','#694419',.65)}
 const [cx,cy]=projection(x,y,z+thick),[ex,ey]=projection(x+r,y,z+thick),rad=Math.abs(ex-cx);const g=ctx.createLinearGradient(cx-rad,cy-rad,cx+rad,cy+rad);g.addColorStop(0,'#fff0b4');g.addColorStop(.19,'#edd18c');g.addColorStop(.35,'#9c642a');g.addColorStop(.62,'#e9bd63');g.addColorStop(.84,'#ffdf94');g.addColorStop(1,'#7c4d21');
 poly(top,g,'#f7d897',1.1);poly(ring(z+thick+.002,r*.86),'#c59c57','#a26e34',.8);poly(ring(z+thick+.004,r*.72),'#e1bb6e','#ffdf98',.65);poly(ring(z+thick+.006,r*.60),'#be8e49','#8b602d',.55);
 if(rad>13){ctx.save();ctx.translate(cx,cy);ctx.rotate(angle*.30);ctx.scale(1,.55);ctx.fillStyle='#795022';ctx.font='800 '+Math.max(9,rad*.73)+'px Georgia';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('NL',0,0);ctx.restore()}
}
function boardText(label,x,y,z,size,color='#d9b273'){const p=projection(x,y,z);ctx.font='900 '+size+'px monospace';ctx.textAlign='center';ctx.fillStyle=color;ctx.textBaseline='middle';ctx.fillText(label,...p)}
function renderBase(){ctx.clearRect(0,0,W,H);let g=ctx.createRadialGradient(450,180,60,450,420,650);g.addColorStop(0,'#3b3025');g.addColorStop(.55,'#171a18');g.addColorStop(1,'#060809');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
 // Rear cabinet: layered iron, engraved panel, illuminated brass trim.
 poly([[-.65,-.18,-.3],[7.65,-.18,-.3],[7.65,-.18,5.55],[-.65,-.18,5.55]],'#121517','#8b734c',3);
 poly([[-.38,-.10,.12],[7.38,-.10,.12],[7.38,-.10,5.33],[-.38,-.10,5.33]],'#25251f','#6f573b',2);
 poly([[.03,0,.57],[6.97,0,.57],[6.97,0,4.95],[.03,0,4.95]],'#101614','#b0915d',2);
 for(let k=0;k<9;k++){line3([.12,.03,.65+k*.46],[6.88,.03,.65+k*.46],'#72634422')}
 for(let k=0;k<12;k++){line3([.12+k*.6,.035,.65],[.12+k*.6,.035,4.9],'#72634418')}
 boardText('N O  L U C K',3.5,.06,5.14,21,'#f3d49b');boardText('M E C H A N I C A L   P E G   F I E L D',3.5,.05,4.77,9,'#c0a578');
 for(let row=0;row<6;row++)for(let j=0;j<7;j++){const x=.62+j*.94+(row%2?.22:0);if(x>6.79)continue;const z=4.35-row*.54,p=projection(x,.11,z);ctx.beginPath();ctx.arc(p[0]+1,p[1]+2,5,0,Math.PI*2);ctx.fillStyle='#0009';ctx.fill();let rg=ctx.createRadialGradient(p[0]-2,p[1]-2,0,p[0],p[1],5);rg.addColorStop(0,'#fff2ca');rg.addColorStop(.5,'#bd9862');rg.addColorStop(1,'#5e4624');ctx.fillStyle=rg;ctx.beginPath();ctx.arc(...p,4.5,0,Math.PI*2);ctx.fill()}
 // Five gates. A center gate releases a bonus spin.
 for(let j=0;j<5;j++){const gates=[0,1.45,2.95,4.05,5.55,7],a=gates[j],b=gates[j+1],center=j===2;poly([[a,.10,.20],[b,.10,.20],[b,.10,.86],[a,.10,.86]],center?'#334b39':'#20231f',center?'#83d59b':'#68553e',center?2:1);boardText(center?'SPIN':'▼',(a+b)/2,.12,.54,center?13:11,center?'#a6edb9':'#8b7961')}
 // Suspended drop rail and aimed chute.
 line3([.30,.17,4.64],[6.7,.17,4.64],'#806d52',7);line3([.30,.20,4.67],[6.7,.20,4.67],'#d4b379',2);

 // Thick sides, platform and the lower return trough.
 box(-.46,7.46,-.12,7.62,-.36,-.06,['#191817','#3e3023','#39291d','#4b3d2c']);
 poly([[0,0,0],[7,0,0],[7,7.23,0],[0,7.23,0]],'#4c4637','#b69a69',2);
 for(let y=.15;y<7.2;y+=.28)line3([.07,y,.002],[6.93,y,.002],'#e9d6aa0c',.8);
 for(let x=.25;x<7;x+=.5)line3([x,.15,.003],[x,7.2,.003],'#08090820',1);
 box(-.36,0,-.05,7.39,-.06,.6,['#22211c','#3d3629','#57452e','#b39a6c']);
 box(7,7.36,-.05,7.39,-.06,.6,['#22211c','#3d3629','#57452e','#b39a6c']);
 // Cabinet side glass, reflected edge strips.
 poly([[-.38,0,.55],[-.38,0,4.62],[-.38,7.4,1.08],[-.38,7.4,.55]],'#b8c6be0b','#8b9c8b55',1);
 poly([[7.38,0,.55],[7.38,0,4.62],[7.38,7.4,1.08],[7.38,7.4,.55]],'#9bb5c60b','#8b9c8b55',1);
 line3([-.39,0,4.62],[-.39,7.4,1.08],'#c6bb8e88',3);line3([7.39,0,4.62],[7.39,7.4,1.08],'#c6bb8e88',3);
}
function updateAim(now=performance.now()){if(!entered)return;const phase=((now-sweepStart)%3000+3000)%3000/3000;aim=.45+6.10*(phase<.5?phase*2:2-phase*2);$('aim').value=aim;text('aimValue',aim<2.75?'LEFT':aim>4.25?'RIGHT':'CENTER')}
function render(){updateAim();if(!baseCanvas){baseCanvas=document.createElement('canvas');baseCanvas.width=W;baseCanvas.height=H;const main=ctx;ctx=baseCanvas.getContext('2d');renderBase();ctx=main}ctx.clearRect(0,0,W,H);ctx.drawImage(baseCanvas,0,0);
 box(aim-.25,aim+.25,.06,.38,4.45,4.78,['#211b16','#664c30','#916431','#d0a76a']);
 line3([aim,.21,4.39],[aim,.21,4.12],'#e5bc75',1.5);
 line3([aim-.19,.392,4.46],[aim+.19,.392,4.46],'#f4c76d',2);
 // Mechanical pusher. Its front face physically moves against the coin bed.
 box(.04,6.96,.03,plate,.05,.39,['#31291f','#4d3d2c','#83734e','#a5946e']);
 const front=plate+.005;poly([[.06,front,.10],[6.94,front,.10],[6.94,front,.34],[.06,front,.34]],'#252823','#947c51');
 for(let x=.15;x<6.7;x+=.52)poly([[x,front+.002,.10],[x+.19,front+.002,.10],[x+.44,front+.002,.34],[x+.25,front+.002,.34]],'#c7a158');
 line3([.06,front,.38],[6.94,front,.38],'#f0d6a5',1.6);
 // Raised lip is an actual solid rail before the pay-out edge.
 box(.03,6.97,6.89,7.10,0,.13,['#3c2b20','#6c5130','#8a6b3a','#baa171']);line3([.05,7.11,.14],[6.95,7.11,.14],'#f2cf8c',2);
 // Drop shadow and 3D disc tokens (sorted back-to-front).
 const rendered=visibleCoins.slice().sort((a,b)=>(a[3]||0)-(b[3]||0)||a[2]-b[2]);
 for(const c of rendered){const x=c[1],y=c[2],level=c[3]||0,lip=y>=6.78&&y<7.25?.12*Math.min(1,(y-6.78)/.16):.025,z=lip+level*.118;if(y>=7.23)continue;const angle=c[0]*2.39996,tilt=level>0?.035+Math.sin(c[0]*3)*.022:y>6.85?.033:.004;const p=projection(x+.04,y+.06,Math.max(.02,z-.105));const q=projection(x+.46,y,z);ctx.beginPath();ctx.ellipse(p[0],p[1],Math.abs(q[0]-p[0]),Math.max(3,Math.abs(q[0]-p[0])*.4),0,0,Math.PI*2);ctx.fillStyle=level?'#0009':'#0005';ctx.fill();disk(x,y,z,.445,.112,tilt,angle)}
 if(pegBall){const p=pegBall;if(p.z>.25){const k=projection(p.x,.16,p.z);const rad=projection(p.x+.22,.16,p.z)[0]-k[0];const gg=ctx.createRadialGradient(k[0]-rad*.3,k[1]-rad*.4,1,k[0],k[1],rad);gg.addColorStop(0,'#ffeea3');gg.addColorStop(.5,'#e3b75d');gg.addColorStop(1,'#8f5b23');ctx.beginPath();ctx.ellipse(k[0],k[1],rad,rad*.85,0,0,Math.PI*2);ctx.fillStyle=gg;ctx.fill();ctx.strokeStyle='#f8d381';ctx.stroke()}else disk(p.x,p.y,p.z,.445,.105)}
 // Return tray, visible through cabinet opening.
 box(-.18,7.18,7.28,8.17,-.61,-.50,['#131714','#3c3226','#4d3b28','#161917']);
 box(-.27,7.27,8.15,8.33,-.61,-.15,['#22221c','#3f3326','#52412e','#98784f']);
 poly([[.65,8.335,-.53],[6.35,8.335,-.53],[6.35,8.335,-.25],[.65,8.335,-.25]],'#0a0e0c','#ad8b54',1.5);
 boardText('T O K E N   R E T U R N',3.5,8.34,-.39,13,'#e4bb77');
 for(const f of falling)disk(f.x,f.y,f.z,.445,.105,f.tilt||0,f.angle||0);
 // Upper glass light flare and corner fittings.
 line3([-.45,0,5.32],[7.45,0,5.32],'#e5c17f88',5);
 ctx.fillStyle='#fff5dc08';ctx.beginPath();ctx.moveTo(120,63);ctx.lineTo(170,63);ctx.lineTo(610,685);ctx.lineTo(567,685);ctx.closePath();ctx.fill();
}
function unlock(){if(!sound)return;try{if(!audio)audio=new (window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume().catch(()=>{})}catch{}}
function ping(freq=740,duration=.08,gain=.035){if(!sound||!audio||audio.state!=='running')return;try{const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();o.type='triangle';o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(freq*.57,t+duration);g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.connect(g);g.connect(audio.destination);o.start(t);o.stop(t+duration)}catch{}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function stopIdle(){if(idleRaf)cancelAnimationFrame(idleRaf);idleRaf=0;idleLast=0}
function startIdle(){if(idleRaf||!entered||document.hidden)return;const start=performance.now();const step=now=>{if(!entered||document.hidden){idleRaf=0;return}if(now-idleLast>=40){if(!busy){const maxTravel=Math.max(.1,Math.min(1.95,...visibleCoins.map(c=>c[2]-.46)));const phase=(now-start)%3000/3000;plate=.1+(maxTravel-.1)*(.5-.5*Math.cos(phase*Math.PI*2))}if(!raf)render();idleLast=now}idleRaf=requestAnimationFrame(step)};idleRaf=requestAnimationFrame(step)}
function canQueue(){return entered&&!!state&&!document.hidden&&!state.bonus&&(!busy||activeKind==='drop')&&dropQueue.length<5&&state.credits>dropQueue.length+(busy&&activeKind==='drop'&&!confirmedInFlight?1:0)}
function controls(){if(entered)startIdle();else stopIdle();const valid=entered&&!!state&&!busy&&!document.hidden;$('aim').disabled=true;$('drop').disabled=!canQueue();$('spin').disabled=!valid||!state?.spins||!!state?.bonus||dropQueue.length>0;$('enter').disabled=busy||dropQueue.length>0;text('queued',dropQueue.length?dropQueue.length+' queued':'');$('enter').textContent=entered?'Leave table':'Enter table';$('inactive').hidden=entered;document.querySelector('.machine').classList.toggle('active',entered);text('machineState',entered?'ACTIVE':'STANDBY')}
function stats(){if(!state)return;text('balance',Number(state.credits).toLocaleString());text('spent',state.spent||0);text('collected',state.collected||0);text('bonus',state.bonus||0);text('spinCount',state.spins||0);text('bedCount',(state.coins?.length||0)+' coins on table');controls()}
async function rpc(action,payload={}){const {data,error}=await client.rpc('nl_coin_pusher',{action,payload});if(error)throw error;return data}
function setState(s){state=s;visibleCoins=s.coins||[];stats();render()}
function showToast(s){clearTimeout(toastTimer);text('toast',s);$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,1500)}
function mixFrames(a,b,t){const map=new Map(a.map(c=>[c[0],c]));return b.map(c=>{const prior=map.get(c[0])||c;return [c[0],prior[1]+(c[1]-prior[1])*t,prior[2]+(c[2]-prior[2])*t,(prior[3]||0)+((c[3]||0)-(prior[3]||0))*t]})}
function animation(run,ms){return new Promise(resolve=>{const start=performance.now();let last=0;const step=now=>{if(!entered||document.hidden){raf=0;resolve();return}const t=Math.min(1,(now-start)/ms);if(now-last>=31||t===1){run(t);render();last=now}if(t<1)raf=requestAnimationFrame(step);else{raf=0;resolve()}};raf=requestAnimationFrame(step)})}
async function animateDrop(before,after){const e=after.event;if(!e||e.kind!=='drop')return;let finalX=e.x;const paid=e.paid, path=e.path?.length?e.path:[finalX,finalX];let clink=-1;
 await animation(t=>{const f=t*(path.length-1),i=Math.min(path.length-2,Math.floor(f)),frac=f-i;pegBall={x:path[i]+(path[i+1]-path[i])*frac,y:.1,z:4.4-4.2*t};if(i!==clink){clink=i;ping(730+i*70,.06,.025)}},reduced?85:paid?235:125);pegBall=null;
 const start=[...before,[e.id,finalX,.63,0]],frames=[start,...(e.frames||[])];ping(190,.25,.018);
 await animation(t=>{const f=t*(frames.length-1),i=Math.min(frames.length-2,Math.floor(f));plate=.1+1.85*t;visibleCoins=mixFrames(frames[i],frames[i+1],f-i)},reduced?95:paid?295:190);
 const finalFrame=frames.at(-1),ids=new Set(e.fall||[]);falling=finalFrame.filter(c=>ids.has(c[0])).map(c=>({x:c[1],y:Math.max(7.12,c[2]),z:.1+(c[3]||0)*.118,angle:c[0]*2.39996}));visibleCoins=after.coins;let startFalls=falling.map(c=>({...c}));
 await animation(t=>{plate=1.95-1.85*t;falling=startFalls.map((c,i)=>({x:c.x+Math.sin(i)*.12*t,y:c.y+.42*t,z:c.z-.72*t*t,tilt:.20*Math.sin(t*Math.PI),angle:c.angle+3*t}));},reduced?65:paid?155:105);plate=.1;falling=[];ping(e.award?1120:310,e.award?.13:.06,.035);
 if(e.award)showToast('+'+e.award+' TOKENS');else if(e.spin_earned)showToast('BONUS SPIN');render();
}
async function animateSpin(after){const e=after.event;const nodes=[...$('reels').children];const chars=Object.values(glyph);nodes.forEach(n=>n.classList.add('rolling'));const timer=setInterval(()=>nodes.forEach((n,i)=>{if(n.classList.contains('rolling'))n.textContent=chars[Math.floor(Math.random()*chars.length)]}),90);
 try{for(let i=0;i<3;i++){await sleep(reduced?150:i===0?650:430);nodes[i].textContent=glyph[e.reels[i]];nodes[i].classList.remove('rolling');ping(470+i*120,.12)}}finally{clearInterval(timer);nodes.forEach((n,i)=>{n.textContent=glyph[e.reels[i]];n.classList.remove('rolling')})}
 if(e.reward){showToast(e.reward+' FREE DROPS');status('Triple match! '+e.reward+' free tokens are dropping onto the table.');ping(1180,.3,.06)}else status('No triple match. Keep your next bonus spin for later.');
}
function scheduleNext(){clearTimeout(autoTimer);if(!entered||busy||document.hidden||!state)return;if(state.bonus>0){autoTimer=setTimeout(()=>act('bonus'),100);return}if(dropQueue.length){const x=dropQueue.shift();act('drop',x)}}
function queueDrop(){if(!canQueue())return;unlock();updateAim();dropQueue.push(Number(aim.toFixed(2)));ping(920,.045,.022);controls();if(busy){status('Token queued · '+dropQueue.length+' waiting');return}scheduleNext()}
async function act(action,dropX=aim){if(!entered||busy||document.hidden||!state)return;unlock();busy=true;activeKind=action;confirmedInFlight=false;controls();const old=visibleCoins.slice(),generation=epoch,v=state.version;plate=.1;status(action==='spin'?'Spinning the bonus reels…':action==='bonus'?'Dropping free bonus token…':'Token released · '+(dropQueue.length?dropQueue.length+' queued':'pusher advancing'));
 try{if(action==='drop'){pegBall={x:dropX,y:.1,z:4.4};render();ping(550,.04,.028)}
 const next=await rpc(action,{version:v,x:dropX});if(generation!==epoch)return;
 // Update confirmed balance immediately. The cabinet animation is presentation only.
 const advanced=next.version>v;state=next;confirmedInFlight=true;stats();
 if(advanced){if(action==='spin')await animateSpin(next);else await animateDrop(old,next)}
 if(generation!==epoch)return;pegBall=null;setState(next);
 if(action!=='spin'){const e=next.event;status((e?.award?'Returned '+e.award+' token'+(e.award===1?'':'s')+'. ':'')+(e?.spin_earned?'Center gate: bonus spin earned.':next.bonus?'Free drops remaining: '+next.bonus+'.':dropQueue.length?dropQueue.length+' queued.':'Time your next drop.'))}
 }catch(e){pegBall=null;dropQueue=[];status(e.message||'Cabinet disconnected.');try{const next=await rpc('status');if(generation===epoch)setState(next)}catch{}}
 finally{if(generation===epoch){busy=false;activeKind=null;confirmedInFlight=false;controls();scheduleNext()}}
}
async function toggleEnter(){if(busy||!account)return;unlock();busy=true;controls();clearTimeout(autoTimer);dropQueue=[];try{if(entered){entered=false;plate=.1;const s=await rpc('leave');setState(s);status('Table paused. Your coins are saved.')}else{const s=await rpc('enter');sweepStart=performance.now();entered=true;setState(s);status('Cabinet active. Time your drop with the moving chute.')}}catch(e){status(e.message||'Unable to connect to cabinet.')}finally{busy=false;controls();scheduleNext()}}
$('enter').onclick=toggleEnter;$('drop').onclick=queueDrop;$('spin').onclick=()=>act('spin');
$('sound').onclick=()=>{sound=!sound;try{localStorage.setItem('nlSound',String(sound))}catch{}text('sound','Sound: '+(sound?'on':'off'));unlock()};
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(autoTimer);stopIdle();dropQueue=[]}else{render();controls();scheduleNext()}});
document.addEventListener('keydown',e=>{if(e.code==='Space'&&entered&&!e.repeat&&!['BUTTON','INPUT','A'].includes(document.activeElement?.tagName)){e.preventDefault();queueDrop()}});
function deny(message){account=null;entered=false;dropQueue=[];++epoch;clearTimeout(autoTimer);stopIdle();$('cabinet').hidden=true;$('headerBalance').hidden=true;$('gate').hidden=false;$('gate').querySelector('h1').textContent='Cabinet unavailable';text('gateText',message)}
async function boot(){text('sound','Sound: '+(sound?'on':'off'));if(!window.supabase||!window.NO_LUCK_CONFIG){deny('Connection library is unavailable. Refresh to try again.');return}
 client=window.supabase.createClient(window.NO_LUCK_CONFIG.url,window.NO_LUCK_CONFIG.key);const {data,error}=await client.auth.getSession();if(error||!data.session){deny('Sign in to your NO LUCK account first.');return}
 try{const s=await rpc('status');account=data.session.user.id;state=s;entered=false;setState(s);$('gate').hidden=true;$('cabinet').hidden=false;$('headerBalance').hidden=false;controls();render();client.auth.onAuthStateChange((_evt,session)=>{if(session?.user?.id!==account)deny('Your account has changed. Return to the arcade.')})}
 catch{deny('This private beta is not available to your account.')}
}
boot().catch(()=>deny('Unable to connect to the cabinet.'));
