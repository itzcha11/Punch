(() => {
"use strict";
const words={
en:{cardTitle:"My Punch Card",cardSub:"Look up any current holder and create a profile card worth sharing.",walletLabel:"Solana wallet address",walletPlaceholder:"Paste a wallet address",find:"Create my card",enter:"Enter a Solana wallet address to get started.",invalid:"That wallet is not in the current holder snapshot.",tier:"Holder tier",held:"Time held",balance:"PUNCH balance",valueUsd:"Value (USD)",sold:"Swap sales",rank:"Holder rank",first:"First held",snapshot:"Snapshot",download:"Download image",share:"Share card",x:"Share on X",telegram:"Telegram",shareText:"I'm a {tier} Punch holder! Check out my holder card.",feedTitle:"Community Activity",feedSub:"Holder milestones and community moments, refreshed with each 30-minute snapshot.",starting:"Activity tracking is being initialised. The first complete snapshot will establish the baseline.",empty:"No new milestones yet. Check back after the next snapshot.",new_holder:"joined the Punch holder board",returned:"returned as a Punch holder",diamond:"reached Diamond",seven_day:"has held PUNCH for 7 days",top_100:"entered the top 100",top_20:"entered the top 20",notAvailable:"Not available",linkCopied:"Profile link copied",copyFailed:"Could not copy the profile link",cardBrand:"PUNCH · HOLDER CARD",cardFooter:"A community holder snapshot · punch",background:"Choose a background",punchPhotos:"Punch photos",uploadBackground:"Upload your own background",chooseImage:"Choose an image from your device",photo:"Photo",uploadTooLarge:"Please choose an image under 8 MB."},
ja:{cardTitle:"マイ Punch カード",cardSub:"保有ウォレットを検索して、シェアできるプロフィールカードを作成。",walletLabel:"Solana ウォレットアドレス",walletPlaceholder:"ウォレットアドレスを貼り付け",find:"カードを作成",enter:"ウォレットアドレスを入力してください。",invalid:"このウォレットは現在の保有者スナップショットにありません。",tier:"ホルダーランク",held:"保有期間",balance:"PUNCH 保有量",valueUsd:"価値 (USD)",sold:"スワップ売却率",rank:"順位",first:"保有開始",snapshot:"スナップショット",download:"画像を保存",share:"カードをシェア",x:"X でシェア",telegram:"Telegram",shareText:"{tier} の Punch ホルダーです！",feedTitle:"コミュニティ活動",feedSub:"30分ごとのスナップショットで更新されるホルダーの記録。",starting:"活動履歴を初期化中です。最初の完全なスナップショットを基準にします。",empty:"新しいマイルストーンはまだありません。次回の更新をお待ちください。",new_holder:"Punch のホルダーボードに参加",returned:"Punch ホルダーとして戻ってきました",diamond:"Diamond に到達",seven_day:"PUNCH を7日間保有",top_100:"トップ100入り",top_20:"トップ20入り",notAvailable:"データなし",linkCopied:"プロフィールリンクをコピーしました",copyFailed:"リンクをコピーできませんでした",cardBrand:"PUNCH · HOLDER CARD",cardFooter:"コミュニティ保有者スナップショット · punch",background:"背景を選択",punchPhotos:"Punch の写真",uploadBackground:"自分の画像をアップロード",chooseImage:"デバイスから画像を選択",photo:"写真",uploadTooLarge:"8 MB 未満の画像を選択してください。"}
};
const tr=k=>words[typeof lang!=="undefined"&&lang==="ja"?"ja":"en"][k]||k;
const escCard=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const shortCard=w=>w.slice(0,5)+"…"+w.slice(-5);
const fmtCard=v=>new Intl.NumberFormat("en-GB",{maximumFractionDigits:2}).format(Number(v)||0);
const dateCard=v=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat(typeof lang!=="undefined"&&lang==="ja"?"ja-JP":"en-GB",{day:"numeric",month:"short",year:"numeric"}).format(new Date(v)):tr("notAvailable");
const durationCard=h=>{if(!Number.isFinite(h))return tr("notAvailable");const d=Math.floor(h/24),r=Math.floor(h%24);return d?d+"d "+r+"h":r+"h"};
const tierName=i=>["Leaf","Banana","Plush","Diamond"][i]||"Holder";
const emoji=["🍃","🍌","🧸","💎"];
let currentCard=null,activityRequest=false,activityData=null,autoOpened=false,currentDesign={kind:"theme",value:"punch"};
const style=document.createElement("style");
style.textContent=[
".community-feature{padding-top:72px}",
".punch-card-cta{display:flex;align-items:center;gap:12px;width:min(100%,390px);max-width:100%;margin-top:13px;padding:11px 15px;border:1px solid #f0c7a8;border-radius:15px;background:linear-gradient(110deg,#fffaf6 0%,#fff0e4 100%);color:#873708;text-align:left;box-shadow:0 3px 10px rgba(122,65,29,.07),inset 0 1px 0 #fff;cursor:pointer;transition:transform .18s,border-color .18s,background .18s,box-shadow .18s}",
".punch-card-cta:hover{transform:translateY(-2px);border-color:#f2a36f;background:linear-gradient(110deg,#fff4e9,#ffe4cf);box-shadow:0 7px 18px rgba(212,82,12,.13)}",
".punch-card-cta:active{transform:translateY(0) scale(.99)}",
".punch-card-cta:focus-visible{outline:3px solid var(--orange);outline-offset:3px}",
".pcc-icon{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:12px;background:linear-gradient(145deg,#f9a45e,#e96a28);color:#fff;font-size:1.25rem;box-shadow:0 3px 8px rgba(212,82,12,.2)}",
".pcc-copy{display:grid;gap:3px;min-width:0;flex:1}",
".pcc-copy strong{font:750 .9rem var(--sans);letter-spacing:-.01em}",
".pcc-copy small{font:500 .72rem var(--sans);color:#9a6849}",
".pcc-arrow{font-size:1.05rem;color:#bd6a35;transition:transform .18s}",
".punch-card-cta:hover .pcc-arrow{transform:translate(2px,-2px)}",
".sh-addr{overflow-wrap:anywhere}",
".sh-id .punch-card-cta{margin-top:14px}",,




".punch-card-dialog{width:min(720px,calc(100vw - 28px));max-height:90vh}",
".punch-card-dialog .sheet-scroll{padding:24px}",
".punch-card-dialog .community-result{margin-top:0}",
".punch-card-dialog .community-meta{margin:0 0 14px}",
".punch-design-tools{display:grid;gap:10px;margin:0 0 16px}",
".punch-design-label{font:700 .7rem var(--sans);letter-spacing:.09em;text-transform:uppercase;color:var(--muted)}",
".punch-design-options{display:flex;gap:8px;flex-wrap:wrap}",
".punch-design-option{display:inline-flex;align-items:center;gap:7px;padding:8px 12px;border:1px solid var(--line);border-radius:999px;background:#fff;color:var(--ink);font:600 .78rem var(--sans);cursor:pointer;transition:.18s}",
".punch-design-option:hover{border-color:#efb58d;background:var(--orange-soft)}",
".punch-design-option[aria-pressed=true]{border-color:var(--orange);background:var(--orange-soft);color:var(--orange-deep);box-shadow:0 0 0 2px rgba(242,106,33,.09)}",
".punch-photo-option{width:82px;height:54px;padding:0;justify-content:center;border-radius:12px;background-size:cover;background-position:center;color:#fff;text-shadow:0 1px 5px rgba(0,0,0,.8);border:2px solid rgba(255,255,255,.85);box-shadow:0 2px 8px rgba(0,0,0,.12)}",
".punch-photo-option[aria-pressed=true]{border-color:var(--orange);outline:2px solid var(--orange);outline-offset:2px;color:#fff}",

".punch-upload{display:inline-flex;align-items:center;gap:8px;padding:9px 14px;border:1px dashed #d9b89f;border-radius:12px;background:var(--paper);color:var(--ink);font:600 .8rem var(--sans);cursor:pointer}",
".punch-upload input{display:none}",
".punch-share-card{background-size:cover;background-position:center}",
".punch-share-card.theme-banana{background:linear-gradient(135deg,#59420a,#e5a914 60%,#ffe58a)}",
".punch-share-card.theme-apple{background:linear-gradient(135deg,#521d1b,#c83f37 60%,#f59b83)}",
".punch-share-card.theme-plush{background:linear-gradient(135deg,#332342,#8662a8 58%,#e9b9d7)}",
".punch-share-card.theme-punch{background:linear-gradient(135deg,#21170f 0%,#613014 58%,#f26a21 130%)}",
".psc-pattern{position:absolute;z-index:0;right:34px;top:90px;font-size:150px;line-height:1;opacity:.16;filter:drop-shadow(0 8px 16px rgba(0,0,0,.1));pointer-events:none}",
"@media(max-width:560px){.punch-design-option{padding:7px 10px}.psc-pattern{right:12px;font-size:112px}}",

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
 '<section id="communityActivity" class="block rv community-feature"><div class="sec-head"><div><h2>'+tr("feedTitle")+'</h2><p class="sub">'+tr("feedSub")+'</p></div></div><div id="communityFeed" class="activity-feed"><div class="community-empty">'+tr("starting")+'</div></div></section>'
 );
}
const nav=document.querySelector("nav.main");
if(nav)nav.insertAdjacentHTML("beforeend",'<a href="#communityActivity">'+tr("feedTitle")+'</a>');
const cardDialog=document.createElement("dialog");
cardDialog.className="sheet punch-card-dialog";
cardDialog.id="punchCardDialog";
cardDialog.innerHTML='<div class="sheet-scroll"><div class="sh-head"><div class="sh-id"><div class="ad-confirm-kicker">PUNCH · HOLDER CARD</div><div class="sh-addr">'+tr("cardTitle")+'</div></div><button class="x" type="button" aria-label="Close">×</button></div><div class="sh-body"><div class="community-meta" id="communityCardMessage"></div><div class="community-result" id="communityCardResult"></div></div></div>';
document.body.appendChild(cardDialog);
cardDialog.querySelector(".x").addEventListener("click",()=>cardDialog.close());
function profileUrl(wallet){const u=new URL(window.location.href);u.searchParams.set("wallet",wallet);u.hash="";return u.toString();}
async function makeCardImage(holder){
 const canvas=document.createElement("canvas");canvas.width=1200;canvas.height=630;
 const ctx=canvas.getContext("2d"),design=currentDesign||{kind:"theme",value:"punch"};
 const themes={
  punch:{a:"#21170f",b:"#713815",c:"#f26a21",mark:"🥊"},
  banana:{a:"#59420a",b:"#e5a914",c:"#ffe58a",mark:"🍌"},
  apple:{a:"#521d1b",b:"#c83f37",c:"#f59b83",mark:"🍎"},
  plush:{a:"#332342",b:"#8662a8",c:"#e9b9d7",mark:"🧸"}
 };
 let backgroundDrawn=false;
 let source="";
 if(design.kind==="upload")source=design.value;
 else if(design.kind==="photo")source=document.querySelectorAll(".punch-slide")[Number(design.value)]?.src||"";
 if(source){
  try{
   const img=new Image();
   await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=source;});
   const scale=Math.max(1200/img.width,630/img.height),w=img.width*scale,h=img.height*scale;
   ctx.drawImage(img,(1200-w)/2,(630-h)/2,w,h);
   ctx.fillStyle="rgba(24,14,9,.58)";ctx.fillRect(0,0,1200,630);
   backgroundDrawn=true;
  }catch(e){backgroundDrawn=false;}
 }
 if(!backgroundDrawn){
  const theme=themes[design.value]||themes.punch;
  const grad=ctx.createLinearGradient(0,0,1200,630);
  grad.addColorStop(0,theme.a);grad.addColorStop(.58,theme.b);grad.addColorStop(1,theme.c);
  ctx.fillStyle=grad;ctx.fillRect(0,0,1200,630);
  ctx.globalAlpha=.18;ctx.font="220px Arial";ctx.fillText(theme.mark,910,245);ctx.globalAlpha=1;
 }
 ctx.fillStyle="rgba(255,255,255,.06)";ctx.beginPath();ctx.arc(1120,40,250,0,Math.PI*2);ctx.fill();
 ctx.strokeStyle="rgba(255,255,255,.15)";ctx.lineWidth=2;ctx.beginPath();ctx.arc(1120,40,190,0,Math.PI*2);ctx.stroke();
 const rr=(x,y,w,h,r,color)=>{ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.fill();};
 rr(54,52,1092,526,30,"rgba(255,255,255,.07)");
 ctx.fillStyle="#ffd9bd";ctx.font="700 24px Arial";ctx.fillText("PUNCH  ·  HOLDER CARD",88,112);
 ctx.fillStyle="#fff";ctx.font="800 68px Arial";ctx.fillText(emoji[holder.tier]||"🥊",88,218);
 ctx.font="800 58px Arial";ctx.fillText(tierName(holder.tier).toUpperCase()+" HOLDER",188,212);
 ctx.fillStyle="rgba(255,255,255,.76)";ctx.font="500 24px monospace";ctx.fillText(shortCard(holder.wallet),90,270);
 const valueUsd=Number(holder.balance||0)*Number(DATA?.meta?.priceUsd||0);
 const usdLabel=valueUsd<0.01&&valueUsd>0?"$"+valueUsd.toFixed(4):new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(valueUsd);
 const stats=[["PUNCH BALANCE",fmtCard(holder.balance) ],["VALUE (USD)",usdLabel],["HOLDER RANK","#"+holder.rank],["TIME HELD",durationCard(holder.hours)],["FIRST HELD",dateCard(holder.firstHeld)]];
 const pos=[[90,340],[455,340],[820,340],[90,455],[455,455]];
 stats.forEach((item,i)=>{const x=pos[i][0],y=pos[i][1];rr(x,y,320,88,15,"rgba(255,255,255,.11)");ctx.fillStyle="#ffd9bd";ctx.font="700 16px Arial";ctx.fillText(item[0],x+18,y+29);ctx.fillStyle="#fff";ctx.font="800 27px Arial";ctx.fillText(String(item[1]).slice(0,22),x+18,y+65);});
 ctx.fillStyle="rgba(255,255,255,.62)";ctx.font="500 17px Arial";ctx.fillText("COMMUNITY SNAPSHOT  ·  PUNCH",820,535);
 return new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
}
function renderCard(holder){
 currentCard=holder;
 const tier=Number.isInteger(holder.tier)?holder.tier:0;
 const valueUsd=Number(holder.balance||0)*Number(DATA?.meta?.priceUsd||0);
 const usdLabel=valueUsd<0.01&&valueUsd>0?"$"+valueUsd.toFixed(4):new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(valueUsd);
 const snapAt=typeof DATA!=="undefined"&&DATA.meta?dateCard(DATA.meta.updated):"";
 document.getElementById("communityCardMessage").textContent=tr("snapshot")+": "+snapAt;
 const stat=(label,value)=>'<div class="psc-stat"><small>'+label+'</small><strong>'+value+'</strong></div>';
 const photoButtons=[...document.querySelectorAll(".punch-slide")].map((img,i)=>'<button class="punch-design-option punch-photo-option" type="button" data-card-photo="'+i+'" aria-label="'+tr("photo")+" "+(i+1)+'" style="background-image:url('+img.src+')" aria-pressed="false">'+tr("photo")+" "+(i+1)+'</button>').join("");
 document.getElementById("communityCardResult").innerHTML=
 '<div class="punch-design-tools"><div class="punch-design-label">'+tr("background")+'</div><div class="punch-design-options">'+
 '<button class="punch-design-option" type="button" data-card-theme="punch" aria-pressed="true">🥊 Punch</button>'+
 '<button class="punch-design-option" type="button" data-card-theme="banana" aria-pressed="false">🍌 Banana</button>'+
 '<button class="punch-design-option" type="button" data-card-theme="apple" aria-pressed="false">🍎 Apple</button>'+
 '<button class="punch-design-option" type="button" data-card-theme="plush" aria-pressed="false">🧸 Plushie</button></div>'+
 '<div class="punch-design-label">'+tr("punchPhotos")+'</div><div class="punch-design-options">'+photoButtons+'</div>'+
 '<div class="punch-design-options"><label class="punch-upload">'+tr("uploadBackground")+'<input id="punchBackgroundUpload" type="file" accept="image/*"></label><span class="community-meta" id="punchUploadName">'+tr("chooseImage")+'</span></div></div>'+
 '<div class="punch-share-card theme-punch"><div class="psc-pattern">🥊</div><div class="psc-top"><span>'+tr("cardBrand")+'</span><span>'+emoji[tier]+'</span></div><div class="psc-tier"><span class="psc-emoji">'+emoji[tier]+'</span><span>'+escCard(tierName(tier))+' HOLDER</span></div><div class="psc-wallet">'+escCard(holder.wallet)+'</div><div class="psc-stats">'+
 stat(tr("balance"),fmtCard(holder.balance))+stat(tr("valueUsd"),usdLabel)+stat(tr("rank"),"#"+fmtCard(holder.rank))+stat(tr("held"),durationCard(holder.hours))+stat(tr("first"),dateCard(holder.firstHeld))+stat(tr("tier"),escCard(tierName(tier)))+
 '</div><div class="psc-foot"><span>'+tr("cardFooter")+'</span><span>'+escCard(snapAt)+'</span></div></div>'+
 '<div class="community-actions"><button class="btn orange" type="button" id="communityDownload">'+tr("download")+'</button><button class="btn" type="button" id="communityShare">'+tr("share")+'</button><button class="btn ghost" type="button" id="communityX">'+tr("x")+'</button><button class="btn ghost" type="button" id="communityTelegram">'+tr("telegram")+'</button></div>'; 
 const preview=document.querySelector("#communityCardResult .punch-share-card");
 const applyDesign=()=>{
  const theme=currentDesign.kind==="theme"?currentDesign.value:"custom";
  preview.className="punch-share-card"+(theme!=="custom"?" theme-"+theme:"");
  const pattern=preview.querySelector(".psc-pattern");
  if(currentDesign.kind==="theme")pattern.textContent=({punch:"🥊",banana:"🍌",apple:"🍎",plush:"🧸"})[currentDesign.value]||"🥊";
  else pattern.textContent="";
  if(currentDesign.kind==="upload")preview.style.backgroundImage="linear-gradient(rgba(24,14,9,.48),rgba(24,14,9,.58)),url('"+currentDesign.value+"')";
  else if(currentDesign.kind==="photo"){
   const src=document.querySelectorAll(".punch-slide")[Number(currentDesign.value)]?.src;
   preview.style.backgroundImage=src?"linear-gradient(rgba(24,14,9,.48),rgba(24,14,9,.58)),url('"+src+"')":"";
  }else preview.style.backgroundImage="";
  document.querySelectorAll("[data-card-theme],[data-card-photo]").forEach(btn=>{
   const active=btn.dataset.cardTheme===currentDesign.value&&currentDesign.kind==="theme"||
    btn.dataset.cardPhoto===String(currentDesign.value)&&currentDesign.kind==="photo";
   btn.setAttribute("aria-pressed",String(active));
  });
 };
 document.querySelectorAll("[data-card-theme]").forEach(btn=>btn.addEventListener("click",()=>{currentDesign={kind:"theme",value:btn.dataset.cardTheme};applyDesign();}));
 document.querySelectorAll("[data-card-photo]").forEach(btn=>btn.addEventListener("click",()=>{currentDesign={kind:"photo",value:btn.dataset.cardPhoto};applyDesign();}));
 document.getElementById("punchBackgroundUpload").addEventListener("change",e=>{
  const file=e.target.files?.[0];if(!file)return;
  if(!file.type.startsWith("image/"))return;
  if(file.size>8*1024*1024){document.getElementById("punchUploadName").textContent=tr("uploadTooLarge");return;}
  const reader=new FileReader();
  reader.onload=()=>{currentDesign={kind:"upload",value:String(reader.result)};document.getElementById("punchUploadName").textContent=file.name;applyDesign();};
  reader.readAsDataURL(file);
 });
 applyDesign();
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
 const address=String(wallet||"").trim();
 const holder=typeof DATA!=="undefined"&&DATA?DATA.holders.find(item=>item.wallet===address):null;
 const message=document.getElementById("communityCardMessage");
 if(!holder){currentCard=null;document.getElementById("communityCardResult").innerHTML='<div class="community-empty">'+tr("invalid")+'</div>';message.textContent="";if(!cardDialog.open)cardDialog.showModal();return;}
 renderCard(holder);
 if(!cardDialog.open)cardDialog.showModal();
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
 if(!autoOpened){const wallet=new URLSearchParams(window.location.search).get("wallet");if(wallet){autoOpened=true;lookupCard(wallet);}}
}
document.getElementById("sheetBody")?.addEventListener("click",e=>{const b=e.target.closest("[data-create-punch-card]");if(b&&typeof DATA!=="undefined"&&DATA)lookupCard(b.dataset.createPunchCard);});
if(typeof DATA!=="undefined"&&DATA)renderCommunity();
window.addEventListener("popstate",()=>{const wallet=new URLSearchParams(window.location.search).get("wallet");if(wallet)lookupCard(wallet);});
window.renderCommunity=renderCommunity;
})();