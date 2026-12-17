"use strict";
/* 우리끼리 라이어 게임 채팅 중계 서버. 외부 패키지 없이 Node 기본 기능만 씁니다.
   방 번호(초대 코드의 해시)마다 메시지를 받아 같은 방 사람들에게 바로 전달하고,
   늦게 들어온 사람을 위해 최근 메시지 몇 개만 메모리에 잠깐 들고 있어요.
   짧은 초대 코드: 방 정보를 브라우저에서 암호화해서 보내면 코드의 해시 아래 그대로 보관해요.
   서버는 코드 자체를 받지 않아서 내용을 풀 수 없어요. 30일 동안 안 쓰면 지워요.
   systemd 의 StateDirectory 가 있으면 거기 codes.json 으로 저장해서 재시작해도 남아요. */
var http = require("http"), fs = require("fs"), path = require("path");

var PORT = +process.env.PORT || 8787;
var ORIGINS = (process.env.ORIGINS || "https://joinjun001.github.io").split(",");
var MAX_ROOMS = 300, MAX_CLIENTS = 30, MAX_CONN_PER_IP = 12;
var HISTORY = 80, ROOM_TTL = 6 * 3600 * 1000;
var MAX_LEN = 200, MAX_NAME = 20;
var RATE_N = 20, RATE_MS = 10000;
var CODE_TTL = 30 * 24 * 3600 * 1000, MAX_CODES = 20000, MAX_CODE_DATA = 60000;
var CODE_PUT_N = 30, CODE_GET_N = 60, CODE_RATE_MS = 600000;
var STATE = process.env.STATE_DIRECTORY ? path.join(process.env.STATE_DIRECTORY.split(":")[0], "codes.json") : "";

var rooms = new Map();   // id -> {clients:Set, hist:[], last:number, seq:number}
var conns = new Map();   // ip -> 열린 연결 수
var rate = new Map();    // ip -> {n, reset}
var codes = new Map();   // 코드 해시 -> {d: 암호문, t: 마지막 사용}
var codeRate = new Map();// "put:ip" / "get:ip" -> {n, reset}
var saveT = null;
if(STATE){ try{ var saved = JSON.parse(fs.readFileSync(STATE, "utf8")); Object.keys(saved).forEach(function(k){ if(/^[0-9a-f]{32}$/.test(k) && saved[k] && typeof saved[k].d === "string") codes.set(k, saved[k]); }); }catch(e){} }
function saveCodes(){
  if(!STATE || saveT) return;
  saveT = setTimeout(function(){
    saveT = null;
    var o = {}; codes.forEach(function(v, k){ o[k] = v; });
    try{ fs.writeFileSync(STATE + ".tmp", JSON.stringify(o)); fs.renameSync(STATE + ".tmp", STATE); }catch(e){ console.error("save failed", e.message); }
  }, 2000);
}
function codeAllowed(key, max){
  var now = Date.now(), b = codeRate.get(key);
  if(!b || now > b.reset){ b = {n: 0, reset: now + CODE_RATE_MS}; codeRate.set(key, b); }
  b.n++;
  return b.n <= max;
}

function clientIp(req){
  var x = req.headers["x-forwarded-for"];
  if(x){ var parts = String(x).split(","); return parts[parts.length - 1].trim(); }
  return req.socket.remoteAddress || "?";
}
function getRoom(id, make){
  var r = rooms.get(id);
  if(!r && make){
    if(rooms.size >= MAX_ROOMS) return null;
    r = {clients: new Set(), hist: [], last: Date.now(), seq: 0};
    rooms.set(id, r);
  }
  return r || null;
}
function cors(req, res){
  var o = req.headers.origin;
  if(o && ORIGINS.indexOf(o) >= 0){ res.setHeader("Access-Control-Allow-Origin", o); res.setHeader("Vary", "Origin"); return true; }
  return false;
}
function send(res, code, body){
  res.writeHead(code, {"Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store"});
  res.end(body || "");
}
function clean(s, max){
  s = String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
  var chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max).join("") : s;
}
function broadcast(r, event, data){
  var line = (event ? "event: " + event + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n";
  r.clients.forEach(function(c){ c.write(line); });
}
function allowed(ip){
  var now = Date.now(), b = rate.get(ip);
  if(!b || now > b.reset){ b = {n: 0, reset: now + RATE_MS}; rate.set(ip, b); }
  b.n++;
  return b.n <= RATE_N;
}

var server = http.createServer(function(req, res){
  var url = req.url.split("?")[0];
  if(url === "/chat/health"){ cors(req, res); return send(res, 200, "ok"); }
  var cm = /^\/chat\/codes\/([0-9a-f]{32})$/.exec(url);
  if(cm) return handleCode(req, res, cm[1]);
  var m = /^\/chat\/rooms\/([0-9a-f]{32})\/(events|messages)$/.exec(url);
  if(!m) return send(res, 404, "not found");
  var okOrigin = cors(req, res);
  if(req.method === "OPTIONS"){
    res.setHeader("Access-Control-Allow-Methods", "GET, POST");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
    return send(res, 204);
  }
  if(!okOrigin) return send(res, 403, "origin not allowed");
  var ip = clientIp(req);

  if(m[2] === "events" && req.method === "GET"){
    var r = getRoom(m[1], true);
    if(!r) return send(res, 503, "busy");
    if(r.clients.size >= MAX_CLIENTS) return send(res, 503, "room full");
    if((conns.get(ip) || 0) >= MAX_CONN_PER_IP) return send(res, 429, "too many connections");
    conns.set(ip, (conns.get(ip) || 0) + 1);
    res.writeHead(200, {"Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no", "Connection": "keep-alive"});
    res.write("retry: 5000\n\n");
    r.hist.forEach(function(msg){ res.write("data: " + JSON.stringify(msg) + "\n\n"); });
    r.clients.add(res);
    r.last = Date.now();
    broadcast(r, "count", {n: r.clients.size});
    req.on("close", function(){
      r.clients.delete(res);
      r.last = Date.now();
      var n = (conns.get(ip) || 1) - 1;
      if(n > 0) conns.set(ip, n); else conns.delete(ip);
      broadcast(r, "count", {n: r.clients.size});
    });
    return;
  }

  if(m[2] === "messages" && req.method === "POST"){
    var body = "", tooBig = false;
    req.on("data", function(d){ body += d; if(body.length > 2048){ tooBig = true; req.destroy(); } });
    req.on("end", function(){
      if(tooBig) return;
      if(!allowed(ip)) return send(res, 429, "slow down");
      var j;
      try{ j = JSON.parse(body); }catch(e){ return send(res, 400, "bad json"); }
      var text = clean(j && j.text, MAX_LEN), name = clean(j && j.name, MAX_NAME);
      var cid = /^[a-z0-9]{1,16}$/.test(j && j.cid) ? j.cid : "";
      if(!text || !name) return send(res, 400, "empty");
      var r = getRoom(m[1], false);
      if(!r) return send(res, 404, "no room");
      var msg = {id: ++r.seq, name: name, text: text, cid: cid, t: Date.now()};
      r.hist.push(msg);
      if(r.hist.length > HISTORY) r.hist.shift();
      r.last = Date.now();
      broadcast(r, null, msg);
      send(res, 204);
    });
    return;
  }
  send(res, 405, "method not allowed");
});

function handleCode(req, res, id){
  var okOrigin = cors(req, res);
  if(req.method === "OPTIONS"){
    res.setHeader("Access-Control-Allow-Methods", "GET, POST");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
    return send(res, 204);
  }
  if(!okOrigin) return send(res, 403, "origin not allowed");
  var ip = clientIp(req);
  if(req.method === "GET"){
    if(!codeAllowed("get:" + ip, CODE_GET_N)) return send(res, 429, "slow down");
    var c = codes.get(id);
    if(!c) return send(res, 404, "no code");
    c.t = Date.now(); saveCodes();
    res.writeHead(200, {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"});
    return res.end(JSON.stringify({data: c.d}));
  }
  if(req.method === "POST"){
    var body = "", tooBig = false;
    req.on("data", function(d){ body += d; if(body.length > MAX_CODE_DATA + 200){ tooBig = true; req.destroy(); } });
    req.on("end", function(){
      if(tooBig) return;
      if(!codeAllowed("put:" + ip, CODE_PUT_N)) return send(res, 429, "slow down");
      var j;
      try{ j = JSON.parse(body); }catch(e){ return send(res, 400, "bad json"); }
      var d = j && j.data;
      if(typeof d !== "string" || !d || d.length > MAX_CODE_DATA || !/^[A-Za-z0-9+\/=]+$/.test(d)) return send(res, 400, "bad data");
      if(codes.has(id)) return send(res, 409, "taken");
      if(codes.size >= MAX_CODES) return send(res, 503, "full");
      codes.set(id, {d: d, t: Date.now()}); saveCodes();
      send(res, 201);
    });
    return;
  }
  send(res, 405, "method not allowed");
}

setInterval(function(){
  var now = Date.now();
  rooms.forEach(function(r, id){
    if(!r.clients.size && now - r.last > ROOM_TTL) rooms.delete(id);
    else r.clients.forEach(function(c){ c.write(": ping\n\n"); });
  });
  rate.forEach(function(b, ip){ if(now > b.reset) rate.delete(ip); });
  codeRate.forEach(function(b, k){ if(now > b.reset) codeRate.delete(k); });
  var gone = 0;
  codes.forEach(function(c, k){ if(now - c.t > CODE_TTL){ codes.delete(k); gone++; } });
  if(gone) saveCodes();
}, 25000);

server.listen(PORT, "127.0.0.1", function(){ console.log("liar-chat listening on 127.0.0.1:" + PORT); });
