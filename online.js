'use strict';
const $=id=>document.getElementById(id), config=window.NO_LUCK_CONFIG;
let client,session=null,room=null,register=false,busy=false,polling=false,sort='credits',introRound=null,pollTimer=null,loginEpoch=0,pollQuiet=0,pollFailures=0;
const info={Lens:'View the current chamber outcome privately.',Forecast:'Privately forecast the next outcome.',Eject:'Discard the current chamber outcome without applying damage.',Purge:'Discard the current outcome.',Saw:'Double the harm of your next hazard shot this turn.',Amplifier:'Double the harm of your next hazard this turn.',Cuffs:'Opponent skips their next turn.',Jam:'Opponent skips their next turn.',Heal:'Restore one charge. Cannot heal below three or above the cap.',Stabilizer:'Restore one stability charge, up to the round cap.',Invert:'Flip safe and hazard outcomes.',Phase:'Flip safe and hazard outcomes. Anomalies are unaffected.'};
const icon={Lens:'◉',Forecast:'◉',Eject:'↯',Purge:'↯',Saw:'▰',Amplifier:'▰',Cuffs:'⛓',Jam:'⛓',Heal:'✚',Stabilizer:'✚',Invert:'⇄',Phase:'⇄'};
function message(id,text){$(id).textContent=text??''}
function show(view){['auth','lobby','match'].forEach(id=>$(id).hidden=id!==view);$('account').hidden=!session}
function errorText(e){return e?.message||String(e)}
async function rpc(action,payload={}){const {data,error}=await client.rpc('nl_api',{action,payload});if(error)throw error;return data}
async function profile(){const p=await rpc('profile');message('name',p.name);message('credits',p.credits.toLocaleString());message('wins',p.wins)}
async function leaderboard(){try{const data=await rpc('leaderboard',{sort});$('board').replaceChildren();data.forEach((p,i)=>{const tr=document.createElement('tr');[i+1,p.name,p.credits.toLocaleString(),p.wins].forEach(val=>{const td=document.createElement('td');td.textContent=val;tr.append(td)});$('board').append(tr)});message('boardStatus',data.length?'Combined solo Blackjack, Poker, Roulette and ranked multiplayer results.':'No players yet.')}catch(e){message('boardStatus',errorText(e))}}
function setAuthMode(){ $('password').autocomplete=register?'new-password':'current-password';message('authTitle',register?'Create account':'Sign in');message('authSubmit',register?'Create account':'Sign in');message('switchAuth',register?'Already have an account? Sign in':'Create an account');message('authStatus','') }
$('switchAuth').onclick=()=>{register=!register;setAuthMode()};
$('authForm').onsubmit=async e=>{e.preventDefault();if(!client)return;const submit=$('authSubmit');submit.disabled=true;message('authStatus','Connecting…');try{const username=$('username').value.trim().toLowerCase();if(!/^[a-z0-9_]{3,22}$/.test(username)) throw Error('Choose a username with 3–22 letters, numbers or underscores.');const email=username+'@no-luck.example.com';const password=$('password').value;let result;if(register){result=await client.auth.signUp({email,password,options:{data:{username}}})}else{result=await client.auth.signInWithPassword({email,password})}if(result.error){if(register&&/already registered|already exists/i.test(result.error.message))throw Error('Username is already taken. Choose another or sign in.');if(!register&&/invalid login/i.test(result.error.message))throw Error('Incorrect username or password.');throw result.error;}$('password').value='';if(!result.data.session){message('authStatus','Registration is temporarily unavailable. Try again later.');return}await enter(result.data.session)}catch(err){message('authStatus',errorText(err))}finally{submit.disabled=false}};
$('signout').onclick=async()=>{try{const {error}=await client.auth.signOut();if(error)throw error;await enter(null)}catch(e){message(room?'matchStatus':'lobbyStatus',errorText(e))}};
let announced=null;
let pokerSelection=new Set();const modes={poker:'POKER',blackjack:'BLACKJACK',buckshot:'BUCKSHOT',experiment:'THE EXPERIMENT'};
async function gr(action,payload={}){const {data,error}=await client.rpc('nl_group',{action,payload});if(error)throw error;return data}
async function enter(s){if(session?.user?.id===s?.user?.id&&session&&s)return;const epoch=++loginEpoch;session=s;room=null;pollQuiet=0;pollFailures=0;introRound=null;announced=null;clearTimeout(pollTimer);$('roundOverlay').hidden=true;$('resultOverlay').hidden=true;
 if(!s){show('auth');return}
 show('lobby');message('lobbyStatus','Loading profile…');try{await profile();if(epoch!==loginEpoch)return;const resumed=await gr('resume');if(epoch!==loginEpoch)return;if(resumed)setRoom(resumed);else await leaderboard();message('lobbyStatus','');schedulePoll()}catch(e){message('lobbyStatus',errorText(e))}
}
function schedulePoll(){clearTimeout(pollTimer);if(!session||!room||['finished','cancelled'].includes(room.state)||document.hidden)return;pollTimer=setTimeout(async()=>{try{await poll()}finally{schedulePoll()}},Math.min(15000,(room.state==='waiting'?4000:room.your_turn?5000:2400)+Math.min(4,pollQuiet)*650+Math.min(4,pollFailures)*1800))}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){pollQuiet=0;poll().finally(schedulePoll)}else clearTimeout(pollTimer)});
async function poll(){if(!session||!room||busy||polling||document.hidden||['finished','cancelled'].includes(room.state))return;polling=true;try{const m=await gr('get',{id:room.id});pollFailures=0;if(session&&room?.id===m?.id&&!busy&&m.version>=room.version){const old=room.state;if(m.version===room.version&&m.state===old){pollQuiet++;return}pollQuiet=0;setRoom(m);if(old!==m.state)await profile()}}catch(e){pollFailures++;message('matchStatus','Connection interrupted. Retrying… '+errorText(e))}finally{polling=false}}
async function backLobby(){room=null;introRound=null;announced=null;$('roundOverlay').hidden=true;$('resultOverlay').hidden=true;show('lobby');await Promise.all([leaderboard(),profile()])}
async function command(action,payload={}){if(busy)return;pollQuiet=0;pollFailures=0;busy=true;renderControls();message(room?'matchStatus':'lobbyStatus','');try{const m=await gr(action,payload);if(m)setRoom(m);else await backLobby();await profile()}catch(e){message(room?'matchStatus':'lobbyStatus',errorText(e))}finally{busy=false;renderControls();schedulePoll()}}
$('hostRoom').onclick=()=>command('create',{mode:$('hostMode').value});
$('joinForm').onsubmit=e=>{e.preventDefault();command('join',{code:$('invite').value.trim()})};
$('refreshBoard').onclick=leaderboard;$('byCredits').onclick=()=>{sort='credits';$('byCredits').classList.add('primary');$('byWins').classList.remove('primary');leaderboard()};$('byWins').onclick=()=>{sort='wins';$('byWins').classList.add('primary');$('byCredits').classList.remove('primary');leaderboard()};
$('copyCode').onclick=async()=>{try{await navigator.clipboard.writeText(room.code);message('copyCode','Copied!')}catch{message('copyCode','Copy the code shown above')}};
$('startRoom').onclick=()=>command('start',{id:room.id});
$('leave').onclick=()=>{if(!room)return;if(room.state==='waiting')command('leave',{id:room.id});else if(room.state==='active'){if(confirm('Forfeit this ranked match?'))command('leave',{id:room.id})}else backLobby()};
$('introOK').onclick=()=>{$('roundOverlay').hidden=true;renderControls()};
$('resultContinue').onclick=()=>{$('resultOverlay').hidden=true;renderControls()};
function move(action,extra={}){if(!room||busy||!room.your_turn||!$('roundOverlay').hidden)return;command(action,{id:room.id,version:room.version,...extra})}
$('drawPoker').onclick=()=>move('draw',{slots:[...pokerSelection]});$('holdPoker').onclick=()=>move('draw',{slots:[]});$('hit').onclick=()=>move('hit');$('stand').onclick=()=>move('stand');
$('opponentAction').onclick=()=>move('shoot',{target:Number($('target').value)});$('selfAction').onclick=()=>move('shoot',{target:room.seat});$('timeout').onclick=()=>command('timeout',{id:room.id});
function el(tag,cls,txt){const d=document.createElement(tag);if(cls)d.className=cls;if(txt!=null)d.textContent=txt;return d}
function lights(hp,cap){const d=el('div','life');for(let i=0;i<cap;i++)d.append(el('i',i<hp?'on':''));d.setAttribute('aria-label',hp+' of '+cap+' charges');return d}
function cards(hand,hide=false){const wrap=el('div','playing-cards');for(const n of hand||[]){const rank=(n-1)%13,suit=Math.floor((n-1)/13)%4;const c=el('div','playing-card'+(suit===1||suit===2?' red':''));c.append(el('span','',['A','2','3','4','5','6','7','8','9','10','J','Q','K'][rank]),el('span','',['♠','♥','♦','♣'][suit]));wrap.append(c)}if(hide)wrap.append(el('div','playing-card back','?'));return wrap}
function pokerCards(p,m){
 const wrap=el('div','playing-cards'),canSelect=p.seat===m.seat&&m.state==='active'&&m.your_turn;
 if(!p.hand?.length){for(let k=0;k<5;k++)wrap.append(el('div','playing-card back','?'));return wrap}
 p.hand.forEach((n,k)=>{
  const c=cards([n]).firstElementChild;
  if(!canSelect){wrap.append(c);return}
  const b=el('button','playing-card poker-card'+(pokerSelection.has(k+1)?' selected':''));b.type='button';b.append(...c.childNodes);if(c.classList.contains('red'))b.classList.add('red');
  b.setAttribute('aria-label','Exchange card '+(k+1)+' '+b.textContent);b.setAttribute('aria-pressed',String(pokerSelection.has(k+1)));
  b.onclick=()=>{if(busy||!room?.your_turn)return;if(pokerSelection.has(k+1))pokerSelection.delete(k+1);else if(pokerSelection.size<3)pokerSelection.add(k+1);b.classList.toggle('selected',pokerSelection.has(k+1));b.setAttribute('aria-pressed',String(pokerSelection.has(k+1)));message('pokerHelp',pokerSelection.size+' / 3 selected · Best hand wins the pot.')};
  wrap.append(b)
 });return wrap
}
function seatCard(p,m,waiting=false){const s=el('div','seat'+(p.seat===m.seat?' you':'')+(p.seat===m.turn_seat?' current':'')+(['out','bust'].includes(p.status)?' eliminated':''));s.append(el('div','seat-name',p.name+(p.seat===m.seat?' (You)':'')),el('small','muted',waiting?(p.seat===1?'HOST':'READY'):(p.result?p.result.toUpperCase():p.seat===m.turn_seat?'PLAYING':p.status.toUpperCase())));
 if(!waiting){if(m.mode==='blackjack'){s.append(cards(p.hand),el('small','',p.total+' points'))}else if(m.mode==='poker'){s.append(pokerCards(p,m),el('small','',p.hand_name||(p.status==='stood'?'Draw complete':'Private hand')))}else{s.append(lights(p.hp,m.cap),el('small','',p.items+' supplies'))}}
 return s}
function result(m){if(announced===m.id)return;announced=m.id;const outcome=m.result||'loss';$('resultOverlay').className='result-overlay '+outcome;message('resultTitle',outcome==='win'?'VICTORY':outcome==='push'?'PUSH':'DEFEAT');message('resultDetail',outcome==='win'?'+'+(m.payout-50)+' net credits • Win recorded':outcome==='push'?'Your 50 credits were returned.':'−50 credits • Match recorded');$('resultOverlay').hidden=false}
function setRoom(m){const previous=room;room=m;show('match');message('matchTitle',modes[m.mode]+' / FRIEND ROOM');$('waiting').hidden=m.state!=='waiting';$('playing').hidden=m.state==='waiting'||m.state==='cancelled';if(m.state==='cancelled'){backLobby().then(()=>message('lobbyStatus','Host closed the room.'));return}
 message('leave',m.state==='finished'?'Back to lobby':m.state==='waiting'?'Leave room':'Forfeit match');
 if(m.state==='waiting'){message('roomCode',m.code);message('waitingStatus',m.players.length+' / 6 players'+(m.host?'':' • Waiting for host'));$('waitingPlayers').replaceChildren(...m.players.map(p=>seatCard(p,m,true)));$('startRoom').hidden=!m.host;renderControls();return}
 const bj=m.mode==='blackjack',poker=m.mode==='poker',changed=!previous||previous.version!==m.version;
 $('arena').className='group-arena '+(poker?'bj poker':bj?'bj':m.mode==='experiment'?'ex':'');
 $('dealerArea').hidden=!bj;$('chamberArea').hidden=bj||poker;$('bjActions').hidden=!bj;$('pokerActions').hidden=!poker;$('duelActions').hidden=bj||poker;$('supplyArea').hidden=bj||poker;
 message('roundLabel',poker?'FIVE-CARD DRAW • POT '+m.players.length*50+' PTS':bj?'TABLE • BLACKJACK':'ROUND '+m.round);message('roomLabel','ROOM '+m.code);
 if(changed){pokerSelection.clear();message('pokerHelp','Select up to 3 cards. Best hand wins the pot; ties split it.');$('arena').classList.add('flash');$('players').replaceChildren(...m.players.map(p=>seatCard(p,m)));message('event',m.event);$('log').replaceChildren(...m.history.slice().reverse().map(s=>el('div','',s)));
  if(bj){$('dealerCards').replaceChildren(...cards(m.dealer,m.state!=='finished').childNodes);message('dealerTotal',m.state==='finished'?'Dealer: '+m.dealer_total:'Dealer showing '+m.dealer_total)}
  else if(!poker){$('mix').replaceChildren(el('span','pill red',m.hazards+' hazard'),el('span','pill',m.safe+' safe'));if(m.mode==='experiment')$('mix').append(el('span','pill cyan',m.anomalies+' anomaly'));
   const target=$('target').value;const options=m.players.filter(p=>p.seat!==m.seat&&p.status==='playing').map(p=>{const o=el('option','',p.name);o.value=p.seat;return o});$('target').replaceChildren(...options);if(options.some(o=>o.value===target))$('target').value=target;
   $('items').replaceChildren();for(let i=0;i<8;i++){const item=m.items[i];if(!item){$('items').append(el('div','empty','—'));continue}const b=el('button','',(icon[item]||'')+' '+item);b.title=info[item];b.onmouseenter=b.onfocus=()=>message('itemHelp',item+': '+info[item]);b.onclick=()=>{message('itemHelp',item+': '+info[item]);move('item',{slot:i+1,target:Number($('target').value)})};$('items').append(b)}
   message('intel',m.known===0?'PRIVATE: next outcome safe.':m.known===1?'PRIVATE: next outcome hazard.':m.known===2?'PRIVATE: next outcome anomaly.':m.boost?'Amplified next shot.':'No private information.');
  }
 }
 if(m.state==='active'&&!bj&&!poker&&introRound!==m.round){introRound=m.round;message('introTitle','ROUND '+m.round);message('introText',m.hazards+' hazards, '+m.safe+' safe outcomes'+(m.mode==='experiment'?', '+m.anomalies+' anomaly':'')+'. New randomized supplies. Last player standing wins.');$('roundOverlay').hidden=false}
 const me=m.players.find(p=>p.seat===m.seat), current=m.players.find(p=>p.seat===m.turn_seat);
 if(m.state==='finished'){$('roundOverlay').hidden=true;message('turn',m.result==='win'?'VICTORY':m.result==='push'?'PUSH':'DEFEAT');result(m)}
 else message('turn',me?.status!=='playing'?'WAITING FOR TABLE TO FINISH':m.your_turn?'YOUR MOVE':'WAITING FOR '+(current?.name||'OPPONENT').toUpperCase());
 $('timeout').hidden=!m.can_timeout;renderControls();
}
function renderControls(){const enabled=!!room&&room.state==='active'&&room.your_turn&&!busy&&$('roundOverlay').hidden&&$('resultOverlay').hidden;for(const id of ['hit','stand','drawPoker','holdPoker','selfAction','opponentAction'])$(id).disabled=!enabled;document.querySelectorAll('.poker-card').forEach(b=>b.disabled=!enabled);$('opponentAction').disabled=!enabled||!$('target').value;$('items').querySelectorAll('button').forEach(b=>b.disabled=!enabled);$('startRoom').disabled=busy||!room||room.players.length<2;$('leave').disabled=busy||(room?.state==='active'&&room.players.find(p=>p.seat===room.seat)?.status!=='playing');document.querySelectorAll('#hostRoom,#joinForm button').forEach(b=>b.disabled=busy)}
async function boot(){if(!window.supabase||!config){message('authStatus','Connection library did not load. Refresh the page.');return}client=window.supabase.createClient(config.url,config.key);client.auth.onAuthStateChange((_event,s)=>setTimeout(()=>enter(s),0));const {data,error}=await client.auth.getSession();if(error){message('authStatus',errorText(error));return}await enter(data.session)}
boot().catch(e=>message('authStatus',errorText(e)));
