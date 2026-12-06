const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, maxHttpBufferSize: 5e6 });
const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 10;
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const DATA_FILE = path.join(UPLOAD_DIR, 'tracks.json');
const PLAYERS_FILE = path.join(UPLOAD_DIR, 'players.json');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, '[]');
if (!fs.existsSync(PLAYERS_FILE)) fs.writeFileSync(PLAYERS_FILE, '{}');
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.json());

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename: (_, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(file.originalname).toLowerCase()}`)
});
const restoreUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });
const upload = multer({ storage, limits: { fileSize: 20 * 1024 * 1024 }, fileFilter: (_, file, cb) => {
  if (/^audio\/(mpeg|mp3|wav|ogg|mp4|aac|x-m4a|webm)/i.test(file.mimetype) || /\.(mp3|wav|ogg|m4a|aac|webm)$/i.test(file.originalname)) cb(null, true);
  else cb(new Error('只接受 MP3、WAV、OGG、M4A、AAC 或 WEBM 音频文件'));
}});

const readTracks = () => JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
const writeTracks = tracks => fs.writeFileSync(DATA_FILE, JSON.stringify(tracks, null, 2));
const readPlayers = () => JSON.parse(fs.readFileSync(PLAYERS_FILE, 'utf8'));
const writePlayers = players => fs.writeFileSync(PLAYERS_FILE, JSON.stringify(players, null, 2));
const levelForXp = xp => { let level=1; while(xp>=level*level*100) level++; return level; };
function publicProfile(profile) {
  const level=levelForXp(profile.xp);
  const currentLevelXp=(level-1)*(level-1)*100;
  const nextLevelXp=level*level*100;
  return {...profile,level,currentLevelXp,nextLevelXp,progress:Math.max(0,Math.min(100,Math.round((profile.xp-currentLevelXp)/(nextLevelXp-currentLevelXp)*100)))};
}
function getOrCreatePlayer(players,id,name) {
  const safeId=String(id||'').slice(0,80);
  if(!/^[a-zA-Z0-9_-]{12,80}$/.test(safeId)) return null;
  if(!players[safeId]) players[safeId]={id:safeId,name:cleanName(name),xp:0,games:0,wins:0,totalScore:0,bestScore:0};
  else if(name) players[safeId].name=cleanName(name);
  return players[safeId];
}
function leaderboard(players) {
  return Object.values(players).sort((a,b)=>b.xp-a.xp||b.wins-a.wins||b.bestScore-a.bestScore).slice(0,10).map((p,i)=>({...publicProfile(p),rank:i+1}));
}
function saveGameResults(room) {
  if(room.resultsSaved) return;
  room.resultsSaved=true;
  const profiles=readPlayers();
  const ranked=[...room.players.values()].sort((a,b)=>b.score-a.score);
  ranked.forEach((player,index)=>{
    if(!player.playerKey) return;
    const profile=getOrCreatePlayer(profiles,player.playerKey,player.name);
    if(!profile) return;
    const award=50+Math.floor(player.score/10)+(index===0?50:0);
    profile.xp+=award;profile.games+=1;profile.totalScore+=player.score;
    profile.bestScore=Math.max(profile.bestScore,player.score);
    if(index===0) profile.wins+=1;
    io.to(player.id).emit('profile:update',{profile:publicProfile(profile),xpEarned:award});
  });
  writePlayers(profiles);
  io.emit('leaderboard:update',{players:leaderboard(profiles)});
}
function finishGame(room) {
  if(room.status==='finished') return;
  clearTimeout(room.roundTimer);clearTimeout(room.nextTimer);clearTimeout(room.prepareTimer);
  room.status='finished';
  saveGameResults(room);
  const players=[...room.players.values()].map(p=>({name:p.name,score:p.score})).sort((a,b)=>b.score-a.score);
  io.to(room.code).emit('game:finished',{players});
  emitRoom(room);
}
app.get('/api/tracks', (_, res) => res.json(readTracks().map(t => ({id:t.id,title:t.title,artist:t.artist,lyric:t.lyric||'',language:t.language,category:t.category||'未分类'}))));
app.post('/api/tracks', upload.single('audio'), (req, res) => {
  if (!req.file) return res.status(400).json({error:'请选择音频文件'});
  const title = String(req.body.title || '').trim();
  if (!title) { fs.unlinkSync(req.file.path); return res.status(400).json({error:'请填写歌曲名称'}); }
  const allowedCategories=['华语','欧美','K-pop','J-pop','游戏动漫','其他']; const category=allowedCategories.includes(req.body.category)?req.body.category:'其他';
  const track = { id: crypto.randomUUID(), title, artist: String(req.body.artist || '未知歌手').trim(), lyric: String(req.body.lyric || '').trim().slice(0,1200), language: String(req.body.language || '其他'), category, url: `/uploads/${req.file.filename}` };
  const tracks = readTracks(); tracks.push(track); writeTracks(tracks); res.json({ok:true, track:{id:track.id,title:track.title,artist:track.artist,language:track.language,category:track.category}});
});
app.patch('/api/tracks/:id', (req,res) => {
  const tracks=readTracks(); const track=tracks.find(x=>x.id===req.params.id);
  if(!track) return res.status(404).json({error:'找不到这首歌'});
  const title=String(req.body.title??track.title).trim().slice(0,160);
  const artist=String(req.body.artist??track.artist).trim().slice(0,120)||'未知歌手';
  const lyric=String(req.body.lyric??track.lyric??'').trim().slice(0,1200);
  const language=String(req.body.language??track.language).trim().slice(0,30)||'其他';
  const allowedCategories=['华语','欧美','K-pop','J-pop','游戏动漫','其他'];
  const category=allowedCategories.includes(req.body.category)?req.body.category:track.category||'其他';
  if(!title) return res.status(400).json({error:'歌曲名称不能为空'});
  Object.assign(track,{title,artist,lyric,language,category});
  writeTracks(tracks);
  res.json({ok:true,track:{id:track.id,title:track.title,artist:track.artist,language:track.language,category:track.category}});
});
app.delete('/api/tracks/bulk', (req,res) => {
  const ids=Array.isArray(req.body?.ids)?[...new Set(req.body.ids.map(id=>String(id)))]:[];
  if(!ids.length) return res.status(400).json({error:'请先选择要删除的歌曲。'});
  const tracks=readTracks();
  const removed=tracks.filter(t=>ids.includes(t.id));
  if(!removed.length) return res.status(404).json({error:'没有找到选中的歌曲。'});
  for(const track of removed){
    const filename=path.basename(String(track.url||''));
    const full=path.join(UPLOAD_DIR,filename);
    if(filename && fs.existsSync(full)) fs.unlinkSync(full);
  }
  writeTracks(tracks.filter(t=>!ids.includes(t.id)));
  res.json({ok:true,deleted:removed.length});
});
app.delete('/api/tracks', (req,res) => {
  const tracks=readTracks();
  if(!tracks.length) return res.json({ok:true,deleted:0});
  for(const track of tracks){
    const filename=path.basename(String(track.url||''));
    const full=path.join(UPLOAD_DIR,filename);
    if(filename && fs.existsSync(full)) fs.unlinkSync(full);
  }
  writeTracks([]);
  res.json({ok:true,deleted:tracks.length});
});
app.delete('/api/tracks/:id', (req,res) => {
  const tracks=readTracks(); const t=tracks.find(x=>x.id===req.params.id); if(!t) return res.status(404).json({error:'找不到歌曲'});
  const filename=path.basename(t.url); const full=path.join(UPLOAD_DIR,filename); if(fs.existsSync(full)) fs.unlinkSync(full);
  writeTracks(tracks.filter(x=>x.id!==t.id)); res.json({ok:true});
});

// Export a portable backup containing track metadata and each audio file.
app.get('/api/backup', (req,res) => {
  const tracks=readTracks();
  const date=new Date().toISOString().slice(0,10);
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Content-Disposition',`attachment; filename="guess-the-song-backup-${date}.json"`);
  res.setHeader('Cache-Control','no-store');
  res.write('{"formatVersion":1,"app":"Guess The Song","createdAt":'+JSON.stringify(new Date().toISOString())+',"tracks":[');
  let first=true;
  for(const track of tracks){
    const filename=path.basename(String(track.url||''));
    const full=path.join(UPLOAD_DIR,filename);
    if(!filename || !fs.existsSync(full)) continue;
    const ext=path.extname(filename).toLowerCase();
    if(!['.mp3','.wav','.ogg','.m4a','.aac','.webm'].includes(ext)) continue;
    const item={id:track.id,title:track.title,artist:track.artist,lyric:track.lyric||'',language:track.language,category:track.category||'其他',audioFileName:filename,audioBase64:fs.readFileSync(full).toString('base64')};
    if(!first) res.write(',');
    res.write(JSON.stringify(item));
    first=false;
  }
  res.end(']}');
});

app.post('/api/restore', (req,res,next) => {
  restoreUpload.single('backup')(req,res,err => {
    if(err) return res.status(err.code==='LIMIT_FILE_SIZE'?413:400).json({error:err.code==='LIMIT_FILE_SIZE'?'备份文件不能超过 60 MB。':err.message});
    next();
  });
}, (req,res) => {
  if(!req.file) return res.status(400).json({error:'请选择备份 JSON 文件。'});
  let backup;
  try { backup=JSON.parse(req.file.buffer.toString('utf8')); }
  catch { return res.status(400).json({error:'备份文件不是有效的 JSON。'}); }
  if(backup?.formatVersion!==1 || !Array.isArray(backup.tracks) || backup.tracks.length>1000)
    return res.status(400).json({error:'备份格式不正确，或歌曲数量超过 1000 首。'});
  const tracks=readTracks();
  const knownIds=new Set(tracks.map(t=>t.id));
  const addedFiles=[];
  let imported=0,skipped=0;
  try {
    for(const item of backup.tracks){
      const ext=path.extname(String(item.audioFileName||'')).toLowerCase();
      const title=String(item.title||'').trim().slice(0,160);
      if(!title || !['.mp3','.wav','.ogg','.m4a','.aac','.webm'].includes(ext) || typeof item.audioBase64!=='string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(item.audioBase64)){
        skipped++; continue;
      }
      const id=typeof item.id==='string' && item.id.length<=80 ? item.id : crypto.randomUUID();
      if(knownIds.has(id)){skipped++;continue;}
      const audio=Buffer.from(item.audioBase64,'base64');
      if(!audio.length || audio.length>20*1024*1024){skipped++;continue;}
      const filename=`${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      const full=path.join(UPLOAD_DIR,filename);
      fs.writeFileSync(full,audio);
      addedFiles.push(full);
      const allowedCategories=['华语','欧美','K-pop','J-pop','游戏动漫','其他'];
      tracks.push({
        id,title,
        artist:String(item.artist||'未知歌手').trim().slice(0,120)||'未知歌手',
        lyric:String(item.lyric||'').trim().slice(0,1200),
        language:String(item.language||'其他').trim().slice(0,30)||'其他',
        category:allowedCategories.includes(item.category)?item.category:'其他',
        url:`/uploads/${filename}`
      });
      knownIds.add(id); imported++;
    }
    writeTracks(tracks);
    res.json({ok:true,imported,skipped,total:tracks.length});
  } catch(err) {
    for(const file of addedFiles){try{if(fs.existsSync(file))fs.unlinkSync(file);}catch{}}
    res.status(500).json({error:'恢复失败，未能完成写入：'+err.message});
  }
});

const rooms = new Map();
const cleanName = s => String(s || '').trim().slice(0,18) || '玩家';
const code = () => Math.random().toString(36).slice(2,6).toUpperCase();
function publicRoom(room) {
  return { code:room.code, hostId:room.hostId, status:room.status, mode:room.mode, category:room.category||'全部', rounds:room.rounds, round:room.round, players:[...room.players.values()].map(p=>({id:p.id,name:p.name,score:p.score,combo:p.combo||0,bestCombo:p.bestCombo||0,ready:p.ready,online:p.online})), current: room.current ? {startedAt:room.current.startedAt, duration:room.current.duration, choices:room.current.choices, buzzer:room.current.buzzer, answered:room.current.answered} : null };
}
function emitRoom(room) { io.to(room.code).emit('room:update', publicRoom(room)); }
function sendError(socket, message) { socket.emit('notice', {message}); }
function pickNext(room) {
  const all=readTracks(); const tracks=room.category==='全部'?all:all.filter(t=>(t.category||'其他')===room.category); if(!tracks.length) return null;
  const used=new Set(room.used); const pool=tracks.filter(t=>!used.has(t.id));
  const t=(pool.length?pool:tracks)[Math.floor(Math.random()*(pool.length?pool:tracks).length)]; room.used.push(t.id); return t;
}
function startRound(room) {
  clearTimeout(room.prepareTimer);
  const track=pickNext(room); if(!track) { io.to(room.code).emit('game:error',{message:`「${room.category}」分类没有可用歌曲，请检查歌曲库。`}); return; }
  room.round++; const choices=[track.title];
  const all=readTracks().filter(t=>t.id!==track.id&&(room.category==='全部'||(t.category||'其他')===room.category));
  while(choices.length<4 && all.length) { const i=Math.floor(Math.random()*all.length); const [t]=all.splice(i,1); if(!choices.includes(t.title)) choices.push(t.title); }
  while(choices.length<4) choices.push(`选项 ${choices.length+1}`);
  choices.sort(()=>Math.random()-.5);
  const duration=room.answerDuration||30;
  const singer=[...room.players.values()][(room.round-1)%Math.max(1,room.players.size)];
  room.current={track,choices,startedAt:null,duration,buzzer:null,answered:[],revealed:false,readyPlayers:new Set(),preparing:true,singerId:singer?.id||null,singerName:singer?.name||'玩家',singClip:null};
  io.to(room.code).emit('round:prepare',{round:room.round,mode:room.mode,audioUrl:track.url,choices:room.mode==='choice'?choices:[],total:room.rounds,clipDuration:room.clipDuration||10,lyric:room.mode==='sing'?(track.lyric||'请房主先为这首歌添加一段歌词。'):null,singerId:room.mode==='sing'?room.current.singerId:null,singerName:room.mode==='sing'?room.current.singerName:null});
  emitRoom(room);
  const beginRound=()=>{
    if(!room.current || room.current.track.id!==track.id || !room.current.preparing) return;
    room.current.preparing=false;
    room.current.startedAt=Date.now()+1800;
    io.to(room.code).emit('round:start',{round:room.round,mode:room.mode,startedAt:room.current.startedAt,duration, audioUrl:track.url, choices:room.mode==='choice'?choices:[], total:room.rounds, clipDuration:room.clipDuration||10,lyric:room.mode==='sing'?(track.lyric||'请房主先为这首歌添加一段歌词。'):null,singerId:room.mode==='sing'?room.current.singerId:null,singerName:room.mode==='sing'?room.current.singerName:null});
    emitRoom(room);
    clearTimeout(room.roundTimer);
    room.roundTimer=setTimeout(()=>endRound(room),duration*1000+1800);
  };
  room.beginRound=beginRound;
  room.prepareTimer=setTimeout(beginRound,8000);
}

function endRound(room) {
  if(!room.current || room.current.revealed) return;
  room.current.revealed=true;
  io.to(room.code).emit('round:reveal',{title:room.current.track.title,artist:room.current.track.artist,language:room.current.track.language,players:[...room.players.values()].map(p=>({name:p.name,score:p.score}))});
  emitRoom(room);
  clearTimeout(room.nextTimer);
  room.nextTimer=setTimeout(()=>{
    if(room.round>=room.rounds) finishGame(room);
    else startRound(room);
  },5000);
}
function normalize(s) { return String(s||'').toLowerCase().normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,''); }

io.on('connection', socket => {
  socket.on('profile:get',({playerId,name}={})=>{
    const players=readPlayers();const profile=getOrCreatePlayer(players,playerId,name);
    if(!profile)return sendError(socket,'玩家资料编号无效，请刷新网页重试。');
    writePlayers(players);
    socket.emit('profile:data',{profile:publicProfile(profile),leaderboard:leaderboard(players)});
  });
  socket.on('clock:ping', ({clientSentAt}={}) => {
    socket.emit('clock:pong',{clientSentAt,serverTime:Date.now()});
  });
  socket.on('room:create', ({name,mode='classic',category='全部',rounds=10,clipDuration=10,answerDuration=30,playerId}={}) => {
    let c; do { c=code(); } while(rooms.has(c));
    const room={code:c,hostId:socket.id,players:new Map(),mode:['classic','buzzer','choice','mix','artist','sing'].includes(mode)?mode:'classic',category:['全部','华语','欧美','K-pop','J-pop','游戏动漫','其他'].includes(category)?category:'全部',rounds:Math.min(20,Math.max(5,Number(rounds)||10)),clipDuration:Math.min(20,Math.max(5,Number(clipDuration)||10)),answerDuration:[15,20,30,45,60].includes(Number(answerDuration))?Number(answerDuration):30,round:0,status:'lobby',used:[],current:null};
    const playerProfile=getOrCreatePlayer(readPlayers(),playerId,name);if(!playerProfile)return sendError(socket,'玩家资料编号无效，请刷新网页重试。');room.players.set(socket.id,{id:socket.id,playerKey:playerProfile.id,name:cleanName(name),score:0,combo:0,bestCombo:0,ready:true,online:true}); rooms.set(c,room); socket.join(c); socket.emit('room:joined',{code:c,host:true}); emitRoom(room);
  });
  socket.on('room:join',({code:c,name,playerId}={})=>{
    const room=rooms.get(String(c||'').toUpperCase()); if(!room) return sendError(socket,'找不到这个房间，请检查邀请码。');
    if(room.status!=='lobby') return sendError(socket,'游戏已经开始，暂时不能加入。');
    if(room.players.size>=MAX_PLAYERS) return sendError(socket,'房间已满，最多10位玩家。');
    const playerProfile=getOrCreatePlayer(readPlayers(),playerId,name);if(!playerProfile)return sendError(socket,'玩家资料编号无效，请刷新网页重试。');room.players.set(socket.id,{id:socket.id,playerKey:playerProfile.id,name:cleanName(name),score:0,combo:0,bestCombo:0,ready:false,online:true}); socket.join(room.code); socket.emit('room:joined',{code:room.code,host:false}); emitRoom(room);
  });
  socket.on('player:ready',()=>{const room=[...rooms.values()].find(r=>r.players.has(socket.id)); if(!room)return; room.players.get(socket.id).ready=true; emitRoom(room);});
  socket.on('round:ready',()=>{
    const room=[...rooms.values()].find(r=>r.players.has(socket.id));
    if(!room || !room.current || !room.current.preparing) return;
    room.current.readyPlayers.add(socket.id);
    const onlinePlayers=[...room.players.values()].filter(p=>p.online!==false);
    if(onlinePlayers.length && onlinePlayers.every(p=>room.current.readyPlayers.has(p.id))) room.beginRound?.();
  });
  socket.on('game:start',()=>{const room=[...rooms.values()].find(r=>r.hostId===socket.id); if(!room)return; if(room.status!=='lobby')return; const available=readTracks().filter(t=>room.category==='全部'||(t.category||'其他')===room.category);if(!available.length)return sendError(socket,`「${room.category}」分类还没有歌曲，请先上传歌曲或更换分类。`); room.status='playing'; room.round=0; room.used=[]; room.resultsSaved=false; room.players.forEach(p=>{p.score=0;p.combo=0;p.bestCombo=0;}); emitRoom(room); startRound(room);});
  socket.on('answer:submit',({answer}={})=>{
    const room=[...rooms.values()].find(r=>r.players.has(socket.id)); if(!room||room.status!=='playing'||!room.current||room.current.revealed)return;
    const player=room.players.get(socket.id); if(room.mode==='buzzer' && room.current.buzzer!==socket.id) return sendError(socket,'先抢答成功才能提交答案。'); if(room.current.answered.includes(socket.id))return;
    room.current.answered.push(socket.id);
    if(room.mode==='sing' && room.current.buzzer!==socket.id) return sendError(socket,'先按抢答按钮才能猜歌名。');
    const expectedAnswer=room.mode==='artist'?room.current.track.artist:room.current.track.title;
    const correct=normalize(answer)===normalize(expectedAnswer);
    if(correct){const elapsed=Math.min(room.current.duration,Math.max(0,(Date.now()-room.current.startedAt)/1000));const speedPoints=Math.max(0,Math.round((room.current.duration-elapsed)*2));player.combo=(player.combo||0)+1;player.bestCombo=Math.max(player.bestCombo||0,player.combo);const comboBonus=Math.min(50,Math.max(0,player.combo-1)*10);const points=Math.max(30,Math.round(120-elapsed*4))+speedPoints+comboBonus;player.score+=points;io.to(room.code).emit('answer:result',{playerId:socket.id,name:player.name,correct:true,points,speedPoints,comboBonus,combo:player.combo,score:player.score});if(room.mode==='buzzer'||room.mode==='mix'||room.mode==='sing')endRound(room);}
    else {player.combo=0;socket.emit('answer:result',{playerId:socket.id,correct:false,points:0,combo:0,score:player.score});if(room.mode==='sing'){room.current.buzzer=null;io.to(room.code).emit('sing:allow-buzz');}}
    emitRoom(room);
  });
  socket.on('sing:live-ready',()=>{
    const room=[...rooms.values()].find(r=>r.players.has(socket.id));
    if(!room||room.mode!=='sing'||room.status!=='playing'||!room.current||room.current.revealed||room.current.singerId!==socket.id)return;
    room.current.liveActive=true;
    io.to(room.code).emit('sing:live-ready',{singerId:socket.id,singerName:room.current.singerName});
  });
  socket.on('sing:live-stop',()=>{
    const room=[...rooms.values()].find(r=>r.players.has(socket.id));
    if(!room||room.mode!=='sing'||!room.current||room.current.singerId!==socket.id)return;
    room.current.liveActive=false;
    io.to(room.code).emit('sing:live-stop',{singerId:socket.id});
  });
  socket.on('sing:webrtc-offer',({to,offer}={})=>{
    const room=[...rooms.values()].find(r=>r.players.has(socket.id));
    if(!room||room.mode!=='sing'||!room.current||room.current.revealed||room.current.singerId!==to||!room.players.has(to)||!offer)return;
    io.to(to).emit('sing:webrtc-offer',{from:socket.id,offer});
  });
  socket.on('sing:webrtc-answer',({to,answer}={})=>{
    const room=[...rooms.values()].find(r=>r.players.has(socket.id));
    if(!room||room.mode!=='sing'||!room.current||room.current.revealed||room.current.singerId!==socket.id||!room.players.has(to)||!answer)return;
    io.to(to).emit('sing:webrtc-answer',{from:socket.id,answer});
  });
  socket.on('sing:webrtc-ice',({to,candidate}={})=>{
    const room=[...rooms.values()].find(r=>r.players.has(socket.id));
    if(!room||room.mode!=='sing'||!room.current||room.current.revealed||!room.players.has(to)||!room.players.has(socket.id)||!candidate)return;
    io.to(to).emit('sing:webrtc-ice',{from:socket.id,candidate});
  });
  socket.on('sing:clip',({dataUrl}={})=>{const room=[...rooms.values()].find(r=>r.players.has(socket.id));if(!room||room.mode!=='sing'||!room.current||room.current.revealed||room.current.singerId!==socket.id||typeof dataUrl!=='string'||!/^data:audio\/(webm|mp4|ogg);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)||dataUrl.length>4_500_000)return sendError(socket,'录音无效或超过大小限制。');room.current.singClip=dataUrl;io.to(room.code).emit('sing:clip',{dataUrl,singerId:socket.id,singerName:room.current.singerName});});
  socket.on('answer:buzz',()=>{const room=[...rooms.values()].find(r=>r.players.has(socket.id)); if(!room||!room.current||room.current.revealed||room.current.buzzer||(room.mode==='sing'&&(!room.current.liveActive||room.current.singerId===socket.id)))return; room.current.buzzer=socket.id; io.to(room.code).emit('answer:buzzed',{playerId:socket.id,name:room.players.get(socket.id).name});});
  socket.on('host:skip',()=>{const room=[...rooms.values()].find(r=>r.hostId===socket.id);if(!room||room.status!=='playing'||!room.current||room.current.revealed)return;endRound(room);});
  socket.on('host:end',()=>{const room=[...rooms.values()].find(r=>r.hostId===socket.id);if(!room||room.status!=='playing')return;if(room.current)room.current.revealed=true;finishGame(room);});
  socket.on('game:next',()=>{const room=[...rooms.values()].find(r=>r.hostId===socket.id); if(!room||room.status!=='playing'||!room.current?.revealed)return; clearTimeout(room.nextTimer); if(room.round>=room.rounds)finishGame(room);else startRound(room);});
  socket.on('game:restart',()=>{const room=[...rooms.values()].find(r=>r.hostId===socket.id);if(!room)return;clearTimeout(room.roundTimer);clearTimeout(room.nextTimer);clearTimeout(room.prepareTimer);room.status='lobby';room.round=0;room.current=null;room.used=[];room.resultsSaved=false;room.players.forEach(p=>{p.score=0;p.combo=0;p.bestCombo=0;});emitRoom(room);});
  socket.on('room:rejoin',({code:c,playerId}={})=>{
    const room=rooms.get(String(c||'').toUpperCase());
    if(!room) return sendError(socket,'原房间已不存在，请重新创建或加入。');
    const entry=[...room.players.entries()].find(([,p])=>p.playerKey===playerId);
    if(!entry) return sendError(socket,'找不到你的玩家记录，请重新加入房间。');
    const [oldId,player]=entry;
    clearTimeout(player.reconnectTimer);
    room.players.delete(oldId);
    player.id=socket.id;player.online=true;player.reconnectTimer=null;
    room.players.set(socket.id,player);
    if(room.hostId===oldId) room.hostId=socket.id;
    socket.join(room.code);
    socket.emit('room:joined',{code:room.code,host:room.hostId===socket.id,rejoined:true});
    emitRoom(room);
    if(room.status==='playing' && room.current){
      if(room.current.revealed){
        socket.emit('round:reveal',{title:room.current.track.title,artist:room.current.track.artist,language:room.current.track.language,players:[...room.players.values()].map(p=>({name:p.name,score:p.score}))});
      }else if(room.current.preparing){
        socket.emit('round:prepare',{round:room.round,mode:room.mode,audioUrl:room.current.track.url,choices:room.mode==='choice'?room.current.choices:[],total:room.rounds,clipDuration:room.clipDuration||10,lyric:room.mode==='sing'?(room.current.track.lyric||'请房主先为这首歌添加一段歌词。'):null,singerId:room.mode==='sing'?room.current.singerId:null,singerName:room.mode==='sing'?room.current.singerName:null});
      }else{
        socket.emit('round:start',{round:room.round,mode:room.mode,startedAt:room.current.startedAt,duration:room.current.duration,audioUrl:room.current.track.url,choices:room.mode==='choice'?room.current.choices:[],total:room.rounds,clipDuration:room.clipDuration||10,lyric:room.mode==='sing'?(room.current.track.lyric||'请房主先为这首歌添加一段歌词。'):null,singerId:room.mode==='sing'?room.current.singerId:null,singerName:room.mode==='sing'?room.current.singerName:null});
        if(room.mode==='sing'&&room.current.singClip) socket.emit('sing:clip',{dataUrl:room.current.singClip,singerId:room.current.singerId,singerName:room.current.singerName});
      }
    }
  });
  socket.on('room:leave',()=>{
    for(const [c,room] of rooms){
      if(!room.players.has(socket.id)) continue;
      const player=room.players.get(socket.id);clearTimeout(player.reconnectTimer);room.players.delete(socket.id);
      if(room.hostId===socket.id){const next=room.players.values().next().value;if(next){room.hostId=next.id;io.to(c).emit('notice',{message:'房主已离开，房主权限已转交。'});}}
      if(!room.players.size){clearTimeout(room.roundTimer);clearTimeout(room.nextTimer);clearTimeout(room.prepareTimer);rooms.delete(c);}
      else emitRoom(room);
    }
  });
  socket.on('disconnect',()=>{
    for(const [c,room] of rooms){
      const player=room.players.get(socket.id);if(!player) continue;
      player.online=false;
      player.reconnectTimer=setTimeout(()=>{
        if(room.players.get(socket.id)!==player || player.online) return;
        room.current?.readyPlayers?.delete(socket.id);
        room.players.delete(socket.id);
        if(room.current?.preparing){const online=[...room.players.values()].filter(p=>p.online!==false);if(online.length && online.every(p=>room.current.readyPlayers.has(p.id))) room.beginRound?.();}
        if(room.hostId===socket.id){const next=[...room.players.values()].find(p=>p.online!==false);if(next){room.hostId=next.id;io.to(c).emit('notice',{message:'房主离线超过60秒，房主权限已转交。'});}}
        if(!room.players.size){clearTimeout(room.roundTimer);clearTimeout(room.nextTimer);clearTimeout(room.prepareTimer);rooms.delete(c);}
        else emitRoom(room);
      },60000);
      emitRoom(room);
    }
  });
});

app.get('/health',(_,res)=>res.json({ok:true,rooms:rooms.size}));
server.listen(PORT,()=>console.log(`Guess The Song running on http://localhost:${PORT}`));
