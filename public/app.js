const socket=io();const playerId=(()=>{let id=localStorage.getItem('guessSongPlayerId');if(!id){id=crypto.randomUUID();localStorage.setItem('guessSongPlayerId',id)}return id})();let roomCode='',isHost=false,currentMode='classic',roundTimer=null,clipStopTimer=null,audioStarted=false,latestRoom=null,serverClockOffset=0;
const $=id=>document.getElementById(id);$('audio').volume=0.7;
let sfxEnabled=localStorage.getItem('guessSongSfx')!=='off',sfxContext=null;
function updateSfxButton(){const b=$('sfxToggle');if(!b)return;b.textContent=sfxEnabled?'♫ 音效：开':'♫ 音效：关';b.setAttribute('aria-pressed',String(sfxEnabled));}
function playSfx(type){
 if(!sfxEnabled)return;
 try{
  const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return;
  if(!sfxContext)sfxContext=new Ctx();
  if(sfxContext.state==='suspended')sfxContext.resume();
  const patterns={start:[523,659,784],correct:[660,880,1046],wrong:[220,165],buzz:[740,980],reveal:[523,659,784,1046],win:[523,659,784,1046,1318]};
  const notes=patterns[type]||[660],now=sfxContext.currentTime;
  notes.forEach((hz,i)=>{const osc=sfxContext.createOscillator(),gain=sfxContext.createGain(),at=now+i*.105;osc.type=type==='wrong'?'triangle':'sine';osc.frequency.setValueAtTime(hz,at);gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(.12,at+.018);gain.gain.exponentialRampToValueAtTime(.0001,at+.19);osc.connect(gain);gain.connect(sfxContext.destination);osc.start(at);osc.stop(at+.21);});
 }catch{}
}
function animate(id,className){const el=$(id);if(!el)return;el.classList.remove(className);void el.offsetWidth;el.classList.add(className);}
function burstConfetti(){
 const host=$('finished');if(!host||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const layer=document.createElement('div');layer.className='confetti-layer';
 for(let i=0;i<42;i++){const bit=document.createElement('i');bit.style.left=(Math.random()*100)+'%';bit.style.setProperty('--fall',(55+Math.random()*65)+'vh');bit.style.setProperty('--delay',(Math.random()*.7)+'s');bit.style.setProperty('--spin',(Math.random()*720-360)+'deg');layer.appendChild(bit);}
 host.appendChild(layer);setTimeout(()=>layer.remove(),2600);
}
let mediaUnlocked=false,mediaUnlocking=false;
const silentAudioData='data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
function unlockMediaAudio(){
 const audio=$('audio');
 try{
  const Ctx=window.AudioContext||window.webkitAudioContext;
  if(Ctx){if(!sfxContext)sfxContext=new Ctx();if(sfxContext.state==='suspended')sfxContext.resume().catch(()=>{});}
  if(!mediaUnlocked&&!mediaUnlocking){
   mediaUnlocking=true;
   const oldMuted=audio.muted,oldVolume=audio.volume;
   audio.muted=true;audio.src=silentAudioData;audio.load();
   const p=audio.play();
   if(p&&typeof p.then==='function')p.then(()=>{
    audio.pause();audio.removeAttribute('src');audio.load();audio.muted=oldMuted;audio.volume=oldVolume;mediaUnlocked=true;mediaUnlocking=false;
   }).catch(()=>{audio.pause();audio.removeAttribute('src');audio.load();audio.muted=oldMuted;audio.volume=oldVolume;mediaUnlocking=false;});
  }
 }catch{}
}
document.addEventListener('pointerdown',unlockMediaAudio,{passive:true});
document.addEventListener('touchend',unlockMediaAudio,{passive:true});
updateSfxButton();$('sfxToggle').onclick=()=>{unlockMediaAudio();sfxEnabled=!sfxEnabled;localStorage.setItem('guessSongSfx',sfxEnabled?'on':'off');updateSfxButton();if(sfxEnabled)playSfx('correct');};const show=(id,on=true)=>$(id).classList.toggle('hidden',!on);const toast=msg=>{const t=$('toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2600)};
function screen(name){document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));$(name).classList.add('active')}
let clockSamples=[];let singSingerId=null;let singStream=null;const singPeers=new Map();let singPendingIce=new Map();
socket.on('connect',()=>{
 socket.emit('profile:get',{playerId});
 const savedCode=localStorage.getItem('guessSongRoomCode');
 const savedName=localStorage.getItem('guessSongPlayerName');
 if(savedName){$('hostName').value=savedName;$('joinName').value=savedName;}
 if(savedCode) socket.emit('room:rejoin',{code:savedCode,playerId});
 clockSamples=[];
 for(let i=0;i<5;i++) setTimeout(()=>{
  const clientSentAt=Date.now();socket.emit('clock:ping',{clientSentAt});
 },i*120);
});
socket.on('clock:pong',({clientSentAt,serverTime})=>{
 const receivedAt=Date.now();clockSamples.push({rtt:receivedAt-clientSentAt,offset:serverTime-(clientSentAt+receivedAt)/2});
 if(clockSamples.length>=5){const best=clockSamples.reduce((a,b)=>b.rtt<a.rtt?b:a);serverClockOffset=best.offset;}
});
$('createBtn').onclick=()=>{unlockMediaAudio();localStorage.setItem('guessSongPlayerName',$('hostName').value);socket.emit('room:create',{name:$('hostName').value,mode:$('hostMode').value,category:$('hostCategory').value,rounds:Number($('roundCount').value),clipDuration:Number($('clipDuration').value),answerDuration:Number($('answerDuration').value),playerId})};
$('joinBtn').onclick=()=>{unlockMediaAudio();localStorage.setItem('guessSongPlayerName',$('joinName').value);socket.emit('room:join',{name:$('joinName').value,code:$('roomCode').value.trim().toUpperCase(),playerId})};
$('roomCode').addEventListener('input',e=>e.target.value=e.target.value.toUpperCase());
socket.on('room:joined',d=>{roomCode=d.code;isHost=d.host;localStorage.setItem('guessSongRoomCode',roomCode);localStorage.setItem('guessSongPlayerName',$('hostName').value||$('joinName').value||'音乐玩家');screen('room');$('roomCodeLabel').textContent=roomCode;$('startBtn').classList.toggle('hidden',!isHost);$('readyBtn').classList.toggle('hidden',isHost);if(d.rejoined){$('readyBtn').disabled=false;$('readyBtn').textContent='我准备好了 ✓';toast('已恢复房间连接！')}else toast(isHost?'房间创建成功！':'成功加入房间！');playSfx('start');animate('room','screen-enter')});
socket.on('notice',d=>toast(d.message));socket.on('game:error',d=>toast(d.message));
socket.on('room:update',r=>{latestRoom=r;isHost=socket.id===r.hostId;$('startBtn').classList.toggle('hidden',!isHost);$('readyBtn').classList.toggle('hidden',isHost);currentMode=r.mode;$('playerCount').textContent=`${r.players.length}/10`;$('roomStatus').textContent=r.status==='playing'?'游戏进行中':r.status==='finished'?'已结束':'等待玩家';$('players').innerHTML=r.players.map((p,i)=>`<div class="player"><div class="avatar">${escapeHtml(p.name.slice(0,1))}</div><span class="player-name">${escapeHtml(p.name)} ${p.id===r.hostId?'<small class="host-tag">HOST</small>':''}</span><span class="player-score">${p.score} PTS${p.combo>1?` · 🔥${p.combo}连击`:''}</span></div>`).join('');$('startBtn').disabled=r.players.length<1;$('startBtn').textContent='开始游戏 ▶';show('hostControls',isHost&&r.status==='playing');if(r.status==='playing'){show('gameIdle',false);show('gameActive',true);show('finished',false)} });
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
$('readyBtn').onclick=()=>{unlockMediaAudio();socket.emit('player:ready');$('readyBtn').textContent='已准备 ✓';$('readyBtn').disabled=true};$('startBtn').onclick=()=>{unlockMediaAudio();socket.emit('game:start')};
$('copyCode').onclick=async()=>{try{await navigator.clipboard.writeText(roomCode);toast('邀请码已复制')}catch{toast('房间邀请码：'+roomCode)}};
$('leaveBtn').onclick=()=>{closeSingPeers();socket.emit('room:leave');localStorage.removeItem('guessSongRoomCode');localStorage.removeItem('guessSongPlayerName');location.reload()};
socket.on('round:prepare',d=>{
 const audio=$('audio');audio.pause();audio.muted=false;audio.currentTime=0;
 audio.controls=false;audio.removeAttribute('src');audio.load();
 show('manualPlayBtn',false);
 const ready=()=>socket.emit('round:ready');
 if(d.mode==='sing'){ready();return;}
 audio.preload='auto';audio.src=d.audioUrl;audio.load();
 if(audio.readyState>=3) ready();
 else {
  let sent=false;const done=()=>{if(sent)return;sent=true;audio.removeEventListener('canplay',done);audio.removeEventListener('error',done);ready();};
  audio.addEventListener('canplay',done,{once:true});audio.addEventListener('error',done,{once:true});
  setTimeout(done,6000);
 }
});
socket.on('round:start',d=>{singSingerId=d.singerId||null;playSfx('start');animate('timerRing','timer-pulse');audioStarted=false;show('gameIdle',false);show('gameActive',true);show('finished',false);show('reveal',false);show('nextBtn',false);$('feedback').textContent='';$('roundLabel').textContent=`ROUND ${String(d.round).padStart(2,'0')} / ${d.total}`;$('modeLabel').textContent=d.mode.toUpperCase()+' MODE';$('listenText').textContent=d.mode==='artist'?'仔细听，猜猜这位歌手是谁！':'仔细听，猜猜这是什么歌！';$('answerArea').innerHTML='';
 if(d.mode==='sing'){$('answerArea').innerHTML='<form id="answerForm" class="hidden"><input id="answerInput" placeholder="输入歌曲名称..." autocomplete="off"><button class="btn primary" type="submit">提交答案</button></form>';}
 else if(d.mode==='choice'){$('answerArea').innerHTML=`<div class="choice-grid">${d.choices.map(c=>`<button class="choice" data-answer="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')}</div>`;$('answerArea').querySelectorAll('button').forEach(b=>b.onclick=()=>submitAnswer(b.dataset.answer));}
 else if(d.mode==='buzzer'){$('answerArea').innerHTML='<button class="buzz-btn" id="buzzBtn">抢答！<br><small>BUZZ IN</small></button><div id="buzzInput" class="hidden"><form id="answerForm"><input id="answerInput" placeholder="抢到后输入歌名"><button class="btn primary">提交</button></form></div>';$('buzzBtn').onclick=()=>socket.emit('answer:buzz');}
 else $('answerArea').innerHTML=`<form id="answerForm"><input id="answerInput" placeholder="${d.mode==='artist'?'输入歌手名字...':'输入歌曲名称...'}" autocomplete="off"><button class="btn primary" type="submit">提交答案</button></form>`;
 if(d.mode==='sing'){show('singPanel',true);$('singLyric').textContent=d.lyric||'房主尚未添加歌词片段。';$('singTurn').textContent=`本轮演唱者：${d.singerName||'玩家'}`;show('startLiveSingBtn',d.singerId===socket.id);show('stopLiveSingBtn',false);show('enableLiveAudioBtn',false);show('singBuzzBtn',false);$('singPlayback').classList.add('hidden');$('singLiveAudio').classList.add('hidden');$('answerArea').innerHTML='';$('listenText').textContent='轮到指定玩家用麦克风唱出这段歌词！';}else show('singPanel',false);
 const form=$('answerForm');if(form)form.onsubmit=e=>{e.preventDefault();submitAnswer($('answerInput').value)};
 const audio=$('audio');const wait=Math.max(0,d.startedAt-(Date.now()+serverClockOffset));
 clearTimeout(clipStopTimer);audio.volume=Number($('volumeControl').value)/100;
 const playNow=()=>{if(d.mode==='sing'){audio.pause();audio.controls=false;audio.classList.remove('audio-visible');show('manualPlayBtn',false);return;}
  audio.pause();audio.src=d.audioUrl||audio.src;audio.load();audio.muted=false;
  audio.volume=Number($('volumeControl').value)/100;
  audio.controls=true;audio.classList.add('audio-visible');
  audio.setAttribute('playsinline','');audio.setAttribute('webkit-playsinline','');
  show('manualPlayBtn',false);
  $('feedback').textContent='请使用下方播放器的 ▶ 按钮播放。';
  audio.oncanplay=()=>{$('feedback').textContent='歌曲已加载，可以播放。';};
  audio.onerror=()=>{const e=audio.error;$('feedback').textContent='歌曲加载失败（错误 '+(e?e.code:'未知')+'），请检查音频格式或歌曲文件。';};
 };
 clearTimeout(window.pendingAudioStart);window.pendingAudioStart=setTimeout(playNow,wait);
 clearInterval(roundTimer);const tick=()=>{const now=Date.now()+serverClockOffset;const remain=Math.max(0,Math.ceil((d.startedAt+d.duration*1000-now)/1000));$('timer').textContent=remain;if(remain===0)clearInterval(roundTimer)};tick();roundTimer=setInterval(tick,250);
});
$('manualPlayBtn').onclick=()=>{const audio=$('audio');audio.muted=false;audio.volume=Number($('volumeControl').value)/100;audio.controls=true;audio.play().then(()=>{audioStarted=true;$('feedback').textContent='';}).catch(()=>{audioStarted=false;$('feedback').textContent='播放失败。请使用下方原生播放器按钮重试。';});};
function closeSingPeers(){
 singPeers.forEach(pc=>{try{pc.close()}catch{}});
 singPeers.clear();singPendingIce.clear();
 const remote=$('singLiveAudio');remote.pause();remote.srcObject=null;
 if(singStream){singStream.getTracks().forEach(track=>track.stop());singStream=null;}
 show('stopLiveSingBtn',false);show('startLiveSingBtn',false);show('enableLiveAudioBtn',false);
}
function makeSingPeer(peerId){
 let pc=singPeers.get(peerId);
 if(pc)return pc;
 pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}]});
 singPeers.set(peerId,pc);
 pc.onicecandidate=e=>{if(e.candidate)socket.emit('sing:webrtc-ice',{to:peerId,candidate:e.candidate});};
 pc.ontrack=e=>{
  const remote=$('singLiveAudio');
  if(e.streams&&e.streams[0])remote.srcObject=e.streams[0];
  else remote.srcObject=new MediaStream([e.track]);
  remote.muted=false;remote.volume=1;
  remote.playsInline=true;
  remote.classList.remove('hidden');
  remote.play().then(()=>{show('enableLiveAudioBtn',false);$('singTurn').textContent='🔊 已连接现场演唱';}).catch(()=>{show('enableLiveAudioBtn',true);$('singTurn').textContent='已连接演唱直播，请点击「启用实时声音」开始收听。';});
 };
 pc.onconnectionstatechange=()=>{
  if(['failed','disconnected','closed'].includes(pc.connectionState)){
   if(singPeers.get(peerId)===pc){pc.close();singPeers.delete(peerId);}
   if(pc.connectionState==='failed')toast('实时音频连接失败，可能需要 TURN 中继或更换网络。');
  }
 };
 return pc;
}
async function startLiveSinging(){
 try{
  if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw new Error('当前浏览器不支持实时麦克风，请使用最新版 Safari 或 Chrome。');
  singStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
  show('startLiveSingBtn',false);show('stopLiveSingBtn',true);
  $('singTurn').textContent='🎙 麦克风直播已开启，其他玩家正在连接…';
  socket.emit('sing:live-ready');
 }catch(err){if(singStream){singStream.getTracks().forEach(t=>t.stop());singStream=null;}toast(err.message||'无法开启麦克风，请检查权限。');}
}
$('startLiveSingBtn').onclick=startLiveSinging;
$('stopLiveSingBtn').onclick=()=>{socket.emit('sing:live-stop');closeSingPeers();$('singTurn').textContent='你已结束现场演唱。';};
$('enableLiveAudioBtn').onclick=()=>{const audio=$('singLiveAudio');audio.muted=false;audio.volume=1;audio.playsInline=true;audio.play().then(()=>{show('enableLiveAudioBtn',false);$('singTurn').textContent='🔊 正在收听现场演唱';}).catch(()=>toast('仍无法播放：请确认 iPhone 未静音，并检查 Safari 页面声音。'));};
socket.on('sing:live-ready',async d=>{
 if(d.singerId===socket.id||singSingerId===socket.id)return;
 show('singBuzzBtn',true);
 $('singTurn').textContent=d.singerName+' 正在现场演唱，连接中…';
 try{
  const pc=makeSingPeer(d.singerId);
  // Explicitly request the singer's audio track; without this recvonly
  // transceiver, Safari may create an offer with no audio media section.
  if(pc.getTransceivers().every(t=>t.receiver.track.kind!=='audio')){
   pc.addTransceiver('audio',{direction:'recvonly'});
  }
  show('enableLiveAudioBtn',true);
  $('singTurn').textContent=d.singerName+' 正在现场演唱，点击「启用实时声音」后收听…';
  const offer=await pc.createOffer();await pc.setLocalDescription(offer);
  socket.emit('sing:webrtc-offer',{to:d.singerId,offer:pc.localDescription});
 }catch(err){toast('无法建立实时音频连接：'+err.message);}
});
socket.on('sing:webrtc-offer',async d=>{
 if(singSingerId!==socket.id||!singStream)return;
 try{
  const pc=makeSingPeer(d.from);
  singStream.getTracks().forEach(track=>pc.addTrack(track,singStream));
  await pc.setRemoteDescription(d.offer);
  const answer=await pc.createAnswer();await pc.setLocalDescription(answer);
  socket.emit('sing:webrtc-answer',{to:d.from,answer:pc.localDescription});
  const pending=singPendingIce.get(d.from)||[];
  for(const candidate of pending){try{await pc.addIceCandidate(candidate)}catch{}}
  singPendingIce.delete(d.from);
 }catch(err){toast('建立演唱连接失败：'+err.message);}
});
socket.on('sing:webrtc-answer',async d=>{
 const pc=singPeers.get(d.from);if(!pc)return;
 try{await pc.setRemoteDescription(d.answer);const pending=singPendingIce.get(d.from)||[];for(const candidate of pending){try{await pc.addIceCandidate(candidate)}catch{}}singPendingIce.delete(d.from);}catch(err){toast('接收实时音频失败：'+err.message);}
});
socket.on('sing:webrtc-ice',async d=>{
 const pc=singPeers.get(d.from);
 if(!pc||!pc.remoteDescription){const pending=singPendingIce.get(d.from)||[];pending.push(d.candidate);singPendingIce.set(d.from,pending);return;}
 try{await pc.addIceCandidate(d.candidate)}catch{}
});
socket.on('sing:live-stop',()=>{closeSingPeers();show('singBuzzBtn',false);$('singTurn').textContent='演唱者已结束直播。';});
function submitAnswer(answer){if(!answer.trim())return;socket.emit('answer:submit',{answer});$('feedback').textContent='答案已提交，等待结果…';$('answerArea').querySelectorAll('button,input').forEach(x=>x.disabled=true)}
$('answerArea').addEventListener('submit',e=>{if(e.target.id==='answerForm'){e.preventDefault();const input=e.target.querySelector('input');if(input)submitAnswer(input.value)}});
socket.on('answer:buzzed',d=>{playSfx('buzz');animate('answerArea','answer-pop');if(currentMode==='sing'){show('singBuzzBtn',false);show('answerForm',d.playerId===socket.id);$('feedback').textContent=d.playerId===socket.id?'你抢到了！快输入歌名！':`${d.name} 抢到了答题权！`;return;}if(d.playerId===socket.id){show('buzzInput',true);$('feedback').textContent='你抢到了！快输入歌名！';}else $('feedback').textContent=`${d.name} 抢到了答题权！`});
socket.on('sing:allow-buzz',()=>{if(currentMode==='sing'){show('singBuzzBtn',singSingerId!==socket.id);show('answerForm',false);$('feedback').textContent='刚才猜错了，其他玩家可以继续抢答！';}});
socket.on('answer:result',d=>{playSfx(d.correct?'correct':'wrong');animate('feedback',d.correct?'feedback-good':'feedback-bad');$('feedback').textContent=d.correct?`答对了！ +${d.points} 分 🎉${d.speedPoints?`（速度 +${d.speedPoints}）`:''}${d.combo>1?` · 🔥 ${d.combo} 连击 +${d.comboBonus} 分`:''}`:'答错了，连击中断，再接再厉！';});
socket.on('round:reveal',d=>{closeSingPeers();playSfx('reveal');animate('reveal','reveal-pop');clearInterval(roundTimer);clearTimeout(clipStopTimer);audioStarted=false;$('audio').pause();show('reveal',true);$('reveal').innerHTML=`<small>正确答案</small><b>${escapeHtml(d.title)}</b><small>${escapeHtml(d.artist)} · ${escapeHtml(d.language)}</small>`;$('listenText').textContent='本轮结束！';$('answerArea').innerHTML='';show('singPanel',false);if(isHost)show('nextBtn',true)});
$('nextBtn').onclick=()=>socket.emit('game:next');$('skipRoundBtn').onclick=()=>{if(confirm('确定跳过当前歌曲？'))socket.emit('host:skip')};$('endGameBtn').onclick=()=>{if(confirm('确定结束本局游戏？'))socket.emit('host:end')};$('volumeControl').oninput=e=>{const value=Number(e.target.value);$('audio').volume=value/100;$('volumeValue').textContent=value+'%'};socket.on('profile:data',d=>{renderProfile(d.profile);renderLeaderboard(d.leaderboard)});
socket.on('profile:update',d=>{renderProfile(d.profile);toast('本局获得 '+d.xpEarned+' XP！')});
socket.on('leaderboard:update',d=>renderLeaderboard(d.players));
function renderProfile(p){$('profileName').textContent=p.name;$('profileAvatar').textContent=(p.name||'♫').slice(0,1);$('profileLevel').textContent='LV.'+p.level+' · '+(p.level>=10?'音乐传奇':p.level>=5?'资深乐迷':p.level>=3?'进阶玩家':'新手');$('xpBar').style.width=p.progress+'%';$('xpText').textContent=p.xp+' XP · '+(p.nextLevelXp-p.xp)+' XP 升级';$('profileWins').textContent=p.wins;$('profileGames').textContent=p.games}
function renderLeaderboard(players){$('globalLeaderboard').innerHTML=players.length?players.map(p=>`<div class="global-rank-row"><span class="rank-num">${p.rank}</span><span class="rank-name">${escapeHtml(p.name)}</span><span class="rank-level">LV.${p.level}</span><span class="rank-xp">${p.xp} XP</span></div>`).join(''):'<p class="muted">还没有玩家记录，完成一局后登上榜单！</p>'}
socket.on('game:finished',d=>{closeSingPeers();playSfx('win');burstConfetti();animate('finished','screen-enter');localStorage.removeItem('guessSongRoomCode');localStorage.removeItem('guessSongPlayerName');show('hostControls',false);show('gameActive',false);show('finished',true);$('finalScores').innerHTML=d.players.map((p,i)=>`<div class="score-row"><span>${['🥇','🥈','🥉'][i]||`${i+1}.`} ${escapeHtml(p.name)}</span><b>${p.score} PTS</b></div>`).join('');$('finalScores').classList.remove('leaderboard');void $('finalScores').offsetWidth;$('finalScores').classList.add('leaderboard');});$('restartBtn').onclick=()=>socket.emit('game:restart');
$('openUpload').onclick=()=>{$('uploadModal').classList.remove('hidden');loadTracks()};$('closeUpload').onclick=()=>$('uploadModal').classList.add('hidden');$('uploadModal').onclick=e=>{if(e.target.id==='uploadModal')$('uploadModal').classList.add('hidden')};
$('uploadForm').onsubmit=async e=>{
 e.preventDefault();
 const form=e.target,files=[...form.elements.audio.files],language=form.elements.language.value,category=form.elements.category.value,artist=form.elements.artist.value.trim()||'未知歌手',lyric=form.elements.lyric.value.trim();
 if(!files.length){$('uploadMessage').textContent='请先选择音频文件';return}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;
 let success=0,failed=[];
 for(let i=0;i<files.length;i++){
  const file=files[i];
  const title=file.name.replace(/\.[^.]+$/,'').replace(/^\s*\d+[.、_ -]\s*/,'').trim()||file.name;
  const fd=new FormData();fd.append('title',title);fd.append('artist',artist);fd.append('lyric',lyric);fd.append('language',language);fd.append('category',category);fd.append('audio',file);
  $('uploadMessage').textContent=`正在上传 ${i+1}/${files.length}：${title}`;
  try{const r=await fetch('/api/tracks',{method:'POST',body:fd});const d=await r.json();if(!r.ok)throw Error(d.error||'上传失败');success++;}
  catch(err){failed.push(file.name+'：'+err.message);}
 }
 $('uploadMessage').textContent=`完成！成功 ${success} 首，失败 ${failed.length} 首。`+(failed.length?'\n'+failed.join('\n'):'');
 form.reset();button.disabled=false;loadTracks();
};
async function loadTracks(){try{
 const r=await fetch('/api/tracks');const tracks=await r.json();
 $('trackList').innerHTML=tracks.length?tracks.map(t=>`<div class="track"><input class="track-select" type="checkbox" value="${t.id}" aria-label="选择 ${escapeHtml(t.title)}"><span>♫ ${escapeHtml(t.title)} — ${escapeHtml(t.artist)} <small>(${escapeHtml(t.language)} · ${escapeHtml(t.category||'未分类')})</small></span><button class="edit-track" data-id="${t.id}">编辑</button><button class="delete-track" data-id="${t.id}">删除</button></div>`).join(''):'<p class="muted">歌库还没有歌曲，上传你的第一首吧。</p>';
 const updateSelection=()=>{
  const boxes=[...$('trackList').querySelectorAll('.track-select')];
  const selected=boxes.filter(x=>x.checked).length;
  $('selectedTrackCount').textContent=`已选 ${selected} 首`;
  $('deleteSelectedTracks').disabled=selected===0;
  $('selectAllTracks').checked=boxes.length>0&&selected===boxes.length;
  $('selectAllTracks').indeterminate=selected>0&&selected<boxes.length;
 };
 $('trackList').querySelectorAll('.track-select').forEach(box=>box.onchange=updateSelection);
 $('selectAllTracks').onchange=()=>{$('trackList').querySelectorAll('.track-select').forEach(box=>box.checked=$('selectAllTracks').checked);updateSelection()};
 updateSelection();
 $('deleteSelectedTracks').onclick=async()=>{
  const ids=[...$('trackList').querySelectorAll('.track-select:checked')].map(box=>box.value);
  if(!ids.length)return;
  if(!confirm(`确定删除选中的 ${ids.length} 首歌曲？对应音频也会一起删除。`))return;
  const button=$('deleteSelectedTracks');button.disabled=true;
  try{const response=await fetch('/api/tracks/bulk',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});const result=await response.json();if(!response.ok)throw new Error(result.error||'批量删除失败');toast(`已删除 ${result.deleted} 首歌曲`);loadTracks()}
  catch(err){toast(err.message);button.disabled=false}
 };
 $('clearAllTracks').onclick=async()=>{
  if(!tracks.length){toast('歌单已经是空的');return}
  if(!confirm(`确定清空整个歌单吗？这会永久删除全部 ${tracks.length} 首歌曲及对应音频，无法撤销。建议先下载备份。`))return;
  const button=$('clearAllTracks');button.disabled=true;
  try{const response=await fetch('/api/tracks',{method:'DELETE'});const result=await response.json();if(!response.ok)throw new Error(result.error||'清空失败');$('selectAllTracks').checked=false;toast(`歌单已清空，共删除 ${result.deleted} 首`);loadTracks()}
  catch(err){toast(err.message)}
  finally{button.disabled=false}
 };
 $('trackList').querySelectorAll('.edit-track').forEach(b=>b.onclick=async()=>{const track=tracks.find(t=>t.id===b.dataset.id);if(!track)return;const title=prompt('歌曲名称',track.title);if(title===null)return;const artist=prompt('歌手名称',track.artist||'未知歌手');if(artist===null)return;const language=prompt('歌曲语言（华语／英文／日文／韩文／其他）',track.language||'其他');if(language===null)return;const category=prompt('歌曲分类（华语／欧美／K-pop／J-pop／游戏动漫／其他）',track.category||'其他');if(category===null)return;const lyric=prompt('歌词片段（接歌词模式使用，可留空）',track.lyric||'');if(lyric===null)return;try{const response=await fetch('/api/tracks/'+track.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({title,artist,language,category,lyric})});const result=await response.json();if(!response.ok)throw new Error(result.error||'修改失败');toast('歌曲资料已更新');loadTracks()}catch(err){toast(err.message)}});
 $('trackList').querySelectorAll('.delete-track').forEach(b=>b.onclick=async()=>{if(confirm('确定删除这首歌？对应音频也会一起删除。')){try{const response=await fetch('/api/tracks/'+b.dataset.id,{method:'DELETE'});const result=await response.json();if(!response.ok)throw new Error(result.error||'删除失败');loadTracks()}catch(err){toast(err.message)}}});
 }catch{}};



$('downloadBackup').onclick=async()=>{
 const button=$('downloadBackup');button.disabled=true;$('backupMessage').textContent='正在整理歌曲和音频，请稍候…';
 try{
  const response=await fetch('/api/backup');
  if(!response.ok)throw new Error('备份下载失败，请稍后重试。');
  const blob=await response.blob();
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download='guess-the-song-backup-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
  $('backupMessage').textContent='备份已下载！请把 JSON 文件保存好，建议另外存一份到云端或电脑。';
 }catch(err){$('backupMessage').textContent=err.message;}
 finally{button.disabled=false;}
};
$('restoreBackup').onclick=async()=>{
 const file=$('restoreFile').files[0];
 if(!file){$('backupMessage').textContent='请先选择备份 JSON 文件。';return;}
 if(file.size>60*1024*1024){$('backupMessage').textContent='备份文件超过 60 MB，暂时无法导入。';return;}
 if(!confirm('将备份中的歌曲合并到当前歌库。相同歌曲 ID 会自动跳过，不会删除现有歌曲。确定继续吗？'))return;
 const button=$('restoreBackup');button.disabled=true;$('backupMessage').textContent='正在恢复歌曲，请不要关闭页面…';
 try{
  const form=new FormData();form.append('backup',file);
  const response=await fetch('/api/restore',{method:'POST',body:form});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||'恢复失败。');
  $('backupMessage').textContent=`恢复完成：新增 ${result.imported} 首，跳过 ${result.skipped} 首。当前歌库共 ${result.total} 首。`;
  $('restoreFile').value='';loadTracks();
 }catch(err){$('backupMessage').textContent=err.message;}
 finally{button.disabled=false;}
};
