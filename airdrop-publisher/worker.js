const REPO = "itzcha11/Punch";
const BRANCH = "main";
const ADMIN_WALLET = "F7ZABJVK6Pr74AyE5ZniYczGpfG1fuqvqZ9ZRpK58KET";
const ALLOWED_ORIGINS = new Set([
  "https://itzcha11.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

function response(body, status, origin) {
  return new Response(JSON.stringify(body), {status,headers:{
    "content-type":"application/json; charset=utf-8",
    "access-control-allow-origin":origin||"https://itzcha11.github.io",
    "access-control-allow-methods":"POST, OPTIONS",
    "access-control-allow-headers":"content-type, authorization",
    "vary":"Origin","cache-control":"no-store"
  }});
}
function validWallet(v){return typeof v==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)}
function b58decode(s){
  const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n=0n;for(const c of s){const i=alphabet.indexOf(c);if(i<0)throw new Error("Invalid base58");n=n*58n+BigInt(i)}
  let hex=n.toString(16);if(hex.length%2)hex="0"+hex;
  const bytes=[];for(let i=0;i<hex.length;i+=2)bytes.push(parseInt(hex.slice(i,i+2),16));
  let zeros=0;while(zeros<s.length&&s[zeros]==="1")zeros++;
  return new Uint8Array([...new Array(zeros).fill(0),...bytes]);
}
function b64u(bytes){let bin="";for(const b of bytes)bin+=String.fromCharCode(b);return btoa(bin).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_")}
function fromB64u(s){const x=s.replace(/-/g,"+").replace(/_/g,"/");const bin=atob(x+"=".repeat((4-x.length%4)%4));return Uint8Array.from(bin,c=>c.charCodeAt(0))}
async function hmacKey(secret){return crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"])}
async function issueSession(secret,wallet){
  const payload=b64u(new TextEncoder().encode(JSON.stringify({wallet,exp:Date.now()+8*60*60*1000})));
  const sig=await crypto.subtle.sign("HMAC",await hmacKey(secret),new TextEncoder().encode(payload));
  return payload+"."+b64u(new Uint8Array(sig));
}
async function readSession(request,secret){
  const h=request.headers.get("Authorization")||"",token=h.startsWith("Bearer ")?h.slice(7):"";
  const parts=token.split(".");if(parts.length!==2)return null;
  try{
    const ok=await crypto.subtle.verify("HMAC",await hmacKey(secret),fromB64u(parts[1]),new TextEncoder().encode(parts[0]));
    if(!ok)return null;
    const p=JSON.parse(new TextDecoder().decode(fromB64u(parts[0])));
    return p.wallet===ADMIN_WALLET&&p.exp>Date.now()?p:null;
  }catch{return null}
}
async function verifyWalletSignature(wallet,message,signature){
  const key=await crypto.subtle.importKey("raw",b58decode(wallet),{name:"Ed25519"},false,["verify"]);
  return crypto.subtle.verify("Ed25519",key,b58decode(signature),new TextEncoder().encode(message));
}
function bytesToBase64(bytes){let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(binary)}
function validWinnerWallet(v){return validWallet(v)}
export default {
 async fetch(request,env){
  const origin=request.headers.get("Origin")||"";
  if(!ALLOWED_ORIGINS.has(origin))return response({error:"Origin not allowed"},403,origin);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{
    "access-control-allow-origin":origin,"access-control-allow-methods":"POST, OPTIONS",
    "access-control-allow-headers":"content-type, authorization","access-control-max-age":"86400","vary":"Origin"
  }});
  if(request.method!=="POST")return response({error:"Method not allowed"},405,origin);
  let body;try{const raw=await request.text();if(raw.length>100000)return response({error:"Request too large"},413,origin);body=JSON.parse(raw)}catch{return response({error:"Invalid JSON"},400,origin)}
  const action=body?.action;
  if(action==="challenge"){
    if(body.wallet!==ADMIN_WALLET)return response({error:"This wallet is not authorised"},403,origin);
    const issued=Date.now(),nonce=b64u(crypto.getRandomValues(new Uint8Array(24)));
    return response({message:"PUNCH ADMIN LOGIN\nWallet: "+ADMIN_WALLET+"\nIssued: "+issued+"\nNonce: "+nonce+"\nSign-in only. No transaction or fee."},200,origin);
  }
  if(action==="verify"){
    if(!env.ADMIN_SESSION_SECRET)return response({error:"ADMIN_SESSION_SECRET is not configured in Cloudflare"},500,origin);
    if(body.wallet!==ADMIN_WALLET||!validWallet(body.wallet)||typeof body.message!=="string"||typeof body.signature!=="string")return response({error:"Invalid login request"},400,origin);
    const match=body.message.match(/^PUNCH ADMIN LOGIN\nWallet: ([1-9A-HJ-NP-Za-km-z]{32,44})\nIssued: (\d+)\nNonce: ([A-Za-z0-9_-]+)\nSign-in only\. No transaction or fee\.$/);
    if(!match||match[1]!==ADMIN_WALLET||Math.abs(Date.now()-Number(match[2]))>120000)return response({error:"Login challenge expired. Please try again."},401,origin);
    try{if(!await verifyWalletSignature(body.wallet,body.message,body.signature))return response({error:"Wallet signature could not be verified"},401,origin)}catch{return response({error:"Invalid Solana signature"},401,origin)}
    const token=await issueSession(env.ADMIN_SESSION_SECRET,ADMIN_WALLET);
    return response({token,wallet:ADMIN_WALLET,expiresIn:28800},200,origin);
  }
  if(action==="session"){
    if(!env.ADMIN_SESSION_SECRET)return response({error:"ADMIN_SESSION_SECRET is not configured"},500,origin);
    const session=await readSession(request,env.ADMIN_SESSION_SECRET);
    return session?response({valid:true,wallet:session.wallet,expiresAt:session.exp},200,origin):response({error:"Session expired. Please sign in again."},401,origin);
  }
  if(!env.ADMIN_SESSION_SECRET)return response({error:"ADMIN_SESSION_SECRET is not configured in Cloudflare"},500,origin);
  const session=await readSession(request,env.ADMIN_SESSION_SECRET);
  if(!session)return response({error:"Administrator wallet authentication required"},401,origin);
  if(!env.GITHUB_TOKEN)return response({error:"GITHUB_TOKEN secret is not configured"},500,origin);
  const draw=body?.draw;
  if(!draw||typeof draw!=="object"||!Array.isArray(draw.winners)||draw.winners.length>100||
     !draw.winners.every(w=>validWinnerWallet(w?.wallet)&&["top","lower"].includes(w?.pool)))return response({error:"Invalid draw or winner list"},400,origin);
  if(typeof draw.date!=="string"||!Number.isFinite(Date.parse(draw.date))||typeof draw.seed!=="string"||
     typeof draw.snapshot!=="string"||!draw.criteria||typeof draw.criteria!=="object")return response({error:"Draw is missing required metadata"},400,origin);
  const winnerSet=new Set();for(const w of draw.winners){if(winnerSet.has(w.wallet))return response({error:"A wallet appears more than once in this draw"},400,origin);winnerSet.add(w.wallet)}
  const api="https://api.github.com/repos/"+REPO+"/contents/airdrops.json";
  const headers={authorization:"Bearer "+env.GITHUB_TOKEN,accept:"application/vnd.github+json","x-github-api-version":"2022-11-28","user-agent":"Punch-Airdrop-Publisher"};
  for(let attempt=0;attempt<2;attempt++){
    const get=await fetch(api+"?ref="+BRANCH,{headers});
    if(!get.ok)return response({error:"Could not read airdrops.json from GitHub",detail:await get.text()},502,origin);
    const file=await get.json();let current;
    try{const decoded=atob((file.content||"").replace(/\s/g,""));const bytes=Uint8Array.from(decoded,c=>c.charCodeAt(0));current=JSON.parse(new TextDecoder().decode(bytes))}
    catch{return response({error:"Existing airdrops.json is not valid JSON"},500,origin)}
    current.draws=Array.isArray(current.draws)?current.draws:[];current.excluded=Array.isArray(current.excluded)?current.excluded:[];
    if(current.draws.some(d=>d.id&&d.id===draw.id))return response({error:"This draw has already been published",duplicate:true},409,origin);
    const already=new Set(current.excluded);
    for(const d of current.draws)for(const w of (d.winners||[]))if(w?.wallet)already.add(w.wallet);
    const repeated=draw.winners.find(w=>already.has(w.wallet));
    if(repeated)return response({error:"This wallet has already won a previous saved draw",wallet:repeated.wallet},409,origin);
    current.draws.push(draw);const content=JSON.stringify(current,null,2)+"\n";
    const encoded=bytesToBase64(new TextEncoder().encode(content));
    const put=await fetch(api,{method:"PUT",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({
      message:"Publish Punch airdrop draw "+(draw.id||draw.date),content:encoded,sha:file.sha,branch:BRANCH
    })});
    if(put.ok){const result=await put.json();return response({ok:true,drawId:draw.id,commit:result.commit?.sha||null,draws:current.draws,excluded:current.excluded},200,origin)}
    if(put.status!==409&&put.status!==422)return response({error:"GitHub could not save airdrops.json",detail:await put.text()},502,origin);
  }
  return response({error:"Airdrops changed concurrently. Please try publishing again."},409,origin);
 }
};