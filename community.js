(() => {
"use strict";
const words={
en:{cardTitle:"My Punch Card",cardSub:"Look up any current holder and create a profile card worth sharing.",walletLabel:"Solana wallet address",walletPlaceholder:"Paste a wallet address",find:"Create my card",enter:"Enter a Solana wallet address to get started.",invalid:"That wallet is not in the current holder snapshot.",tier:"Holder tier",held:"Time held",balance:"PUNCH balance",sold:"Swap sales",rank:"Holder rank",first:"First held",snapshot:"Snapshot",download:"Download image",share:"Share card",x:"Share on X",telegram:"Telegram",shareText:"I'm a {tier} Punch holder! Check out my holder card.",feedTitle:"Community Activity",feedSub:"Holder milestones and community moments, refreshed with each 30-minute snapshot.",starting:"Activity tracking is being initialised. The first complete snapshot will establish the baseline.",empty:"No new milestones yet. Check back after the next snapshot.",new_holder:"joined the Punch holder board",returned:"returned as a Punch holder",diamond:"reached Diamond",seven_day:"has held PUNCH for 7 days",top_100:"entered the top 100",top_20:"entered the top 20",notAvailable:"Not available",linkCopied:"Profile link copied",copyFailed:"Could not copy the profile link",cardBrand:"PUNCH · HOLDER CARD",cardFooter:"A community holder snapshot · punch"},
ja:{cardTitle:"マイ Punch カード",cardSub:"保有ウォレットを検索して、シェアできるプロフィールカードを作成。",walletLabel:"Solana ウォレットアドレス",walletPlaceholder:"ウォレットアドレスを貼り付け",find:"カードを作成",enter:"ウォレットアドレスを入力してください。",invalid:"このウォレットは現在の保有者スナップショットにありません。",tier:"ホルダーランク",held:"保有期間",balance:"PUNCH 保有量",sold:"スワップ売却率",rank:"順位",first:"保有開始",snapshot:"スナップショット",download:"画像を保存",share:"カードをシェア",x:"X でシェア",telegram:"Telegram",shareText:"{tier} の Punch ホルダーです！",feedTitle:"コミュニティ活動",feedSub:"30分ごとのスナップショットで更新されるホルダーの記録。",starting:"活動履歴を初期化中です。最初の完全なスナップショットを基準にします。",empty:"新しいマイルストーンはまだありません。次回の更新をお待ちください。",new_holder:"Punch のホルダーボードに参加",returned:"Punch ホルダーとして戻ってきました",diamond:"Diamond に到達",seven_day:"PUNCH を7日間保有",top_100:"トップ100入り",top_20:"トップ20入り",notAvailable:"データなし",linkCopied:"プロフィールリンクをコピーしました",copyFailed:"リンクをコピーできませんでした",cardBrand:"PUNCH · HOLDER CARD",cardFooter:"コミュニティ保有者スナップショット · punch"}
};
const tr=k=>words[typeof lang!=="undefined"&&lang==="ja"?"ja":"en"][k]||k;
const escCard=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const shortCard=w=>w.slice(0,5)+"…"+w.slice(-5);
const fmtCard=v=>new Intl.NumberFormat("en-GB",{maximumFractionDigits:2}).format(Number(v)||0);
const dateCard=v=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat(typeof lang!=="undefined"&&lang==="ja"?"ja-JP":"en-GB",{day:"numeric",month:"short",year:"numeric"}).format(new Date(v)):tr("notAvailable");
const durationCard=h=>{if(!Number.isFinite(h))return tr("notAvailable");const d=Math.floor(h/24),r=Math.floor(h%24);return d?d+"d "+r+"h":r+"h"};
const tierName=i=>["Leaf","Banana","Plush","Diamond"][i]||"Holder";
const emoji=["🍃","🍌","🧸","💎"];
let currentCard=null,activityRequest=false,activityData=null,autoOpened=false;
const style=document.createElement("style");
style.textContent=[
".community-feature{padding-top:72px}",
".community-card-layout{display:grid;grid-template-columns:minmax(260px,.8fr) minmax(0,1.2fr);gap:18px;align-items:start}",
".community-panel{background:#fff;border:1px solid var(--line);border-radius:24px;padding:22px;box-shadow:var(--shadow);min-width:0}",
".community-form{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}",
".community-form input{flex:1 1 260px;min-width:0;border:1px solid var(--line);background:var(--paper);border-radius:12px;padding:13px 14px;font:500 .88rem var(--mono);color:var(--ink)}",
".community-result{margin-top:18px}",
".community-empty{padding:22px;border-radius:16px;background:var(--paper);color:var(--muted);font-size:.9rem}",
".punch-share-card{position:relative;overflow:hidden;padding:26px;border-radius:22px;color:#fff;background:linear-gradient(135deg,#21170f 0%,#613014 58%,#f26a21 130%);box-shadow:0 18px 38px rgba(80,39,14,.2)}",
".punch-share-card:after{content:'';position:absolute;width:220px;height:220px;border:1px solid rgba(255,255,255,.18);border-radius:50%;right:-70px;top:-105px;box-shadow:0 0 0 24px rgba(255,255,255,.04),0 0 0 50px rgba(255,255,255,.03)}",
".psc-top,.psc-wallet,.psc-stats,.psc-foot{position:relative;z-index:1}",
".psc-top{display:flex;justify-content:space-between;gap:12px;align-items:center;font:700 .72rem var(--sans);letter-spacing:.13em;color:#ffd9bd}",
".psc-tier{display:flex;align-items:center;gap:12px;margin:28px 0 10px;font:800 clamp(1.6rem,4vw,2.4rem)/1.1 var(--display)}",
".psc-tier .psc-emoji{font-size:2.6rem}",
".psc-wallet{font:500 .85rem var(--mono);overflow-wrap:anywhere;color:rgba(255,255,255,.78)}",
".psc-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:26px}",
".psc-stat{padding:13px;border:1px solid rgba(255,255,255,.17);background:rgba(255,255,255,.09);border-radius:14px;min-width:0}",
".psc-stat small{display:block;color:#ffd9bd;font:600 .65rem var(--sans);letter-spacing:.07em;text-transform:uppercase}",
".psc-stat strong{display:block;margin-top:5px;font:800 1.08rem var(--display);overflow-wrap:anywhere}",
".psc-foot{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:20px;padding-top:14px;border-top:1px solid rgba(255,255,255,.2);font-size:.72rem;color:rgba(255,255,255,.7)}",
".community-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}",
".community-actions .btn{font-size:.8rem;padding:9px 13px}",
".community-meta{color:var(--muted);font-size:.78rem;margin-top:10px}",
".activity-feed{display:grid;gap:10px}",
".activity-item{display:grid;grid-template-columns:42px minmax(0,1fr) auto;gap:12px;align-items:center;padding:14px 16px;border:1px solid var(--line);border-radius:16px;background:#fff}",
".activity-icon{width:40px;height:40px;display:grid;place-items:center;border-radius:13px;background:var(--orange-soft);font-size:1.25rem}",
".activity-copy{min-width:0;font-size:.9rem;line-height:1.45}",
".activity-copy a{font:600 .8rem var(--mono);color:var(--orange-deep);text-decoration:none}",
".activity-time{font-size:.72rem;color:var(--muted);white-space:nowrap}",
"@media(max-width:760px){.community-card-layout{grid-template-columns:1fr}.psc-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.activity-item{grid-template-columns:38px minmax(0,1fr)}.activity-time{grid-column:2}}"
].join("\n");
document.head.appendChild(style);
const board=document.getElementById("board");
if(board){
 board.insertAdjacentHTML("afterend",
 '<section id="myPunchCard" class="block rv community-feature"><div class="sec-head"><div><h2>'+tr("cardTitle")+'</h2><p class="sub">'+tr("cardSub")+'</p></div></div><div class="community-card-layout"><div class="community-panel"><label class="lbl" for="communityWallet">'+tr("walletLabel")+'</label><form class="community-form" id="communityCardForm"><input id="communityWallet" type="text" autocomplete="off" spellcheck="false" placeholder="'+tr("walletPlaceholder")+'"><button class="btn orange" type="submit">'+tr("find")+'</button></form><div class="community-meta" id="communityCardMessage" role="status">'+tr("enter")+'</div></div><div class="community-result" id="communityCardResult"></div></div></section>'+
 '<section id="communityActivity" class="block rv community-feature"><div class="sec-head"><div><h2>'+tr("feedTitle")+'</h2><p class="sub">'+tr("feedSub")+'</p></div></div><div id="communityFeed" class="activity-feed"><div class="community-empty">'+tr("starting")+'</div></div></section>'
 );
}
const nav=document.querySelector("nav.main");
if(nav)nav.insertAdjacentHTML("beforeend",'<a href="#myPunchCard">'+tr("cardTitle")+'</a><a href="#communityActivity">'+tr("feedTitle")+'</a>');
function profileUrl(wallet){const u=new URL(window.location.href);u.searchParams.set("wallet",wallet);u.hash="myPunchCard";return u.toString();}
function makeCardImage(holder){
 const canvas=document.createElement("canvas");canvas.width=1200;canvas.height=630;
 const ctx=canvas.getContext("2d"),grad=ctx.createLinearGradient(0,0,1200,630);
 grad.addColorStop(0,"#21170f");grad.addColorStop(.58,"#713815");grad.addColorStop(1,"#f26a21");
 ctx.fillStyle=grad;ctx.fillRect(0,0,1200,630);
 ctx.fillStyle="rgba(255,255,255,.06)";ctx.beginPath();ctx.arc(1120,40,250,0,Math.PI*2);ctx.fill();
 ctx.strokeStyle="rgba(255,255,255,.15)";ctx.lineWidth=2;ctx.beginPath();ctx.arc(1120,40,190,0,Math.PI*2);ctx.stroke();
 const rr=(x,y,w,h,r,color)=>{ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.fill();};
 rr(54,52,1092,526,30,"rgba(255,255,255,.07)");
 ctx.fillStyle="#ffd9bd";ctx.font="700 24px Arial";ctx.fillText("PUNCH  ·  HOLDER CARD",88,112);
 ctx.fillStyle="#fff";ctx.font="800 68px Arial";ctx.fillText(emoji[holder.tier]||"🥊",88,218);
 ctx.font="800 58px Arial";ctx.fillText(tierName(holder.tier).toUpperCase()+" HOLDER",188,212);
 ctx.fillStyle="rgba(255,255,255,.76)";ctx.font="500 24px monospace";ctx.fillText(shortCard(holder.wallet),90,270);
 const sold=Number(holder.bought)>0?Number(holder.sold||0)/Number(holder.bought)*100:null;
 const stats=[["PUNCH BALANCE",fmtCard(holder.balance) ],["SWAP SALES",sold===null?"N/A":sold.toFixed(1)+"%"],["HOLDER RANK","#"+holder.rank],["TIME HELD",durationCard(holder.hours)],["FIRST HELD",dateCard(holder.firstHeld)]];
 const pos=[[90,340],[455,340],[820,340],[90,455],[455,455]];
 stats.forEach((item,i)=>{const x=pos[i][0],y=pos[i][1];rr(x,y,320,88,15,"rgba(255,255,255,.11)");ctx.fillStyle="#ffd9bd";ctx.font="700 16px Arial";ctx.fillText(item[0],x+18,y+29);ctx.fillStyle="#fff";ctx.font="800 27px Arial";ctx.fillText(String(item[1]).slice(0,22),x+18,y+65);});
 ctx.fillStyle="rgba(255,255,255,.62)";ctx.font="500 17px Arial";ctx.fillText("COMMUNITY SNAPSHOT  ·  PUNCH",820,535);
 return new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
}
function renderCard(holder){
 currentCard=holder;
 const tier=Number.isInteger(holder.tier)?holder.tier:0;
 const sold=Number(holder.bought)>0?Number(holder.sold||0)/Number(holder.bought)*100:null;
 const snapAt=typeof DATA!=="undefined"&&DATA.meta?dateCard(DATA.meta.updated):"";
 document.getElementById("communityCardMessage").textContent=tr("snapshot")+": "+snapAt;
 const stat=(label,value)=>'<div class="psc-stat"><small>'+label+'</small><strong>'+value+'</strong></div>';
 document.getElementById("communityCardResult").innerHTML=
 '<div class="punch-share-card"><div class="psc-top"><span>'+tr("cardBrand")+'</span><span>'+emoji[tier]+'</span></div><div class="psc-tier"><span class="psc-emoji">'+emoji[tier]+'</span><span>'+escCard(tierName(tier))+' HOLDER</span></div><div class="psc-wallet">'+escCard(holder.wallet)+'</div><div class="psc-stats">'+
 stat(tr("balance"),fmtCard(holder.balance))+stat(tr("sold"),sold===null?"N/A":sold.toFixed(1)+"%")+stat(tr("rank"),"#"+fmtCard(holder.rank))+stat(tr("held"),durationCard(holder.hours))+stat(tr("first"),dateCard(holder.firstHeld))+stat(tr("tier"),escCard(tierName(tier)))+
 '</div><div class="psc-foot"><span>'+tr("cardFooter")+'</span><span>'+escCard(snapAt)+'</span></div></div>'+
 '<div class="community-actions"><button class="btn orange" type="button" id="communityDownload">'+tr("download")+'</button><button class="btn" type="button" id="communityShare">'+tr("share")+'</button><button class="btn ghost" type="button" id="communityX">'+tr("x")+'</button><button class="btn ghost" type="button" id="communityTelegram">'+tr("telegram")+'</button></div>';
 document.getElementById("communityDownload").addEventListener("click",async()=>{const blob=await makeCardImage(holder);if(!blob)return;const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="punch-holder-"+holder.wallet.slice(0,6)+".png";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);});
 document.getElementById("communityShare").addEventListener("click",async()=>{
  const url=profileUrl(holder.wallet);
  try{const blob=await makeCardImage(holder);const file=blob?new File([blob],"punch-holder-card.png",{type:"image/png"}):null;
   if(file&&navigator.share&&navigator.canShare&&navigator.canShare({files:[file]}))await navigator.share({files:[file],title:"Punch Holder Card",text:words.en.shareText.replace("{tier}",tierName(tier))+" "+url});
   else if(navigator.share)await navigator.share({title:"Punch Holder Card",text:words.en.shareText.replace("{tier}",tierName(tier)),url});
   else{await navigator.clipboard.writeText(url);document.getElementById("communityCardMessage").textContent=tr("linkCopied");}
  }catch(e){if(e.name!=="AbortError")document.getElementById("communityCardMessage").textContent=tr("copyFailed");}
 });
 document.getElementById("communityX").addEventListener("click",()=>{const url=profileUrl(holder.wallet),txt=words.en.shareText.replace("{tier}",tierName(tier));window.open("https://twitter.com/intent/tweet?text="+encodeURIComponent(txt)+"&url="+encodeURIComponent(url),"_blank","noopener");});
 document.getElementById("communityTelegram").addEventListener("click",()=>{const url=profileUrl(holder.wallet),txt=words.en.shareText.replace("{tier}",tierName(tier));window.open("https://t.me/share/url?url="+encodeURIComponent(url)+"&text="+encodeURIComponent(txt),"_blank","noopener");});
}
function lookupCard(wallet){
 const input=document.getElementById("communityWallet"),message=document.getElementById("communityCardMessage");
 if(!wallet||!wallet.trim()){message.textContent=tr("enter");return;}
 const address=wallet.trim();input.value=address;
 const holder=typeof DATA!=="undefined"&&DATA?DATA.holders.find(item=>item.wallet===address):null;
 if(!holder){currentCard=null;document.getElementById("communityCardResult").innerHTML="";message.textContent=tr("invalid");return;}
 renderCard(holder);
}
function renderFeed(){
 const el=document.getElementById("communityFeed");if(!el)return;
 if(!activityData||activityData.meta?.initialized===false){el.innerHTML='<div class="community-empty">'+tr("starting")+'</div>';return;}
 const events=Array.isArray(activityData.events)?activityData.events:[];
 if(!events.length){el.innerHTML='<div class="community-empty">'+tr("empty")+'</div>';return;}
 const icons={new_holder:"🌱",returned:"↩️",diamond:"💎",seven_day:"🗓️",top_100:"🏆",top_20:"🔥"};
 const timeLabel=iso=>iso&&Number.isFinite(Date.parse(iso))?new Intl.DateTimeFormat(typeof lang!=="undefined"&&lang==="ja"?"ja-JP":"en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(iso))+" GMT":"";
 el.innerHTML=events.slice(0,60).map(event=>{
  const wallet=String(event.wallet||""),suffix=event.type==="top_100"||event.type==="top_20"?" · #"+event.rank:"";
  return '<div class="activity-item"><div class="activity-icon">'+(icons[event.type]||"✨")+'</div><div class="activity-copy"><a href="https://solscan.io/account/'+encodeURIComponent(wallet)+'" target="_blank" rel="noopener">'+escCard(shortCard(wallet))+'</a> '+tr(event.type)+suffix+'</div><div class="activity-time">'+escCard(timeLabel(event.at))+'</div></div>';
 }).join("");
}
function renderCommunity(){
 if(typeof DATA==="undefined"||!DATA)return;
 if(currentCard){const fresh=DATA.holders.find(holder=>holder.wallet===currentCard.wallet);if(fresh)renderCard(fresh);}
 renderFeed();
 if(!activityRequest){activityRequest=true;fetch("activity.json?t="+Date.now(),{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>{activityData=d;}).catch(()=>{activityData=null;}).finally(()=>{activityRequest=false;renderFeed();});}
 if(!autoOpened){const wallet=new URLSearchParams(window.location.search).get("wallet");if(wallet){autoOpened=true;lookupCard(wallet);requestAnimationFrame(()=>document.getElementById("myPunchCard")?.scrollIntoView({behavior:"smooth",block:"start"}));}}
}
document.getElementById("communityCardForm")?.addEventListener("submit",e=>{e.preventDefault();lookupCard(document.getElementById("communityWallet").value);});
if(typeof DATA!=="undefined"&&DATA)renderCommunity();
window.addEventListener("popstate",()=>{const wallet=new URLSearchParams(window.location.search).get("wallet");if(wallet)lookupCard(wallet);});
window.renderCommunity=renderCommunity;
})();