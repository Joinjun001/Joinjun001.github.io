"use strict";
/* 우리끼리 라이어 게임 채팅 중계 서버. 외부 패키지 없이 Node 기본 기능만 씁니다.
   방 번호(초대 코드의 해시)마다 메시지를 받아 같은 방 사람들에게 바로 전달하고,
   늦게 들어온 사람을 위해 최근 메시지 몇 개만 메모리에 잠깐 들고 있어요. 디스크에는 아무것도 저장하지 않아요. */
var http = require("http");

var PORT = +process.env.PORT || 8787;
var ORIGINS = (process.env.ORIGINS || "https://joinjun001.github.io").split(",");
var MAX_ROOMS = 300, MAX_CLIENTS = 30, MAX_CONN_PER_IP = 12;
var HISTORY = 40, ROOM_TTL = 6 * 3600 * 1000;
var MAX_LEN = 200, MAX_NAME = 20;
var RATE_N = 8, RATE_MS = 10000;

var rooms = new Map();   // id -> {clients:Set, hist:[], last:number, seq:number}
var conns = new Map();   // ip -> 열린 연결 수
var rate = new Map();    // ip -> {n, reset}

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

setInterval(function(){
  var now = Date.now();
  rooms.forEach(function(r, id){
    if(!r.clients.size && now - r.last > ROOM_TTL) rooms.delete(id);
    else r.clients.forEach(function(c){ c.write(": ping\n\n"); });
  });
  rate.forEach(function(b, ip){ if(now > b.reset) rate.delete(ip); });
}, 25000);

server.listen(PORT, "127.0.0.1", function(){ console.log("liar-chat listening on 127.0.0.1:" + PORT); });
