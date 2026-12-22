
'use strict';
const $=id=>document.getElementById(id),games=['Blackjack','Texas Hold’em','Roulette','Buckshot'],descriptions={'Texas Hold’em':'Two private cards, five community cards. Check, bet, call, raise or fold across four betting streets. Best five-card hand wins.',Blackjack:'Beat the dealer without going over 21. Rewards use your shared tokens.',Roulette:'Choose red or black. Rewards use your shared tokens.',Buckshot:'Five lives, eight inventory slots. Collect supplies each round. Recovery locks below three lives. Uses your shared tokens.'},profits=[.5,1,1.5,2.5,4],losses=[1.5,1,.75,.5,1.25],red=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]),order=[0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26],tau=Math.PI*2;
const get=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}},save=(key,val)=>{try{localStorage.setItem(key,JSON.stringify(val))}catch{}},shuffle=a=>{for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a},sleep=ms=>new Promise(r=>setTimeout(r,ms)),rnd=(min,max)=>min+Math.random()*(max-min),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
let accountStats=null,serverRound=null,buckServer=null,history=get('nlHistory',[]);if(!Array.isArray(history))history=[];
const lv=1; // Fixed Normal difficulty
let game='Blackjack',active=false,locked=false,w=0,deck=[],hand=[],dealer=[],hp=3,enemy=3,stock={},aiStock={},turnSide='player',round=1,knowledge=null,aiKnowledge=null,token=0,angle=0,ballAngle=0,ballRadius=0,ballVisible=false,rouletteLast=null,audio=null,sound=false,ambient=null,musicTimer=null,master=null,musicBeat=0,soundPreference=get('nlSound',true),phase='idle',playerRecoveryLocked=false,aiRecoveryLocked=false,playerShield=false,aiShield=false;
const wallet=()=>{$('wallet').textContent=accountStats?accountStats.credits.toLocaleString()+' TOKENS':'Loading account…';$('practiceBudget').hidden=true;};
function log(s){const e=document.createElement('div');e.textContent=s;$('log').prepend(e);while($('log').children.length>8)$('log').lastElementChild.remove()}
function say(s,d=''){$('status').textContent=s;$('detail').textContent=d}
function stageState(s,thinking=false){phase=s;$('stageState').textContent=s;$('stageState').classList.toggle('thinking',thinking);$('meter').hidden=!thinking}
function callout(s){$('callout').textContent=s}
function buttons(items){$('actions').replaceChildren();for(const [label,desc,fn,cls] of items){const b=document.createElement('button'),title=document.createElement('b'),sub=document.createElement('small');title.textContent=label;sub.textContent=desc||'';b.append(title);if(desc)b.append(sub);b.className=cls||'';b.addEventListener('click',fn);$('actions').append(b)}}
function controls(title,hint=''){$('controlTitle').textContent=title;$('controlHint').textContent=hint}
function lockActions(){locked=true;const btray=$('buckTray');if(btray)for(const b of btray.querySelectorAll('button'))b.disabled=true;const etray=$('enemyTray');if(etray)for(const b of etray.querySelectorAll('button'))b.disabled=true;for(const b of $('actions').querySelectorAll('button'))b.disabled=true;const tray=$('tray');if(tray)for(const b of tray.querySelectorAll('button'))b.disabled=true}
function setBusy(on){$('actions').dataset.inRound=on?'yes':'no';$('start').disabled=on||!accountStats;$('bet').disabled=on;for(const b of $('nav').querySelectorAll('button'))b.disabled=on}
function isDuel(){return game==='Buckshot'}
function tone(freq=150,seconds=.15,volume=.07,type='sine',end=freq){if(!sound||!audio)return;const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();o.type=type;o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(Math.max(20,end),t+seconds);g.gain.setValueAtTime(volume,t);g.gain.exponentialRampToValueAtTime(.001,t+seconds);o.connect(g);g.connect(master||audio.destination);o.start(t);o.stop(t+seconds+.01)}
function updateAmbient(){
if(ambient){for(const o of ambient){try{o.stop();o.disconnect()}catch{}}ambient=null}
if(musicTimer){clearInterval(musicTimer);musicTimer=null}
if(!sound||!isDuel()||!audio)return;
ambient=[];for(const [freq,amp,type] of [[47,.025,'sine'],[49.1,.012,'triangle'],[game==='Buckshot'?72:54,.012,'sine']]){const o=audio.createOscillator(),g=audio.createGain();o.type=type;o.frequency.value=freq;g.gain.value=amp;o.connect(g);g.connect(master);o.start();ambient.push(o)}
try{const sr=audio.sampleRate,buf=audio.createBuffer(1,sr*3,sr),samples=buf.getChannelData(0);let last=0;for(let i=0;i<samples.length;i++){last=last*.975+(Math.random()*2-1)*.025;samples[i]=last*3}const noise=audio.createBufferSource(),filter=audio.createBiquadFilter(),gain=audio.createGain();noise.buffer=buf;noise.loop=true;filter.type='bandpass';filter.frequency.value=game==='Buckshot'?240:520;filter.Q.value=.45;gain.gain.value=game==='The Experiment'?.012:.055;noise.connect(filter);filter.connect(gain);gain.connect(master);noise.start();ambient.push(noise)}catch{}
musicBeat=0;musicTimer=setInterval(musicTick,60000/(currentBPM()*4));
}
function musicTick(){
if(!sound||!audio||!isDuel()||document.hidden)return;const beat=musicBeat++, suspense=phase.includes('ROUND')||phase.includes('BRIEFING')||phase.includes('LOADING')||phase.includes('COUNTDOWN'),intense=game==='Buckshot'&&active&&!suspense,critical=game==='Buckshot'&&active&&(hp<=2||enemy<=2);
if(intense){const pattern=[55,55,65.41,55,51.91,55,73.42,65.41];if(beat%4===0)tone(103,.22,.13,'sine',39);if(beat%4===2)tone(132,.09,.035,'triangle',49);if(beat%2===0)tone(pattern[Math.floor(beat/2)%pattern.length],.18,.055,'triangle',pattern[Math.floor(beat/2)%pattern.length]*.98);if(beat%8===6)tone(196,.12,.028,'square',130);if(critical&&beat%2===1)tone(91,.1,.041,'sine',41);}
else{if(beat%16===0)tone(game==='Buckshot'?82.41:58.27,1.55,.035,'sine',41);if(beat%24===8)tone(157.2,1.2,.013,'triangle',139.1);if(active&&beat%8===0){tone(82,.15,.07,'sine',36);setTimeout(()=>tone(69,.14,.045,'sine',35),Math.round(60000/currentBPM()*.25))}}
}
async function enableSound(on){
soundPreference=on;save('nlSound',on);if(!on){sound=false;updateAmbient();if(master&&audio)master.gain.setTargetAtTime(0,audio.currentTime,.04);$('sound').textContent='Sound off';$('sound').setAttribute('aria-pressed','false');return}
try{if(!audio){audio=new (window.AudioContext||window.webkitAudioContext)();master=audio.createGain();master.gain.value=.7;master.connect(audio.destination)}await audio.resume();sound=true;master.gain.setTargetAtTime(.7,audio.currentTime,.04);$('sound').textContent='Sound on';$('sound').setAttribute('aria-pressed','true');updateAmbient()}catch{$('sound').textContent='Sound unavailable'}
}
$('sound').onclick=()=>enableSound(!sound);
for(const g of games){const b=document.createElement('button');b.textContent=g;b.onclick=()=>choose(g);$('nav').append(b)}
let payoutTerms=null,payoutDay='',payoutPending=null;
async function refreshSoloTerms(){const day=new Date().toISOString().slice(0,10);if(!payoutTerms||payoutDay!==day){if(!payoutPending)payoutPending=(async()=>{try{await window.nlReady;const {data,error}=await window.nlClient.rpc('nl_payout_terms');if(!error){payoutTerms=data;payoutDay=day}}catch{}finally{payoutPending=null}})();await payoutPending}if(!payoutTerms)return;const f=n=>Number(n).toFixed(3)+'×';$('soloTerms').textContent=game==='Roulette'?'Today’s winning payout: '+f(payoutTerms.roulette)+' stake.':game==='Buckshot'?'Today’s winning payout: '+f(payoutTerms.buckshot)+' stake.':game==='Blackjack'?'Today: win '+f(2*payoutTerms.blackjack)+' stake; natural '+f(2.5*payoutTerms.blackjack)+' stake; pushes refund.':'Today: winning pot payout '+f(payoutTerms.holdem)+' pot; tied hands unchanged.';}
function choose(g){if(active||!games.includes(g))return;if($('oddsPanel'))$('oddsPanel').hidden=true;if($('moveCue'))$('moveCue').hidden=true;cueId++;hideItemHover();resetBuckScene();if(g==='Buckshot')resetBuck();token++;game=g;locked=false;rouletteLast=null;ballVisible=false;angle=0;$('stage').dataset.game=g;$('stage').dataset.difficulty=String(lv);$('stage').className='stage'+(isDuel()?' horror':'')+(g==='The Experiment'?' experiment':'');$('title').textContent=g;$('description').textContent=descriptions[g];$('stageTitle').textContent=g==='The Experiment'?'OBSERVATION ROOM':g==='Buckshot'?'THE BACK ROOM':'THE HOUSE / '+g.toUpperCase();$('nav').querySelectorAll('button').forEach(b=>{b.classList.toggle('selected',b.textContent===g);b.setAttribute('aria-pressed',b.textContent===g)});setBusy(false);updateDifficultyVisual();$('log').replaceChildren();$('visual').replaceChildren();stageState('WAITING');callout(isDuel()?(g==='Buckshot'?'“Sit down.”':'“You have been selected.”'):'');say('The table is open.','Set your wager and enter.');controls('Your move');buttons([]);if(g==='Roulette')initWheel();else if(g==='Blackjack')renderBJ(true);else if(g==='Texas Hold’em')renderHoldem();else{hp=enemy=maxLives();round=1;deck=[];stock={scan:1,bypass:1};aiStock={};playerRecoveryLocked=aiRecoveryLocked=playerShield=aiShield=false;renderDuel()}updateAmbient();wallet();refreshSoloTerms()}
function animatedOutcome(win,push,delta){let panel=document.getElementById('nlOutcome');if(!panel){panel=document.createElement('div');panel.id='nlOutcome';panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.innerHTML='<div class="inner"><div>ROUND COMPLETE</div><h2></h2><p></p><button type="button">Continue</button></div>';document.body.append(panel);panel.querySelector('button').onclick=()=>{panel.hidden=true};}panel.className=push?'push':win?'win':'loss';panel.querySelector('h2').textContent=push?'PUSH':win?'VICTORY':'DEFEAT';panel.querySelector('p').textContent=(delta>=0?'+':'−')+Math.abs(delta)+' fictional tokens';panel.hidden=false;panel.querySelector('button').focus();}
// All real wagers settle on the server; the old local practice wallet is retired.
function finish(){retryBuck(Error('Reconnect to your saved server match.'))}
async function start(){if(active||!accountStats)return;await refreshSoloTerms();if(active||!accountStats)return;if(isDuel())await startBuckServer();else await startServerRound()}
$('start').onclick=start;
const suits=['♠','♥','♣','♦'],ranks=['','A','2','3','4','5','6','7','8','9','10','J','Q','K'];
function score(a){let s=a.reduce((t,c)=>t+Math.min(c.rank,10),0);for(const c of a)if(c.rank===1&&s+10<=21){s+=10;break}return s}
function card(c,hidden=false){const d=document.createElement('div');d.className='playing-card'+(hidden?' back':c&&['♥','♦'].includes(c.suit)?' red':'');if(!hidden&&c){d.innerHTML='<span class="corner">'+ranks[c.rank]+'</span>'+c.suit;d.setAttribute('aria-label',ranks[c.rank]+' '+c.suit)}else d.setAttribute('aria-label','Face down card');return d}
function renderBJ(idle=false,reveal=false){const v=$('visual');v.innerHTML='<div class="cards-area"><div class="card-group"><div class="card-label" id="dealerLabel"></div><div class="card-row" id="dealerCards"></div></div><div class="card-group"><div class="card-row" id="playerCards"></div><div class="card-label" id="playerLabel"></div></div></div>';if(idle){$('dealerLabel').textContent='Dealer';$('playerLabel').textContent='You';$('dealerCards').append(card(null,true),card(null,true));$('playerCards').append(card(null,true),card(null,true));return}$('dealerLabel').textContent='Dealer · '+(reveal?score(dealer):dealer.length?score([dealer[0]])+' + ?':'—');$('playerLabel').textContent='You · '+score(hand);dealer.forEach((c,i)=>$('dealerCards').append(card(c,!reveal&&i>0)));hand.forEach(c=>$('playerCards').append(card(c)))}
// Solo state is server-owned. Only action, round id and version leave the browser.
async function soloRPC(action,payload={}){
 await window.nlReady;
 const {data,error}=await window.nlClient.rpc('nl_solo',{action,payload});
 if(error)throw error;
 accountStats=data;serverRound=data.round;wallet();return data.round;
}
const convertCard=n=>({rank:(n-1)%13+1,suit:suits[Math.floor((n-1)/13)]});
function retrySolo(err){
 active=true;lockActions();setBusy(true);stageState('CONNECTION PAUSED');
 say('Could not confirm the move.',err?.message||String(err));
 controls('Reconnect','Your server round is saved.');
 buttons([['Reconnect','Recover the current server round',async()=>{lockActions();try{const r=await soloRPC('status');active=false;if(r&&!r.result)await showServerRound(r,false);else if(r&&r.result){await showServerRound(r,false)}else {choose(game);setBusy(false);}}catch(e){retrySolo(e)}}]]);
}
async function startServerRound(){
 if(active||!accountStats)return;
 const stake=Number($('bet').value);
 if(!Number.isInteger(stake)||stake<1||stake>10000||stake>accountStats.credits){say('Invalid wager or insufficient tokens.','Choose a whole number, 1–10,000, within your account balance.');return}
 active=true;lockActions();setBusy(true);buttons([]);$('log').replaceChildren();callout('');
 if(soundPreference&&!sound)enableSound(true);
 stageState('CONNECTING',true);const priorId=serverRound?.id??null;
 try{const r=await soloRPC('start',{mode:game==='Texas Hold’em'?'holdem':game.toLowerCase(),stake,previous:serverRound?.id??null});if(!r)throw Error('No round returned');await showServerRound(r,true)}catch(e){try{const current=await soloRPC('status');if(current&&(!current.result||current.id!==priorId)){await showServerRound(current,false);return}active=false;choose(game);say('Round not started.',e?.message||String(e));}catch{retrySolo(e)}}
}
async function showServerRound(r,animate){
 const mode=r.mode==='blackjack'?'Blackjack':['poker','holdem'].includes(r.mode)?'Texas Hold’em':'Roulette';
 if(game!==mode){active=false;choose(mode)}
 active=true;lockActions();setBusy(true);buttons([]);w=r.stake;$('bet').value=w;
 log('Server wager: '+w+' tokens.');
 if(r.mode==='holdem'){
  stageState('DEALING',true);say('Two private cards are being dealt.');renderHoldem(r);if(animate)await sleep(800);if(r.result)finishServer(r);else holdemTurn(r);
 }else if(r.mode==='poker'){
  pokerSelected.clear();stageState('DEALING',true);say('Five cards are being dealt.');
  if(animate){for(let k=1;k<=5;k++){renderPoker({...r,hand:r.hand.slice(0,k)},false);tone(120,.1,.04,'triangle',70);await sleep(280)}}
  if(r.result){renderPoker(r,false);finishServer(r)}else pokerTurn(r);
 }else if(r.mode==='blackjack'){
  const ph=r.hand.map(convertCard),dh=r.dealer.map(convertCard);
  hand=[];dealer=[];stageState('DEALING',true);say('Cards are being dealt.');
  if(animate){renderBJ();for(let i=0;i<2;i++){await sleep(300);hand.push(ph[i]);renderBJ();await sleep(300);dealer.push(dh[i]||null);renderBJ();tone(120,.1,.04,'triangle',70)}}
  hand=ph;dealer=r.result?dh.slice(0,2):[dh[0],null];renderBJ();
  if(r.result)await revealServerDealer(r);else bjTurn();
 }else{
  if(r.result){if(r.pocket!==null){rouletteLast=r.pocket;drawWheel();$('wheelResult').textContent=r.pocket+' · '+(r.pocket===0?'GREEN':red.has(r.pocket)?'RED':'BLACK')}finishServer(r)}
  else{rouletteLast=null;ballVisible=false;drawWheel();stageState('PLACE YOUR BET');say('Choose a color.','European wheel · 37 pockets');controls('Your bet','A green zero loses either color bet.');locked=false;buttons([['Red','18 red pockets',()=>spin(true),'danger'],['Black','18 black pockets',()=>spin(false)],['Forfeit','Lose this wager',()=>serverMove('forfeit')]])}
 }
}
const streets=['Preflop','Flop','Turn','River'];
function renderHoldem(r=null){
 $('visual').innerHTML='<div class="holdem-table"><div class="holdem-line"><div class="card-label" id="holdemDealerLabel">Dealer</div><div class="card-row" id="holdemDealer"></div></div><div class="holdem-board"><div class="card-label" id="holdemBoardLabel">Community cards</div><div class="card-row" id="holdemBoard"></div></div><div class="holdem-line"><div class="card-row" id="holdemHand"></div><div class="card-label" id="holdemHandLabel">You</div></div></div>';
 $('holdemDealerLabel').textContent=r?.result?'Dealer · '+(r.dealer_name||'Folded'):'Dealer · Private cards';
 $('holdemBoardLabel').textContent=r?streets[r.street-1]+' · Pot '+r.pot+' tokens':'Community cards';
 $('holdemHandLabel').textContent=r?'You · '+r.hand_name:'Your hole cards';
 for(let k=0;k<2;k++){
  $('holdemDealer').append(card(r?.result&&r.dealer[k]?convertCard(r.dealer[k]):null,!r?.result||!r.dealer[k]));
  $('holdemHand').append(card(r?.hand[k]?convertCard(r.hand[k]):null,!r?.hand[k]));
 }
 for(let k=0;k<5;k++)$('holdemBoard').append(card(r?.board[k]?convertCard(r.board[k]):null,!r?.board[k]));
}
function holdemTurn(r){
 locked=false;stageState(streets[r.street-1].toUpperCase());say(r.bot_event,r.hand_name+' · Pot '+r.pot+' tokens');controls('Your move',r.to_call?'Call '+r.to_call+' tokens or raise/fold.':'Check or bet '+r.stake+' tokens.');
 const actions=r.to_call?[['Call '+r.to_call,'Match dealer bet',()=>serverMove('call')],['Raise '+(r.to_call+r.stake),'Call and raise by '+r.stake,()=>serverMove('raise')]]:[['Check','See the next street',()=>serverMove('check')],['Bet '+r.stake,'Fixed limit bet',()=>serverMove('bet')]];
 actions.push(['Fold','Concede the pot',()=>serverMove('fold'),'danger']);buttons(actions);
}
const pokerSelected=new Set();
function renderPoker(r=null,selectable=false){
 const root=$('visual');root.innerHTML='<div class="cards-area poker-area"><div class="card-group"><div class="card-label" id="dealerLabel"></div><div class="card-row" id="dealerCards"></div></div><div class="card-group"><div class="card-row" id="playerCards"></div><div class="card-label" id="playerLabel"></div></div></div>';
 $('dealerLabel').textContent='Dealer'+(r?.result&&r.dealer_name?' · '+r.dealer_name:' · Hidden hand');
 $('playerLabel').textContent=r?'You · '+(r.hand_name||'Five-card draw'):'Your hand';
 for(let k=0;k<5;k++)$('dealerCards').append(card(r?.result&&r.dealer[k]?convertCard(r.dealer[k]):null,!r?.result||!r.dealer[k]));
 if(!r){for(let k=0;k<5;k++)$('playerCards').append(card(null,true));return}
 r.hand.forEach((n,k)=>{
  const c=card(convertCard(n));
  if(!selectable){$('playerCards').append(c);return}
  const b=document.createElement('button');b.type='button';b.className='poker-select'+(pokerSelected.has(k+1)?' selected':'');b.setAttribute('aria-label','Exchange '+ranks[convertCard(n).rank]+' '+convertCard(n).suit);b.setAttribute('aria-pressed',String(pokerSelected.has(k+1)));b.append(c);
  b.onclick=()=>{if(locked||!active)return;if(pokerSelected.has(k+1))pokerSelected.delete(k+1);else if(pokerSelected.size<3)pokerSelected.add(k+1);renderPoker(r,true);controls('Select cards to exchange',pokerSelected.size+' / 3 selected · Hold keeps all five')};
  $('playerCards').append(b)
 });
}
function pokerTurn(r){
 locked=false;stageState('YOUR DRAW');say(r.hand_name,'Select up to three cards or hold.');
 controls('Select cards to exchange','0 / 3 selected · Hold keeps all five');renderPoker(r,true);
 buttons([['Draw selected','Replace up to three cards',()=>serverMove('draw',{slots:[...pokerSelected]})],['Hold','Keep all five cards',()=>serverMove('draw',{slots:[]})],['Forfeit','Lose this wager',()=>serverMove('forfeit')]]);
}
function bjTurn(){
 locked=false;stageState('YOUR TURN');controls('Your move','Dealer stands on 17.');say('Your total: '+score(hand),'Dealer shows '+ranks[dealer[0].rank]);buttons([['Hit','Draw another card',()=>serverMove('hit')],['Stand','Reveal the dealer’s hand',()=>serverMove('stand')],['Forfeit','Lose this wager',()=>serverMove('forfeit')]])
}
async function serverMove(action,extra={}){
 if(locked||!active)return;lockActions();stageState('VERIFYING MOVE',true);
 try{
 const r=await soloRPC(action,{id:serverRound.id,version:serverRound.version,...extra});
 if(r.mode==='holdem'){stageState('DEALER MOVE',true);say(r.bot_event);log(r.bot_event);await sleep(1250);renderHoldem(r);if(r.result){await sleep(850);finishServer(r)}else holdemTurn(r)}else if(r.mode==='poker'){pokerSelected.clear();if(r.result){stageState('SHOWDOWN',true);say('The dealer exchanges their cards.');renderPoker({...r,result:null},false);await sleep(1200);renderPoker(r,false);log('Your '+r.hand_name+' vs dealer '+r.dealer_name+'.');await sleep(1100);finishServer(r)}else pokerTurn(r)}else if(r.mode==='blackjack'){hand=r.hand.map(convertCard);renderBJ();if(action==='hit'){tone(150,.1,.04,'triangle',70);await sleep(500)}if(r.result)await revealServerDealer(r);else bjTurn()}
 else if(r.result)finishServer(r);
 }catch(e){retrySolo(e)}
}
async function revealServerDealer(r){
 lockActions();stageState('DEALER TURN',true);say('The dealer reveals their hand.');const cards=r.dealer.map(convertCard);dealer=cards.slice(0,2);renderBJ(false,true);
 $('figure').className='figure acting';await sleep(1300);
 for(const c of cards.slice(2)){dealer.push(c);renderBJ(false,true);log('Dealer draws · '+score(dealer));tone(160,.1,.04,'triangle',80);await sleep(1200)}
 $('figure').className='figure idle';log('Dealer total: '+score(dealer));finishServer(r);
}
function finishServer(r){
 active=false;locked=false;wallet();setBusy(false);const win=r.result==='win',push=r.result==='push',delta=r.payout-(r.mode==='holdem'?r.contributed:r.stake),detail=(delta>=0?'+':'−')+Math.abs(delta)+' account tokens';
 say(push?'Push.':win?'You win.':'The house wins.',detail);log(detail);stageState(push?'PUSH':win?'VICTORY':'DEFEAT');animatedOutcome(win,push,delta);controls('Round complete','Account and leaderboard updated.');buttons([]);
 tone(win?320:95,.5,.07,'sine',win?640:43);
}
async function initSoloAccount(){
 try{const r=await soloRPC('status');const b=await buckRPC('status');if(b&&!b.result&&(game==='Buckshot'||!r||r.result)){await resumeBuck(b,false)}else if(r&&!r.result){await showServerRound(r,false)}else if(!active)setBusy(false)}
 catch(e){say('Account unavailable.','Refresh to reconnect: '+(e?.message||String(e)));if(!active)setBusy(false)}
}
function initWheel(){ $('visual').innerHTML='<div class="roulette"><canvas id="wheel" width="620" height="620" aria-label="European roulette wheel with spinning ball"></canvas><div class="roulette-result" id="wheelResult">37 POCKETS</div></div>';drawWheel()}
function drawWheel(){const canvas=$('wheel');if(!canvas)return;const c=canvas.getContext('2d'),cx=310,cy=310,R=285; if(!c)return;c.clearRect(0,0,620,620);c.save();c.translate(cx,cy);
const circle=(r,fill,stroke=null,lw=1)=>{c.beginPath();c.arc(0,0,r,0,tau);c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=lw;c.stroke()}};
const grad=(a,b,r)=>{const g=c.createRadialGradient(-r*.3,-r*.4,10,0,0,r);g.addColorStop(0,a);g.addColorStop(1,b);return g};circle(R,grad('#95704b','#241409',R),'#bb9461',4);circle(267,grad('#51391f','#100b07',267),'#947047',3);circle(249,'#171511','#d1b17a',2);circle(238,'#443725','#684e2f',3);c.save();c.rotate(angle);const step=tau/37;for(let i=0;i<37;i++){const n=order[i],a=i*step-Math.PI/2-step/2,b=a+step;c.beginPath();c.arc(0,0,223,a,b);c.arc(0,0,156,b,a,true);c.closePath();c.fillStyle=n===0?'#276b47':red.has(n)?'#9c302b':'#211f20';c.fill();c.strokeStyle='#c4aa72';c.lineWidth=1.7;c.stroke();c.save();c.rotate(i*step);c.fillStyle='#f2e3c1';c.textAlign='center';c.textBaseline='middle';c.font='bold 19px Georgia';c.fillText(n,0,-202);c.restore();c.beginPath();c.moveTo(Math.cos(a)*156,Math.sin(a)*156);c.lineTo(Math.cos(a)*183,Math.sin(a)*183);c.strokeStyle='#e7c88b';c.lineWidth=3;c.stroke()}circle(151,grad('#af804a','#422817',151),'#d2a96e',2);circle(116,grad('#ba9f65','#362319',116),'#684b2b',2);circle(79,grad('#a9a078','#392719',79),'#cfaf71',3);for(let i=0;i<4;i++){c.save();c.rotate(i*tau/4);const g=c.createLinearGradient(-9,0,9,0);g.addColorStop(0,'#725735');g.addColorStop(.5,'#f2d89e');g.addColorStop(1,'#775c39');c.fillStyle=g;c.fillRect(-8,-107,16,105);c.restore()}circle(33,grad('#e9d2a0','#6b4d2b',33),'#e9bc74',2);circle(17,grad('#f9e4ad','#8e6534',17));c.restore();if(ballVisible){const x=Math.cos(ballAngle)*ballRadius,y=Math.sin(ballAngle)*ballRadius;c.beginPath();c.arc(x+3,y+4,10,0,tau);c.fillStyle='#0009';c.fill();const g=c.createRadialGradient(x-3,y-4,1,x,y,10);g.addColorStop(0,'#fff');g.addColorStop(.4,'#e9e6d5');g.addColorStop(1,'#9c9580');c.beginPath();c.arc(x,y,9,0,tau);c.fillStyle=g;c.fill()}c.restore()}
async function spin(choice){if(locked||!active)return;lockActions();stageState('BALL IN MOTION',true);controls('Wheel spinning','No more bets.');say('The wheel is spinning…','Watch the ball slow into a pocket.');log('Bet on '+(choice?'red':'black')+'.');let r;try{r=await soloRPC('spin',{id:serverRound.id,version:serverRound.version,choice:choice?'red':'black'})}catch(e){retrySolo(e);return}if(!r.result||r.pocket===null){retrySolo(Error('Spin not confirmed'));return}const n=r.pocket,index=order.indexOf(n),startAngle=angle,endAngle=startAngle+tau*3+rnd(.5,4.5),startBall=-Math.PI/2,endPocket=endAngle+index*tau/37-Math.PI/2;let finalBall=endPocket;while(finalBall>startBall-tau*5)finalBall-=tau;ballVisible=true;ballRadius=246;const duration=6200,startTime=performance.now();let lastTick=-1;await new Promise(resolve=>{function frame(now){const t=clamp((now-startTime)/duration,0,1),e=1-Math.pow(1-t,3);angle=startAngle+(endAngle-startAngle)*e;ballAngle=startBall+(finalBall-startBall)*(1-Math.pow(1-t,2.6));const drop=clamp((t-.58)/.42,0,1);ballRadius=246-66*drop+Math.sin(t*93)*9*Math.sin(Math.PI*drop);const tick=Math.floor((ballAngle-angle)*37/tau);if(tick!==lastTick){tone(150+rnd(0,100),.035,.025,'triangle',55);lastTick=tick}drawWheel();if(t<1)requestAnimationFrame(frame);else resolve()}requestAnimationFrame(frame)});angle=endAngle%tau;ballAngle=endPocket%tau;ballRadius=180;drawWheel();rouletteLast=n;const name=n===0?'GREEN':red.has(n)?'RED':'BLACK';$('wheelResult').textContent=n+' · '+name;log('Ball lands on '+n+' '+name.toLowerCase()+'.');say(n+' · '+name,'The ball has settled.');stageState('BALL SETTLED');await sleep(700);finishServer(r)}
const maxLives=()=>game==='Buckshot'?5:3;
const typeName=x=>x===1?'HAZARD':x===2?'ANOMALY':'SAFE';
const abilityInfo={scan:{name:'Scanner',icon:'◫',desc:'Reveal the next result privately'},bypass:{name:'Bypass',icon:'⏏',desc:'Discard the next result without damage'},guard:{name:'Guard',icon:'⬡',desc:'Absorb the next hazard that targets you'},restore:{name:'Restore',icon:'✚',desc:'Recover one life while recovery is unlocked'}};
const abilityKeys=['scan','bypass','guard','restore'];
const loadouts=[
{title:'The opening',deck:[1,1,0,0],stock:{scan:1,bypass:1}},
{title:'Second chances',deck:[1,1,1,0,0],stock:{guard:1,restore:1}},
{title:'Under pressure',deck:[1,1,1,0,0,0],stock:{scan:2,guard:1}},
{title:'The long night',deck:[1,1,1,1,0,0],stock:{bypass:1,restore:1,guard:1}},
{title:'No certainty',deck:[1,1,1,1,0,0,0],stock:{scan:1,bypass:1,guard:1}}
];
function abilityName(key){return game==='The Experiment'?(key==='scan'?'Probe':key==='bypass'?'Purge':abilityInfo[key].name):abilityInfo[key].name}
function riskText(){return 'Chamber contents hidden'}
function loadDuel(first=false){
let plan;
if(game==='Buckshot'){
plan=loadouts[(round-1)%loadouts.length];deck=shuffle([...plan.deck]);stock={...plan.stock};aiStock={...plan.stock};if(lv===0){let key=Object.keys(aiStock).at(-1);if(key)aiStock[key]=Math.max(0,aiStock[key]-1)}
}else{plan={title:'Trial sequence',stock:{scan:1,bypass:1}};deck=shuffle([1,1,1,0,0,2]);if(first){stock={scan:1,bypass:1};aiStock={scan:lv>=2?1:0,bypass:lv>=3?1:0}}}
knowledge=aiKnowledge=null;log((game==='Buckshot'?'Round ':'Trial ')+round+' · '+riskText());return plan
}
function overlay(title,copy,eyebrow,items=[],tokens=null,count=null){
const e=$('cinematic');e.hidden=false;e.className='cinematic';e.replaceChildren();const inner=document.createElement('div');inner.className='inner';
for(const [tag,cl,txt] of [['div','eyebrow',eyebrow],['h2','',title],['p','',copy]]){const el=document.createElement(tag);el.className=cl;el.textContent=txt;inner.append(el)}
if(items.length){const box=document.createElement('div');box.className='loadout';for(const x of items){const el=document.createElement('span');el.textContent=x;box.append(el)}inner.append(box)}
if(tokens){const box=document.createElement('div');box.className='deck';tokens.forEach((t,i)=>{const x=document.createElement('div');x.className='shell appear revealed-'+(t===1?'hazard':t===2?'anomaly':'safe');x.textContent=t===1?'!':t===2?'✳':'○';x.style.animationDelay=(i*140)+'ms';box.append(x)});inner.append(box)}
if(count!==null){const c=document.createElement('div');c.className='countdown';c.textContent=count;inner.append(c)}
else {const p=document.createElement('div');p.className='progress';p.append(document.createElement('i'));inner.append(p)}
e.append(inner)
}
async function roundIntro(first=false){if(game==='Buckshot')return buckRoundIntro(first);
locked=true;lockActions();buttons([]);controls(game==='Buckshot'?'Round briefing':'Trial preparation','Controls unlock when the sequence is ready.');stageState('ROUND BRIEFING',true);callout('');$('figure').className='figure idle';
if(first){
const isBuck=game==='Buckshot';overlay(isBuck?'THE LONG NIGHT':'THE EXPERIMENT',isBuck?'Two opponents. Five lives each. Select a target, use abilities, and survive new rounds. Falling below three lives locks recovery for the rest of the match.':'A sequence of hidden results. Choose a recipient, use your probe, and survive the observer. Anomalies grant an extra scan.',isBuck?'THE RULES':'PROTOCOL');
say(isBuck?'The lights dim.':'The observer activates the chamber.','Listen. Read the rules before proceeding.');tone(55,1.5,.11,'sine',36);await sleep(isBuck?6200:5600);
}
const plan=loadDuel(first);renderDuel();stageState('ROUND '+round+' LOADING',true);const title=game==='Buckshot'?'ROUND '+round:'TRIAL '+round;
const load=abilityKeys.filter(k=>stock[k]>0).map(k=>abilityName(k)+' ×'+stock[k]);
overlay(title,plan.title+' · '+riskText(),game==='Buckshot'?'FRESH EQUIPMENT':'NEW SEQUENCE',load,null);say(title+' · '+plan.title,'The chamber contents and order stay hidden.');tone(76,1.1,.075,'triangle',45);await sleep(4300);
stageState('COUNTDOWN',true);for(let i=3;i>0;i--){overlay('SEQUENCE SEALED','The order is hidden. '+(game==='Buckshot'?'Lives carry into the next round.':'Wait for the signal.'),title,[],null,i);tone(140,.22,.075,'sine',62);await sleep(780)}
overlay('BEGIN','The sequence is live.',title);tone(238,.55,.075,'triangle',74);await sleep(650);$('cinematic').className='cinematic exit';await sleep(650);$('cinematic').hidden=true;$('cinematic').className='cinematic';renderDuel();log(title+' begins.')
}
function canRestore(side){return game==='Buckshot'&&(side==='ai'?!aiRecoveryLocked&&enemy>=3&&enemy<5:!playerRecoveryLocked&&hp>=3&&hp<5)}
function abilityUsable(key,side='player'){
const a=side==='ai'?aiStock:stock;if(!(a[key]>0))return false;if(key==='restore')return canRestore(side);if(key==='guard')return side==='ai'?!aiShield:!playerShield;if(key==='scan')return deck.length>0&&(side==='ai'?aiKnowledge===null:knowledge===null);return deck.length>0
}
function abilityDesc(k,side='player'){
if(k==='restore'&&(side==='ai'?aiRecoveryLocked:playerRecoveryLocked))return 'Recovery permanently locked';
if(k==='restore'&&(side==='ai'?enemy:hp)===maxLives())return 'Already at full lives';
if(k==='guard'&&(side==='ai'?aiShield:playerShield))return 'Guard already active';
if(k==='scan'&&(side==='ai'?aiKnowledge:knowledge)!==null)return 'Next result already known';
return abilityInfo[k].desc
}
function updateHealth(){
for(const [id,value] of [['youPips',hp],['aiPips',enemy]]){const el=$(id);if(!el)continue;el.replaceChildren();for(let i=0;i<maxLives();i++){const x=document.createElement('i');x.className='pip'+(i>=value?' empty':'');el.append(x)}el.setAttribute('aria-label',value+' of '+maxLives()+' lives')}
for(const [id,lock,guard] of [['youRecovery',playerRecoveryLocked,playerShield],['aiRecovery',aiRecoveryLocked,aiShield]]){const el=$(id);if(!el)continue;el.className='recovery'+(lock?' locked':guard?' guarded':'');el.textContent=game==='Buckshot'?(lock?'Recovery locked':'Recovery available')+(guard?' · Guarded':''):''}
if($('aiItems'))$('aiItems').textContent=active?abilityKeys.filter(k=>aiStock[k]>0).map(k=>abilityName(k)+' '+aiStock[k]).join(' · ')||'No abilities':''
}
function renderDuel(){renderBuck()}
function hitFX(type){const f=$('flash');f.className='flash';void f.offsetWidth;f.classList.add(type);if(type==='hit'){$('stage').classList.remove('shake');void $('stage').offsetWidth;$('stage').classList.add('shake');tone(85,.33,.13,'sawtooth',22)}else if(type==='anomaly'){tone(420,.5,.075,'sine',97);setTimeout(()=>tone(177,.26,.055,'triangle',240),120)}else tone(170,.12,.055,'triangle',60)}
function playerTurn(){if(game==='Buckshot'){buckTurn();return}if(!active)return;turnSide='player';locked=false;$('figure').className='figure idle';renderDuel();stageState('YOUR TURN');say(knowledge!==null?'Scanner: '+typeName(knowledge):'Your move.',riskText());controls('Your move',game==='The Experiment'?'Choose who receives the trial.':'Select a target or use an available ability.');callout(game==='The Experiment'?'“The subject may proceed.”':hp<=2?'“No more second chances.”':lv===4&&history.slice(-8).filter(x=>x==='opponent').length>5?'“You always turn the danger toward me.”':'“Take your time.”');
buttons([['Take it','A safe self-target restores a scan',()=>playerMove('self')],['Give to '+(game==='The Experiment'?'observer':'dealer'),'Send the hidden result to the opponent',()=>playerMove('opponent'),'danger'],...abilityKeys.filter(k=>abilityUsable(k)).map(k=>['Use '+abilityName(k).toLowerCase(),abilityDesc(k)+' · '+stock[k]+' left',()=>playerItem(k),'tool-action'])])}
async function useAbility(side,key){
if(!abilityUsable(key,side))return false;
const ai=side==='ai',stash=ai?aiStock:stock,who=ai?(game==='The Experiment'?'Observer':'Dealer'):'You',verb=ai?' uses ':' use ';
stash[key]--;stageState((ai?'OPPONENT ':'')+abilityName(key).toUpperCase(),true);say(who+verb+abilityName(key)+'.',abilityInfo[key].desc+'.');log(who+verb+abilityName(key)+'.');controls(ai?'Opponent using ability':'Using an ability',abilityName(key)+' · '+abilityInfo[key].desc);
if(ai){$('figure').className='figure acting';callout('“'+(key==='restore'?'Not yet.':key==='guard'?'I am ready.':key==='bypass'?'Set this aside.':'Let me see.')+'”')}else{const prop=Array.from($('tray').children).find(e=>e.dataset.key===key);prop?.classList.add('used')}
tone(360,.4,.045,'triangle',210);await sleep(ai?2400:1150);
if(key==='scan'){if(ai)aiKnowledge=deck.at(-1);else knowledge=deck.at(-1);say(ai?'Opponent has inspected the next result.':'Scanner: '+typeName(knowledge),ai?'Only the opponent knows what was revealed.':'You know what is coming.');log(ai?'Opponent now knows the next result.':'You scan: '+typeName(knowledge)+'.')}
else if(key==='bypass'){const x=deck.pop();knowledge=aiKnowledge=null;say('Result discarded: '+typeName(x),'No lives lost.');log(who+' discards '+typeName(x).toLowerCase()+'.');$('indicator').textContent='⏏';hitFX(x===2?'anomaly':'safe')}
else if(key==='guard'){if(ai)aiShield=true;else playerShield=true;say(who+(ai?' is':' are')+' guarded.','The next incoming hazard is absorbed.');log(who+' activates a guard.');hitFX('anomaly')}
else if(key==='restore'){if(ai)enemy=Math.min(5,enemy+1);else hp=Math.min(5,hp+1);say('Life restored.','Recovery remains available until falling below three lives.');log(who+' restores one life.');hitFX('anomaly')}
updateHealth();await sleep(ai?1800:900);$('figure').className='figure idle';renderDuel();return true
}
async function playerItem(item){if(!active||locked||turnSide!=='player'||!abilityUsable(item))return;lockActions();await useAbility('player',item);if(!deck.length)await replenish();playerTurn()}
async function playerMove(target){if(!active||locked||turnSide!=='player')return;lockActions();history.push(target);save('nlHistory',history.slice(-100));await resolveMove('player',target);if(!active)return;await replenish();await enemyTurn()}
async function resolveMove(side,target){
if(!active||!deck.length)return;const isAI=side==='ai',toEnemy=(isAI&&target==='self')||(!isAI&&target==='opponent'),who=isAI?(game==='The Experiment'?'Observer':'Dealer'):'You',targetName=toEnemy?(game==='The Experiment'?'the observer':'the dealer'):'you';
stageState(isAI?'OPPONENT SELECTS':'RESOLVING',true);say(who+(isAI?' selects ':' select ')+targetName+'.','The result is still concealed.');log(who+(isAI?' selects ':' select ')+targetName+'.');controls(isAI?'Opponent selected a target':'Resolving your choice',targetName.toUpperCase());
const d=$('device');if(isAI){$('figure').className='figure acting';callout('“My choice is made.”');await sleep(1600);$('figure').className='figure aiming'}d.className='device '+(toEnemy?'point-enemy':'point-you');stageState(isAI?'OPPONENT AIMS':'TARGET SELECTED',true);tone(90,.27,.055,'triangle',55);await sleep(isAI?2200:1100);stageState('REVEALING RESULT',true);say('The sequence is resolving…','Wait for the result.');await sleep(isAI?1100:600);
const result=deck.pop();knowledge=aiKnowledge=null;$('indicator').textContent=result===1?'!':result===2?'✳':'○';d.className='device '+(result===1?'hazard':result===2?'anomaly':'safe');let consequence='';
if(result===1){const shield=toEnemy?aiShield:playerShield;if(shield){if(toEnemy)aiShield=false;else playerShield=false;hitFX('anomaly');consequence=(toEnemy?'Opponent’s':'Your')+' guard absorbs the hazard.';say('GUARDED',consequence)}else{if(toEnemy){enemy--;if(game==='Buckshot'&&enemy<3)aiRecoveryLocked=true}else{hp--;if(game==='Buckshot'&&hp<3)playerRecoveryLocked=true}hitFX('hit');consequence=(toEnemy?'Opponent loses':'You lose')+' 1 life.';if(game==='Buckshot'&&(toEnemy?enemy===2:hp===2))consequence+=' Recovery is now permanently locked.';say('HAZARD',consequence)}}
else if(result===2){(isAI?aiStock:stock).scan=Math.min(2,((isAI?aiStock:stock).scan||0)+1);hitFX('anomaly');consequence=who+' gained a scan charge.';say('ANOMALY',consequence)}
else{hitFX('safe');consequence='No lives lost.';if(target==='self'){const stash=isAI?aiStock:stock;stash.scan=Math.min(2,(stash.scan||0)+1);consequence+=' '+who+' recover'+(isAI?'s':'')+' a scan charge.'}say('SAFE',consequence)}
log(who+' · '+typeName(result)+' · '+consequence);updateHealth();stageState('RESULT REVEALED');controls('Result revealed',consequence);await sleep(isAI?2300:1650);$('figure').className='figure idle';renderDuel();if(hp<=0||enemy<=0){finish(enemy<=0);return}await sleep(isAI?900:500)
}
async function replenish(){if(deck.length||!active)return;round++;await roundIntro(false)}
function aiTarget(){const risk=deck.filter(x=>x===1).length/deck.length;const chance=lv===0?.52:lv===1?(risk>=.5?.82:.42):lv===2?(risk>=.5?.9:risk>=.3?.66:.18):lv===3?(risk>=.5?.96:risk>=.3?.75:.09):(risk>=.5?.98:risk>=.3?.83:.05);if(aiKnowledge!==null)return aiKnowledge===1?'opponent':aiKnowledge===2?'self':lv>=2?'self':Math.random()<.4?'opponent':'self';if(risk===0&&lv>0)return 'self';if(risk===1&&lv>0)return 'opponent';return Math.random()<chance?'opponent':'self'}
async function enemyTurn(){
if(!active)return;turnSide='ai';lockActions();controls('Opponent’s turn','Watch each move before the result.');stageState('OPPONENT THINKING',true);callout(game==='The Experiment'?'“Processing behavioral response…”':'“Let me think.”');say(game==='The Experiment'?'The observer considers the odds.':'The dealer studies the remaining rounds.',riskText());await sleep(rnd(2600,3500));
const risk=()=>deck.filter(x=>x===1).length/deck.length;
if(abilityUsable('restore','ai')&&(lv>=2||Math.random()<.75))await useAbility('ai','restore');
if(abilityUsable('guard','ai')&&risk()>0&&(lv>=2||Math.random()<.7))await useAbility('ai','guard');
if(abilityUsable('scan','ai')&&risk()>0&&risk()<1&&(lv>=2||Math.random()<.68))await useAbility('ai','scan');
if(abilityUsable('bypass','ai')&&deck.length>1&&(aiKnowledge===0&&lv>=2||risk()<.4&&lv>=3&&Math.random()<.6)){await useAbility('ai','bypass');if(!deck.length)await replenish()}
stageState('OPPONENT DECIDING',true);say('The opponent chooses a target.','No hidden actions are being resolved.');await sleep(1400);
await resolveMove('ai',aiTarget());if(!active)return;await replenish();playerTurn()
}


// NO LUCK's original tactical inventory. Effects act on fictional sequence tokens.
const items={
 eject:{name:'Eject can',icon:'▥',desc:'Discard the current token without damage.'},
 lens:{name:'Lens',icon:'◉',desc:'Inspect the current token privately.'},
 surge:{name:'Surge chip',icon:'ϟ',desc:'Double the next hazard outcome this turn. Consumed by the next reveal.'},
 restraint:{name:'Restraint clip',icon:'⛓',desc:'The opponent skips their next turn. Cannot stack.'},
 repair:{name:'Recovery pack',icon:'✚',desc:'Restore one life, up to five. Recovery permanently locks below three.'},
 flip:{name:'Polarity switch',icon:'⇄',desc:'Flip the current token between hazard and safe.'},
 borrow:{name:'Override token',icon:'⌁',desc:'Choose an opponent item and immediately activate it. No chaining overrides.'},
 receiver:{name:'Receiver',icon:'▤',desc:'Identify a random remaining token and its position, counting from the next reveal.'},
 serum:{name:'Unstable tonic',icon:'◈',desc:'50% chance to restore up to two lives; otherwise lose one. Recovery lock applies.'}
};
const itemPool=Object.keys(items),freshSlots=()=>Array(8).fill(null);
let pInventory=freshSlots(),aInventory=freshSlots(),selectedSlot=-1,borrowMode=false,pBoost=false,aBoost=false,pSkip=false,aSkip=false,pIntel=[],aIntel=[],buckResult='',buckScene=null,sceneAction='',introResolve=null;
let buckSeen=[],buckFlipped=false,buckDropping=false,buckDropStarted=0,newBuckSlots={player:new Set(),ai:new Set()};
function resetBuck(){buckSeen=[];buckFlipped=false;buckDropping=false;newBuckSlots={player:new Set(),ai:new Set()};knowledge=aiKnowledge=null;pInventory=freshSlots();aInventory=freshSlots();selectedSlot=-1;borrowMode=false;pBoost=aBoost=pSkip=aSkip=false;pIntel=[];aIntel=[];buckResult='';sceneAction=''}
function inv(side){return side==='ai'?aInventory:pInventory}
function addSupply(side,key){let slots=inv(side),i=slots.indexOf(null);if(i<0)return false;slots[i]=key;newBuckSlots[side].add(i);return true}
function supply(side,n,first){const got=[];let pool=first?shuffle([...itemPool]):itemPool;for(let i=0;i<n;i++){const k=first?pool[i%pool.length]:pool[Math.floor(Math.random()*pool.length)];if(!addSupply(side,k))break;got.push(k)}return got}
function usableBuck(key,side){if(!key)return false;const ai=side==='ai',healLocked=ai?aiRecoveryLocked:playerRecoveryLocked,lives=ai?enemy:hp,opp=inv(ai?'player':'ai');if(key==='repair')return !healLocked&&lives>=3&&lives<5;if(key==='serum')return !healLocked&&lives>=3&&lives<5;if(key==='surge')return !(ai?aBoost:pBoost);if(key==='restraint')return !(ai?pSkip:aSkip);if(key==='lens')return currentKnowledge(side)===null&&deck.length>0;if(key==='borrow')return opp.some(k=>k&&k!=='borrow'&&usableBuck(k,side));return deck.length>0}
function disabledReason(key,side='player'){if(!key)return 'Empty slot';if(['repair','serum'].includes(key)&& (side==='ai'?aiRecoveryLocked:playerRecoveryLocked))return 'Recovery locked for the rest of the match.';if(['repair','serum'].includes(key)&&(side==='ai'?enemy:hp)===5)return 'Already at full health.';if(key==='borrow')return 'No usable opposing items.';if(key==='surge')return 'Surge already primed.';if(key==='restraint')return 'Opponent already restrained.';if(key==='lens')return 'Current token already known.';return items[key].desc}
function takeDamage(side,n){if(side==='ai'){enemy=Math.max(0,enemy-n);if(enemy<3)aiRecoveryLocked=true}else{hp=Math.max(0,hp-n);if(hp<3)playerRecoveryLocked=true}}
function heal(side,n){if(side==='ai'){if(!aiRecoveryLocked&&enemy>=3)enemy=Math.min(5,enemy+n)}else if(!playerRecoveryLocked&&hp>=3)hp=Math.min(5,hp+n)}
function setKnowledge(side,x){if(side==='ai')aiKnowledge=x;else knowledge=x}
function currentKnowledge(side){let base=side==='ai'?aiKnowledge:knowledge;let intel=(side==='ai'?aIntel:pIntel).find(x=>x.pos===1);return base??intel?.value??null}
function popToken(){const value=deck.pop();if(value===0||value===1)buckSeen.push(buckFlipped?1-value:value);buckFlipped=false;knowledge=aiKnowledge=null;for(const list of [pIntel,aIntel])for(let i=list.length-1;i>=0;i--){list[i].pos--;if(list[i].pos<1)list.splice(i,1)}return value}
function flipToken(){if(!deck.length)return;buckFlipped=!buckFlipped;deck[deck.length-1]=1-deck.at(-1);if(knowledge!==null)knowledge=1-knowledge;if(aiKnowledge!==null)aiKnowledge=1-aiKnowledge;for(const list of [pIntel,aIntel])for(const x of list)if(x.pos===1)x.value=1-x.value}
function resetBuckScene(){if(buckScene){buckScene.stop=true;buckScene=null}const el=$('buckCanvas');if(el&&el.parentElement)el.remove()}
// A perspective-projected 3D scene with procedural geometry and lighting, no imported models.
function ensureBuckScene(){
if(buckScene&&!buckScene.stop)return;const c=document.createElement('canvas');c.id='buckCanvas';c.className='buck-scene';c.setAttribute('aria-label','Perspective view of a shadowy opponent and table');$('stage').prepend(c);const ctx=c.getContext?.('2d');if(!ctx)return;
const scene={stop:false,c,ctx,lean:0,reach:0};buckScene=scene;
if(typeof window==='undefined'||!window.requestAnimationFrame)return;
const mode=game;let last=-Infinity;const frame=ts=>{if(scene.stop||game!==mode)return;if(!document.hidden&&ts-last>=(active?40:100)){drawBuckScene(scene,ts);last=ts}window.requestAnimationFrame(frame)};$('stage').classList.add('scene-ready');window.requestAnimationFrame(frame)
}
function drawBuckScene(scene,t){
const c=scene.c,ctx=scene.ctx,w=c.clientWidth||800,h=c.clientHeight||580,ratio=Math.min(2,window.devicePixelRatio||1);if(c.width!==Math.round(w*ratio)||c.height!==Math.round(h*ratio)){c.width=Math.round(w*ratio);c.height=Math.round(h*ratio)}ctx.setTransform(ratio,0,0,ratio,0,0);
const lab=false,emergency=false;const sky=ctx.createRadialGradient(w*.5,h*.2,1,w*.5,h*.5,h*.75);sky.addColorStop(0,lab?(emergency?'#562b2b':'#355c61'):'#4c3830');sky.addColorStop(.55,lab?'#111c20':'#171511');sky.addColorStop(1,lab?'#03090b':'#070706');ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
const cam=lab?[0,3.6,9.3]:[0,3.9,7.9],look=lab?[0,1.6,-1.7]:[0,1.05,-1.25],sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0),norm=a=>{let m=Math.hypot(...a)||1;return a.map(x=>x/m)},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],forward=norm(sub(look,cam)),right=norm(cross(forward,[0,1,0])),up=cross(right,forward),f=Math.min(w,h)*1.22,faces=[];
function project(v){const q=sub(v,cam),z=dot(q,forward);return [w*.5+dot(q,right)*f/z,h*.50-dot(q,up)*f/z,z]}
function face(v,col){const pp=v.map(project);if(pp.some(p=>p[2]<=.1))return;let n=norm(cross(sub(v[1],v[0]),sub(v[2],v[0])));const light=(lab?.51:.48)+.48*Math.max(0,dot(n,norm([-.4,1,1])));faces.push({p:pp,z:pp.reduce((s,p)=>s+p[2],0)/pp.length,col:col.map(x=>Math.round(x*light))})}
function box(x,y,z,dx,dy,dz,col,rot=0){const vs=[];for(const [a,b,d] of [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]){let X=a*dx/2,Z=d*dz/2;vs.push([x+X*Math.cos(rot)-Z*Math.sin(rot),y+b*dy/2,z+X*Math.sin(rot)+Z*Math.cos(rot)])}for(const ix of [[0,3,2,1],[4,5,6,7],[0,4,7,3],[1,2,6,5],[3,7,6,2],[0,1,5,4]])face(ix.map(i=>vs[i]),col)}
function ellipsoid(x,y,z,rx,ry,rz,col){let v=[];for(let i=0;i<=8;i++){let q=Math.PI*i/8;let ring=[];for(let j=0;j<12;j++){let a=j*Math.PI/6;ring.push([x+rx*Math.sin(q)*Math.cos(a),y+ry*Math.cos(q),z+rz*Math.sin(q)*Math.sin(a)])}v.push(ring)}for(let i=0;i<8;i++)for(let j=0;j<12;j++)face([v[i][j],v[i+1][j],v[i+1][(j+1)%12],v[i][(j+1)%12]],col)}

// Build two distinct perspective environments, with architectural details and lighting.
if(lab){
const base=[35,56,60],metal=[58,84,88],dark=[15,27,32],trim=[96,134,139],lamp=emergency?[240,89,77]:[146,222,211];
box(0,-.18,-1,16,.3,15,[23,42,43]);box(0,2.8,-6.0,15,5.9,.35,base);box(-6.3,2.7,-2.5,.3,5.8,7,dark);box(6.3,2.7,-2.5,.3,5.8,7,dark);
for(let i=-5;i<=5;i++){box(i, .005,-1.1,.025,.015,9,[40,62,65]);box(i,2.85,-5.79,.028,5.7,.015,[10,23,24])}
for(let z=-4;z<=3;z++)box(0,.005,z,12,.018,.025,[40,62,65]);for(let y=.65;y<5.5;y+=.72)box(0,y,-5.77,13,.027,.018,[16,31,34]);
for(const x of [-4.7,4.7]){box(x,2.25,-4.6,1.9,3.75,.6,metal);box(x,2.75,-4.24,1.5,2.3,.12,dark);box(x,2.75,-4.15,1.3,2.0,.045,[23,63,65]);for(let j=0;j<4;j++){box(x,1.02+j*.28,-4.22,1.45,.09,.09,[70,116,110]);box(x-.55,1.1+j*.28,-4.13,.08,.06,.04,lamp)}box(x,4.35,-4.57,.13,.5,.13,[65,92,95]);box(x,4.65,-3.1,2.3,.11,.11,trim)}
// Observation booth framing + a sterile overhead light.
box(0,4.38,-3.8,3.2,.21,.4,trim);box(-1.58,2.25,-3.8,.22,4.4,.35,metal);box(1.58,2.25,-3.8,.22,4.4,.35,metal);box(0,.18,-3.8,3.2,.35,.45,metal);box(0,2.3,-4.82,2.8,3.7,.09,[13,32,37]);box(0,4.23,-3.75,2.75,.045,.04,lamp);box(-1.39,2.2,-3.61,.045,3.7,.04,lamp);box(1.39,2.2,-3.61,.045,3.7,.04,lamp);
box(0,4.5,-.6,3.2,.13,.68,[82,104,104]);box(0,4.41,-.6,2.7,.04,.55,lamp);for(const x of [-2.5,2.5]){box(x,4.0,-3,.1,.15,5.0,trim);box(x,3.25,-5,.1,1.5,.12,trim)}
// Clinical console; its central containment cell is not a casino table.
box(0,.55,.7,4.8,.95,2.8,metal);box(0,1.08,.7,5.10,.18,3.0,[94,131,132]);box(0,1.18,.72,4.8,.07,2.68,[37,62,67]);for(const x of [-1.75,1.75]){box(x,1.33,.3,.68,.24,.86,[18,31,34]);box(x,1.47,.3,.56,.04,.67,[66,113,109]);for(let j=0;j<3;j++)box(x-.19+j*.19,1.51,.45,.08,.025,.085,lamp)}
}else{
box(0,-.18,-.9,14,.3,12,[37,33,29]);box(0,2.3,-5.5,13,5,.35,[52,43,35]);box(-5.8,2,-2.5,.25,5,6,[32,29,25]);box(5.8,2,-2.5,.25,5,6,[32,29,25]);
for(let i=-6;i<=6;i++){box(i*.9,2.5,-5.26,.035,4.8,.035,[71,55,46]);box(i*.9,.005,-1,.025,.015,8,[59,46,36])}
for(let y=.45;y<=4.5;y+=.56)box(0,y,-5.25,11.5,.035,.03,[24,23,21]);for(let z=-4;z<=3;z++)box(0,.006,z,11.5,.012,.022,[53,40,31]);
box(3.75,1.6,-5.02,1.70,3.2,.21,[60,47,35]);box(3.75,1.6,-4.89,1.38,2.93,.075,[28,25,22]);box(4.22,1.45,-4.80,.12,.095,.07,[135,110,72]);box(3.75,3.55,-4.78,1.5,.2,.12,[98,45,32]);
box(-3.67,2.15,-5.0,2.15,.92,.22,[26,24,20]);for(let y=0;y<6;y++)box(-3.67,1.83+y*.12,-4.83,1.9,.045,.07,[65,55,42]);
for(const x of [-4.8,4.9]){box(x,3.83,-2.7,.2,.22,5.4,[71,57,45]);box(x,2.8,-5,.22,2.0,.2,[79,66,52]);box(x,.55,-3.7,.96,.92,1.2,[78,56,36]);box(x,.99,-3.7,.94,.07,1.18,[105,78,49]);box(x-.1,1.27,-3.85,.65,.46,.65,[59,46,33])}
box(0,4,-1.6,1.45,.17,.59,[139,99,62]);box(0,3.90,-1.6,1.05,.045,.46,[240,188,110]);box(0,4.5,-1.6,.09,.9,.09,[73,64,45]);
box(0,.58,-2.35,2.0,1.0,.3,[37,32,27]);box(0,1.65,-2.5,1.9,1.7,.24,[29,28,26]);box(0,.95,.4,5.75,.25,3.5,[100,61,38]);box(0,1.11,.4,5.55,.11,3.3,[83,69,53]);for(let i=-2;i<=2;i++)box(i*1.04,1.176,.4,.018,.01,3.1,[34,28,22]);box(-2.3,.36,1.65,.31,1.2,.35,[49,32,22]);box(2.3,.36,1.65,.31,1.2,.35,[49,32,22]);
}
// The dealer is an original masked figure, with state-driven lean and reach.
const targetReach=(lab?(/SELECT|RESOLV|PROBE|PURGE|EQUIPMENT/.test(phase)):sceneAction.includes('ACT')||sceneAction.includes('USE')||sceneAction.includes('AIM'))?1:0;scene.reach+=(targetReach-scene.reach)*.037;scene.lean+=(targetReach-scene.lean)*.028;const lean=scene.lean*.34,breathe=Math.sin(t*.0015)*.035;

const original=monsterStyles[lv]||monsterStyles[1],style=lab?{...original,skin:original.skin.map((v,i)=>Math.round(v*(i===0?.78:i===1?1.12:1.19))),mask:original.mask.map((v,i)=>Math.round(v*(i===0?.78:i===1?1.08:1.19))),bodyColor:[22+lv*3,41+lv*2,49+lv*4]}:original,headY=2.55+breathe+style.raise+(lab?.25:0),bodyScale=style.body,rx=style.rx,ry=style.ry,rz=style.rz;
box(0,1.65+breathe+(lab?.14:0),-1.72+lean,1.05*bodyScale,1.03+style.raise+(lab?.25:0),.55,style.bodyColor);
box(0,2.15+style.raise*.5,-1.75+lean,.33,.45+style.raise,.35,style.skin);ellipsoid(0,headY,-1.7+lean,rx,ry,rz,style.skin);
if(lv<4)ellipsoid(0,headY-.04,-1.36+lean,rx*.82,ry*.77,.13,style.mask);
if(lv===4){ellipsoid(0,headY,-1.25+lean,.27,.37,.14,[8,10,11]);ellipsoid(0,headY-.08,-1.1+lean,.13,.25,.035,[78,25,22]);}
for(const x of [-rx*.34,rx*.34]){ellipsoid(x,headY+.05,-1.25+lean,style.eyeSize,.063+lv*.007,.04,[7,10,10]);if(lv>0)ellipsoid(x,headY+.05,-1.20+lean,.025+lv*.007,.016+lv*.004,.019,style.eye)}
if(lv===0)box(0,headY-.22,-1.25+lean,.16,.025,.035,[38,30,25]);else if(lv===1)box(0,headY-.2,-1.25+lean,.22,.04,.035,[30,24,20]);else{box(0,headY-.22,-1.25+lean,.29,.115,.045,[12,9,8]);for(let i=-2;i<=2;i++)box(i*.045,headY-.185,-1.21+lean,.023,.07,.025,[146,129,96])}
if(lv>=2){for(const side of [-1,1]){ellipsoid(side*rx*.88,headY+ry*.55,-1.75+lean,.095,.19+lv*.055,.12,style.skin);if(lv>=3){box(side*rx,headY+ry*.67,-1.72+lean,.16,.36,.16,style.skin,side*.3);ellipsoid(side*rx*1.15,headY+ry*.98,-1.72+lean,.09,.19,.095,style.mask)}}}
if(lv===4){for(let j=0;j<3;j++){let x=(j-1)*rx*.65;ellipsoid(x,headY+ry*.72,-1.85+lean,.06,.26,.09,[20,20,22])}}
if(lab&&lv>=3){const twitch=lv===4?Math.sin(t*.002)*.07:0;for(const side of [-1,1]){for(let j=0;j<(lv===4?3:2);j++){let y=headY+.32-j*.18;box(side*(rx*.93+j*.065),y,-1.4+lean,.07,.12,.1,lv===4?[177,42,54]:[232,103,52])}for(let j=0;j<3;j++)box(side*(.68+j*.13),2.2-j*.18+breathe+twitch,-1.65+lean,.12,.62,.16,style.bodyColor,side*.43);for(let j=0;j<4;j++)box(side*(.54+j*.10),1.16,-.57+scene.reach*.32,.065,.10,.48,[23,28,30],side*.13)}if(lv===4){ellipsoid(0,headY-.27,-1.02+lean,.14,.29,.065,[6,7,9]);for(let j=0;j<5;j++)box((j-2)*.048,headY-.10,-.95+lean,.024,.085,.035,[128,109,103]);for(let j=0;j<3;j++)box(0,headY+.26+j*.13,-1.22+lean,.035,.045,.035,[155,49,58])}}
box(-.65*bodyScale,1.57,-1.39,.32,.65,.43,style.bodyColor,-.2);box(.65*bodyScale,1.57,-1.39+scene.reach*.55,.32,.6,.43+scene.reach*.25,style.bodyColor,.2);box(-.69*bodyScale,1.17,-.97,.28,.19,.52,style.skin,-.1);box(.65*bodyScale,1.17,-.97+scene.reach*.82,.29,.19,.52,style.skin,.18);
// Abstract sequence device and shallow equipment trays.
{box(0,1.24,.25,1.55,.23,.58,[65,68,63]);box(0,1.38,.25,.52,.045,.35,[122,102,68]);
 function prop(key,x,z,lift){const y=1.23+lift;
  if(key==='eject'){box(x,y+.12,z,.16,.23,.16,[120,86,50]);box(x,y+.245,z,.17,.035,.17,[173,166,143]);box(x,y+.10,z+.086,.12,.09,.014,[175,123,64])}
  else if(key==='lens'){box(x-.05,y+.04,z,.21,.07,.21,[124,116,96]);box(x-.05,y+.085,z,.15,.025,.15,[90,161,164]);box(x+.13,y+.04,z,.15,.07,.065,[53,45,35])}
  else if(key==='surge'){box(x,y+.055,z,.28,.10,.16,[63,77,49]);box(x,y+.12,z,.13,.025,.10,[207,161,66]);for(let j=-1;j<2;j++)box(x+j*.09,y+.055,z+.095,.025,.025,.03,[183,153,96])}
  else if(key==='restraint'){for(const off of [-.09,.09]){box(x+off,y+.08,z-.07,.13,.12,.045,[125,126,118]);box(x+off,y+.08,z+.07,.13,.12,.045,[125,126,118]);box(x+off-.06,y+.08,z,.035,.12,.14,[125,126,118]);box(x+off+.06,y+.08,z,.035,.12,.14,[125,126,118])}}
  else if(key==='repair'){box(x,y+.085,z,.27,.16,.19,[135,117,76]);box(x,y+.17,z,.17,.025,.06,[183,57,49]);box(x,y+.18,z,.06,.025,.16,[183,57,49])}
  else if(key==='flip'){box(x,y+.06,z,.27,.11,.17,[74,80,71]);box(x,y+.14,z,.08,.10,.07,[168,79,63]);box(x-.075,y+.13,z,.035,.035,.04,[139,185,105])}
  else if(key==='borrow'){box(x,y+.04,z,.21,.07,.21,[102,103,112],.28);box(x,y+.085,z,.12,.025,.12,[164,109,187],.28)}
  else if(key==='receiver'){box(x,y+.08,z,.25,.15,.16,[56,65,72]);box(x,y+.17,z,.16,.025,.09,[99,160,153]);box(x+.08,y+.19,z-.055,.025,.12,.025,[143,139,124])}
  else if(key==='serum'){box(x,y+.12,z,.115,.23,.115,[98,146,102]);box(x,y+.255,z,.09,.06,.09,[159,143,113]);box(x,y+.09,z+.06,.08,.055,.014,[204,191,125])}
 }
 for(let i=0;i<8;i++){const k=i%4,x=(i<4?-1:1)*(1.32+(k%2)*.62),z=Math.floor(k/2)*.45;box(x,1.183,-.7+z,.52,.045,.38,[49,40,31]);box(x,1.183,1.06+z,.52,.045,.38,[49,40,31]);for(const [side,item,depth] of [['ai',aInventory[i],-.7+z],['player',pInventory[i],1.06+z]])if(item){const lift=buckDropping&&newBuckSlots[side].has(i)?Math.max(0,1-(t-buckDropStarted-k*95-(side==='ai'?80:0))/700)*.8:0;prop(item,x,depth,lift)}}}
faces.sort((a,b)=>b.z-a.z);for(const q of faces){ctx.beginPath();q.p.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.closePath();ctx.fillStyle='rgb('+q.col.join(',')+')';ctx.fill();ctx.strokeStyle='rgba(0,0,0,.22)';ctx.lineWidth=.5;ctx.stroke()}
const fog=ctx.createRadialGradient(w*.5,h*.37,h*.10,w*.5,h*.55,h*.7);fog.addColorStop(0,'#0000');fog.addColorStop(.75,'#0002');fog.addColorStop(1,lab?'#0009':'#000c');ctx.fillStyle=fog;ctx.fillRect(0,0,w,h)
}
function hideItemHover(){const tip=$('itemHover');if(tip)tip.hidden=true}
function showItemHover(anchor,key,side){
const tip=$('itemHover');if(!tip||!items[key])return;
tip.replaceChildren();const title=document.createElement('strong'),desc=document.createElement('div');title.textContent=items[key].name;desc.textContent=items[key].desc;tip.append(title,desc);
if(active&&side==='player'&&!usableBuck(key,side)){const note=document.createElement('span');note.className='hover-note';note.textContent=disabledReason(key,side);tip.append(note)}
tip.hidden=false;const rect=anchor.getBoundingClientRect(),size=tip.getBoundingClientRect(),vw=document.documentElement.clientWidth,vh=document.documentElement.clientHeight;tip.style.left=Math.max(8,Math.min(vw-size.width-8,rect.left+rect.width/2-size.width/2))+'px';tip.style.top=(rect.top-size.height-9>=8?rect.top-size.height-9:Math.min(vh-size.height-8,rect.bottom+9))+'px'
}
function slotButton(k,i,side){const b=document.createElement('button');b.className='slot'+(!k?' empty':'')+(side==='player'&&selectedSlot===i?' selected':'');const number=document.createElement('span'),icon=document.createElement('span'),name=document.createElement('span');number.className='slot-no';number.textContent=i+1;icon.className='slot-icon';icon.textContent=k?items[k].icon:'·';name.className='slot-name';name.textContent=k?items[k].name:'Empty';b.append(number,icon,name);b.setAttribute('aria-label',(side==='ai'?'Opponent ':'Your ')+'slot '+(i+1)+': '+(k?items[k].name:'Empty'));b.disabled=!active||locked||turnSide!=='player'||!k||(side==='ai'&&(!borrowMode||k==='borrow'||!usableBuck(k,'player')));if(side==='ai'&&!b.disabled)b.className+=' can-steal';b.onclick=side==='player'?()=>chooseSlot(i):()=>borrowSlot(i);const wrap=document.createElement('div');wrap.className='slot-wrap'+(buckDropping&&k&&newBuckSlots[side].has(i)?' supply-drop':'');wrap.style.animationDelay=((i%4)*95+(side==='ai'?80:0))+'ms';wrap.append(b);if(k){wrap.addEventListener('pointerenter',()=>showItemHover(wrap,k,side));wrap.addEventListener('pointerleave',hideItemHover);b.addEventListener('focus',()=>showItemHover(wrap,k,side));b.addEventListener('blur',hideItemHover);b.setAttribute('aria-describedby','itemHover')}return wrap}
function renderBuck(){hideItemHover();renderOdds();
ensureBuckScene();const v=$('visual');v.innerHTML='<div class="hud"><div class="health"><span>YOU</span><div class="pips" id="youPips"></div><div class="recovery" id="youRecovery"></div></div><div class="health"><span>DEALER</span><div class="pips" id="aiPips"></div><div class="recovery" id="aiRecovery"></div></div></div><div class="buck-action-tag" id="buckTag" hidden></div><div class="opponent-inventory"><div class="inventory-heading"><span>Opponent supplies</span><span id="enemyCount"></span></div><div class="inventory-grid table-slots" id="enemyTray"></div></div><div class="buck-panel"><div class="buck-device" id="device"><div class="device-indicator" id="indicator">?</div></div><div class="buck-sequence" id="deck"></div><div class="buck-round-info" id="duelInfo"></div><div class="inventory-wrap"><div class="inventory-heading"><span>Your inventory</span><span id="playerCount"></span></div><div class="inventory-grid table-slots" id="buckTray"></div><div class="inventory-detail" id="itemDetail"></div></div></div>';
updateHealth();$('enemyCount').textContent=aInventory.filter(Boolean).length+' / 8';$('playerCount').textContent=pInventory.filter(Boolean).length+' / 8';
for(let i=0;i<8;i++){$('buckTray').append(slotButton(pInventory[i],i,'player'));$('enemyTray').append(slotButton(aInventory[i],i,'ai'))}
// Only display information earned from items; never render one marker per remaining shot.
const hints=new Map(pIntel.map(x=>[x.pos,x.value]));const next=currentKnowledge('player');if(next!==null)hints.set(1,next);
if(!hints.size){const e=document.createElement('span');e.className='shell';e.textContent='?';e.title='Chamber contents hidden';$('deck').append(e)}
else for(const [pos,value] of [...hints].sort((a,b)=>a[0]-b[0])){const e=document.createElement('span');e.className='shell known '+(value===1?'danger':'safe');e.textContent=pos+':'+(value===1?'!':'○');e.title='Private clue: position '+pos+' is '+typeName(value);$('deck').append(e)}
$('duelInfo').textContent='ROUND '+round+' · '+(active?riskText():'Awaiting sequence')+(pBoost?' · SURGE ACTIVE':'')+(aSkip?' · OPPONENT RESTRAINED':'')+(pSkip?' · YOU RESTRAINED':'');
const k=pInventory[selectedSlot];$('itemDetail').textContent=borrowMode?'Select a highlighted opponent slot.':k?items[k].name+' — '+(usableBuck(k,'player')?items[k].desc:disabledReason(k)):'Select an item to inspect, then confirm to use it.';
$('indicator').textContent=buckResult|| (currentKnowledge('player')===1?'!':currentKnowledge('player')===0?'○':'?')
}
function buckTag(text){const t=$('buckTag');if(!t)return;t.hidden=!text;t.textContent=text||''}
function chooseSlot(i){if(!active||locked||turnSide!=='player'||!pInventory[i])return;selectedSlot=selectedSlot===i?-1:i;borrowMode=false;renderBuck();buckButtons()}
function buckButtons(){
let k=pInventory[selectedSlot];if(borrowMode){controls('Select opponent item','Select a highlighted slot in the opponent’s inventory.');buttons([['Cancel','Keep your Override token',()=>{borrowMode=false;renderBuck();buckButtons()}]]);return}
controls('Your move',k?'Use the selected item or choose a target.':'Select an inventory slot, or choose a target.');
const opts=[['Take it','A safe self-target keeps your turn',()=>buckPlayerMove('self')],['Give to dealer','Send the hidden result to the opponent',()=>buckPlayerMove('opponent'),'danger'],['Forfeit','Lose this wager',()=>{if(confirm('Forfeit this wager?'))buckServerStep('forfeit')},'danger']];
if(k){if(usableBuck(k,'player'))opts.unshift(['Use '+items[k].name,items[k].desc,()=>confirmSlot(selectedSlot),'buck-choice']);else opts.unshift(['Deselect',disabledReason(k),()=>{selectedSlot=-1;renderBuck();buckButtons()}])}buttons(opts)
}
function buckTurn(){if(!active)return;turnSide='player';locked=false;selectedSlot=-1;borrowMode=false;buckResult='';sceneAction='';renderBuck();stageState('YOUR TURN');say(currentKnowledge('player')!==null?'You know the next result: '+typeName(currentKnowledge('player')):'Your move.',riskText());callout(hp<3?'“No second chances.”':'“Choose carefully.”');buckButtons()}
function ruleWait(ms){return new Promise(resolve=>{let done=false;const end=()=>{if(done)return;done=true;resolve()};const b=document.createElement('button');b.className='continue';b.textContent='Continue';b.onclick=end;const inner=$('cinematic').children[0];inner.append(b);setTimeout(end,ms)})}
async function buckRoundIntro(first=false){
lockActions();buttons([]);sceneAction='';controls('Round briefing','Read the rules and new supplies before proceeding.');stageState('ROUND BRIEFING',true);callout('');
if(first){resetBuck();pInventory=freshSlots();aInventory=freshSlots();deck=[];renderBuck();overlay('THE INVENTORY','Five lives. A hidden sequence. Eight supply slots.','THE RULES');const inner=$('cinematic').children[0],rules=document.createElement('div');rules.className='rules-list';for(const text of ['Select an item to inspect its effect, then choose Use. Unused supplies carry over. The first drop awards 1–3 items; later drops award 1–4, filling only empty slots.','Shot counts and types are hidden. A safe self-target earns another move; other results pass the turn. Hazards cost a life; the Surge chip can increase damage.','Five lives maximum. Once below three, you can never recover lives during that match.']){const e=document.createElement('div');e.textContent=text;rules.append(e)}inner.append(rules);say('Read the rules.','The briefing lasts 13 seconds, or Continue when ready.');tone(55,1.7,.10,'sine',36);await ruleWait(13000)}
pIntel=[];aIntel=[];knowledge=aiKnowledge=null;buckSeen=[];buckFlipped=false;newBuckSlots={player:new Set(),ai:new Set()};buckResult='';selectedSlot=-1;borrowMode=false;
const mix=makeBuckMix();deck=shuffle([...mix]);const supplyCount=1+Math.floor(Math.random()*(first?3:4));let got=supply('player',supplyCount,first),bot=supply('ai',supplyCount,first);
renderBuck();stageState('ROUND '+round+' LOADING',true);const title='ROUND '+round;say(title+' · Supplies delivered.','Supply roll: '+supplyCount+' each, limited by available slots.');log(title+' · '+riskText());log('You receive '+(got.map(k=>items[k].name).join(', ')||'no new supplies (inventory full)')+'.');
overlay(title,riskText()+' · Supply roll: '+supplyCount+' each. '+(got.length?got.length+' new supplies delivered to you.':'Your inventory is full.'),'SUPPLY DROP',got.map(k=>items[k].name),null);tone(76,1.2,.08,'triangle',45);await ruleWait(7500);
stageState('COUNTDOWN',true);for(let i=3;i>0;i--){overlay('SEQUENCE SEALED','Order is hidden. The inventory is ready.',title,[],null,i);tone(140,.20,.07,'sine',62);await sleep(900)}
overlay('BEGIN','The sequence is live.',title);tone(238,.55,.075,'triangle',74);await sleep(750);$('cinematic').className='cinematic exit';await sleep(650);$('cinematic').hidden=true;$('cinematic').className='cinematic';buckDropping=true;buckDropStarted=performance.now();renderBuck();tone(150,.12,.065,'triangle',52);await sleep(1100);buckDropping=false;newBuckSlots={player:new Set(),ai:new Set()};log(title+' begins.')
}
async function buckReload(){if(!active||deck.length)return;round++;await buckRoundIntro(false)}
async function activateBuck(side,key){
const ai=side==='ai',who=ai?'Dealer':'You';sceneAction='USE';moveCue(ai?'OPPONENT ITEM':'YOUR ITEM',items[key].name,items[key].icon);stageState((ai?'OPPONENT ':'')+items[key].name.toUpperCase(),true);say(who+(ai?' uses ':' use ')+items[key].name+'.',items[key].desc);buckTag((ai?'OPPONENT · ':'YOU · ')+items[key].name.toUpperCase());log(who+(ai?' uses ':' use ')+items[key].name+'.');controls(ai?'Opponent uses an item':'Using an item',items[key].desc);tone(290,.45,.04,'triangle',110);await sleep(ai?2050:1250);
let info='';
if(key==='eject'){let x=popToken();info=typeName(x)+' discarded. No damage.';buckResult='⏏';tone(100,.25,.05,'triangle',55)}
else if(key==='lens'){const x=deck.at(-1);setKnowledge(side,x);info=ai?'Dealer has private information.':'Current token: '+typeName(x)+'.'}
else if(key==='surge'){if(ai)aBoost=true;else pBoost=true;info='Next hazard outcome doubles this turn.'}
else if(key==='restraint'){if(ai)pSkip=true;else aSkip=true;info='Opponent will skip their next turn.'}
else if(key==='repair'){heal(side,1);info='One life restored.'}
else if(key==='flip'){flipToken();info='Current token polarity reversed.'}
else if(key==='receiver'){const pos=deck.length>1?2+Math.floor(Math.random()*(deck.length-1)):1,x=deck[deck.length-pos],list=ai?aIntel:pIntel;let old=list.findIndex(e=>e.pos===pos);if(old>=0)list.splice(old,1);list.push({pos,value:x});if(pos===1)setKnowledge(side,x);info=ai?'Dealer receives a private position hint.':'Position '+pos+' is '+typeName(x)+'.';if(!ai)log('Signal: position '+pos+' = '+typeName(x)+'.')}
else if(key==='serum'){if(Math.random()<.5){heal(side,2);info='Tonic stabilizes: up to two lives restored.'}else{takeDamage(side,1);info='Tonic backfires: one life lost.';hitFX('hit')}}
say(items[key].name.toUpperCase(),info);if(!ai||!['lens','receiver'].includes(key))log(info);updateHealth();await sleep(ai?1600:1150);sceneAction='';buckResult='';renderBuck();if(hp<=0||enemy<=0){finish(enemy<=0);return false}return true
}
async function confirmSlot(i){const key=pInventory[i];if(!active||locked||turnSide!=='player'||!usableBuck(key,'player'))return;if(key==='borrow'){borrowMode=true;renderBuck();buckButtons();return}await buckServerStep('item',{slot:i+1})}
async function borrowSlot(i){if(!active||locked||!borrowMode||pInventory[selectedSlot]!=='borrow')return;const key=aInventory[i];if(!key||key==='borrow'||!usableBuck(key,'player'))return;await buckServerStep('item',{slot:selectedSlot+1,steal:i+1})}
// Original synthesized effects: quiet mechanical tick versus a brief low, noisy impact.
function buckShotSound(hazard){
 if(!sound||!audio)return;
 try{const t=audio.currentTime, len=hazard?.28:.035,buf=audio.createBuffer(1,Math.max(1,Math.round(audio.sampleRate*len)),audio.sampleRate),data=buf.getChannelData(0);
 for(let i=0;i<data.length;i++){const x=i/data.length;data[i]=(Math.random()*2-1)*Math.exp(-x*(hazard?9:12))}
 const n=audio.createBufferSource(),g=audio.createGain(),filter=audio.createBiquadFilter();n.buffer=buf;filter.type=hazard?'lowpass':'highpass';filter.frequency.value=hazard?1250:1800;g.gain.value=hazard?.59:.10;n.connect(filter);filter.connect(g);g.connect(master||audio.destination);n.start(t);n.stop(t+len);
 tone(hazard?115:850,hazard?.24:.032,hazard?.20:.045,'sine',hazard?35:290);
 }catch{tone(hazard?110:750,hazard?.2:.035,hazard?.20:.035,'triangle',hazard?35:280)}
}
async function buckBlackout(hazard){
 let shade=$('buckBlackout');if(!shade){shade=document.createElement('div');shade.id='buckBlackout';shade.className='buck-blackout';shade.setAttribute('aria-hidden','true');document.body.append(shade)}
 shade.hidden=false;hideItemHover();buckShotSound(hazard);await sleep(hazard?820:560);shade.hidden=true;
}
async function buckResolve(side,target){
let ai=side==='ai',toAI=(ai&&target==='self')||(!ai&&target==='opponent'),who=ai?'Dealer':'You',targetLabel=toAI?'the dealer':'you';sceneAction='ACT';moveCue(ai?'OPPONENT SELECTS':'YOU SELECT',targetLabel,'◎');stageState(ai?'OPPONENT SELECTS':'TARGET SELECTED',true);say(who+(ai?' selects ':' select ')+targetLabel+'.','Wait for the reveal.');log(who+(ai?' selects ':' select ')+targetLabel+'.');buckTag((ai?'OPPONENT':'YOU')+' → '+targetLabel.toUpperCase());await sleep(ai?1550:600);sceneAction='AIM';const d=$('device');d.className='buck-device '+(toAI?'point-enemy':'point-you');stageState('RESOLVING',true);tone(88,.28,.05,'triangle',55);await sleep(ai?2350:1500);
const result=popToken(),boost=ai?aBoost:pBoost;if(ai)aBoost=false;else pBoost=false;await buckBlackout(result===1);buckResult=result===1?'!':'○';moveCue(typeName(result),result===1?'Hazard confirmed':'Safe result',buckResult,result===1);$('indicator').textContent=buckResult;d.className='buck-device '+(result===1?'hazard':'safe');let info;
if(result===1){let damage=boost?2:1;takeDamage(toAI?'ai':'player',damage);info=(toAI?'Opponent loses ':'You lose ')+damage+' '+(damage===1?'life.':'lives.');if(toAI?aiRecoveryLocked:playerRecoveryLocked)info+=' Recovery locked below three.';$('stage').classList.remove('shake');void $('stage').offsetWidth;$('stage').classList.add('shake')}
else{info='No damage.'+(target==='self'?' '+who+(ai?' retains':' retain')+' the turn.':'')}
say(typeName(result),info);log(who+' · '+typeName(result)+' · '+info);updateHealth();stageState('RESULT REVEALED');buckTag(typeName(result));await sleep(ai?2300:1800);sceneAction='';buckResult='';renderBuck();if(hp<=0||enemy<=0){finish(enemy<=0);return false};return result===0&&target==='self'
}
async function buckAdvance(next){
while(active){
await buckReload();if(next==='player'&&pSkip){pSkip=false;stageState('TURN SKIPPED',true);say('You are restrained.','Your turn is skipped.');log('You skip one turn.');await sleep(1850);next='ai';continue}
if(next==='ai'&&aSkip){aSkip=false;stageState('TURN SKIPPED',true);say('Opponent is restrained.','The opponent skips their turn.');log('Dealer skips one turn.');await sleep(1850);next='player';continue}
if(next==='player'){buckTurn();return}
next=await buckAI();if(!active)return;
}
}
async function buckPlayerMove(target){if(!active||locked||turnSide!=='player')return;await buckServerStep('shoot',{target})}
// Bayesian estimate from the public reveals and the known round-generation rules.
function buckRiskEstimate(){
 const n=buckSeen.length;let weight=0,sum=0;
 for(let total=4;total<=(round===1?6:9);total++)for(let h=1;h<total;h++){
  if(total<=n)continue;let a=h,b=total-h,w=1/(total-1);
  for(const v of buckSeen){const count=v?a:b;if(count<=0){w=0;break}w*=count/(a+b);if(v)a--;else b--}
  if(w>0){weight+=w;sum+=w*a/(a+b)}
 }
 const risk=weight?sum/weight:.5;return buckFlipped?1-risk:risk
}
function scoreAIItem(key){
 if(!usableBuck(key,'ai')||key==='borrow')return 0;
 const known=currentKnowledge('ai'),r=known===null?buckRiskEstimate():known,unknown=known===null,lethal=hp<=(aBoost?2:1);
 switch(key){
 case 'repair':return enemy===3?13:10;
 case 'serum':return enemy===3&&!aInventory.includes('repair')&&hp>=3?4.2:0;
 case 'lens':return unknown?8.8:0;
 case 'receiver':return unknown?4.8:2.7;
 case 'flip':return known===0&&lethal?12:known===0&&aBoost?8:unknown&&r<.22&&hp<=1?5.5:0;
 case 'surge':return !aBoost&&hp>1?(known===1?10:r>=.68?6:0):0;
 case 'restraint':return !pSkip?(known===1?7.2:unknown&&r>=.35?5.7:0):0;
 case 'eject':return aBoost&&known===0?6.5:0;
 default:return 0}
}
function bestBorrowOption(){return pInventory.map((k,i)=>({k,i,score:k&&k!=='borrow'?scoreAIItem(k):0})).filter(o=>o.score>0).sort((a,b)=>b.score-a.score)[0]}
function chooseAIItem(){
 let options=aInventory.filter(Boolean).map(k=>({k,score:k==='borrow'?(bestBorrowOption()?.score||0)+(bestBorrowOption()?1.1:0):scoreAIItem(k)}));
 options.sort((a,b)=>b.score-a.score);return options[0]?.score>=4?options[0].k:null
}
function chooseBuckTarget(){const known=currentKnowledge('ai');if(known!==null)return known===1?'opponent':'self';const p=buckRiskEstimate();
 const threshold=enemy<=2?.18:hp<=(aBoost?2:1)?.25:pSkip?.46:.39;return p>=threshold?'opponent':'self'}
async function buckAI(){
turnSide='ai';lockActions();sceneAction='';selectedSlot=-1;borrowMode=false;stageState('OPPONENT THINKING',true);say('Dealer considers its inventory.',riskText());callout('“Let me see.”');buckTag('OPPONENT THINKING');await sleep(rnd(2550,3400));
for(let n=0;n<3;n++){const key=chooseAIItem();if(!key)break;let i=aInventory.indexOf(key);aInventory[i]=null;if(key==='borrow'){const o=bestBorrowOption();if(!o)break;pInventory[o.i]=null;say('Opponent uses Override.','It takes '+items[o.k].name+' from your inventory.');log('Opponent takes your '+items[o.k].name+'.');renderBuck();buckTag('OPPONENT OVERRIDE');await sleep(1850);await activateBuck('ai',o.k)}else await activateBuck('ai',key);if(!active)return 'player';await buckReload()}
const target=chooseBuckTarget();
stageState('OPPONENT DECIDING',true);say('Dealer chooses a target.','Its move will be shown before resolving.');await sleep(1500);const keep=await buckResolve('ai',target);return keep?'ai':'player'
}
document.addEventListener('keydown',e=>{if(e.repeat||!active||locked||game!=='Buckshot'||turnSide!=='player'||['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))return;const k=Number(e.key);if(Number.isInteger(k)&&k>=1&&k<=8){if(borrowMode)borrowSlot(k-1);else chooseSlot(k-1)}});


// Difficulty changes creature design, sound tempo, and behavior rather than wagering rules.
const difficultyBPM=[68,86,104,126,152];
const monsterStyles=[
{name:'The Initiate',body:1,raise:0,rx:.43,ry:.54,rz:.40,skin:[119,112,92],mask:[157,150,123],bodyColor:[48,51,45],eye:[147,169,132],eyeSize:.065},
{name:'The Stranger',body:1,raise:0,rx:.44,ry:.62,rz:.43,skin:[95,84,72],mask:[142,129,108],bodyColor:[42,43,40],eye:[194,177,125],eyeSize:.072},
{name:'The Hollow',body:.89,raise:.1,rx:.36,ry:.72,rz:.39,skin:[87,88,70],mask:[144,131,100],bodyColor:[42,48,40],eye:[230,157,64],eyeSize:.078},
{name:'The Warden',body:1.21,raise:.13,rx:.55,ry:.57,rz:.46,skin:[77,66,62],mask:[101,88,77],bodyColor:[40,34,33],eye:[232,87,71],eyeSize:.092},
{name:'The Deceiver',body:1.08,raise:.25,rx:.40,ry:.78,rz:.46,skin:[45,48,52],mask:[27,30,32],bodyColor:[24,25,27],eye:[252,91,69],eyeSize:.105}
];
function currentBPM(){return difficultyBPM[lv]||86}
function updateDifficultyVisual(){const s=$('stage');if(!s)return;s.dataset.difficulty=String(lv);const profile=$('opponentProfile');if(!profile)return;profile.hidden=!isDuel();profile.textContent=isDuel()?monsterStyles[lv].name+' · '+currentBPM()+' BPM':''}
let lastBuckMix='',cueId=0;
function makeBuckMix(){let h,b,total,key,attempt=0;do{total=round===1?4+Math.floor(Math.random()*3):4+Math.floor(Math.random()*6);h=1+Math.floor(Math.random()*(total-1));b=total-h;key=h+':'+b}while(key===lastBuckMix&&++attempt<12);lastBuckMix=key;return [...Array(h).fill(1),...Array(b).fill(0)]}
function moveCue(title,detail,icon='◎',danger=false){const cue=$('moveCue');if(!cue)return;const id=++cueId;cue.hidden=true;void cue.offsetWidth;cue.hidden=false;cue.className='move-cue'+(danger?' danger':'');$('cueTitle').textContent=title;$('cueDetail').textContent=detail;$('cueIcon').textContent=icon;void cue.offsetWidth;setTimeout(()=>{if(id===cueId)cue.hidden=true},1950)}


// Probabilities use only information available to the player, not hidden order.
function renderOdds(){const el=$('oddsPanel');if(el){el.hidden=true;el.replaceChildren()}}

// Server-authoritative Buckshot. Only selected moves and versions leave the browser.
async function buckRPC(action,payload={}){
 await window.nlReady;const {data,error}=await window.nlClient.rpc('nl_buck_solo',{action,payload});if(error)throw error;
 accountStats={...(accountStats||{}),credits:data.credits,wins:data.wins};buckServer=data.round;wallet();return data.round;
}
function applyBuckSnapshot(r,prior=null){
 w=r.stake;round=r.round;hp=r.hp[0];enemy=r.hp[1];playerRecoveryLocked=r.recovery[0];aiRecoveryLocked=r.recovery[1];pBoost=r.boost[0];aBoost=r.boost[1];pSkip=r.skip[0];aSkip=r.skip[1];
 pInventory=r.p_items.slice();aInventory=r.a_items.slice();knowledge=r.known<0?null:r.known;aiKnowledge=null;pIntel=Object.entries(r.intel||{}).map(([pos,value])=>({pos:Number(pos),value}));aIntel=[];
 // The deck is never transmitted; this single local sentinel only marks an active chamber.
 deck=r.result?[]:[null];turnSide=r.turn===1?'player':'ai';selectedSlot=-1;borrowMode=false;
 newBuckSlots={player:new Set(),ai:new Set()};if(!prior||prior.round!==r.round){for(let k=0;k<8;k++){if(pInventory[k]&&pInventory[k]!==prior?.p_items?.[k])newBuckSlots.player.add(k);if(aInventory[k]&&aInventory[k]!==prior?.a_items?.[k])newBuckSlots.ai.add(k)}}
}
async function sharedBuckBrief(first=false){
 lockActions();buttons([]);stageState('ROUND BRIEFING',true);callout('');
 if(first){overlay('THE INVENTORY','Five lives, eight supply slots. This wager uses your shared tokens.','THE RULES');const inner=$('cinematic').children[0],rules=document.createElement('div');rules.className='rules-list';for(const t of ['Choose and use items before your shot. Unused supplies carry over to the next round.','Shot counts are hidden. Safe self-targets retain the turn. Hazards remove lives. Recovery locks below three.','Win to receive twice your stake (net gain equals the wager); lose or forfeit and your stake is lost.']){const e=document.createElement('div');e.textContent=t;rules.append(e)}inner.append(rules);await ruleWait(13000)}
 const names=[...newBuckSlots.player].map(k=>items[pInventory[k]]?.name).filter(Boolean);overlay('ROUND '+round,'Chamber contents hidden. '+names.length+' new supplies.','SUPPLY DROP',names,null);stageState('ROUND '+round+' LOADING',true);tone(76,1.1,.07,'triangle',45);await ruleWait(6500);
 for(let n=3;n>0;n--){overlay('SEQUENCE SEALED','The table is ready.','ROUND '+round,[],null,n);await sleep(750)}
 $('cinematic').hidden=true;$('cinematic').className='cinematic';buckDropping=true;buckDropStarted=performance.now();renderBuck();tone(150,.12,.065,'triangle',52);await sleep(1100);buckDropping=false;newBuckSlots={player:new Set(),ai:new Set()};
}
function finishSharedBuck(r){active=false;locked=false;wallet();renderBuck();setBusy(false);const win=r.result==='win',delta=r.payout-r.stake;stageState(win?'VICTORY':'DEFEAT');say(win?'You survived.':'The house wins.',(delta>=0?'+':'−')+Math.abs(delta)+' shared tokens');log('Account balance confirmed.');animatedOutcome(win,false,delta);controls('Match complete',accountStats.credits<250?'Visit the item shop for emergency tokens.':'Enter again to play.');buttons([]);tone(win?320:95,.5,.07,'sine',win?640:43)}
function retryBuck(e){active=true;lockActions();setBusy(true);$('cinematic').hidden=true;stageState('CONNECTION PAUSED');say('Match saved on server.',e?.message||String(e));buttons([['Reconnect','Resume your saved wager',async()=>{try{const r=await buckRPC('status');if(r)await resumeBuck(r,false);else{active=false;choose('Buckshot');setBusy(false)}}catch(err){retryBuck(err)}}]])}
async function resumeBuck(r,first){if(game!=='Buckshot'){active=false;choose('Buckshot')}active=true;lockActions();setBusy(true);$('bet').value=r.stake;applyBuckSnapshot(r);renderBuck();if(r.result){finishSharedBuck(r);return}if(first)await sharedBuckBrief(true);await continueSharedBuck(r)}
async function startBuckServer(){const stake=Number($('bet').value);if(!Number.isInteger(stake)||stake<1||stake>10000||stake>accountStats.credits){say('Invalid wager or insufficient tokens.','Use 1–10,000 account tokens.');return}
 active=true;lockActions();setBusy(true);buttons([]);stageState('CONNECTING',true);$('log').replaceChildren();if(soundPreference&&!sound)enableSound(true);
 try{const previous=buckServer?.id??null;const prior=buckServer;const r=await buckRPC('start',{stake,previous});if(!r)throw Error('No round returned');await resumeBuck(r,!prior||r.id!==prior.id)}catch(e){try{const r=await buckRPC('status');if(r&&!r.result){await resumeBuck(r,false);return}active=false;choose('Buckshot');say('Wager not started.',e?.message||String(e))}catch{retryBuck(e)}}
}
async function animateSharedBuck(r,prior){const e=r.event||{},ai=e.side===2,who=ai?'Dealer':'You';
 if(e.kind==='shot'){
  const target=e.target===1?'you':'dealer';sceneAction='ACT';stageState(ai?'OPPONENT SELECTS':'TARGET SELECTED',true);say(who+' selects '+target+'.','Wait for the reveal.');buckTag(who.toUpperCase()+' → '+target.toUpperCase());await sleep(ai?1550:600);
  sceneAction='AIM';$('device').className='buck-device '+(e.target===2?'point-enemy':'point-you');stageState('RESOLVING',true);await sleep(ai?2350:1500);await buckBlackout(e.outcome===1);
  applyBuckSnapshot(r,prior);buckResult=e.outcome===1?'!':'○';renderBuck();$('device').className='buck-device '+(e.outcome===1?'hazard':'safe');moveCue(typeName(e.outcome),e.message,buckResult,e.outcome===1);if(e.outcome===1){$('stage').classList.remove('shake');void $('stage').offsetWidth;$('stage').classList.add('shake')}stageState('RESULT REVEALED');say(typeName(e.outcome),e.message);log(who+' · '+e.message);await sleep(ai?2300:1800);buckResult='';sceneAction='';
 }else if(e.kind==='item'){sceneAction='USE';const name=items[e.key]?.name||e.key;moveCue(ai?'OPPONENT ITEM':'YOUR ITEM',name,items[e.key]?.icon||'•');stageState((ai?'OPPONENT ':'')+name.toUpperCase(),true);say(who+' uses '+name+'.');buckTag(name.toUpperCase());await sleep(ai?2050:1250);applyBuckSnapshot(r,prior);renderBuck();say(name,e.message);log(who+' · '+name+' · '+e.message);await sleep(ai?1600:1150);sceneAction='';}
 else applyBuckSnapshot(r,prior);
 if(e.skipped){say('Turn skipped.',e.skipped===1?'You are restrained.':'Dealer is restrained.');await sleep(1250)}
 if(!r.result&&r.round!==prior.round)await sharedBuckBrief(false)
}
async function continueSharedBuck(r){
 while(active&&!r.result&&r.turn===2){stageState('OPPONENT THINKING',true);say('Dealer considers its inventory.','Chamber contents hidden');await sleep(1700);const previous=r;r=await buckRPC('ai',{id:r.id,version:r.version});await animateSharedBuck(r,previous)}
 if(r.result)finishSharedBuck(r);else buckTurn();
}
async function buckServerStep(action,payload={}){if(!active||locked||!buckServer||buckServer.result)return;lockActions();buttons([]);const prior=buckServer;try{const r=await buckRPC(action,{id:prior.id,version:prior.version,...payload});if(!r)throw Error('No match returned');await animateSharedBuck(r,prior);await continueSharedBuck(r)}catch(e){retryBuck(e)}}

wallet();const requestedMode=new URLSearchParams(location.search).get('mode');choose(requestedMode==='holdem'||requestedMode==='Poker'?'Texas Hold’em':games.includes(requestedMode)?requestedMode:game);if(!soundPreference)$('sound').textContent='Sound off';setBusy(true);initSoloAccount();
