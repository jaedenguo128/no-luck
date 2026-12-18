
'use strict';
const $=id=>document.getElementById(id),games=['Blackjack','Texas Hold’em','Roulette','Buckshot','The Experiment'],descriptions={'Texas Hold’em':'Two private cards, five community cards. Check, bet, call, raise or fold across four betting streets. Best five-card hand wins.',Blackjack:'Beat the dealer without going over 21. Server-verified wins and points count on your account.',Roulette:'Choose red or black. Server-verified wins and points count on your account.',Buckshot:'Five lives, eight inventory slots. Collect supplies each round. Recovery locks below three lives. Unranked practice.', 'The Experiment':'A five-phase psychological horror trial. Manage lives, stability, equipment and evidence. Complex and unforgiving. Unranked practice.'},profits=[.5,1,1.5,2.5,4],losses=[1.5,1,.75,.5,1.25],red=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]),order=[0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26],tau=Math.PI*2;
const get=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}},save=(key,val)=>{try{localStorage.setItem(key,JSON.stringify(val))}catch{}},shuffle=a=>{for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a},sleep=ms=>new Promise(r=>setTimeout(r,ms)),rnd=(min,max)=>min+Math.random()*(max-min),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
let accountStats=null,serverRound=null;let money=Number(get('nlMoney',1000)),history=get('nlHistory',[]);if(!Number.isFinite(money)||money<0)money=1000;if(!Array.isArray(history))history=[];
let game='Blackjack',active=false,locked=false,w=0,lv=1,deck=[],hand=[],dealer=[],hp=3,enemy=3,stock={},aiStock={},turnSide='player',round=1,knowledge=null,aiKnowledge=null,token=0,angle=0,ballAngle=0,ballRadius=0,ballVisible=false,rouletteLast=null,audio=null,sound=false,ambient=null,musicTimer=null,master=null,musicBeat=0,soundPreference=get('nlSound',true),phase='idle',playerRecoveryLocked=false,aiRecoveryLocked=false,playerShield=false,aiShield=false;
const wallet=()=>{$('wallet').textContent=accountStats?accountStats.credits.toLocaleString()+' PTS · '+accountStats.wins.toLocaleString()+' WINS':'Loading account…';save('nlMoney',money);$('practiceBudget').hidden=!isDuel();$('practiceBudget').textContent='Unranked practice budget: '+money.toLocaleString();};
function log(s){const e=document.createElement('div');e.textContent=s;$('log').prepend(e);while($('log').children.length>8)$('log').lastElementChild.remove()}
function say(s,d=''){$('status').textContent=s;$('detail').textContent=d}
function stageState(s,thinking=false){phase=s;$('stageState').textContent=s;$('stageState').classList.toggle('thinking',thinking);$('meter').hidden=!thinking}
function callout(s){$('callout').textContent=s}
function buttons(items){$('actions').replaceChildren();for(const [label,desc,fn,cls] of items){const b=document.createElement('button'),title=document.createElement('b'),sub=document.createElement('small');title.textContent=label;sub.textContent=desc||'';b.append(title);if(desc)b.append(sub);b.className=cls||'';b.addEventListener('click',fn);$('actions').append(b)}}
function controls(title,hint=''){$('controlTitle').textContent=title;$('controlHint').textContent=hint}
function lockActions(){locked=true;const btray=$('buckTray');if(btray)for(const b of btray.querySelectorAll('button'))b.disabled=true;const etray=$('enemyTray');if(etray)for(const b of etray.querySelectorAll('button'))b.disabled=true;for(const b of $('actions').querySelectorAll('button'))b.disabled=true;const tray=$('tray');if(tray)for(const b of tray.querySelectorAll('button'))b.disabled=true}
function setBusy(on){$('actions').dataset.inRound=on?'yes':'no';$('start').disabled=on||(!isDuel()&&!accountStats);$('bet').disabled=on;$('level').disabled=on||!isDuel();for(const b of $('nav').querySelectorAll('button'))b.disabled=on}
function isDuel(){return game==='Buckshot'||game==='The Experiment'}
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
if(game==='The Experiment'){
const step=beat%16,urgent=active&&(expStability<35||hp===1),bass=[43.65,43.65,51.91,41.20,43.65,58.27,38.89,41.20],root=bass[Math.floor(beat/2)%8];
if(!active){if(step===0)tone(55,.8,.035,'triangle',43.65);return}
if(step%4===0)tone(125,.22,urgent?.18:.135,'sine',39);
if(step%8===4||step%8===6){tone(183,.095,.045,'triangle',68);tone(385,.05,.016,'square',145)}
if(step%2===0)tone(root,.23,.07,'triangle',root*.95);
if(step%2===1&&lv>=1)tone(680+(step%4)*90,.028,.014,'square',280);
if(step===3||step===11||urgent&&step%4===3)tone(100,.12,.075,'sine',39);
if(lv>=2&&step%4===2)tone([146.83,155.56,116.54,130.81][Math.floor(step/4)],.14,.035,'triangle',80);
if(lv>=3&&step%4===3)tone(392,.09,.018,'square',95);
if(lv===4&&step===15){tone(293.66,.22,.036,'triangle',138.59);tone(277.18,.24,.026,'sine',123.47)}
if(suspense&&step===0)tone(65.41,.7,.04,'sine',33);return;
}
if(intense){const pattern=[55,55,65.41,55,51.91,55,73.42,65.41];if(beat%4===0)tone(103,.22,.13,'sine',39);if(beat%4===2)tone(132,.09,.035,'triangle',49);if(beat%2===0)tone(pattern[Math.floor(beat/2)%pattern.length],.18,.055,'triangle',pattern[Math.floor(beat/2)%pattern.length]*.98);if(beat%8===6)tone(196,.12,.028,'square',130);if(critical&&beat%2===1)tone(91,.1,.041,'sine',41);}
else{if(game==='The Experiment'&&active&&!suspense&&beat%4===0)tone(expStability<35?97:73,.2,.065,'sine',35);if(game==='The Experiment'&&active&&!suspense&&lv>=2&&beat%2===1)tone([73.42,65.41,82.41,58.27][Math.floor(beat/2)%4],.12,.028,'triangle',43);if(game==='The Experiment'&&active&&!suspense&&lv===4&&beat%4===2)tone(149,.09,.027,'triangle',52);if(beat%16===0)tone(game==='Buckshot'?82.41:58.27,1.55,.035,'sine',41);if(beat%24===8)tone(157.2,1.2,.013,'triangle',139.1);if(active&&beat%8===0){tone(82,.15,.07,'sine',36);setTimeout(()=>tone(69,.14,.045,'sine',35),Math.round(60000/currentBPM()*.25))}}
}
async function enableSound(on){
soundPreference=on;save('nlSound',on);if(!on){sound=false;updateAmbient();if(master&&audio)master.gain.setTargetAtTime(0,audio.currentTime,.04);$('sound').textContent='Sound off';$('sound').setAttribute('aria-pressed','false');return}
try{if(!audio){audio=new (window.AudioContext||window.webkitAudioContext)();master=audio.createGain();master.gain.value=.7;master.connect(audio.destination)}await audio.resume();sound=true;master.gain.setTargetAtTime(.7,audio.currentTime,.04);$('sound').textContent='Sound on';$('sound').setAttribute('aria-pressed','true');updateAmbient()}catch{$('sound').textContent='Sound unavailable'}
}
$('sound').onclick=()=>enableSound(!sound);
for(const g of games){const b=document.createElement('button');b.textContent=g;b.onclick=()=>choose(g);$('nav').append(b)}
function choose(g){if(active)return;if($('oddsPanel'))$('oddsPanel').hidden=true;if($('moveCue'))$('moveCue').hidden=true;cueId++;if($('nmGlitch'))$('nmGlitch').hidden=true;expGlitchTimer++;hideItemHover();resetBuckScene();if(g==='Buckshot')resetBuck();if(g==='The Experiment')resetExperiment();token++;game=g;locked=false;lv=$('level').selectedIndex;rouletteLast=null;ballVisible=false;angle=0;$('stage').dataset.game=g;$('stage').dataset.difficulty=String(lv);$('stage').className='stage'+(isDuel()?' horror':'')+(g==='The Experiment'?' experiment':'');$('title').textContent=g;$('description').textContent=descriptions[g];$('stageTitle').textContent=g==='The Experiment'?'OBSERVATION ROOM':g==='Buckshot'?'THE BACK ROOM':'THE HOUSE / '+g.toUpperCase();$('nav').querySelectorAll('button').forEach(b=>{b.classList.toggle('selected',b.textContent===g);b.setAttribute('aria-pressed',b.textContent===g)});setBusy(false);updateDifficultyVisual();$('log').replaceChildren();$('visual').replaceChildren();stageState('WAITING');callout(isDuel()?(g==='Buckshot'?'“Sit down.”':'“You have been selected.”'):'');say('The table is open.','Set your wager and enter.');controls('Your move');buttons([]);if(g==='Roulette')initWheel();else if(g==='Blackjack')renderBJ(true);else if(g==='Texas Hold’em')renderHoldem();else{hp=enemy=maxLives();round=1;deck=[];stock={scan:1,bypass:1};aiStock={};playerRecoveryLocked=aiRecoveryLocked=playerShield=aiShield=false;renderDuel()}updateAmbient();wallet()}
function animatedOutcome(win,push,delta){let panel=document.getElementById('nlOutcome');if(!panel){panel=document.createElement('div');panel.id='nlOutcome';panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.innerHTML='<div class="inner"><div>ROUND COMPLETE</div><h2></h2><p></p><button type="button">Continue</button></div>';document.body.append(panel);panel.querySelector('button').onclick=()=>{panel.hidden=true};}panel.className=push?'push':win?'win':'loss';panel.querySelector('h2').textContent=push?'PUSH':win?'VICTORY':'DEFEAT';panel.querySelector('p').textContent=(delta>=0?'+':'−')+Math.abs(delta)+' fictional points';panel.hidden=false;panel.querySelector('button').focus();}
function finish(win,push=false,mult=null){if(!active)return;active=false;locked=false;const duel=isDuel(),delta=push?0:win?Math.floor(w*(mult??(duel?profits[lv]:1))):-Math.ceil(w*(duel?losses[lv]:1));money=Math.max(0,money+delta);wallet();setBusy(false);if(duel)renderDuel();const msg=push?'Push.':win?(duel?'You survived.':'You win.'):(duel?'The house remembers.':'The house wins.');say(msg,(delta>=0?'+':'−')+Math.abs(delta)+' points');log(msg+' '+(delta>=0?'+':'−')+Math.abs(delta)+' points');stageState(push?'PUSH':win?'VICTORY':'DEFEAT');animatedOutcome(win,push,delta);controls('Round complete','Enter the table to play again.');buttons([]);if(duel)callout(win?'“Until next time.”':'“We will remember you.”');tone(win?320:95,.5,.07,'sine',win?640:43);if(money===0)buttons([['Practice reset','Restore 1,000 fictional points',()=>{money=1000;wallet();buttons([]);say('Practice balance restored.')}]]);}
async function start(){if(active)return;if(!isDuel()){await startServerRound();return}w=Math.floor(Number($('bet').value));lv=$('level').selectedIndex;const duel=isDuel();if(!Number.isFinite(w)||w<1||money<Math.ceil(w*(duel?losses[lv]:1))){say('Insufficient points or invalid wager.','Try a smaller wager.');return}active=true;locked=false;token++;setBusy(true);updateDifficultyVisual();if(soundPreference&&!sound)enableSound(true);else if(sound)updateAmbient();$('log').replaceChildren();log('Wager '+w+' points.');callout('');
if(game==='The Experiment'){await startExperiment();return}
hp=enemy=maxLives();playerRecoveryLocked=aiRecoveryLocked=playerShield=aiShield=false;stock={};aiStock={};round=1;knowledge=aiKnowledge=null;turnSide='player';log('Win +'+Math.floor(w*profits[lv])+' / Lose −'+Math.ceil(w*losses[lv]));if(lv===4&&!await nightmareBrief(false)){cancelEntry();return}await roundIntro(true);playerTurn()}
$('start').onclick=start;$('level').onchange=()=>{if(active)return;lv=$('level').selectedIndex;updateDifficultyVisual();if(isDuel())renderDuel();updateAmbient()};
const suits=['♠','♥','♣','♦'],ranks=['','A','2','3','4','5','6','7','8','9','10','J','Q','K'];
function score(a){let s=a.reduce((t,c)=>t+Math.min(c.rank,10),0);for(const c of a)if(c.rank===1&&s+10<=21){s+=10;break}return s}
function card(c,hidden=false){const d=document.createElement('div');d.className='playing-card'+(hidden?' back':c&&['♥','♦'].includes(c.suit)?' red':'');if(!hidden&&c){d.innerHTML='<span class="corner">'+ranks[c.rank]+'</span>'+c.suit;d.setAttribute('aria-label',ranks[c.rank]+' '+c.suit)}else d.setAttribute('aria-label','Face down card');return d}
function renderBJ(idle=false,reveal=false){const v=$('visual');v.innerHTML='<div class="cards-area"><div class="card-group"><div class="card-label" id="dealerLabel"></div><div class="card-row" id="dealerCards"></div></div><div class="card-group"><div class="card-row" id="playerCards"></div><div class="card-label" id="playerLabel"></div></div></div>';if(idle){$('dealerLabel').textContent='Dealer';$('playerLabel').textContent='You';$('dealerCards').append(card(null,true),card(null,true));$('playerCards').append(card(null,true),card(null,true));return}$('dealerLabel').textContent='Dealer · '+(reveal?score(dealer):dealer.length?score([dealer[0]])+' + ?':'—');$('playerLabel').textContent='You · '+score(hand);dealer.forEach((c,i)=>$('dealerCards').append(card(c,!reveal&&i>0)));hand.forEach(c=>$('playerCards').append(card(c)))}
// Ranked solo state is server-owned. Only action, round id and version leave the browser.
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
 if(!Number.isInteger(stake)||stake<1||stake>10000||stake>accountStats.credits){say('Invalid wager or insufficient points.','Choose a whole number, 1–10,000, within your account balance.');return}
 active=true;lockActions();setBusy(true);buttons([]);$('log').replaceChildren();callout('');
 if(soundPreference&&!sound)enableSound(true);
 stageState('CONNECTING',true);const priorId=serverRound?.id??null;
 try{const r=await soloRPC('start',{mode:game==='Texas Hold’em'?'holdem':game.toLowerCase(),stake,previous:serverRound?.id??null});if(!r)throw Error('No round returned');await showServerRound(r,true)}catch(e){try{const current=await soloRPC('status');if(current&&(!current.result||current.id!==priorId)){await showServerRound(current,false);return}active=false;choose(game);say('Round not started.',e?.message||String(e));}catch{retrySolo(e)}}
}
async function showServerRound(r,animate){
 const mode=r.mode==='blackjack'?'Blackjack':['poker','holdem'].includes(r.mode)?'Texas Hold’em':'Roulette';
 if(game!==mode){active=false;choose(mode)}
 active=true;lockActions();setBusy(true);buttons([]);w=r.stake;$('bet').value=w;
 log('Server wager: '+w+' points.');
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
 $('holdemBoardLabel').textContent=r?streets[r.street-1]+' · Pot '+r.pot+' pts':'Community cards';
 $('holdemHandLabel').textContent=r?'You · '+r.hand_name:'Your hole cards';
 for(let k=0;k<2;k++){
  $('holdemDealer').append(card(r?.result&&r.dealer[k]?convertCard(r.dealer[k]):null,!r?.result||!r.dealer[k]));
  $('holdemHand').append(card(r?.hand[k]?convertCard(r.hand[k]):null,!r?.hand[k]));
 }
 for(let k=0;k<5;k++)$('holdemBoard').append(card(r?.board[k]?convertCard(r.board[k]):null,!r?.board[k]));
}
function holdemTurn(r){
 locked=false;stageState(streets[r.street-1].toUpperCase());say(r.bot_event,r.hand_name+' · Pot '+r.pot+' pts');controls('Your move',r.to_call?'Call '+r.to_call+' points or raise/fold.':'Check or bet '+r.stake+' points.');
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
 active=false;locked=false;wallet();setBusy(false);const win=r.result==='win',push=r.result==='push',delta=r.payout-(r.mode==='holdem'?r.contributed:r.stake),detail=(delta>=0?'+':'−')+Math.abs(delta)+' account points'+(win?' · +1 win':'');
 say(push?'Push.':win?'You win.':'The house wins.',detail);log(detail);stageState(push?'PUSH':win?'VICTORY':'DEFEAT');animatedOutcome(win,push,delta);controls('Round complete','Account and leaderboard updated.');buttons([]);
 tone(win?320:95,.5,.07,'sine',win?640:43);
}
async function initSoloAccount(){
 try{const r=await soloRPC('status');if(r&&!r.result){await showServerRound(r,false)}else if(!active)setBusy(false)}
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
function riskText(){const hazard=deck.filter(x=>x===1).length,safe=deck.filter(x=>x===0).length,anomaly=deck.filter(x=>x===2).length;return hazard+' hazard · '+safe+' safe'+(game==='The Experiment'?' · '+anomaly+' anomaly':'')+' · '+deck.length+' remaining'}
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
overlay(title,plan.title+' · '+riskText(),game==='Buckshot'?'FRESH EQUIPMENT':'NEW SEQUENCE',load,[...deck].sort((a,b)=>b-a));say(title+' · '+plan.title,'The mix is revealed; the order stays hidden.');tone(76,1.1,.075,'triangle',45);await sleep(4300);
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
function renderDuel(){if(game==='Buckshot'){renderBuck();return}if(game==='The Experiment'){renderExperiment();return}
let v=$('visual');v.innerHTML='<div class="hud"><div class="health"><span>YOU</span><div class="pips" id="youPips"></div><div class="recovery" id="youRecovery"></div></div><div class="health"><span>'+(game==='The Experiment'?'OBSERVER':'DEALER')+'</span><div class="pips" id="aiPips"></div><div class="recovery" id="aiRecovery"></div><div class="ai-items" id="aiItems"></div></div></div><div class="duel-area"><div class="device" id="device"><div class="device-indicator" id="indicator">?</div></div><div class="deck" id="deck"></div><div class="duel-info" id="duelInfo"></div><div class="item-tray" id="tray"></div></div>';
updateHealth();
for(let i=0;i<deck.length;i++){const d=document.createElement('div');d.className='shell';d.textContent='?';$('deck').append(d)}
$('duelInfo').textContent=deck.length?(game==='Buckshot'?'ROUND ':'TRIAL ')+round+' · '+riskText():'Awaiting sequence';
const keys=game==='Buckshot'?abilityKeys.filter(k=>Object.prototype.hasOwnProperty.call(stock,k)):['scan','bypass'];
for(const key of keys){const num=stock[key]||0,d=document.createElement('button');d.className='prop'+(!num?' disabled':'');d.innerHTML='<span class="glyph">'+abilityInfo[key].icon+'</span>'+abilityName(key)+' ×'+num;d.dataset.key=key;d.title=abilityDesc(key);d.disabled=!active||locked||turnSide!=='player'||!abilityUsable(key);d.onclick=()=>playerItem(key);$('tray').append(d)}
if(knowledge!==null){$('indicator').textContent=knowledge===1?'!':knowledge===2?'✳':'○';$('indicator').style.color=knowledge===1?'#ff9e8c':'#a8efd1'}
}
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
function resetBuck(){knowledge=aiKnowledge=null;pInventory=freshSlots();aInventory=freshSlots();selectedSlot=-1;borrowMode=false;pBoost=aBoost=pSkip=aSkip=false;pIntel=[];aIntel=[];buckResult='';sceneAction=''}
function inv(side){return side==='ai'?aInventory:pInventory}
function addSupply(side,key){let slots=inv(side),i=slots.indexOf(null);if(i<0)return false;slots[i]=key;return true}
function supply(side,n,first){const got=[];let pool=first?shuffle([...itemPool]):itemPool;for(let i=0;i<n;i++){const k=first?pool[i%pool.length]:pool[Math.floor(Math.random()*pool.length)];if(!addSupply(side,k))break;got.push(k)}return got}
function usableBuck(key,side){if(!key)return false;const ai=side==='ai',healLocked=ai?aiRecoveryLocked:playerRecoveryLocked,lives=ai?enemy:hp,opp=inv(ai?'player':'ai');if(key==='repair')return !healLocked&&lives>=3&&lives<5;if(key==='serum')return !healLocked&&lives>=3&&lives<5;if(key==='surge')return !(ai?aBoost:pBoost);if(key==='restraint')return !(ai?pSkip:aSkip);if(key==='lens')return currentKnowledge(side)===null&&deck.length>0;if(key==='borrow')return opp.some(k=>k&&k!=='borrow'&&usableBuck(k,side));return deck.length>0}
function disabledReason(key,side='player'){if(!key)return 'Empty slot';if(['repair','serum'].includes(key)&& (side==='ai'?aiRecoveryLocked:playerRecoveryLocked))return 'Recovery locked for the rest of the match.';if(['repair','serum'].includes(key)&&(side==='ai'?enemy:hp)===5)return 'Already at full health.';if(key==='borrow')return 'No usable opposing items.';if(key==='surge')return 'Surge already primed.';if(key==='restraint')return 'Opponent already restrained.';if(key==='lens')return 'Current token already known.';return items[key].desc}
function takeDamage(side,n){if(side==='ai'){enemy=Math.max(0,enemy-n);if(enemy<3)aiRecoveryLocked=true}else{hp=Math.max(0,hp-n);if(hp<3)playerRecoveryLocked=true}}
function heal(side,n){if(side==='ai'){if(!aiRecoveryLocked&&enemy>=3)enemy=Math.min(5,enemy+n)}else if(!playerRecoveryLocked&&hp>=3)hp=Math.min(5,hp+n)}
function setKnowledge(side,x){if(side==='ai')aiKnowledge=x;else knowledge=x}
function currentKnowledge(side){let base=side==='ai'?aiKnowledge:knowledge;let intel=(side==='ai'?aIntel:pIntel).find(x=>x.pos===1);return base??intel?.value??null}
function popToken(){const value=deck.pop();knowledge=aiKnowledge=null;for(const list of [pIntel,aIntel])for(let i=list.length-1;i>=0;i--){list[i].pos--;if(list[i].pos<1)list.splice(i,1)}return value}
function flipToken(){if(!deck.length)return;deck[deck.length-1]=1-deck.at(-1);if(knowledge!==null)knowledge=1-knowledge;if(aiKnowledge!==null)aiKnowledge=1-aiKnowledge;for(const list of [pIntel,aIntel])for(const x of list)if(x.pos===1)x.value=1-x.value}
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
const lab=game==='The Experiment',emergency=lab&&expPhase>=4;const sky=ctx.createRadialGradient(w*.5,h*.2,1,w*.5,h*.5,h*.75);sky.addColorStop(0,lab?(emergency?'#562b2b':'#355c61'):'#4c3830');sky.addColorStop(.55,lab?'#111c20':'#171511');sky.addColorStop(1,lab?'#03090b':'#070706');ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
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
if(lab){ellipsoid(0,1.25,.78,.78,.22,.63,[82,126,132]);ellipsoid(0,1.43,.78,.48,.16,.40,emergency?[176,69,58]:[96,199,185]);for(let i=0;i<6;i++){let x=(i-2.5)*.64;if(expInv[i])box(x,1.30,1.78,.39,.14,.28,[72,118,108])}}else{box(0,1.24,.25,1.55,.23,.58,[65,68,63]);box(0,1.38,.25,.52,.045,.35,[122,102,68]);for(let i=0;i<8;i++){let x=(i-3.5)*.61;if(aInventory[i])box(x,1.27,-.48,.36,.14,.27,[103,81,57]);if(pInventory[i])box(x,1.27,1.27,.36,.14,.27,[104,85,62])}}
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
function slotButton(k,i,side){const b=document.createElement('button');b.className='slot'+(!k?' empty':'')+(side==='player'&&selectedSlot===i?' selected':'');const number=document.createElement('span'),icon=document.createElement('span'),name=document.createElement('span');number.className='slot-no';number.textContent=i+1;icon.className='slot-icon';icon.textContent=k?items[k].icon:'·';name.className='slot-name';name.textContent=k?items[k].name:'Empty';b.append(number,icon,name);b.setAttribute('aria-label',(side==='ai'?'Opponent ':'Your ')+'slot '+(i+1)+': '+(k?items[k].name:'Empty'));b.disabled=!active||locked||turnSide!=='player'||!k||(side==='ai'&&(!borrowMode||k==='borrow'||!usableBuck(k,'player')));if(side==='ai'&&!b.disabled)b.className+=' can-steal';b.onclick=side==='player'?()=>chooseSlot(i):()=>borrowSlot(i);const wrap=document.createElement('div');wrap.className='slot-wrap';wrap.append(b);if(k){wrap.addEventListener('pointerenter',()=>showItemHover(wrap,k,side));wrap.addEventListener('pointerleave',hideItemHover);b.addEventListener('focus',()=>showItemHover(wrap,k,side));b.addEventListener('blur',hideItemHover);b.setAttribute('aria-describedby','itemHover')}return wrap}
function renderBuck(){hideItemHover();renderOdds();
ensureBuckScene();const v=$('visual');v.innerHTML='<div class="hud"><div class="health"><span>YOU</span><div class="pips" id="youPips"></div><div class="recovery" id="youRecovery"></div></div><div class="health"><span>DEALER</span><div class="pips" id="aiPips"></div><div class="recovery" id="aiRecovery"></div></div></div><div class="buck-action-tag" id="buckTag" hidden></div><div class="opponent-inventory"><div class="inventory-heading"><span>Opponent supplies</span><span id="enemyCount"></span></div><div class="inventory-grid" id="enemyTray"></div></div><div class="buck-panel"><div class="buck-device" id="device"><div class="device-indicator" id="indicator">?</div></div><div class="buck-sequence" id="deck"></div><div class="buck-round-info" id="duelInfo"></div><div class="inventory-wrap"><div class="inventory-heading"><span>Your inventory</span><span id="playerCount"></span></div><div class="inventory-grid" id="buckTray"></div><div class="inventory-detail" id="itemDetail"></div></div></div>';
updateHealth();$('enemyCount').textContent=aInventory.filter(Boolean).length+' / 8';$('playerCount').textContent=pInventory.filter(Boolean).length+' / 8';
for(let i=0;i<8;i++){$('buckTray').append(slotButton(pInventory[i],i,'player'));$('enemyTray').append(slotButton(aInventory[i],i,'ai'))}
for(let i=1;i<=deck.length;i++){const e=document.createElement('span');let hint=i===1?currentKnowledge('player'):pIntel.find(x=>x.pos===i)?.value;e.className='shell'+(hint!==null&&hint!==undefined?' known '+(hint===1?'danger':'safe'):'');e.textContent=hint===1?'!':hint===0?'○':'?';e.title='Position '+i+(hint===1?': hazard':hint===0?': safe':' · unknown');$('deck').append(e)}
$('duelInfo').textContent='ROUND '+round+' · '+(deck.length?riskText():'Awaiting sequence')+(pBoost?' · SURGE ACTIVE':'')+(aSkip?' · OPPONENT RESTRAINED':'')+(pSkip?' · YOU RESTRAINED':'');
const k=pInventory[selectedSlot];$('itemDetail').textContent=borrowMode?'Select a highlighted opponent slot.':k?items[k].name+' — '+(usableBuck(k,'player')?items[k].desc:disabledReason(k)):'Select an item to inspect, then confirm to use it.';
$('indicator').textContent=buckResult|| (currentKnowledge('player')===1?'!':currentKnowledge('player')===0?'○':'?')
}
function buckTag(text){const t=$('buckTag');if(!t)return;t.hidden=!text;t.textContent=text||''}
function chooseSlot(i){if(!active||locked||turnSide!=='player'||!pInventory[i])return;selectedSlot=selectedSlot===i?-1:i;borrowMode=false;renderBuck();buckButtons()}
function buckButtons(){
let k=pInventory[selectedSlot];if(borrowMode){controls('Select opponent item','Select a highlighted slot in the opponent’s inventory.');buttons([['Cancel','Keep your Override token',()=>{borrowMode=false;renderBuck();buckButtons()}]]);return}
controls('Your move',k?'Use the selected item or choose a target.':'Select an inventory slot, or choose a target.');
const opts=[['Take it','A safe self-target keeps your turn',()=>buckPlayerMove('self')],['Give to dealer','Send the hidden result to the opponent',()=>buckPlayerMove('opponent'),'danger']];
if(k){if(usableBuck(k,'player'))opts.unshift(['Use '+items[k].name,items[k].desc,()=>confirmSlot(selectedSlot),'buck-choice']);else opts.unshift(['Deselect',disabledReason(k),()=>{selectedSlot=-1;renderBuck();buckButtons()}])}buttons(opts)
}
function buckTurn(){if(!active)return;turnSide='player';locked=false;selectedSlot=-1;borrowMode=false;buckResult='';sceneAction='';renderBuck();stageState('YOUR TURN');say(currentKnowledge('player')!==null?'You know the next result: '+typeName(currentKnowledge('player')):'Your move.',riskText());callout(hp<3?'“No second chances.”':'“Choose carefully.”');buckButtons()}
function ruleWait(ms){return new Promise(resolve=>{let done=false;const end=()=>{if(done)return;done=true;resolve()};const b=document.createElement('button');b.className='continue';b.textContent='Continue';b.onclick=end;const inner=$('cinematic').children[0];inner.append(b);setTimeout(end,ms)})}
async function buckRoundIntro(first=false){
lockActions();buttons([]);sceneAction='';controls('Round briefing','Read the rules and new supplies before proceeding.');stageState('ROUND BRIEFING',true);callout('');
if(first){resetBuck();pInventory=freshSlots();aInventory=freshSlots();deck=[];renderBuck();overlay('THE INVENTORY','Five lives. A hidden sequence. Eight supply slots.','THE RULES');const inner=$('cinematic').children[0],rules=document.createElement('div');rules.className='rules-list';for(const text of ['Select an item to inspect its effect, then choose Use. Unused supplies carry over. The first drop awards 1–3 items; later drops award 1–4, filling only empty slots.','A safe self-target earns another move. Other results pass the turn. Hazards cost a life; the Surge chip can increase damage.','Five lives maximum. Once below three, you can never recover lives during that match.']){const e=document.createElement('div');e.textContent=text;rules.append(e)}inner.append(rules);say('Read the rules.','The briefing lasts 13 seconds, or Continue when ready.');tone(55,1.7,.10,'sine',36);await ruleWait(13000)}
pIntel=[];aIntel=[];knowledge=aiKnowledge=null;buckResult='';selectedSlot=-1;borrowMode=false;
const mix=makeBuckMix();deck=shuffle([...mix]);const supplyCount=1+Math.floor(Math.random()*(first?3:4));let got=supply('player',supplyCount,first),bot=supply('ai',supplyCount,first);
renderBuck();stageState('ROUND '+round+' LOADING',true);const title='ROUND '+round;say(title+' · Supplies delivered.','Supply roll: '+supplyCount+' each, limited by available slots.');log(title+' · '+riskText());log('You receive '+(got.map(k=>items[k].name).join(', ')||'no new supplies (inventory full)')+'.');
overlay(title,riskText()+' · Supply roll: '+supplyCount+' each. '+(got.length?got.length+' new supplies delivered to you.':'Your inventory is full.'),'SUPPLY DROP',got.map(k=>items[k].name),[...mix].sort((a,b)=>b-a));tone(76,1.2,.08,'triangle',45);await ruleWait(7500);
stageState('COUNTDOWN',true);for(let i=3;i>0;i--){overlay('SEQUENCE SEALED','Order is hidden. The inventory is ready.',title,[],null,i);tone(140,.20,.07,'sine',62);await sleep(900)}
overlay('BEGIN','The sequence is live.',title);tone(238,.55,.075,'triangle',74);await sleep(750);$('cinematic').className='cinematic exit';await sleep(650);$('cinematic').hidden=true;$('cinematic').className='cinematic';renderBuck();log(title+' begins.')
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
async function confirmSlot(i){const key=pInventory[i];if(!active||locked||turnSide!=='player'||!usableBuck(key,'player'))return;if(key==='borrow'){borrowMode=true;renderBuck();buckButtons();return}lockActions();pInventory[i]=null;selectedSlot=-1;await activateBuck('player',key);if(!active)return;await buckReload();buckTurn()}
async function borrowSlot(i){if(!active||locked||!borrowMode||pInventory[selectedSlot]!=='borrow')return;const key=aInventory[i];if(!key||key==='borrow'||!usableBuck(key,'player'))return;lockActions();pInventory[selectedSlot]=null;aInventory[i]=null;selectedSlot=-1;borrowMode=false;stageState('OVERRIDE',true);say('Item acquired: '+items[key].name,'Activating it immediately.');log('You acquire an opposing '+items[key].name+'.');renderBuck();buckTag('OVERRIDE · '+items[key].name);await sleep(1400);await activateBuck('player',key);if(!active)return;await buckReload();buckTurn()}
async function buckResolve(side,target){
let ai=side==='ai',toAI=(ai&&target==='self')||(!ai&&target==='opponent'),who=ai?'Dealer':'You',targetLabel=toAI?'the dealer':'you';sceneAction='ACT';moveCue(ai?'OPPONENT SELECTS':'YOU SELECT',targetLabel,'◎');stageState(ai?'OPPONENT SELECTS':'TARGET SELECTED',true);say(who+(ai?' selects ':' select ')+targetLabel+'.','Wait for the reveal.');log(who+(ai?' selects ':' select ')+targetLabel+'.');buckTag((ai?'OPPONENT':'YOU')+' → '+targetLabel.toUpperCase());await sleep(ai?1550:600);sceneAction='AIM';const d=$('device');d.className='buck-device '+(toAI?'point-enemy':'point-you');stageState('RESOLVING',true);tone(88,.28,.05,'triangle',55);await sleep(ai?2350:1500);
const result=popToken(),boost=ai?aBoost:pBoost;if(ai)aBoost=false;else pBoost=false;buckResult=result===1?'!':'○';moveCue(typeName(result),result===1?'Hazard confirmed':'Safe result',buckResult,result===1);$('indicator').textContent=buckResult;d.className='buck-device '+(result===1?'hazard':'safe');let info;
if(result===1){let damage=boost?2:1;takeDamage(toAI?'ai':'player',damage);info=(toAI?'Opponent loses ':'You lose ')+damage+' '+(damage===1?'life.':'lives.');if(toAI?aiRecoveryLocked:playerRecoveryLocked)info+=' Recovery locked below three.';hitFX('hit')}
else{info='No damage.'+(target==='self'?' '+who+(ai?' retains':' retain')+' the turn.':'');hitFX('safe')}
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
async function buckPlayerMove(target){if(!active||locked||turnSide!=='player')return;lockActions();selectedSlot=-1;borrowMode=false;history.push(target);save('nlHistory',history.slice(-100));const keep=await buckResolve('player',target);if(active)await buckAdvance(keep?'player':'ai')}
function chooseAIItem(){
let risk=deck.filter(x=>x===1).length/deck.length,known=currentKnowledge('ai'),available=k=>aInventory.includes(k)&&usableBuck(k,'ai');
if(available('repair')&&enemy<5)return 'repair';if(available('serum')&&enemy===3&&lv>=2)return 'serum';if(available('lens')&&known===null&&risk>0&&risk<1)return 'lens';if(available('receiver')&&lv>=2&&known===null&&deck.length>2)return 'receiver';if(available('flip')&&known===0&&lv>=2&&hp<=2)return 'flip';if(available('surge')&&(known===1||risk===1||lv>=3&&risk>=.6))return 'surge';if(available('restraint')&&lv>=1&&!pSkip)return 'restraint';if(available('eject')&&deck.length>1&&known===0&&lv>=3&&Math.random()<.3)return 'eject';if(available('borrow')&&lv>=2&&pInventory.some(k=>k&&k!=='borrow'&&usableBuck(k,'ai')&&['repair','lens','surge','restraint'].includes(k)))return 'borrow';return null
}
async function buckAI(){
turnSide='ai';lockActions();sceneAction='';selectedSlot=-1;borrowMode=false;stageState('OPPONENT THINKING',true);say('Dealer considers its inventory.',riskText());callout('“Let me see.”');buckTag('OPPONENT THINKING');await sleep(rnd(2550,3400));
for(let n=0;n<(lv>=3?2:1);n++){const key=chooseAIItem();if(!key)break;let i=aInventory.indexOf(key);aInventory[i]=null;if(key==='borrow'){const options=pInventory.map((k,i)=>({k,i})).filter(o=>o.k&&o.k!=='borrow'&&usableBuck(o.k,'ai'));options.sort((a,b)=>['repair','lens','surge','restraint','receiver','eject','flip','serum'].indexOf(a.k)-['repair','lens','surge','restraint','receiver','eject','flip','serum'].indexOf(b.k));const o=options[0];if(!o)break;pInventory[o.i]=null;say('Opponent uses Override.','It takes '+items[o.k].name+' from your inventory.');log('Opponent takes your '+items[o.k].name+'.');renderBuck();buckTag('OPPONENT OVERRIDE');await sleep(1850);await activateBuck('ai',o.k)}else await activateBuck('ai',key);if(!active)return 'player';await buckReload()}
const risk=deck.filter(x=>x===1).length/deck.length,known=currentKnowledge('ai');let target;
if(known!==null)target=known===1?'opponent':'self';else if(lv>0&&risk===1)target='opponent';else if(lv>0&&risk===0)target='self';else target=Math.random()<(lv===0?.55:risk>=.5?.65+lv*.075:.24+lv*.08)?'opponent':'self';
stageState('OPPONENT DECIDING',true);say('Dealer chooses a target.','Its move will be shown before resolving.');await sleep(1500);const keep=await buckResolve('ai',target);return keep?'ai':'player'
}
document.addEventListener('keydown',e=>{if(e.repeat||!active||locked||game!=='Buckshot'||turnSide!=='player'||['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))return;const k=Number(e.key);if(Number.isInteger(k)&&k>=1&&k<=8){if(borrowMode)borrowSlot(k-1);else chooseSlot(k-1)}});


// PROTOCOL 07: a finite, original psychological horror campaign.
const expPhases=[
{title:'Orientation',mix:[0,0,1,2],event:'Baseline',desc:'The observer initializes its diagnostic procedure.'},
{title:'Testing',mix:[0,0,1,1,2],event:'False Reading',desc:'Uncalibrated scans may display an incorrect result.'},
{title:'Instability',mix:[0,1,1,2,0,2],event:'Blackout',desc:'The public result mix is hidden until calibration restores the display.'},
{title:'Containment failure',mix:[1,1,0,2,1,0],event:'Containment Breach',desc:'Hazards against you drain additional stability. Emergency lighting activates.'},
{title:'Final experiment',mix:[1,1,1,0,2,0],event:'System Override',desc:'Anomalies become unstable: they reveal a clue but cost stability.'}
];
const expItems={
probe:{name:'Probe',icon:'◉',desc:'Inspect the next result. Uncalibrated readings may be wrong during interference.'},
purge:{name:'Purge',icon:'⏏',desc:'Discard the next result without exposing a target.'},
stabilizer:{name:'Stabilizer',icon:'◇',desc:'Recover 24 stability, up to 100.'},
patch:{name:'Med patch',icon:'✚',desc:'Restore one life, up to three.'},
barrier:{name:'Barrier',icon:'⬡',desc:'Block the next hazard directed at you.'},
calibrator:{name:'Calibrator',icon:'⌁',desc:'Restore accurate readings and public counts for the rest of the phase.'},
recorder:{name:'Recorder',icon:'▤',desc:'Recover one piece of evidence from the research archive.'},
antidote:{name:'Purge serum',icon:'✦',desc:'Remove all side effects and recover 12 stability.'},
capacitor:{name:'Capacitor',icon:'ϟ',desc:'Recover 15 stability and charge a barrier; causes signal noise for two tests.'},
archive:{name:'Forbidden file',icon:'▣',desc:'Gain two evidence but lose 10 stability and suffer Echo for two tests.'}
};
let expPhase=1,expStability=100,expEvidence=0,expInv=Array(6).fill(null),expSelected=-1,expCalibrated=false,expBarrier=false,expKnown=null,expUnverified=false,expBotKnown=null,expBotBudget=0,expObserverCap=3,expChoices=[],expEvent='Baseline',expResult='',expOutcome='',expRecord=get('nlExpRecord',{played:0,wins:0,nightmarePlayed:0,nightmareWins:0,endingCounts:{}}),expHistory=[];
if(!expRecord||typeof expRecord!=='object')expRecord={played:0,wins:0,nightmarePlayed:0,nightmareWins:0,endingCounts:{}};
const expCaps=[2,3,3,4,3],expBudgets=[0,1,2,3,3];
let expSpoofsLeft=0,expSpoof=null,expObserverClaim="",expDeceptions=0,expFeints=0,expGlitchTimer=0;
function resetExperiment(){expEffects={};expExposure=0;forecastUsed=false;resetCipher();expPhase=1;expStability=100;expEvidence=0;expInv=Array(6).fill(null);expSelected=-1;expCalibrated=false;expBarrier=false;expKnown=null;expUnverified=false;expBotKnown=null;expBotBudget=0;expObserverCap=3;expChoices=[];expEvent='Baseline';expResult='';expOutcome='';expHistory=[];expSpoofsLeft=0;expSpoof=null;expObserverClaim='';expDeceptions=0;expFeints=0;knowledge=aiKnowledge=null}
let expEffects={},expExposure=0;
const expEffectInfo={noise:{name:'Signal noise',desc:'Uncalibrated probes may lie'},fatigue:{name:'Fatigue',desc:'Stability gains reduced by 4'},echo:{name:'Echo',desc:'Subject actions cost 3 stability after a resolved trial'},fracture:{name:'Fractured signal',desc:'Unshielded hazards cost 5 additional stability'}};
function expEffect(k,n){expEffects[k]=Math.max(expEffects[k]||0,n);log('SIDE EFFECT: '+expEffectInfo[k].name+' · '+n+' tests.');return expEffectInfo[k].name+' ('+n+' tests)'}
function expTickEffects(){for(const k of Object.keys(expEffects))if(--expEffects[k]<=0){delete expEffects[k];log(expEffectInfo[k].name+' cleared.')} }
function expAdjust(n){if(n>0&&expEffects.fatigue)n=Math.max(0,n-4);expStability=clamp(expStability+n,0,100)}
function expEffectText(){return Object.keys(expEffects).map(k=>expEffectInfo[k].name+' ['+expEffects[k]+'] · '+expEffectInfo[k].desc).join(' | ')||'No active side effects'}
function expAfterTrial(result,subject,shield,playerAct){let note='';if(expEffects.echo&&playerAct){expAdjust(-3);note+=' Echo: −3 stability.'}expTickEffects();if(!subject||shield)return note;if(result===1){note+=' '+expEffect(expExposure++%2?'fracture':'fatigue',2)+'.'}else if(result===2){note+=' '+expEffect(expExposure++%2?'echo':'noise',2)+'.'}return note}
function expAdd(item){let i=expInv.indexOf(null);if(i<0)return false;expInv[i]=item;return true}
function expMix(){return deck.filter(x=>x===1).length+' hazard · '+deck.filter(x=>x===0).length+' safe · '+deck.filter(x=>x===2).length+' anomaly'}
function expPublic(){if(expSpoof&&!expCalibrated)return 'UNVERIFIED FEED · '+expSpoof.mix[0]+' hazard · '+expSpoof.mix[1]+' safe · '+expSpoof.mix[2]+' anomaly · '+deck.length+' remaining';return expEvent==='Blackout'&&!expCalibrated?'DISPLAY OFFLINE · '+deck.length+' tests remain':expMix()+' · '+deck.length+' remaining'}
function expUsable(key){if(!key)return false;if(key==='patch')return hp<3;if(key==='antidote')return Object.keys(expEffects).length>0||expStability<100;if(key==='capacitor')return !expBarrier||expStability<100;if(key==='stabilizer')return expStability<100;if(key==='barrier')return !expBarrier;if(key==='calibrator')return !expCalibrated;if(key==='probe')return deck.length>0&&expKnown===null;return key!=='purge'||deck.length>0}
function expBlockReason(k){return k==='antidote'?'No side effects and stability is full.':k==='capacitor'?'Barrier charged and stability is full.':k==='patch'?'Already at full lives.':k==='stabilizer'?'Stability is already full.':k==='barrier'?'Barrier already charged.':k==='calibrator'?'Readings are already calibrated.':k==='probe'?'A reading is already available.':'No remaining test.'}
function expPop(){const current=deck.at(-1);if(lv===4&&active&&current!==undefined)recordCipher(current);const v=deck.pop();if(expSpoof){log('Tampered feed expires. The actual sequence was never altered.');expSpoof=null}expObserverClaim='';expKnown=expBotKnown=null;expUnverified=false;return v}
function cancelEntry(){active=false;locked=false;$('cinematic').hidden=true;choose(game);say('Entry cancelled.','Your fictional points were not charged.')}
function modalChoice(title,copy,eyebrow,lines,options,stats=null){
overlay(title,copy,eyebrow);const outer=$('cinematic'),inner=outer.children[0];outer.className='cinematic';const detail=document.createElement('div');detail.className='warning-box';for(const x of lines){const e=document.createElement('div');e.textContent=x;detail.append(e)}
if(stats){const list=document.createElement('div');list.className='challenge-line';for(const data of stats){const cell=document.createElement('div');cell.className='challenge-cell'+(data.danger?' danger':'');const n=document.createElement('b');n.textContent=data.value;const t=document.createElement('span');t.textContent=data.label;cell.append(n,t);list.append(cell)}detail.append(list)}inner.append(detail);
let btns=document.createElement('div');btns.className='exp-confirm';inner.append(btns);return new Promise(resolve=>{let done=false;for(const item of options){let b=document.createElement('button');b.className=item.danger?'danger':'primary';b.textContent=item.label;b.onclick=()=>{if(done)return;done=true;outer.hidden=true;resolve(item.value)};btns.append(b)}})
}
function recordText(){const p=Number(expRecord.nightmarePlayed)||0,w=Number(expRecord.nightmareWins)||0;return p?'Your recorded Nightmare completions: '+w+' / '+p+' ('+Math.round(w/p*100)+'% win rate).':'No Nightmare attempts recorded yet. Your skill rating is not estimated.'}
async function nightmareBrief(experiment=true){
stageState('NIGHTMARE ALERT',true);say('Nightmare opponent detected.','Review the opponent’s actual advantages.');
if(experiment)return await modalChoice('NIGHTMARE','Equal life capacity. A smarter, deceptive opponent.','THREAT ASSESSMENT',
['You both have three life/integrity points. Nightmare receives no extra damage or health. Its advantage is behavioral analysis and one limited signal spoof per phase.',
'It may lie about the next test, send false telemetry, or feint before revealing its real target. Calibration protects the readout. Dialogue is not proof.',
'Nightmare uses three processing charges per phase, like Expert. It cannot see the hidden sequence without inspecting it. Animations never change results or move your controls.','Nine phases. Three rotating signal channels. Record symbols and actual results; once each phase, a correct inference earns protection. The exit only unlocks after a six-answer cipher.',recordText()],
[{label:'Face Nightmare',value:true,danger:true},{label:'Back out',value:false}],[{value:'3',label:'Your lives'},{value:'3',label:'Observer integrity',danger:true},{value:'0',label:'Extra damage or health'},{value:'1',label:'Signal spoof per phase',danger:true}]);
return await modalChoice('NIGHTMARE','A tactical opponent that exploits known information.','THREAT ASSESSMENT',
['You both begin with five lives and eight slots. The opponent can chain up to two item actions before choosing a target.','It uses known hazards, tracks the remaining mix, and can combine item effects. No measured player skill comparison is available.'],
[{label:'Face Nightmare',value:true,danger:true},{label:'Back out',value:false}],[{value:'5',label:'Your lives'},{value:'5',label:'Opponent lives'},{value:'8',label:'Your supply slots'},{value:'8',label:'Opponent supply slots'}])
}
async function startExperiment(){
resetExperiment();hp=3;enemy=expObserverCap=expCaps[lv];deck=[];round=1;turnSide='player';locked=true;renderExperiment();buttons([]);controls('Entry briefing','Read the complexity warning.');stageState('RESTRICTED PROTOCOL',true);say('The Experiment is complex.','Acknowledgment required; there is no automatic countdown.');
const approved=await modalChoice('WARNING','This mode is complex and designed to be hard. It contains fictional psychological horror, unsettling audio and difficult choices.','PROTOCOL 07',
['Survive '+expTotal()+' phases. You have 3 lives and 100 stability; either reaching zero ends the run.','Equipment has limited uses. Information may be unreliable during interference; calibration helps. The observer can be disabled for a phase but reboots for the next.','Collect evidence to discover hidden endings. Hazards and anomalies can inflict temporary side effects; read their descriptions. Equipment can clear them. Forecast once per phase without displayed odds.'],
[{label:'I understand',value:true,danger:true},{label:'Leave experiment',value:false}]);
if(!approved){cancelEntry();return}if(lv===4&&!await nightmareBrief(true)){cancelEntry();return}
log('Subject accepted the protocol.');expAdd('probe');expAdd('stabilizer');expAdd('patch');await expLoadPhase(true);expTurn()
}
async function expLoadPhase(first=false){
locked=true;buttons([]);cipherAttempted=false;forecastUsed=false;const spec=expPlan()[expPhase-1];round=expPhase;expCalibrated=false;expKnown=expBotKnown=null;expUnverified=false;expSpoof=null;expObserverClaim='';expSpoofsLeft=lv===4?1:0;expBotBudget=expBudgets[lv];enemy=expObserverCap=expCaps[lv];expEvent=spec.event;expResult='';expSelected=-1;let mix=makeExpMix();
if(expEvent==='False Reading'&&Math.random()<.30)expEvent='Unknown Signal';if(expEvent==='Blackout'&&Math.random()<.28)expEvent='Calibration Drift';if(expEvent==='Containment Breach'&&Math.random()<.35){expEvent='Contamination';mix.push(2)}deck=shuffle(mix);
const got=[];if(!first){expEffects={};const pool=shuffle(Object.keys(expItems));if(expEvent==='Blackout'||expEvent==='False Reading'||expEvent==='Calibration Drift'){pool.splice(pool.indexOf('calibrator'),1);pool.unshift('calibrator')}for(const key of pool.slice(0,1+Math.floor(Math.random()*3))){if(expAdd(key))got.push(expItems[key].name)}}
renderExperiment();stageState('PHASE BRIEFING',true);controls('Phase '+expPhase,'Read the next procedure.');say(spec.title+'.',expEvent==='Contamination'?'An additional anomaly has entered the sequence; hazards destabilize you.':expEvent==='Unknown Signal'?'The interrupted archive offers double evidence if you investigate, at a larger stability cost.':expEvent==='Calibration Drift'?'Uncalibrated readings are unreliable; a calibrator corrects them.':spec.desc);
overlay('PHASE '+expPhase,spec.title+' · '+expEvent+' — '+$('detail').textContent,'PROTOCOL 07',got.length?got:['Equipment retained'],expEvent==='Blackout'?null:[...mix].sort((a,b)=>b-a));tone(52,1.3,.10,'sine',33);await ruleWait(8500);
if(!first){const signal=expEvent==='Unknown Signal',cost=signal?18:12,reward=signal?2:1;const investigate=await modalChoice('UNKNOWN SIGNAL','A message is buried inside the observer’s data stream.','PHASE '+expPhase+' · CHOICE',
['Investigate: lose '+cost+' stability and gain '+reward+' evidence. Secure yourself: regain 18 stability and leave the signal unanswered.', 'Current stability: '+expStability+' / 100 · Evidence: '+expEvidence],
[{label:'Investigate',value:'investigate',danger:true},{label:'Secure yourself',value:'secure'}]);if(investigate==='investigate'){expAdjust(-cost);expEvidence+=reward;log('Recovered evidence from a hidden signal.')}else{expAdjust(18);log('You stabilize the chamber.')}}
$('cinematic').hidden=true;renderExperiment();log('Phase '+expPhase+' · '+spec.title+' · '+expEvent);if(lv===4&&cipherChannelLast!==cipherChannel()){cipherChannelLast=cipherChannel();log('Independent monitor now uses channel '+channelName(cipherChannel())+'.');}if(expStability<=0)expEnd(false,'Protocol erased')
}
function expHealth(){
for(const [id,value,max] of [['expLives',hp,3],['expIntegrity',enemy,expObserverCap]]){const a=$(id);if(!a)continue;a.textContent=value+' / '+max;const bar=$(id+'Bar');bar.style.width=(100*value/max)+'%'}
if($('expStability')){$('expStability').textContent=expStability+' / 100';$('expStabilityBar').style.width=expStability+'%';$('expStabilityBar').parentElement?.classList.toggle('danger',expStability<35)}
if($('expEvidence'))$('expEvidence').textContent=expEvidence+' evidence · '+(expBarrier?'Barrier active':'No barrier');
if($('expEffects')){$('expEffects').textContent=expEffectText();$('expEffects').classList.toggle('afflicted',Object.keys(expEffects).length>0);}$('stage').classList.toggle('exp-afflicted',Object.keys(expEffects).length>0);if($('expCharges'))$('expCharges').textContent=expBotBudget+' processing charges'+(lv===4?' · '+expSpoofsLeft+' spoof':'');
$('stage').classList.toggle('exp-alert',expPhase>=4);$('stage').classList.toggle('exp-dark',expEvent==='Blackout'&&!expCalibrated);$('stage').classList.toggle('exp-low',expStability<35)
}
function expSlot(k,i){const wrap=document.createElement('div');wrap.className='slot-wrap';const b=document.createElement('button');b.className='slot'+(!k?' empty':'')+(expSelected===i?' selected':'');const num=document.createElement('span'),icon=document.createElement('span'),name=document.createElement('span');num.className='slot-no';num.textContent=i+1;icon.className='slot-icon';icon.textContent=k?expItems[k].icon:'·';name.className='slot-name';name.textContent=k?expItems[k].name:'Empty';b.append(num,icon,name);b.disabled=!active||locked||turnSide!=='player'||!k;b.onclick=()=>{expSelected=expSelected===i?-1:i;renderExperiment();expButtons()};if(k){b.title=expItems[k].desc;wrap.addEventListener('pointerenter',()=>{const t=$('itemHover');if(!t)return;t.replaceChildren();const a=document.createElement('strong'),d=document.createElement('div');a.textContent=expItems[k].name;d.textContent=expItems[k].desc;t.append(a,d);t.hidden=false;const r=wrap.getBoundingClientRect(),sz=t.getBoundingClientRect();t.style.left=Math.max(8,Math.min(document.documentElement.clientWidth-sz.width-8,r.left))+'px';t.style.top=Math.max(8,r.top-sz.height-8)+'px'});wrap.addEventListener('pointerleave',hideItemHover)}wrap.append(b);return wrap}
function renderExperiment(){
hideItemHover();ensureBuckScene();renderOdds();const v=$('visual');v.innerHTML='<div class="exp-screen"><b>OBSERVATION // 07</b><div id="expMonitor"></div><div class="wave"></div></div><div class="exp-brief" id="expBrief"></div><div class="nm-whisper" id="nmWhisper" hidden></div><div class="exp-dashboard"><div class="exp-stat"><b>SUBJECT</b><div class="stat-label">Lives <span id="expLives"></span></div><div class="exp-bar"><i id="expLivesBar"></i></div><div class="stat-label">Stability <span id="expStability"></span></div><div class="exp-bar"><i id="expStabilityBar"></i></div><div class="stat-label" id="expEvidence"></div></div><div class="exp-stat"><b>OBSERVER</b><div class="stat-label">Integrity <span id="expIntegrity"></span></div><div class="exp-bar"><i id="expIntegrityBar"></i></div><div class="stat-label" id="expCharges"></div><div class="stat-label" id="expPattern"></div></div></div><div class="exp-area"><div class="exp-device" id="device"><div class="device-indicator" id="indicator">?</div></div><div class="buck-sequence" id="expSequence"></div><div class="exp-note" id="expNote"></div><div class="exp-effects" id="expEffects" role="status"></div><div class="cipher-readout" id="cipherReadout" hidden></div><div class="exp-inv"><div class="exp-inv-head"><span>Equipment</span><span id="expCount"></span></div><div class="exp-inv-grid" id="expTray"></div><div class="inventory-detail" id="expItemInfo"></div></div><div class="exp-phasebar" id="expPhaseBar"></div></div>';
expHealth();const wh=$('nmWhisper');wh.hidden=!expObserverClaim;wh.textContent=expObserverClaim?'OBSERVER // '+expObserverClaim:'';wh.className='nm-whisper'+(expSpoof?' corrupted':'');$('expBrief').textContent='PHASE '+expPhase+' / '+expTotal()+' · '+expPlan()[expPhase-1].title.toUpperCase();$('expMonitor').textContent=expEvent.toUpperCase()+(expCalibrated?' / CALIBRATED':'');$('expPattern').textContent=enemy<=0?'Offline until next phase':lv>=3&&expHistory.length>=3?'Pattern analysis active':'Analyzing responses';
for(let i=0;i<deck.length;i++){const el=document.createElement('span');let known=i===0&&expKnown!==null&&!expUnverified;el.className='shell'+(known?' revealed-'+(expKnown===1?'hazard':expKnown===0?'safe':'anomaly'):'');el.textContent=known?(expKnown===1?'!':expKnown===0?'○':'✳'):'?';$('expSequence').append(el)}
renderCipherReadout();$('expNote').textContent=deck.length?expPublic()+(expKnown!==null?' · '+(expUnverified?'UNVERIFIED':'Known')+': '+typeName(expKnown):''):'Awaiting next procedure';
$('indicator').textContent=expResult||(expKnown!==null?(expUnverified?'¿':expKnown===1?'!':expKnown===0?'○':'✳'):'?');$('expCount').textContent=expInv.filter(Boolean).length+' / 6';for(let i=0;i<6;i++)$('expTray').append(expSlot(expInv[i],i));const selected=expInv[expSelected];$('expItemInfo').textContent=selected?expItems[selected].name+' — '+(expUsable(selected)?expItems[selected].desc:expBlockReason(selected)):'Select equipment to inspect and use.';
for(let i=1;i<=expTotal();i++){const el=document.createElement('span');el.className=i===expPhase?'now':i<expPhase?'done':'';el.textContent='0'+i;$('expPhaseBar').append(el)}
}
function expButtons(){const k=expInv[expSelected];controls('Your choice',expSpoof?'The observer feed is unverified. Trust your own count or calibrate.':expEvent==='Blackout'&&!expCalibrated?'Calibrate to restore the public count.':'Manage equipment, stability, and evidence.');const opts=[['Accept trial','Direct the next result at yourself',()=>expPlayer('self')],['Redirect trial','Direct the next result at the observer',()=>expPlayer('opponent'),'danger']];if(!forecastUsed&&deck.length)opts.push(['Forecast trial','Predict a result in the neutral research chamber',forecastTrial,'tool-action']);if(lv===4){opts.push(['Signal journal','Review your observed pattern clues',showCipherJournal,'tool-action']);if(!cipherAttempted&&deck.length)opts.push(['Decode signal','Once per phase: infer the next result to earn protection',decodeSignal,'tool-action'])}if(k){opts.unshift(expUsable(k)?['Use '+expItems[k].name,expItems[k].desc,()=>expUse(expSelected),'tool-action']:['Deselect',expBlockReason(k),()=>{expSelected=-1;renderExperiment();expButtons()}])}buttons(opts)}
function expTurn(){if(!active)return;locked=false;turnSide='player';expSelected=-1;expResult='';const spoofed=maybeNightmareSpoof();renderExperiment();if(spoofed)nightmareGlitch('SIGNAL INTERFERENCE','Unverified transmission · Check your evidence');stageState('SUBJECT’S TURN');say(expStability<35?'Stability critical.':expKnown!==null?(expUnverified?'Unverified reading: ':'Known: ')+typeName(expKnown):'Choose a trial.',expPublic());callout(expObserverClaim?('“'+expObserverClaim+'”'):expStability<35?'“Your readings are no longer reliable.”':expPhase>=4?'“The boundaries have degraded.”':'“The subject may proceed.”');expButtons()}
function expLock(){lockActions();if($('expTray'))for(const b of $('expTray').querySelectorAll('button'))b.disabled=true;hideItemHover()}
async function expUse(i){
const k=expInv[i];if(!active||locked||turnSide!=='player'||!expUsable(k))return;expLock();expInv[i]=null;expSelected=-1;stageState('EQUIPMENT IN USE',true);moveCue('EQUIPMENT',expItems[k].name,expItems[k].icon);say('Using '+expItems[k].name+'.',expItems[k].desc);tone(256,.35,.065,'triangle',120);await sleep(1000);let msg='';
if(k==='probe'){const v=deck.at(-1),interference=!expCalibrated&&(expEvent==='False Reading'||expEvent==='Calibration Drift'||expEvent==='Blackout'||expStability<35||!!expSpoof||!!expEffects.noise);expUnverified=interference;expKnown=interference&&Math.random()<.45?(v+1+Math.floor(Math.random()*2))%3:v;msg=(expUnverified?'Unverified signal: ':'Confirmed result: ')+typeName(expKnown)+'.'}
else if(k==='purge'){const v=expPop();expTickEffects();msg='Discarded '+typeName(v)+'. No exposure.'}
else if(k==='stabilizer'){expAdjust(24);msg='Stability restored.'}
else if(k==='patch'){hp=Math.min(3,hp+1);msg='One life restored.'}
else if(k==='barrier'){expBarrier=true;msg='Barrier charged.'}
else if(k==='calibrator'){expCalibrated=true;delete expEffects.noise;expSpoof=null;expObserverClaim='';expKnown=expBotKnown=null;expUnverified=false;msg='Interference corrected. Public counts and future readings are accurate.'}
else if(k==='recorder'){expEvidence++;msg='Archive evidence acquired.'}
else if(k==='antidote'){expEffects={};expAdjust(12);msg='All side effects cleared; +12 stability.'}
else if(k==='capacitor'){expAdjust(15);expBarrier=true;msg='Barrier charged. '+expEffect('noise',2)+'.'}
else if(k==='archive'){expEvidence+=2;expAdjust(-10);msg='Two evidence recovered. −10 stability. '+expEffect('echo',2)+'.'}
log(msg);say('Equipment resolved.',msg);expHealth();await sleep(1200);if(expStability<=0){expEnd(false,'Protocol erased');return}if(!deck.length){await expAdvance();return}expTurn()
}
async function expResolve(side,target){
if(!active||!deck.length)return;const ai=side==='ai',toObserver=(ai&&target==='self')||(!ai&&target==='opponent'),who=ai?'Observer':'Subject',recipient=toObserver?'observer':'subject';moveCue(ai?'OBSERVER SELECTS':'SUBJECT SELECTS',recipient,'◎');stageState(ai?'OBSERVER SELECTS':'TARGET SELECTED',true);say(who+' selects '+recipient+'.','Hidden result is being prepared.');log(who+' selects '+recipient+'.');if(ai)$('figure').className='figure acting';const d=$('device');d.className='exp-device '+(toObserver?'point-enemy':'point-you');tone(90,.32,.05,'triangle',47);await sleep(ai?2300:1400);stageState('RESOLVING TRIAL',true);await sleep(ai?1100:650);
const result=expPop();expResult=result===1?'!':result===2?'✳':'○';moveCue(typeName(result),'Verified result',expResult,result===1);$('indicator').textContent=expResult;d.className='exp-device '+(result===1?'hazard':result===2?'anomaly':'safe');let detail='';const hadShield=!toObserver&&result===1&&expBarrier;
if(result===1){if(toObserver){enemy=Math.max(0,enemy-1);detail='Observer loses 1 integrity.';if(enemy===0){expEvidence++;expAdjust(12);detail+=' Observer offline; data recovered and stability restored.'}}
else if(expBarrier){expBarrier=false;expAdjust(-4);detail='Barrier absorbed the hazard; 4 stability lost.'}
else{hp=Math.max(0,hp-1);const cost=(expEvent==='Containment Breach'||expEvent==='Contamination'||expEvent==='System Override'?18:12)+(expEffects.fracture?5:0);expAdjust(-cost);detail='You lose 1 life and '+cost+' stability.'}hitFX('hit')}
else if(result===2){if(ai){expBotBudget=Math.min(expBudgets[lv]+1,expBotBudget+1);detail='Anomaly grants observer 1 processing charge.'}
else if(expEvent==='System Override'){expEvidence++;expAdjust(-10);detail='Anomaly exposes evidence, but costs 10 stability.'}
else if(expEvent==='Contamination'){expEvidence++;expAdjust(-7);detail='Contaminated anomaly yields evidence and costs 7 stability.'}
else{const bonus=expAdd('probe');expAdjust(8);detail='Anomaly restores 8 stability'+(bonus?' and grants a probe.':'. Inventory full.')}hitFX('anomaly')}
else{if(!ai&&target==='self'){expAdjust(10);detail='Safe self-trial: +10 stability.'}else detail='Safe. No damage.';hitFX('safe')}
detail+=expAfterTrial(result,!toObserver,hadShield,!ai);say(typeName(result),detail);log(who+' · '+typeName(result)+' · '+detail);expHealth();stageState('RESULT REVEALED');await sleep(ai?2250:1600);$('figure').className='figure idle';expResult='';renderExperiment();if(hp<=0||expStability<=0)expEnd(false,hp<=0?'Subject lost':'Protocol erased')
}
async function expPlayer(target){
if(!active||locked||turnSide!=='player')return;expLock();expHistory.push(target);await expResolve('player',target);if(!active)return;if(!deck.length){await expAdvance();return}
if(enemy>0)await expAI();else{stageState('OBSERVER OFFLINE');say('Observer temporarily disabled.','It will reboot in the next phase.');await sleep(1400)}
if(!active)return;if(!deck.length){await expAdvance();return}expTurn()
}
async function expAI(){
if(enemy<=0||!deck.length)return;turnSide='ai';expLock();stageState('OBSERVER ANALYZING',true);controls('Observer turn','Watch its reasoning and actions.');const selfBias=expHistory.filter(x=>x==='self').length/Math.max(1,expHistory.length);callout(lv>=3&&expHistory.length>=3?(selfBias>.6?'“You prefer taking risks.”':selfBias<.3?'“You deflect responsibility.”':'“Your pattern is shifting.”'):'“Evaluating.”');say('Observer analyzes the remaining mix.',lv>=3?'Behavioral modeling is active.':'The observer has incomplete information.');await sleep(rnd(2300,3400));
let hazard=deck.filter(x=>x===1).length/deck.length;
if(expBotBudget>0&&hazard>0&&hazard<1&&(lv===4?(expBotBudget>=2||hp===1||enemy===1):lv>=3||Math.random()<.55)){expBotBudget--;stageState('OBSERVER PROBES',true);moveCue('OBSERVER EQUIPMENT','Inspection probe','◉');say('Observer inspects a test.','One processing charge spent; result is private.');$('figure').className='figure acting';tone(320,.4,.035,'triangle',150);await sleep(2000);expBotKnown=deck.at(-1);log('Observer uses an inspection charge.');expHealth();await sleep(1000)}
if(lv>=3&&expBotBudget>0&&deck.length>1&&expBotKnown===0&&(hp===1||lv===4&&hazard>=.34&&expBotBudget>=1)){expBotBudget--;stageState('OBSERVER PURGES',true);moveCue('OBSERVER EQUIPMENT','Purge','⏏');say('Observer discards a safe test.','It spends another processing charge.');await sleep(1900);const result=expPop();expTickEffects();log('Observer discards '+typeName(result)+'.');renderExperiment();await sleep(900)}
hazard=deck.filter(x=>x===1).length/deck.length;let target;
if(expBotKnown!==null)target=expBotKnown===1?'opponent':'self';else if(lv===4)target=hazard>0?'opponent':'self';else if(lv>=2&&hazard===1)target='opponent';else if(lv>=2&&hazard===0)target='self';else{let chance=[.50,.58,.72,.84,.94][lv];if(hazard<.35)chance-=.35;if(lv>=3&&selfBias>.6&&hazard>=.35)chance+=.04;target=Math.random()<chance?'opponent':'self'}
if(lv===4&&deck.length&&Math.random()<.8)await nightmareFeint(target);else if(lv===3&&deck.length&&Math.random()<.32){callout('“The test is not finished with you.”');moveCue('WARDEN // LOCKDOWN','Target still undecided','⌁',true);await sleep(1200)}stageState('OBSERVER DECIDES',true);say('Observer chooses its target.','The next target shown is its actual choice.');await sleep(1500);await expResolve('ai',target)
}
async function expAdvance(){
if(!active)return;expLock();if(expPhase<expTotal()){expPhase++;await expLoadPhase(false);if(active)expTurn();return}
if(lv===4&&!cipherSolved){await cipherFinal();if(!active||!cipherSolved)return}
stageState('FINAL DECISION',true);say('The sequence is complete.','Your final decision determines the ending.');const options=[{label:'Escape the chamber',value:'escape'},{label:'Accept the observer',value:'accept',danger:true}];if(expEvidence>=3&&expStability>=30)options.push({label:'Expose Protocol 07',value:'expose'});if(expEvidence>=5&&expStability>=60&&hp>=2)options.push({label:'Shut down the observer',value:'shutdown'});
const ending=await modalChoice('FINAL DECISION','The door unlocks. A terminal flashes: release the records, flee, or stay.','PROTOCOL 07',
['Evidence: '+expEvidence+' · Stability: '+expStability+' · Lives: '+hp,'The exposure ending requires at least 3 evidence and 30 stability. A second hidden ending requires extensive evidence, strong stability and surviving health.'],options);
if(ending==='shutdown')expEnd(true,'The cycle broken');else if(ending==='expose')expEnd(true,'The truth released');else if(ending==='escape')expEnd(true,'Unfinished business');else expEnd(false,'The observer’s successor')
}
function expEnd(win,ending){
if(!active)return;expOutcome=ending;expRecord.played=(Number(expRecord.played)||0)+1;if(win)expRecord.wins=(Number(expRecord.wins)||0)+1;if(lv===4){expRecord.nightmarePlayed=(Number(expRecord.nightmarePlayed)||0)+1;if(win)expRecord.nightmareWins=(Number(expRecord.nightmareWins)||0)+1}expRecord.endingCounts=expRecord.endingCounts||{};expRecord.endingCounts[ending]=(expRecord.endingCounts[ending]||0)+1;save('nlExpRecord',expRecord);
finish(win);const payout=$('detail').textContent;let text={'The cycle broken':'You deactivate the observer, release the archive and end the experiment.','The truth released':'You escaped with the archived research. The truth is no longer contained.','Unfinished business':'You survived, but the laboratory remains active.','The observer’s successor':'You stayed. The chamber has a new observer.','Subject lost':'The subject failed to survive the final sequence.','Protocol erased':'Your stability reached zero. The protocol erased its records.','Cipher rejected':'The terminal rejected three attempts. The observer sealed the chamber.'}[ending]||ending;say(ending,payout+' · '+text);log('ENDING: '+ending);stageState(win?'PROTOCOL COMPLETE':'PROTOCOL FAILED');callout('“'+ending+'.”');controls('Ending unlocked',text);$('cinematic').hidden=true;renderExperiment()
}


// Nightmare uses incomplete information and its own dialogue, never access to the
// hidden order unless the same inspection action that other observers use is paid for.
function maybeNightmareSpoof(){
if(!active||lv!==4||enemy<=0||!deck.length)return false;
const bias=expHistory.filter(x=>x==='self').length/Math.max(1,expHistory.length);
if(!expObserverClaim){
const scripts=expCalibrated?['Calibration cannot tell you what comes next.','You trust that machine more than yourself.','I watched you learn the symbols.']:bias>=.5?['You volunteered before. Do it again.','I promise the next trial is harmless.','You keep following the same pattern. I have been counting.']:['Redirecting will only help me. Take the trial yourself.','You have wasted enough chances. The next one is safe.','You hide behind the controls. I know what you will choose.'];
expObserverClaim=scripts[Math.floor(Math.random()*scripts.length)]
}
if(expSpoof||expCalibrated||expSpoofsLeft<=0||deck.length<2)return false;
if(expPhase===1&&expHistory.length===0)return false;
const mix=[deck.filter(t=>t===1).length,deck.filter(t=>t===0).length,deck.filter(t=>t===2).length];
if(mix[0]>0){mix[0]--;mix[1]++;expObserverClaim=bias>=.5?'See? Only safe results remain. Trust me.':'Your count is wrong. The next trial is safe.'}
else if(mix[1]>0){mix[1]--;mix[0]++;expObserverClaim='The sequence is more dangerous than you think.'}
else{mix[2]--;mix[1]++;expObserverClaim='The anomalous count was a mistake.'}
expSpoof={mix};expSpoofsLeft--;expDeceptions++;log('Observer broadcasts an UNVERIFIED sequence count.');return true
}
function nightmareGlitch(title,detail){
const node=$('nmGlitch');if(!node)return;const mark=++expGlitchTimer;node.hidden=false;node.className='nm-glitch '+(title==='TARGET PROJECTION'?'nm-project':'nm-signal');$('nmGlitchTitle').textContent=title;$('nmGlitchDetail').textContent=detail;void node.offsetWidth;$('stage').classList.remove('nm-active');void $('stage').offsetWidth;$('stage').classList.add('nm-active');tone(160,.25,.055,'triangle',38);tone(310,.7,.022,'sine',52);if(title==='TARGET PROJECTION')tone(82,.5,.05,'sine',30);
setTimeout(()=>{if(mark!==expGlitchTimer)return;node.hidden=true;$('stage').classList.remove('nm-active')},2050)
}
async function nightmareFeint(real){
if(!active||!deck.length)return;
expFeints++;const decoy=real==='opponent'?'OBSERVER':'SUBJECT';stageState('OBSERVER SIGNAL',true);say('Target projection: '+decoy,'Unverified observer transmission. The actual target is not committed.');callout('“I know what you expect.”');const device=$('device');if(device)device.className='exp-device '+(decoy==='SUBJECT'?'point-you':'point-enemy');nightmareGlitch('TARGET PROJECTION',decoy+' · UNVERIFIED');await sleep(1900);if(device)device.className='exp-device';stageState('PROJECTION REJECTED');say('The signal was a feint.','No result has been consumed.');log('Observer uses a target feint.');await sleep(650)
}


// Difficulty changes creature design, sound tempo, and behavior rather than wagering rules.
const difficultyBPM=[68,86,104,126,152];
const monsterStyles=[
{name:'The Initiate',body:1,raise:0,rx:.43,ry:.54,rz:.40,skin:[119,112,92],mask:[157,150,123],bodyColor:[48,51,45],eye:[147,169,132],eyeSize:.065},
{name:'The Stranger',body:1,raise:0,rx:.44,ry:.62,rz:.43,skin:[95,84,72],mask:[142,129,108],bodyColor:[42,43,40],eye:[194,177,125],eyeSize:.072},
{name:'The Hollow',body:.89,raise:.1,rx:.36,ry:.72,rz:.39,skin:[87,88,70],mask:[144,131,100],bodyColor:[42,48,40],eye:[230,157,64],eyeSize:.078},
{name:'The Warden',body:1.21,raise:.13,rx:.55,ry:.57,rz:.46,skin:[77,66,62],mask:[101,88,77],bodyColor:[40,34,33],eye:[232,87,71],eyeSize:.092},
{name:'The Deceiver',body:1.08,raise:.25,rx:.40,ry:.78,rz:.46,skin:[45,48,52],mask:[27,30,32],bodyColor:[24,25,27],eye:[252,91,69],eyeSize:.105}
];
function currentBPM(){return (game==='The Experiment'?[78,96,120,146,174]:difficultyBPM)[lv]||86}
function updateDifficultyVisual(){const s=$('stage');if(!s)return;s.dataset.difficulty=String(lv);const profile=$('opponentProfile');if(!profile)return;profile.hidden=!isDuel();profile.textContent=isDuel()?monsterStyles[lv].name+' · '+currentBPM()+' BPM':''}
let lastBuckMix='',lastExpMix='',cueId=0;
function makeBuckMix(){let h,b,total,key,attempt=0;do{total=round===1?4+Math.floor(Math.random()*3):4+Math.floor(Math.random()*6);h=1+Math.floor(Math.random()*(total-1));b=total-h;key=h+':'+b}while(key===lastBuckMix&&++attempt<12);lastBuckMix=key;return [...Array(h).fill(1),...Array(b).fill(0)]}
function makeExpMix(){let h,b,a,total,key,attempt=0;do{total=lv===4?6+Math.floor(Math.random()*4):4+Math.floor(Math.random()*4);a=1+Math.floor(Math.random()*Math.min(2,total-2));h=1+Math.floor(Math.random()*Math.min(total-a-1,Math.ceil(total*.52)));b=total-a-h;key=h+':'+b+':'+a}while(key===lastExpMix&&++attempt<12);lastExpMix=key;return [...Array(h).fill(1),...Array(b).fill(0),...Array(a).fill(2)]}
function moveCue(title,detail,icon='◎',danger=false){const cue=$('moveCue');if(!cue)return;const id=++cueId;cue.hidden=true;void cue.offsetWidth;cue.hidden=false;cue.className='move-cue'+(danger?' danger':'');$('cueTitle').textContent=title;$('cueDetail').textContent=detail;$('cueIcon').textContent=icon;void cue.offsetWidth;setTimeout(()=>{if(id===cueId)cue.hidden=true},1950)}
const nightmarePlan=[
{title:'Orientation',event:'Baseline',desc:'The independent monitor emits symbols before every test. Record the actual outcomes.'},
{title:'Misdirection',event:'False Reading',desc:'The observer disrupts uncalibrated probes. Learn which signals belong to the independent monitor.'},
{title:'Isolation',event:'Blackout',desc:'The public count goes offline. Watch the monitor and maintain your own count.'},
{title:'Signal shift',event:'Unknown Signal',desc:'The signal channel rotates. Its old associations may no longer be correct.'},
{title:'Fractured archive',event:'False Reading',desc:'False readings return. The independent monitor never lies.'},
{title:'Containment failure',event:'Containment Breach',desc:'Hazards against you drain additional stability. Keep enough equipment for the remaining phases.'},
{title:'Second inversion',event:'Calibration Drift',desc:'A third channel appears. Learn the rotating symbol associations.'},
{title:'The false exit',event:'Containment Breach',desc:'The observer attempts another containment breach before the final lock.'},
{title:'Final cipher',event:'System Override',desc:'The independent terminal awaits the code. Escape requires the correct signal associations.'}
];
function expPlan(){return lv===4?nightmarePlan:expPhases}
function expTotal(){return expPlan().length}
const cipherGlyphs=['◈','△','⊙'];
let cipherKey=[],cipherJournal=[],cipherSolved=false,cipherAttempted=false,cipherWrong=0,cipherChannelLast=-1;
function resetCipher(){cipherKey=shuffle([...cipherGlyphs]);cipherJournal=[];cipherSolved=false;cipherAttempted=false;cipherWrong=0;cipherChannelLast=-1}
function cipherChannel(){return Math.min(2,Math.floor((expPhase-1)/3))}
function channelName(n){return ['A','B','C'][n]}
function cipherSymbol(v,c=cipherChannel()){return cipherKey[(v+c)%3]}
function cipherValue(g,c){return [0,1,2].find(v=>cipherSymbol(v,c)===g)}
function recordCipher(v){const c=cipherChannel(),glyph=cipherSymbol(v,c);cipherJournal.push({phase:expPhase,channel:c,glyph,result:v});log('Monitor '+channelName(c)+' '+glyph+' → '+typeName(v)+'.')}
function renderCipherReadout(){const t=$('cipherReadout');if(!t)return;t.hidden=lv!==4||!deck.length||!active;if(t.hidden)return;t.replaceChildren();const a=document.createElement('span'),b=document.createElement('strong'),c=document.createElement('span');a.textContent='INDEPENDENT SIGNAL '+channelName(cipherChannel());b.textContent=cipherSymbol(deck.at(-1));c.textContent='Patterns rotate by channel';t.append(a,b,c)}
function renderJournal(){const div=document.createElement('div');div.className='cipher-journal';if(!cipherJournal.length){const e=document.createElement('div');e.textContent='No observations yet. Each actual reveal creates a record.';div.append(e)}for(const r of cipherJournal){const e=document.createElement('div');e.textContent='PH '+r.phase+'  ·  CHANNEL '+channelName(r.channel)+'  ·  '+r.glyph+'  →  '+typeName(r.result);div.append(e)}return div}
async function showCipherJournal(){
if(lv!==4||!active||locked)return;expLock();
await journalModal('SIGNAL JOURNAL','Independent monitor observations. Nothing here is fabricated.');if(active){locked=false;renderExperiment();expButtons()}
}
function journalModal(title,copy){
overlay(title,copy,'OBSERVATION ARCHIVE');let inner=$('cinematic').children[0];inner.append(renderJournal());const b=document.createElement('button');b.className='continue';b.textContent='Close journal';inner.append(b);return new Promise(resolve=>{b.onclick=()=>{$('cinematic').hidden=true;resolve()}})
}
async function decodeSignal(){
if(!active||locked||lv!==4||cipherAttempted||!deck.length)return;expLock();
const channel=cipherChannel(),symbol=cipherSymbol(deck.at(-1)),actual=deck.at(-1);
const response=await modalChoice('DECODE SIGNAL','Identify the next test from the independent symbol. A correct answer earns protective insight once per phase. An error costs 10 stability.','CHANNEL '+channelName(channel)+' // '+symbol,
['Study the journal before committing. The observer’s feed is not proof.'],
[{label:'Safe',value:0},{label:'Hazard',value:1},{label:'Anomaly',value:2},{label:'Cancel',value:-1}]);
if(response===-1){locked=false;renderExperiment();expButtons();return}cipherAttempted=true;if(response===actual){if(!expBarrier){expBarrier=true;say('Signal decoded.','A protective barrier has been charged.');log('Correct signal inference: barrier earned.')}else{expAdjust(12);say('Signal decoded.','Barrier already charged; stability restored by 12.');log('Correct inference: +12 stability.')}expKnown=actual;expUnverified=false;moveCue('PATTERN FOUND','Protective insight earned','◈')}else{expAdjust(-10);say('Incorrect inference.','You lose 10 stability; decoding is locked for this phase.');log('Incorrect signal inference: −10 stability.');moveCue('DECODE FAILED','Stability −10','!',true)}
expHealth();await sleep(1300);if(expStability<=0){expEnd(false,'Protocol erased');return}expTurn()
}
async function cipherFinal(){
if(cipherSolved)return;stageState('CIPHER LOCK',true);controls('Final cipher','The exit will not open until all channels are deciphered.');say('The signal terminal blocks your exit.','Use the journal to identify the hidden mapping.');
const prompts=[];for(let c=0;c<3;c++){const glyphs=shuffle([...cipherGlyphs]);for(const g of glyphs.slice(0,2))prompts.push({c,g})}let i=0;
while(active&&i<prompts.length){const q=prompts[i];const choice=await modalChoice('CIPHER LOCK', 'Decode the independently recorded symbol. All six answers must be correct.','QUESTION '+(i+1)+' / '+prompts.length,
['CHANNEL '+channelName(q.c)+' · SYMBOL '+q.g,'Wrong answers reset the sequence and cost 12 stability. Three errors permanently lock the exit.','Errors: '+cipherWrong+' / 3 · Stability: '+expStability],
[{label:'Safe',value:0},{label:'Hazard',value:1},{label:'Anomaly',value:2},{label:'Review journal',value:-1}]);
if(choice===-1){await journalModal('SIGNAL JOURNAL','Review the actual observations from each channel.');continue}
if(choice===cipherValue(q.g,q.c)){i++;moveCue('CODE ACCEPTED',i+' / '+prompts.length,'✓');await sleep(450)}
else{cipherWrong++;expAdjust(-12);log('Cipher rejected; stability −12.');moveCue('CODE REJECTED','Try the pattern again','!',true);await sleep(1100);if(cipherWrong>=3||expStability<=0){expEnd(false,'Cipher rejected');return}i=0}
}
cipherSolved=true;log('All signal channels deciphered. The exit unlocks.');stageState('CIPHER SOLVED');moveCue('PATTERN COMPLETE','Exit unlocked','◈');await sleep(1100)
}


// Probabilities use only information available to the player, not hidden order.
let forecastUsed=false;
function renderOdds(){const el=$('oddsPanel');if(el){el.hidden=true;el.replaceChildren()}}
async function forecastTrial(){
if(game!=='The Experiment'||!active||locked||forecastUsed||!deck.length)return;expLock();

const guess=await modalChoice('FORECAST TRIAL','Place the next test in a neutral containment cell rather than targeting either participant. Predict its type.','RESEARCH PROTOCOL · ONCE PER PHASE',
['Correct prediction: +1 evidence and +4 stability. Incorrect prediction: −16 stability. The test is consumed, neither side loses a life, and the observer may act afterward.','No odds display: use your own observations or a probe.'],
[{label:'Safe',value:0},{label:'Hazard',value:1,danger:true},{label:'Anomaly',value:2},{label:'Cancel',value:-1}]);
if(guess===-1){locked=false;renderExperiment();expButtons();return}
forecastUsed=true;stageState('CONTAINMENT FORECAST',true);say('Sample transferred into neutral cell.','Your prediction: '+typeName(guess)+'.');controls('Forecast trial','No target loses a life; observe the result.');const device=$('device');if(device)device.className='exp-device forecast';moveCue('FORECAST COMMITTED',typeName(guess),'◈');tone(260,.6,.055,'triangle',95);await sleep(2200);stageState('ANALYZING SAMPLE',true);await sleep(1350);const result=expPop(),correct=result===guess;expResult=result===1?'!':result===2?'✳':'○';$('indicator').textContent=expResult;if(device)device.className='exp-device '+(result===1?'hazard':result===2?'anomaly':'safe');
if(correct){expEvidence++;expAdjust(4);say('FORECAST CORRECT','Evidence +1 · Stability +4.');log('Forecast '+typeName(guess)+' correct. Evidence recovered.');moveCue('FORECAST CORRECT','Evidence +1 / Stability +4','✓');hitFX('anomaly')}
else{expAdjust(-16);say('FORECAST INCORRECT','Actual result: '+typeName(result)+' · Stability −16.');log('Forecast '+typeName(guess)+' missed: '+typeName(result)+'. Stability −16.');moveCue('FORECAST MISSED',typeName(result)+' / Stability −16','!',true);hitFX('safe')}
if(expEffects.echo){expAdjust(-3);log('Echo: −3 stability.')}expTickEffects();expHealth();await sleep(1750);expResult='';renderExperiment();if(expStability<=0){expEnd(false,'Protocol erased');return}
if(!deck.length){await expAdvance();return}if(enemy>0)await expAI();if(!active)return;if(!deck.length){await expAdvance();return}expTurn()
}
wallet();const requestedMode=new URLSearchParams(location.search).get('mode');choose(requestedMode==='holdem'||requestedMode==='Poker'?'Texas Hold’em':games.includes(requestedMode)?requestedMode:game);if(!soundPreference)$('sound').textContent='Sound off';setBusy(true);initSoloAccount();
