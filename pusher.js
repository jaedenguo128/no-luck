'use strict';
const $=id=>document.getElementById(id), canvas=$('view'), ctx=canvas.getContext('2d');
const W=900,H=820, glyph={skull:'☠',diamond:'◆',crown:'♛',seven:'7',black:'✦'};
let client,account=null,state=null,entered=false,busy=false,aim=3.5,visibleCoins=[],plate=.1,pegBall=null,falling=[],raf=0,idleRaf=0,idleLast=0,autoTimer=0,toastTimer=0,epoch=0,audio=null,sound=true;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
try{sound=localStorage.getItem('nlSound')!=='false'}catch{}
function text(id,s){$(id).textContent=s}
function status(s){text('status',s)}
function projection(x,y,z){const dy=y-15,dz=z-10.5,depth=-.83*dy-.55*dz,up=-.55*dy+.83*dz;return [450+1000*(x-3.5)/depth,340-1000*up/depth]}
function path(points){ctx.beginPath();points.forEach((p,i)=>{const q=projection(...p);if(i===0)ctx.moveTo(...q);else ctx.lineTo(...q)});ctx.closePath()}
function poly(points,fill,stroke,line=1){path(points);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke()}}
function line3(a,b,color,width=1){const p=projection(...a),q=projection(...b);ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(...q);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()}
function box(x1,x2,y1,y2,z1,z2,colors){poly([[x1,y1,z1],[x2,y1,z1],[x2,y2,z1],[x1,y2,z1]],colors[0]);poly([[x2,y1,z1],[x2,y2,z1],[x2,y2,z2],[x2,y1,z2]],colors[1]);poly([[x1,y1,z1],[x1,y2,z1],[x1,y2,z2],[x1,y1,z2]],colors[1]);poly([[x1,y2,z1],[x2,y2,z1],[x2,y2,z2],[x1,y2,z2]],colors[2], '#0b0c0c');poly([[x1,y1,z2],[x2,y1,z2],[x2,y2,z2],[x1,y2,z2]],colors[3],'#645139')}
function disk(x,y,z,r,thick,shine=1){const n=20,ring=(h,rr=r)=>Array.from({length:n},(_,i)=>[x+Math.cos(i*Math.PI*2/n)*rr,y+Math.sin(i*Math.PI*2/n)*rr,h]);const bot=ring(z),top=ring(z+thick);
 for(let i=0;i<n;i++){const j=(i+1)%n;if(Math.sin((i+.5)*Math.PI*2/n)<-.05)continue;poly([bot[i],bot[j],top[j],top[i]],i%2?'#80612b':'#9d743a','#65431c',.55)}
 const [cx,cy]=projection(x,y,z+thick),[ex,ey]=projection(x+r,y,z+thick),rad=Math.abs(ex-cx);const g=ctx.createLinearGradient(cx-rad,cy-rad,cx+rad,cy+rad);g.addColorStop(0,'#ffe5a3');g.addColorStop(.32,'#c08c42');g.addColorStop(.53,'#f1cf78');g.addColorStop(1,'#8e602d');
 poly(top,g,'#f0c679',1);poly(ring(z+thick+.002,r*.75),'#b98842','#6e4b22',.8);poly(ring(z+thick+.004,r*.58),'#d9b161','#f6d58b',.5);
 if(rad>13){ctx.save();ctx.translate(cx,cy);ctx.scale(1,.55);ctx.fillStyle='#7d572a';ctx.font='800 '+Math.max(9,rad*.73)+'px Georgia';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('NL',0,0);ctx.restore()}
}
function boardText(label,x,y,z,size,color='#d9b273'){const p=projection(x,y,z);ctx.font='900 '+size+'px monospace';ctx.textAlign='center';ctx.fillStyle=color;ctx.textBaseline='middle';ctx.fillText(label,...p)}
function render(){ctx.clearRect(0,0,W,H);let g=ctx.createRadialGradient(450,180,60,450,420,650);g.addColorStop(0,'#3b3025');g.addColorStop(.55,'#171a18');g.addColorStop(1,'#060809');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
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
 box(aim-.25,aim+.25,.06,.38,4.45,4.78,['#211b16','#664c30','#916431','#d0a76a']);
 line3([aim,.21,4.39],[aim,.21,4.12],'#e5bc75',1.5);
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
 // Mechanical pusher. Its front face physically moves against the coin bed.
 box(.04,6.96,.03,plate,.05,.39,['#31291f','#4d3d2c','#83734e','#a5946e']);
 const front=plate+.005;poly([[.06,front,.10],[6.94,front,.10],[6.94,front,.34],[.06,front,.34]],'#252823','#947c51');
 for(let x=.15;x<6.7;x+=.52)poly([[x,front+.002,.10],[x+.19,front+.002,.10],[x+.44,front+.002,.34],[x+.25,front+.002,.34]],'#c7a158');
 line3([.06,front,.38],[6.94,front,.38],'#f0d6a5',1.6);
 // Raised lip is an actual solid rail before the pay-out edge.
 box(.03,6.97,6.89,7.10,0,.13,['#3c2b20','#6c5130','#8a6b3a','#baa171']);line3([.05,7.11,.14],[6.95,7.11,.14],'#f2cf8c',2);
 // Drop shadow and 3D disc tokens (sorted back-to-front).
 const rendered=visibleCoins.slice().sort((a,b)=>a[2]-b[2]);
 for(const c of rendered){const x=c[1],y=c[2],z=y>=6.78&&y<7.25?.12:.025;if(y>=7.23)continue;const p=projection(x+.04,y+.06,z);const q=projection(x+.46,y,z);ctx.beginPath();ctx.ellipse(p[0],p[1],Math.abs(q[0]-p[0]),Math.max(3,Math.abs(q[0]-p[0])*.4),0,0,Math.PI*2);ctx.fillStyle='#0006';ctx.fill();disk(x,y,z,.445,.105)}
 if(pegBall){const p=pegBall;if(p.z>.25){const k=projection(p.x,.16,p.z);const rad=projection(p.x+.22,.16,p.z)[0]-k[0];const gg=ctx.createRadialGradient(k[0]-rad*.3,k[1]-rad*.4,1,k[0],k[1],rad);gg.addColorStop(0,'#ffeea3');gg.addColorStop(.5,'#e3b75d');gg.addColorStop(1,'#8f5b23');ctx.beginPath();ctx.ellipse(k[0],k[1],rad,rad*.85,0,0,Math.PI*2);ctx.fillStyle=gg;ctx.fill();ctx.strokeStyle='#f8d381';ctx.stroke()}else disk(p.x,p.y,p.z,.445,.105)}
 // Return tray, visible through cabinet opening.
 box(-.18,7.18,7.28,8.17,-.61,-.50,['#131714','#3c3226','#4d3b28','#161917']);
 box(-.27,7.27,8.15,8.33,-.61,-.15,['#22221c','#3f3326','#52412e','#98784f']);
 poly([[.65,8.335,-.53],[6.35,8.335,-.53],[6.35,8.335,-.25],[.65,8.335,-.25]],'#0a0e0c','#ad8b54',1.5);
 boardText('T O K E N   R E T U R N',3.5,8.34,-.39,13,'#e4bb77');
 for(const f of falling)disk(f.x,f.y,f.z,.445,.10);
 // Upper glass light flare and corner fittings.
 line3([-.45,0,5.32],[7.45,0,5.32],'#e5c17f88',5);
 ctx.fillStyle='#fff5dc08';ctx.beginPath();ctx.moveTo(120,63);ctx.lineTo(170,63);ctx.lineTo(610,685);ctx.lineTo(567,685);ctx.closePath();ctx.fill();
}
function unlock(){if(!sound)return;try{if(!audio)audio=new (window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume().catch(()=>{})}catch{}}
function ping(freq=740,duration=.08,gain=.035){if(!sound||!audio||audio.state!=='running')return;try{const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();o.type='triangle';o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(freq*.57,t+duration);g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.connect(g);g.connect(audio.destination);o.start(t);o.stop(t+duration)}catch{}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function stopIdle(){if(idleRaf)cancelAnimationFrame(idleRaf);idleRaf=0;idleLast=0}
function startIdle(){if(idleRaf||!entered||busy||document.hidden||reduced)return;const start=performance.now(),maxTravel=Math.max(.1,Math.min(1.95,...visibleCoins.map(c=>c[2]-.46)));const step=now=>{if(!entered||busy||document.hidden){idleRaf=0;return}if(now-idleLast>=48){const phase=(now-start)%3000/3000;plate=.1+(maxTravel-.1)*(.5-.5*Math.cos(phase*Math.PI*2));render();idleLast=now}idleRaf=requestAnimationFrame(step)};idleRaf=requestAnimationFrame(step)}
function controls(){if(entered&&!busy)startIdle();else stopIdle();const valid=entered&&!!state&&!busy&&!document.hidden;$('aim').disabled=!valid||!!state?.bonus;$('drop').disabled=!valid||!state?.credits||!!state?.bonus;$('spin').disabled=!valid||!state?.spins||!!state?.bonus;$('enter').disabled=busy;$('enter').textContent=entered?'Leave table':'Enter table';$('inactive').hidden=entered;document.querySelector('.machine').classList.toggle('active',entered);text('machineState',entered?'ACTIVE':'STANDBY')}
function stats(){if(!state)return;text('balance',Number(state.credits).toLocaleString());text('spent',state.spent||0);text('collected',state.collected||0);text('bonus',state.bonus||0);text('spinCount',state.spins||0);text('bedCount',(state.coins?.length||0)+' coins on table');controls()}
async function rpc(action,payload={}){const {data,error}=await client.rpc('nl_coin_pusher',{action,payload});if(error)throw error;return data}
function setState(s){state=s;visibleCoins=s.coins||[];stats();render()}
function showToast(s){clearTimeout(toastTimer);text('toast',s);$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,1500)}
function mixFrames(a,b,t){const map=new Map(a.map(c=>[c[0],c]));return b.map(c=>{const prior=map.get(c[0])||c;return [c[0],prior[1]+(c[1]-prior[1])*t,prior[2]+(c[2]-prior[2])*t]})}
function animation(run,ms){return new Promise(resolve=>{const start=performance.now();const step=now=>{if(!entered||document.hidden){resolve();return}const t=Math.min(1,(now-start)/ms);run(t);render();if(t<1)raf=requestAnimationFrame(step);else{raf=0;resolve()}};raf=requestAnimationFrame(step)})}
async function animateDrop(before,after){const e=after.event;if(!e||e.kind!=='drop')return;let finalX=e.x;const paid=e.paid, path=e.path?.length?e.path:[finalX,finalX];let clink=-1;
 await animation(t=>{const f=t*(path.length-1),i=Math.min(path.length-2,Math.floor(f)),frac=f-i;pegBall={x:path[i]+(path[i+1]-path[i])*frac,y:.1,z:4.4-4.2*t};if(i!==clink){clink=i;ping(730+i*70,.06,.025)}},reduced?180:paid?620:280);pegBall=null;
 const start=[...before,[e.id,finalX,.63]],frames=[start,...(e.frames||[])];ping(190,.25,.018);
 await animation(t=>{const f=t*(frames.length-1),i=Math.min(frames.length-2,Math.floor(f));plate=.1+1.85*t;visibleCoins=mixFrames(frames[i],frames[i+1],f-i)},reduced?200:paid?680:480);
 const finalFrame=frames.at(-1),ids=new Set(e.fall||[]);falling=finalFrame.filter(c=>ids.has(c[0])).map(c=>({x:c[1],y:Math.max(7.12,c[2]),z:.1}));visibleCoins=after.coins;let startFalls=falling.map(c=>({...c}));
 await animation(t=>{plate=1.95-1.85*t;falling=startFalls.map((c,i)=>({x:c.x+Math.sin(i)*.12*t,y:c.y+.42*t,z:.1-.60*t*t}));},reduced?140:paid?480:300);plate=.1;falling=[];ping(e.award?1120:310,e.award?.13:.06,.035);
 if(e.award)showToast('+'+e.award+' TOKENS');else if(e.spin_earned)showToast('BONUS SPIN');render();
}
async function animateSpin(after){const e=after.event;const nodes=[...$('reels').children];const chars=Object.values(glyph);nodes.forEach(n=>n.classList.add('rolling'));const timer=setInterval(()=>nodes.forEach((n,i)=>{if(n.classList.contains('rolling'))n.textContent=chars[Math.floor(Math.random()*chars.length)]}),90);
 try{for(let i=0;i<3;i++){await sleep(reduced?150:i===0?650:430);nodes[i].textContent=glyph[e.reels[i]];nodes[i].classList.remove('rolling');ping(470+i*120,.12)}}finally{clearInterval(timer);nodes.forEach((n,i)=>{n.textContent=glyph[e.reels[i]];n.classList.remove('rolling')})}
 if(e.reward){showToast(e.reward+' FREE DROPS');status('Triple match! '+e.reward+' free tokens are dropping onto the table.');ping(1180,.3,.06)}else status('No triple match. Keep your next bonus spin for later.');
}
function scheduleBonus(){clearTimeout(autoTimer);if(entered&&!busy&&state?.bonus>0&&!document.hidden)autoTimer=setTimeout(()=>act('bonus'),240)}
async function act(action){if(!entered||busy||document.hidden||!state)return;unlock();busy=true;controls();const old=visibleCoins.slice(),generation=epoch,v=state.version;plate=.1;status(action==='spin'?'Spinning the bonus reels…':action==='bonus'?'Dropping free bonus token…':'Token released. Pusher advancing…');
 try{const next=await rpc(action,{version:v,x:aim});if(generation!==epoch)return;
 if(next.version>v){if(action==='spin')await animateSpin(next);else await animateDrop(old,next)}
 if(generation!==epoch)return;setState(next);
 if(action!=='spin'){const e=next.event;status((e?.award?'Returned '+e.award+' token'+(e.award===1?'':'s')+'. ':'No tokens cleared the lip this cycle. ')+(e?.spin_earned?'Center gate: bonus spin earned.':next.bonus?'Free drops remaining: '+next.bonus+'.':'Aim and drop again.'))}
 }catch(e){status(e.message||'Cabinet disconnected.');try{const next=await rpc('status');if(generation===epoch)setState(next)}catch{}}
 finally{if(generation===epoch){busy=false;controls();scheduleBonus()}}
}
async function toggleEnter(){if(busy||!account)return;unlock();busy=true;controls();clearTimeout(autoTimer);try{if(entered){entered=false;plate=.1;const s=await rpc('leave');setState(s);status('Table paused. Your coins are saved.')}else{const s=await rpc('enter');entered=true;setState(s);status('Cabinet active. Select a lane and drop a token.')}}catch(e){status(e.message||'Unable to connect to cabinet.')}finally{busy=false;controls();scheduleBonus()}}
$('enter').onclick=toggleEnter;$('drop').onclick=()=>act('drop');$('spin').onclick=()=>act('spin');$('aim').oninput=()=>{aim=Number($('aim').value);text('aimValue',aim<2.75?'LEFT':aim>4.25?'RIGHT':'CENTER');render()};
canvas.addEventListener('pointerdown',e=>{if(!entered||busy||state?.bonus)return;const rect=canvas.getBoundingClientRect(),screen=(e.clientX-rect.left)/rect.width*W;const center=projection(3.5,.17,4.64)[0],unit=projection(4.5,.17,4.64)[0]-center;aim=Math.max(.45,Math.min(6.55,3.5+(screen-center)/unit));$('aim').value=aim;$('aim').oninput()});
$('sound').onclick=()=>{sound=!sound;try{localStorage.setItem('nlSound',String(sound))}catch{}text('sound','Sound: '+(sound?'on':'off'));unlock()};
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(autoTimer);stopIdle()}else{render();controls();scheduleBonus()}});
document.addEventListener('keydown',e=>{if(e.code==='Space'&&entered&&!busy&&!['BUTTON','INPUT','A'].includes(document.activeElement?.tagName)){e.preventDefault();act('drop')}});
function deny(message){account=null;entered=false;++epoch;clearTimeout(autoTimer);stopIdle();$('cabinet').hidden=true;$('headerBalance').hidden=true;$('gate').hidden=false;$('gate').querySelector('h1').textContent='Cabinet unavailable';text('gateText',message)}
async function boot(){text('sound','Sound: '+(sound?'on':'off'));if(!window.supabase||!window.NO_LUCK_CONFIG){deny('Connection library is unavailable. Refresh to try again.');return}
 client=window.supabase.createClient(window.NO_LUCK_CONFIG.url,window.NO_LUCK_CONFIG.key);const {data,error}=await client.auth.getSession();if(error||!data.session){deny('Sign in to your NO LUCK account first.');return}
 try{const s=await rpc('status');account=data.session.user.id;state=s;entered=false;setState(s);$('gate').hidden=true;$('cabinet').hidden=false;$('headerBalance').hidden=false;controls();render();client.auth.onAuthStateChange((_evt,session)=>{if(session?.user?.id!==account)deny('Your account has changed. Return to the arcade.')})}
 catch{deny('This private beta is not available to your account.')}
}
boot().catch(()=>deny('Unable to connect to the cabinet.'));
