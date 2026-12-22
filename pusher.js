'use strict';
const $=id=>document.getElementById(id), canvas=$('view'); let ctx=canvas.getContext('2d'),baseCanvas=null;
const W=900,H=820, glyph={skull:'☠',diamond:'◆',crown:'♛',seven:'7',black:'✦'};
let client,account=null,state=null,entered=false,busy=false,aim=3.5,visibleCoins=[],plate=.1,pegBall=null,falling=[],raf=0,idleRaf=0,idleLast=0,autoTimer=0,toastTimer=0,epoch=0,audio=null,sound=true,sweepStart=0,dropQueue=[],activeKind=null,confirmedInFlight=false,queuedTimer=0,gateGlow=null,pegSpark=null,motorStart=0,clockOffset=0,pollTimer=0,polling=false,requestSerial=0;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
try{sound=localStorage.getItem('nlSound')!=='false'}catch{}
function text(id,s){$(id).textContent=s}
function status(s){text('status',s)}
function projection(x,y,z){const dy=y-15,dz=z-10.5,depth=-.83*dy-.55*dz,up=-.55*dy+.83*dz;return [450+1000*(x-3.5)/depth,340-1000*up/depth]}
function path(points){ctx.beginPath();points.forEach((p,i)=>{const q=projection(...p);if(i===0)ctx.moveTo(...q);else ctx.lineTo(...q)});ctx.closePath()}
function poly(points,fill,stroke,line=1){path(points);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke()}}
function line3(a,b,color,width=1){const p=projection(...a),q=projection(...b);ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(...q);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()}
function box(x1,x2,y1,y2,z1,z2,colors){poly([[x1,y1,z1],[x2,y1,z1],[x2,y2,z1],[x1,y2,z1]],colors[0]);poly([[x2,y1,z1],[x2,y2,z1],[x2,y2,z2],[x2,y1,z2]],colors[1]);poly([[x1,y1,z1],[x1,y2,z1],[x1,y2,z2],[x1,y1,z2]],colors[1]);poly([[x1,y2,z1],[x2,y2,z1],[x2,y2,z2],[x1,y2,z2]],colors[2], '#0b0c0c');poly([[x1,y1,z2],[x2,y1,z2],[x2,y2,z2],[x1,y2,z2]],colors[3],'#645139')}
function disk(x,y,z,r,thick,tilt=0,angle=0){const n=16,ring=(h,rr=r)=>Array.from({length:n},(_,i)=>{const a=i*Math.PI*2/n;return [x+Math.cos(a)*rr,y+Math.sin(a)*rr,h+Math.cos(a+angle)*tilt*(rr/r)]});const bot=ring(z),top=ring(z+thick);
 for(let i=0;i<n;i++){const j=(i+1)%n;if(Math.sin((i+.5)*Math.PI*2/n)<-.05)continue;poly([bot[i],bot[j],top[j],top[i]],i%2?'#8f682c':'#bd8b43','#694419',.65)}
 const [cx,cy]=projection(x,y,z+thick),[ex,ey]=projection(x+r,y,z+thick),rad=Math.abs(ex-cx);const g=ctx.createLinearGradient(cx-rad,cy-rad,cx+rad,cy+rad);g.addColorStop(0,'#fff0b4');g.addColorStop(.19,'#edd18c');g.addColorStop(.35,'#9c642a');g.addColorStop(.62,'#e9bd63');g.addColorStop(.84,'#ffdf94');g.addColorStop(1,'#7c4d21');
 poly(top,g,'#f7d897',1.1);poly(ring(z+thick+.002,r*.86),'#c59c57','#a26e34',.8);poly(ring(z+thick+.004,r*.72),'#e1bb6e','#ffdf98',.65);poly(ring(z+thick+.006,r*.60),'#be8e49','#8b602d',.55);
 if(rad>12){ctx.save();ctx.translate(cx,cy);ctx.rotate(angle*.30);ctx.scale(1,.55);ctx.fillStyle='#795022';ctx.font='800 '+Math.max(9,rad*.73)+'px Georgia';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('NL',0,0);ctx.restore()}
}
function boardText(label,x,y,z,size,color='#d9b273'){const p=projection(x,y,z);ctx.font='900 '+size+'px monospace';ctx.textAlign='center';ctx.fillStyle=color;ctx.textBaseline='middle';ctx.fillText(label,...p)}
const gates=[0,1.45,2.15,2.95,4.05,4.85,5.55,7],gateLabels=['▼','+1','▼','SPIN','▼','+1','▼'];
function boardGear(x,z,r,teeth=12){const ring=(radius,offset=0)=>Array.from({length:teeth*4},(_,i)=>{const angle=i*Math.PI*2/(teeth*4)+offset,rr=radius*(i%4===1||i%4===2?1:.82);return [x+Math.cos(angle)*rr,.025,z+Math.sin(angle)*rr]});poly(ring(r),'#37413b','#876e45',1);poly(ring(r*.73,.1),'#1b2827','#5d654c',1);const p=projection(x,.03,z),q=projection(x+r*.46,.03,z),R=Math.abs(q[0]-p[0]);ctx.beginPath();ctx.arc(...p,R,0,Math.PI*2);ctx.fillStyle='#141d1c';ctx.fill();ctx.strokeStyle='#806b48';ctx.lineWidth=2;ctx.stroke();for(let i=0;i<6;i++){const t=i*Math.PI/3;const p2=projection(x+Math.cos(t)*r*.58,.035,z+Math.sin(t)*r*.58);ctx.beginPath();ctx.arc(...p2,2.2,0,Math.PI*2);ctx.fillStyle='#b59b64';ctx.fill()}}
function boardLight(x,z,color,r=4){const p=projection(x,.07,z),g=ctx.createRadialGradient(p[0],p[1],0,p[0],p[1],r*3);g.addColorStop(0,color);g.addColorStop(.3,color+'66');g.addColorStop(1,color+'00');ctx.fillStyle=g;ctx.beginPath();ctx.arc(...p,r*3,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(...p,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#171b19';ctx.lineWidth=1;ctx.stroke()}
function gateIndex(x){for(let i=0;i<gates.length-1;i++)if(x<gates[i+1]||(i===3&&x===4.05)||(i===4&&x===4.85)||(i===5&&x===5.55))return i;return 6}
function renderBase(){ctx.clearRect(0,0,W,H);let g=ctx.createRadialGradient(450,180,60,450,420,650);g.addColorStop(0,'#43412d');g.addColorStop(.4,'#1b2927');g.addColorStop(.75,'#121b1a');g.addColorStop(1,'#07090a');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
 // Distant machine room: ribbed side walls, industrial conduits and soft illumination.
 for(let k=0;k<7;k++){const x=18+k*27;ctx.fillStyle=k%2?'#20312d77':'#101a18aa';ctx.fillRect(x,0,13,690);ctx.fillRect(W-x-13,0,13,690)}
 for(let side of [0,1]){const x=side?W-54:54;ctx.strokeStyle='#9d76494a';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(x,34);ctx.lineTo(x,274);ctx.lineTo(x+(side?-38:38),330);ctx.lineTo(x+(side?-38:38),690);ctx.stroke();ctx.strokeStyle='#2d666455';ctx.lineWidth=2;ctx.stroke()}
 // Rear cabinet: layered iron, engraved panel, illuminated brass trim.
 poly([[-.65,-.18,-.3],[7.65,-.18,-.3],[7.65,-.18,5.55],[-.65,-.18,5.55]],'#121517','#8b734c',3);
 poly([[-.38,-.10,.12],[7.38,-.10,.12],[7.38,-.10,5.33],[-.38,-.10,5.33]],'#25251f','#6f573b',2);
 const pg=ctx.createLinearGradient(260,125,650,360);pg.addColorStop(0,'#193232');pg.addColorStop(.48,'#17211f');pg.addColorStop(1,'#33221c');poly([[.03,0,.57],[6.97,0,.57],[6.97,0,4.95],[.03,0,4.95]],pg,'#b0915d',2);
 // Art-deco machine backing, engraved rails and cog motifs behind the actual pegs.
 poly([[.16,.015,.75],[1.35,.015,.75],[5.2,.015,4.76],[4.37,.015,4.76]],'#9e76451b','#a78a4c50');
 poly([[1.55,.015,.75],[2.22,.015,.75],[6.82,.015,4.36],[6.82,.015,3.81]],'#26666138','#409d8a44');
 for(let k=0;k<3;k++){line3([.15,.027,1.05+k*.20],[1.28,.027,1.05+k*.20],'#b78c5070',2);line3([5.72,.027,1.05+k*.20],[6.85,.027,1.05+k*.20],'#b78c5070',2)}
 boardGear(1.05,3.35,.66,11);boardGear(5.96,3.44,.79,12);boardGear(2.10,1.88,.46,10);boardGear(4.87,1.69,.54,10);
 const shield=[[3.5,.042,3.94],[4.18,.042,3.19],[3.5,.042,2.45],[2.82,.042,3.19]];
 poly(shield,'#102b2b','#ad9259',2);poly([[3.5,.044,3.71],[3.98,.044,3.19],[3.5,.044,2.68],[3.02,.044,3.19]],'#24433c','#609681',1);
 boardText('NL',3.5,.05,3.19,25,'#d1b578');
 for(let z=.95;z<4.7;z+=.43){boardLight(.25,z,'#8c9d78',2.2);boardLight(6.75,z,'#b78b53',2.2)}
 for(let x of [.26,6.74]){for(let z of [.79,4.71]){const p=projection(x,.05,z);ctx.beginPath();ctx.arc(...p,4.5,0,Math.PI*2);ctx.fillStyle='#b3a27b';ctx.fill();ctx.strokeStyle='#5b4a30';ctx.stroke();ctx.beginPath();ctx.moveTo(p[0]-2.8,p[1]);ctx.lineTo(p[0]+2.8,p[1]);ctx.stroke()}}
 for(let k=0;k<9;k++){line3([.12,.03,.65+k*.46],[6.88,.03,.65+k*.46],'#72634422')}
 for(let k=0;k<12;k++){line3([.12+k*.6,.035,.65],[.12+k*.6,.035,4.9],'#72634418')}
 boardText('N O  L U C K',3.5,.06,5.14,21,'#f3d49b');boardText('F O R T U N E   W O R K S',3.5,.05,4.77,10,'#d4b67c');
 for(let row=0;row<6;row++)for(let j=0;j<7;j++){const x=.62+j*.94+(row%2?.22:0);if(x>6.79)continue;const z=4.35-row*.54,p=projection(x,.11,z);ctx.beginPath();ctx.arc(p[0]+1,p[1]+2,5,0,Math.PI*2);ctx.fillStyle='#0009';ctx.fill();let rg=ctx.createRadialGradient(p[0]-2,p[1]-2,0,p[0],p[1],5);rg.addColorStop(0,'#fff2ca');rg.addColorStop(.5,'#bd9862');rg.addColorStop(1,'#5e4624');ctx.fillStyle=rg;ctx.beginPath();ctx.arc(...p,4.5,0,Math.PI*2);ctx.fill()}
 // Seven illuminated, server-mapped lanes. Narrow amber gates award one free drop.
 for(let j=0;j<7;j++){const a=gates[j],b=gates[j+1],center=j===3,extra=j===1||j===5;poly([[a,.10,.20],[b,.10,.20],[b,.10,.86],[a,.10,.86]],center?'#234738':extra?'#594027':'#202925',center?'#83d59b':extra?'#edb75f':'#68553e',center||extra?2:1);boardText(gateLabels[j],(a+b)/2,.12,.64,center?13:extra?13:11,center?'#b3f6c7':extra?'#ffe4a0':'#8d9b83');boardLight((a+b)/2,.78,center?'#65cb98':extra?'#e6ad58':'#637f73',2.7)}
 // Suspended drop rail and aimed chute.
 line3([.30,.17,4.64],[6.7,.17,4.64],'#806d52',7);line3([.30,.20,4.67],[6.7,.20,4.67],'#d4b379',2);

 // Thick sides, platform and the lower return trough.
 box(-.46,7.46,-.12,7.62,-.36,-.06,['#191817','#3e3023','#39291d','#4b3d2c']);
 poly([[0,0,0],[7,0,0],[7,7.23,0],[0,7.23,0]],'#4c4637','#b69a69',2);
 for(let y=.15;y<7.2;y+=.28)line3([.07,y,.002],[6.93,y,.002],'#e9d6aa0c',.8);
 for(let x=.25;x<7;x+=.5)line3([x,.15,.003],[x,7.2,.003],'#08090820',1);
 for(let side=0;side<2;side++){const outline=y=>.24*Math.sin(Math.PI*Math.max(0,Math.min(1,(y-2.75)/4.45)));const pt=(y,z,inner)=>[side?7-(inner?outline(y):-.36):(inner?outline(y):-.36),y,z];for(let y=-.05;y<7.39;y+=.12){const b=Math.min(7.39,y+.12);poly([pt(y,0,true),pt(b,0,true),pt(b,.5,true),pt(y,.5,true)],'#45372a','#665136',.4);poly([pt(y,.5,true),pt(b,.5,true),pt(b,.5,false),pt(y,.5,false)],'#b29a65','#725534',.4)}}
 // Cabinet side glass, reflected edge strips.
 poly([[-.38,0,.55],[-.38,0,4.62],[-.38,7.4,1.08],[-.38,7.4,.55]],'#b8c6be0b','#8b9c8b55',1);
 poly([[7.38,0,.55],[7.38,0,4.62],[7.38,7.4,1.08],[7.38,7.4,.55]],'#9bb5c60b','#8b9c8b55',1);
 line3([-.39,0,4.62],[-.39,7.4,1.08],'#c6bb8e88',3);line3([7.39,0,4.62],[7.39,7.4,1.08],'#c6bb8e88',3);
}
function updateAim(now=performance.now()){if(!state?.active_name)return;const phase=((serverNow()%3000)+3000)%3000/3000;aim=.29+6.42*(phase<.5?phase*2:2-phase*2);}
const MOTOR_PERIOD=5400;
function serverNow(){return Date.now()+clockOffset}
function motorPosition(now=serverNow()){const phase=((now%MOTOR_PERIOD)+MOTOR_PERIOD)%MOTOR_PERIOD/MOTOR_PERIOD;return .1+2.35*(phase<.5?phase*2:2-phase*2)}
function render(){plate=state?.active_name?motorPosition():.1;updateAim();if(!baseCanvas){baseCanvas=document.createElement('canvas');baseCanvas.width=W;baseCanvas.height=H;const main=ctx;ctx=baseCanvas.getContext('2d');renderBase();ctx=main}ctx.clearRect(0,0,W,H);ctx.drawImage(baseCanvas,0,0);
 const now=performance.now();if(entered){for(let j=0;j<7;j++){const a=gates[j],b=gates[j+1],color=j===3?'#83dfb0':j===1||j===5?'#ffbc6b':'#788b7c';if((Math.floor(now/180)+j)%7<2)boardLight((a+b)/2,.78,color,3.2)}}
 if(gateGlow&&now<gateGlow.until){const j=gateGlow.index,a=gates[j],b=gates[j+1],clr=j===3?'#92f2b3':j===1||j===5?'#ffd182':'#b8c8b0';poly([[a,.13,.22],[b,.13,.22],[b,.13,.85],[a,.13,.85]],clr+'55',clr,3);boardText(gateLabels[j],(a+b)/2,.15,.64,13,'#fff2bd')}
 if(pegSpark&&now<pegSpark.until){const p=projection(pegSpark.x,.17,pegSpark.z),t=(pegSpark.until-now)/150;ctx.strokeStyle='#f8d18c'+Math.floor(t*210).toString(16).padStart(2,'0');ctx.lineWidth=1.5;for(let k=0;k<6;k++){const a=k*Math.PI/3,rr=4+(1-t)*13;ctx.beginPath();ctx.moveTo(p[0]+Math.cos(a)*rr,p[1]+Math.sin(a)*rr);ctx.lineTo(p[0]+Math.cos(a)*(rr+5),p[1]+Math.sin(a)*(rr+5));ctx.stroke()}}
 box(aim-.25,aim+.25,.06,.38,4.45,4.78,['#211b16','#664c30','#916431','#d0a76a']);
 line3([aim,.21,4.39],[aim,.21,4.12],'#e5bc75',1.5);
 line3([aim-.19,.392,4.46],[aim+.19,.392,4.46],'#f4c76d',2);
 // Mechanical pusher. Its front face physically moves against the coin bed.
 box(.04,6.96,.03,plate,.05,.39,['#31291f','#4d3d2c','#83734e','#a5946e']);
 const front=plate+.005;poly([[.06,front,.10],[6.94,front,.10],[6.94,front,.34],[.06,front,.34]],'#252823','#947c51');
 for(let x=.15;x<6.7;x+=.52)poly([[x,front+.002,.10],[x+.19,front+.002,.10],[x+.44,front+.002,.34],[x+.25,front+.002,.34]],'#c7a158');
 line3([.06,front,.38],[6.94,front,.38],'#f0d6a5',1.6);
 // Raised lip is an actual solid rail before the pay-out edge.
 poly([[.03,6.76,.02],[6.97,6.76,.02],[6.97,7.04,.19],[.03,7.04,.19]],'#8a6b3a','#c4a46b',1.5);box(.03,6.97,7.04,7.18,0,.19,['#3c2b20','#6c5130','#8a6b3a','#baa171']);line3([.05,7.18,.20],[6.95,7.18,.20],'#f2cf8c',2);
 for(const [a,b] of [[.12,.92],[6.08,6.88]]){poly([[a,4.05,.045],[b,4.05,.045],[b,5.96,.045],[a,5.96,.045]],'#100d0d','#d26e52',2);poly([[a+.07,4.17,.046],[b-.07,4.17,.046],[b-.07,5.84,.046],[a+.07,5.84,.046]],'#050505','#582b24');boardText('×',(a+b)/2,5.02,.06,17,'#e67c65')}
 // Drop shadow and 3D disc tokens (sorted back-to-front).
 const rendered=visibleCoins.slice().sort((a,b)=>(a[3]||0)-(b[3]||0)||a[2]-b[2]);
 for(const c of rendered){const x=c[1],y=c[2],level=c[3]||0,lip=y>=6.76&&y<7.25?.19*Math.min(1,(y-6.76)/.28):.025,z=lip+level*.084;if(y>=7.23)continue;const angle=c[0]*2.39996,tilt=level>0?.026+Math.sin(c[0]*3)*.014:y>6.85?.027:.003;const p=projection(x+.04,y+.06,Math.max(.02,z-.075));const q=projection(x+.30,y,z);ctx.beginPath();ctx.ellipse(p[0],p[1],Math.abs(q[0]-p[0]),Math.max(3,Math.abs(q[0]-p[0])*.4),0,0,Math.PI*2);ctx.fillStyle=level?'#0009':'#0005';ctx.fill();disk(x,y,z,.285,.076,tilt,angle)}
 if(pegBall){const p=pegBall;if(p.z>.25){const k=projection(p.x,.16,p.z);const rad=projection(p.x+.17,.16,p.z)[0]-k[0];const gg=ctx.createRadialGradient(k[0]-rad*.3,k[1]-rad*.4,1,k[0],k[1],rad);gg.addColorStop(0,'#ffeea3');gg.addColorStop(.5,'#e3b75d');gg.addColorStop(1,'#8f5b23');ctx.beginPath();ctx.ellipse(k[0],k[1],rad*Math.max(.42,Math.abs(Math.cos(p.turn||0))),rad*.85,0,0,Math.PI*2);ctx.fillStyle=gg;ctx.fill();ctx.strokeStyle='#f8d381';ctx.stroke()}else disk(p.x,p.y,p.z,.285,.076)}
 // Return tray, visible through cabinet opening.
 box(-.18,7.18,7.28,8.17,-.61,-.50,['#131714','#3c3226','#4d3b28','#161917']);
 box(-.27,7.27,8.15,8.33,-.61,-.15,['#22221c','#3f3326','#52412e','#98784f']);
 poly([[.65,8.335,-.53],[6.35,8.335,-.53],[6.35,8.335,-.25],[.65,8.335,-.25]],'#0a0e0c','#ad8b54',1.5);
 boardText('T O K E N   R E T U R N',3.5,8.34,-.39,13,'#e4bb77');
 for(const f of falling)disk(f.x,f.y,f.z,.285,.076,f.tilt||0,f.angle||0);
 // Upper glass light flare and corner fittings.
 line3([-.45,0,5.32],[7.45,0,5.32],'#e5c17f88',5);
 ctx.fillStyle='#fff5dc08';ctx.beginPath();ctx.moveTo(120,63);ctx.lineTo(170,63);ctx.lineTo(610,685);ctx.lineTo(567,685);ctx.closePath();ctx.fill();
}
function unlock(){if(!sound)return;try{if(!audio)audio=new (window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume().catch(()=>{})}catch{}}
function ping(freq=740,duration=.08,gain=.035){if(!sound||!audio||audio.state!=='running')return;try{const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();o.type='triangle';o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(freq*.57,t+duration);g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.connect(g);g.connect(audio.destination);o.start(t);o.stop(t+duration)}catch{}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function stopIdle(){if(idleRaf)cancelAnimationFrame(idleRaf);idleRaf=0;idleLast=0}
function startIdle(){if(idleRaf||!state?.active_name||document.hidden)return;const step=now=>{if(!state?.active_name||document.hidden){idleRaf=0;return}if(now-idleLast>=40){if(!raf)render();if(state.expires_ms)text('turnTime',Math.max(0,Math.ceil((state.expires_ms-serverNow())/1000))+'s');idleLast=now}idleRaf=requestAnimationFrame(step)};idleRaf=requestAnimationFrame(step)}
function canQueue(){return entered&&!!state&&!document.hidden&&!state.bonus&&(!busy||activeKind==='drop')&&dropQueue.length<5&&state.credits>dropQueue.length+(busy&&activeKind==='drop'&&!confirmedInFlight?1:0)}
function controls(){if(state?.active_name)startIdle();else stopIdle();const valid=entered&&!!state&&!busy&&!document.hidden;$('drop').disabled=!canQueue();$('spin').disabled=!valid||!state?.spins||!!state?.bonus||dropQueue.length>0||serverNow()<(state?.ready_ms||0);$('enter').disabled=busy||dropQueue.length>0;text('queued',dropQueue.length?dropQueue.length+' queued':'');$('enter').textContent=entered?'Leave table':state?.position?'Leave queue':'Join queue';$('inactive').hidden=!!state?.active_name;document.querySelector('.machine').classList.toggle('active',!!state?.active_name);text('machineState',entered?'YOUR TURN':state?.active_name?'IN USE':'STANDBY');text('activePlayer',state?.active_name||'Nobody');text('queuePosition',entered?'Playing':state?.position?'#'+state.position:'Not queued');text('queueList',(state?.queue||[]).join(' · ')||'No one waiting');text('turnTime',state?.expires_ms?Math.max(0,Math.ceil((state.expires_ms-serverNow())/1000))+'s':'—');$('kick').disabled=busy||!state?.position||!state?.active_name||state.credits<100||serverNow()<state.ready_ms}
function stats(){if(!state)return;text('balance',Number(state.credits).toLocaleString());text('spent',state.spent||0);text('collected',state.collected||0);text('bonus',state.bonus||0);text('spinCount',state.spins||0);text('bedCount',(state.coins?.length||0)+' coins on table');controls()}
async function rpc(action,payload={}){const {data,error}=await client.rpc('nl_coin_pusher',{action,payload});if(error)throw error;if(data?.server_ms)clockOffset=data.server_ms-Date.now();return data}
function setState(s){const was=entered;state=s;entered=!!s.entered;if(was&&!entered){dropQueue=[];clearTimeout(autoTimer);status(s.position?'Your turn ended. You are back in the queue.':'Your turn ended. Join the queue again.')}if(!was&&entered){status('Your turn! Drop a coin before the timer runs out.')}visibleCoins=s.coins||[];stats();render()}
function showToast(s){clearTimeout(toastTimer);text('toast',s);$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,1500)}
function mixFrames(a,b,t){const map=new Map(a.map(c=>[c[0],c]));return b.map(c=>{const prior=map.get(c[0])||c;return [c[0],prior[1]+(c[1]-prior[1])*t,prior[2]+(c[2]-prior[2])*t,(prior[3]||0)+((c[3]||0)-(prior[3]||0))*t]})}
function animation(run,ms){return new Promise(resolve=>{const start=performance.now();let last=0;const step=now=>{if(!entered||document.hidden){raf=0;resolve();return}const t=Math.min(1,(now-start)/ms);if(now-last>=31||t===1){run(t);render();last=now}if(t<1)raf=requestAnimationFrame(step);else{raf=0;resolve()}};raf=requestAnimationFrame(step)})}
async function animateDrop(before,after){const e=after.event;if(!e||e.kind!=='drop')return;let finalX=e.x;const paid=e.paid, path=e.path?.length?e.path:[finalX,finalX];let clink=-1;
 await animation(t=>{const seg=path.length-1,f=t*seg,i=Math.min(seg-1,Math.floor(f)),frac=f-i,u=frac*frac*(3-2*frac),z=4.4-4.2*(i+frac*frac)/seg;pegBall={x:path[i]+(path[i+1]-path[i])*u,y:.1,z,turn:t*12};if(i!==clink){clink=i;pegSpark={x:pegBall.x,z:pegBall.z,until:performance.now()+150};ping(730+i*70,.067,.024)}},reduced?130:paid?830:420);pegBall=null;pegSpark=null;gateGlow={index:gateIndex(finalX),until:performance.now()+650};
 const start=[...before,[e.id,finalX,.48,0]],frames=[start,...(e.frames||[])];visibleCoins=start;render();const stroke=e.stroke_ms||serverNow();await sleep(Math.max(0,stroke-serverNow()));ping(190,.25,.018);
 await animation(t=>{const f=t*(frames.length-1),i=Math.min(frames.length-2,Math.floor(f));visibleCoins=mixFrames(frames[i],frames[i+1],f-i)},Math.max(40,stroke+2700-serverNow()));
 const finalFrame=frames.at(-1),ids=new Set(e.fall||[]),paidIds=new Set((e.fall||[]).slice(0,e.award||0));falling=finalFrame.filter(c=>ids.has(c[0])).map(c=>({x:c[1],y:Math.max(7.12,c[2]),z:.1+(c[3]||0)*.084,angle:c[0]*2.39996,overflow:!paidIds.has(c[0])}));visibleCoins=after.coins;for(const l of e.lost||[])falling.push({x:l[1],y:l[2],z:.08,angle:l[0]*2.4,lost:true});let startFalls=falling.map(c=>({...c}));
 await animation(t=>{falling=startFalls.map((c,i)=>({x:c.x+(c.overflow?(c.x<3.5?-1.1:1.1):c.lost?(c.x<3.5?-.30:.30):Math.sin(i)*.12)*t,y:c.y+(c.lost?0:.42*t),z:c.z-.72*t*t,tilt:.15*Math.sin(t*Math.PI),angle:c.angle+3*t}));},reduced?80:paid?260:175);falling=[];ping(e.award?1120:310,e.award?.13:.06,.035);
 if(e.award)showToast('+'+e.award+' TOKENS');else if(e.overflow)showToast(e.overflow+' TO DRAIN');else if(e.spin_earned)showToast('BONUS SPIN');else if(e.lane_bonus)showToast('+1 FREE DROP');else if(e.lost?.length)showToast(e.lost.length+' LOST TO SIDE POCKETS');render();
}
async function animateSpin(after){const e=after.event;const nodes=[...$('reels').children];const chars=Object.values(glyph);nodes.forEach(n=>n.classList.add('rolling'));const timer=setInterval(()=>nodes.forEach((n,i)=>{if(n.classList.contains('rolling'))n.textContent=chars[Math.floor(Math.random()*chars.length)]}),90);
 try{for(let i=0;i<3;i++){await sleep(reduced?150:i===0?650:430);nodes[i].textContent=glyph[e.reels[i]];nodes[i].classList.remove('rolling');ping(470+i*120,.12)}}finally{clearInterval(timer);nodes.forEach((n,i)=>{n.textContent=glyph[e.reels[i]];n.classList.remove('rolling')})}
 if(e.reward){showToast(e.reward+' FREE DROPS');status((e.match==='pair'?'Pair match! ':'Triple match! ')+e.reward+' free tokens are dropping onto the table.');ping(1180,.3,.06)}else status('No match this spin. The next center-gate token earns another spin.');
}
function scheduleNext(){clearTimeout(autoTimer);if(!entered||busy||document.hidden||!state)return;const delay=Math.max(100,(state.ready_ms||0)-serverNow()+100);if(state.bonus>0){autoTimer=setTimeout(()=>act('bonus'),delay);return}if(dropQueue.length){autoTimer=setTimeout(()=>{if(entered&&!busy&&dropQueue.length)act('drop',dropQueue.shift())},delay)}}
function queueDrop(){if(!canQueue())return;unlock();updateAim();dropQueue.push(Number(aim.toFixed(2)));ping(920,.045,.022);controls();if(busy){status('Token queued · '+dropQueue.length+' waiting');return}scheduleNext()}
async function act(action,dropX=aim){if(!entered||busy||document.hidden||!state)return;++requestSerial;unlock();busy=true;activeKind=action;confirmedInFlight=false;controls();const old=visibleCoins.slice(),generation=epoch,v=state.version;status(action==='spin'?'Spinning the bonus reels…':action==='bonus'?'Dropping free bonus token…':'Token released · '+(dropQueue.length?dropQueue.length+' queued':'pusher advancing'));
 try{if(action==='drop'){pegBall={x:dropX,y:.1,z:4.4};render();ping(550,.04,.028)}
 const next=await rpc(action,{version:v,x:dropX});if(generation!==epoch)return;
 // Update confirmed balance immediately. The cabinet animation is presentation only.
 const advanced=next.version>v;state=next;confirmedInFlight=true;stats();
 if(advanced&&next.event){if(action==='spin')await animateSpin(next);else await animateDrop(old,next)}
 if(generation!==epoch)return;pegBall=null;setState(next);
 if(action!=='spin'){const e=next.event;status((e?.award?'Returned '+e.award+' token'+(e.award===1?'':'s')+'. ':'')+(e?.lost?.length?e.lost.length+' lost to side pockets. ':'')+(e?.overflow?e.overflow+' diverted to drain. ':'')+(e?.spin_earned?'Center gate: bonus spin earned.':e?.lane_bonus?'Amber gate: one free drop earned.':next.bonus?'Free drops remaining: '+next.bonus+'.':dropQueue.length?dropQueue.length+' queued.':'Time your next drop.'))}
 }catch(e){pegBall=null;dropQueue=[];status(e.message||'Cabinet disconnected.');try{const next=await rpc('status');if(generation===epoch)setState(next)}catch{}}
 finally{if(generation===epoch){busy=false;activeKind=null;confirmedInFlight=false;controls();scheduleNext()}}
}
async function queueAction(action){if(busy||!account)return;const generation=epoch;++requestSerial;unlock();busy=true;controls();clearTimeout(autoTimer);dropQueue=[];try{const s=await rpc(action,{version:state.version});if(generation!==epoch)return;setState(s);if(action==='kick')status(s.event?.kind==='kick'?'Paid 100 tokens; your turn.':'The queue changed. No tokens charged.');else if(s.position)status('Waiting in queue.');else if(!s.entered)status('Left the queue. The shared coins remain.')}catch(e){status(e.message||'Unable to connect')}finally{busy=false;controls();scheduleNext()}}
async function poll(){clearTimeout(pollTimer);if(!account)return;if(!busy&&!polling&&!document.hidden){polling=true;const version=state?.version,serial=requestSerial;try{const s=await rpc('status');if(account&&!busy&&state?.version===version&&serial===requestSerial){setState(s);scheduleNext()}}catch(e){status(e.message||'Connection interrupted')}finally{polling=false}}if(account)pollTimer=setTimeout(poll,2500)}
$('enter').onclick=()=>queueAction(entered||state?.position?'leave':'enter');$('kick').onclick=()=>{if(confirm('Spend 100 shared tokens to take the current turn?'))queueAction('kick')};$('drop').onclick=queueDrop;$('spin').onclick=()=>act('spin');
$('sound').onclick=()=>{sound=!sound;try{localStorage.setItem('nlSound',String(sound))}catch{}text('sound','Sound: '+(sound?'on':'off'));unlock()};
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(autoTimer);stopIdle();dropQueue=[]}else{poll();render();controls();scheduleNext()}});
document.addEventListener('keydown',e=>{if(e.code==='Space'&&entered&&!e.repeat&&!['BUTTON','INPUT','A'].includes(document.activeElement?.tagName)){e.preventDefault();queueDrop()}});
function deny(message){account=null;entered=false;dropQueue=[];++epoch;clearTimeout(autoTimer);clearTimeout(pollTimer);stopIdle();$('cabinet').hidden=true;$('headerBalance').hidden=true;$('gate').hidden=false;$('gate').querySelector('h1').textContent='Cabinet unavailable';text('gateText',message)}
async function boot(){text('sound','Sound: '+(sound?'on':'off'));if(!window.supabase||!window.NO_LUCK_CONFIG){deny('Connection library is unavailable. Refresh to try again.');return}
 client=window.supabase.createClient(window.NO_LUCK_CONFIG.url,window.NO_LUCK_CONFIG.key);const {data,error}=await client.auth.getSession();if(error||!data.session){deny('Sign in to your NO LUCK account first.');return}
 try{const s=await rpc('status');account=data.session.user.id;state=s;entered=false;setState(s);$('gate').hidden=true;$('cabinet').hidden=false;$('headerBalance').hidden=false;controls();render();poll();scheduleNext();client.rpc('nl_payout_terms').then(({data,error})=>{if(!error&&account)text('pusherTerms',Number(data.coin_pusher).toFixed(3)+' tokens')}).catch(()=>text('pusherTerms','daily funding rate'));client.auth.onAuthStateChange((_evt,session)=>{if(session?.user?.id!==account)deny('Your account has changed. Return to the arcade.')})}
 catch{deny('Unable to access the shared cabinet. Sign in and try again.')}
}
boot().catch(()=>deny('Unable to connect to the cabinet.'));
