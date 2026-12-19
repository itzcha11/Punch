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
let currentCard=null,activityRequest=false,activityData=null,activityShown=10,autoOpened=false,currentDesign={kind:"theme",value:"punch"};
const style=document.createElement("style");
style.textContent=[
".community-feature{padding-top:72px}",
".punch-card-cta{display:inline-flex;align-items:center;gap:7px;width:auto;max-width:100%;margin-top:9px;padding:6px 9px;border:1px solid #ead9cc;border-radius:8px;background:rgba(255,255,255,.58);color:#99552f;text-align:left;cursor:pointer;transition:background .18s,border-color .18s,color .18s}",

".punch-card-cta:hover{background:#fff8f2;border-color:#dfb99f;color:#873708}",
".punch-card-cta:active{background:#ffefe3}",
".pcc-icon{display:grid;place-items:center;flex:none;width:18px;height:18px;border-radius:5px;background:#fff0e5;color:#bd6a35;font-size:.75rem}",
".pcc-copy{display:flex;align-items:center;min-width:0}",
".pcc-copy strong{font:650 .8rem var(--sans);letter-spacing:0}",
".pcc-copy small{display:none}",
".pcc-arrow{font-size:.85rem;color:#bd8058;transition:transform .18s}",
".punch-card-cta:hover .pcc-arrow{transform:translate(2px,-1px)}",
".sh-id{transform:translateY(4px)}",
".sh-addr{overflow-wrap:anywhere}",
".punch-card-cta:focus-visible{outline:2px solid var(--orange);outline-offset:3px}",,




".punch-card-dialog{width:min(760px,calc(100vw - 24px));max-height:94vh;background:#fffdf9}",
".punch-card-dialog .sheet-scroll{padding:0;max-height:94vh}",
".punch-card-dialog .sh-head{padding:15px 22px 12px;background:#fffdf9}",
".punch-card-dialog .sh-body{padding:4px 20px 20px;gap:12px}",
".punch-card-dialog .community-meta{margin:0 0 4px;font-size:.72rem}",
".punch-template-picker{display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;margin:0 0 12px}",
".punch-template-center{display:grid;justify-items:center;gap:2px;min-width:104px}",
".punch-template-count{font:700 .68rem var(--sans);color:var(--muted);letter-spacing:.08em}",
".punch-template-name{font:800 1rem var(--display);color:var(--ink)}",
".punch-template-arrow{width:38px;height:38px;border:1px solid #ead9cc;border-radius:50%;background:#fff;color:#9b542d;font-size:1.55rem;line-height:1;cursor:pointer;transition:.18s}",
".punch-template-arrow:hover{background:#fff0e4;border-color:#e9a879;transform:scale(1.06)}",
".punch-random,.punch-upload-button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:8px 12px;border:1px solid #ead9cc;border-radius:999px;background:#fff;color:#87502f;font:700 .75rem var(--sans);cursor:pointer;transition:.18s}",
".punch-random:hover,.punch-upload-button:hover{background:#fff0e4;border-color:#e9a879}",
".punch-upload-button input{display:none}",
".punch-share-card{position:relative;isolation:isolate;overflow:hidden;width:100%;aspect-ratio:1200/630;min-height:0;padding:clamp(12px,2.5vw,26px);border-radius:18px;background:#fffdf9;background-size:cover;background-position:center;box-shadow:0 10px 28px rgba(70,45,27,.12);color:#30261f}",
".psc-pattern{position:absolute;z-index:0;inset:0;display:grid;grid-template-columns:repeat(7,1fr);grid-template-rows:repeat(5,1fr);align-items:center;justify-items:center;overflow:hidden;pointer-events:none}",
".psc-pattern span{font-size:clamp(16px,2.5vw,30px);opacity:.48;transform:rotate(var(--tilt, -12deg));filter:drop-shadow(0 1px 1px rgba(80,50,20,.12))}",
".psc-pattern span:nth-child(3n){--tilt:12deg;opacity:.4}",
".psc-pattern span:nth-child(4n){--tilt:-5deg;opacity:.52}",
".psc-content{position:relative;z-index:1;height:100%;display:flex;flex-direction:column;justify-content:center}",
".psc-top{display:flex;justify-content:space-between;gap:10px;align-items:center;font:800 clamp(7px,1.15vw,13px) var(--sans);letter-spacing:.13em;color:#b56a3d}",
".psc-tier{display:flex;align-items:center;gap:9px;margin:clamp(7px,1.6vw,18px) 0 5px;font:800 clamp(15px,3vw,30px)/1.1 var(--display);color:#30261f}",
".psc-tier .psc-emoji{font-size:clamp(22px,4vw,42px)}",
".psc-wallet{font:500 clamp(7px,1.2vw,12px) var(--mono);overflow-wrap:anywhere;color:#806e60}",
".psc-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(5px,1vw,10px);margin-top:clamp(8px,1.5vw,16px)}",
".psc-stat{padding:clamp(5px,1.1vw,11px);border:1px solid rgba(170,120,80,.16);background:rgba(255,255,255,.83);border-radius:10px;min-width:0}",
".psc-stat small{display:block;color:#a56c4a;font:700 clamp(5px,.8vw,9px) var(--sans);letter-spacing:.06em;text-transform:uppercase}",
".psc-stat strong{display:block;margin-top:3px;font:800 clamp(9px,1.5vw,16px) var(--display);color:#34271e;overflow-wrap:anywhere}",
".psc-foot{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:clamp(7px,1.2vw,12px);padding-top:7px;border-top:1px solid rgba(170,120,80,.2);font-size:clamp(5px,.8vw,9px);color:#927b69}",
".punch-share-card.template-brand{color:#fff;background:linear-gradient(125deg,#21170f 0%,#613014 58%,#f26a21 130%)}",
".punch-share-card{border:5px solid rgba(255,255,255,.92);outline:1px solid rgba(105,66,39,.2);box-shadow:0 16px 34px rgba(64,38,20,.22),inset 0 0 0 1px rgba(105,66,39,.12)}",
".punch-share-card.template-pattern{color:#30261f;background:#fff4e8;border:1px solid #efd8c4}",
".punch-share-card.template-pattern .psc-top{color:#9b542d}",
".punch-share-card.template-pattern .psc-tier{color:#30261f}",
".punch-share-card.template-pattern .psc-wallet{color:#725d4d}",
".punch-share-card.template-pattern .psc-foot{color:#806e60;border-color:rgba(155,84,45,.2)}",
".punch-share-card.template-pattern .psc-stat{background:rgba(255,255,255,.72);border-color:rgba(155,84,45,.2)}",
".punch-share-card.template-pattern .psc-stat{background:rgba(255,255,255,.94);border-color:rgba(132,70,31,.28)}",
".punch-share-card.template-pattern .psc-stat small{color:#713a1c;font-weight:800}",
".punch-share-card.template-pattern .psc-stat strong{color:#24180f;font-weight:900}",
".punch-share-card.template-pattern .psc-wallet{color:#503522;font-weight:700}",
".punch-share-card.template-pattern .psc-tier{color:#24180f}",
".punch-share-card.template-pattern .psc-top{color:#713a1c;font-weight:900}",
".punch-share-card.template-pattern .psc-foot{color:#503522;font-weight:700}",
".punch-share-card.template-pattern .psc-stat small{color:#9b542d}",
".punch-share-card.template-pattern .psc-stat strong{color:#30261f}",
".punch-share-card.template-brand .psc-top{color:#ffd9bd}",
".punch-share-card.template-brand .psc-tier{color:#fff}",
".punch-share-card.template-brand .psc-wallet{color:rgba(255,255,255,.78)}",
".punch-share-card.template-brand .psc-foot{color:rgba(255,255,255,.7)}",
".punch-share-card.template-brand .psc-stat{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.17)}",
".punch-share-card.template-brand .psc-stat small{color:#ffd9bd}",
".punch-share-card.template-brand .psc-stat strong{color:#fff}",
".punch-share-card.template-custom{color:#fff}",
".punch-share-card.template-custom .psc-top,.punch-share-card.template-custom .psc-tier,.punch-share-card.template-custom .psc-wallet,.punch-share-card.template-custom .psc-foot{color:#fff}",
".punch-share-card.template-custom .psc-stat{background:rgba(20,15,12,.4);border-color:rgba(255,255,255,.2)}",
".punch-share-card.template-custom .psc-stat small{color:#ffe0c8}",
".punch-share-card.template-custom .psc-stat strong{color:#fff}",
".community-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}",
".community-actions .btn{font-size:.8rem;padding:9px 13px}",
"@media(max-width:560px){.punch-card-dialog .sh-body{padding:4px 12px 16px}.punch-template-picker{gap:7px}.punch-template-arrow{width:34px;height:34px}.punch-random,.punch-upload-button{font-size:.7rem;padding:7px 10px}.punch-share-card{border-radius:12px}.psc-stats{gap:4px}.psc-stat{border-radius:7px}}",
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
".community-feed-more{display:block;margin:14px auto 0}",
"@media(max-width:760px){.community-card-layout{grid-template-columns:1fr}.psc-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.activity-item{grid-template-columns:38px minmax(0,1fr)}.activity-time{grid-column:2}}"
].join("\n");
document.head.appendChild(style);
const board=document.getElementById("board");
if(board){
 board.insertAdjacentHTML("afterend",
 '<section id="communityActivity" class="block rv community-feature"><div class="sec-head"><div><h2>'+tr("feedTitle")+'</h2><p class="sub">'+tr("feedSub")+'</p></div></div><div id="communityFeed" class="activity-feed"><div class="community-empty">'+tr("starting")+'</div></div><button id="communityFeedMore" class="btn ghost more" type="button" hidden>Show more</button></section>'
 );
}
const nav=document.querySelector("nav.main");
if(nav)nav.insertAdjacentHTML("beforeend",'<a href="#communityActivity">'+tr("feedTitle")+'</a><a href="community-submissions.html">Community Submissions</a>');
const cardDialog=document.createElement("dialog");
cardDialog.className="sheet punch-card-dialog";
cardDialog.id="punchCardDialog";
cardDialog.innerHTML='<div class="sheet-scroll"><div class="sh-head"><div class="sh-id"><div class="ad-confirm-kicker">PUNCH · HOLDER CARD</div><div class="sh-addr">'+tr("cardTitle")+'</div></div><button class="x" type="button" aria-label="Close">×</button></div><div class="sh-body"><div class="community-meta" id="communityCardMessage"></div><div class="community-result" id="communityCardResult"></div></div></div>';
document.body.appendChild(cardDialog);
cardDialog.querySelector(".x").addEventListener("click",()=>cardDialog.close());
function profileUrl(wallet){const u=new URL(window.location.href);u.searchParams.set("wallet",wallet);u.hash="";return u.toString();}
const tierIndex=holder=>{
 const raw=holder?.tier;
 if(Number.isInteger(raw))return Math.max(0,Math.min(3,raw));
 return ({Leaf:0,Banana:1,Plush:2,Apple:3,Diamond:3}[String(raw)]??0);
};
let cardTemplates=[],currentTemplateIndex=0;
const patternTemplates=[
 {kind:"brand",value:"punch",label:"Punch"},
 {kind:"pattern",value:"money",label:"Money",emoji:"💰"},
 {kind:"pattern",value:"apple",label:"Apple",emoji:"🍎"},
 {kind:"pattern",value:"monkey",label:"Monkey",emoji:"🐒"},
 {kind:"pattern",value:"branch",label:"Branch",emoji:"🌿"}
];
function buildTemplates(){return [...patternTemplates];}
const patternPositions=Array.from({length:35},(_,i)=>({x:((i%7)+.5)/7,y:(Math.floor(i/7)+.5)/5}));
async function makeCardImage(holder){
 const canvas=document.createElement("canvas");canvas.width=1320;canvas.height=750;
 const ctx=canvas.getContext("2d");
 const design=cardTemplates[currentTemplateIndex]||patternTemplates[0];
 const isUpload=design.kind==="upload",brand=design.kind==="brand";
 // Leave the canvas outside the card transparent in the downloaded PNG.
 ctx.save();ctx.shadowColor="rgba(48,29,17,.28)";ctx.shadowBlur=30;ctx.shadowOffsetY=16;
 ctx.fillStyle="#fff";ctx.beginPath();ctx.roundRect(48,48,1224,654,28);ctx.fill();ctx.restore();
 ctx.save();ctx.translate(60,60);ctx.beginPath();ctx.roundRect(0,0,1200,630,24);ctx.clip();
 if(isUpload){
  try{const img=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src=design.value;});const scale=Math.max(1200/img.width,630/img.height),w=img.width*scale,h=img.height*scale;ctx.drawImage(img,(1200-w)/2,(630-h)/2,w,h);ctx.fillStyle="rgba(20,15,12,.58)";ctx.fillRect(0,0,1200,630);}catch(e){ctx.fillStyle="#21170f";ctx.fillRect(0,0,1200,630);}
 }else if(brand){
  const grad=ctx.createLinearGradient(0,0,1200,630);grad.addColorStop(0,"#21170f");grad.addColorStop(.58,"#613014");grad.addColorStop(1,"#f26a21");ctx.fillStyle=grad;ctx.fillRect(0,0,1200,630);
  ctx.strokeStyle="rgba(255,255,255,.13)";ctx.lineWidth=2;[190,250,310].forEach(radius=>{ctx.beginPath();ctx.arc(1120,48,radius,0,Math.PI*2);ctx.stroke();});
 }else{
  ctx.fillStyle="#fff0df";ctx.fillRect(0,0,1200,630);
  const mark=design.emoji||"✨";ctx.save();ctx.globalAlpha=.52;ctx.textAlign="center";ctx.textBaseline="middle";ctx.font='46px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
  patternPositions.forEach((p,i)=>{ctx.save();ctx.translate(p.x*1200,p.y*630);ctx.rotate((i%2?1:-1)*.18);ctx.fillText(mark,0,0);ctx.restore();});ctx.restore();
 }
 const tier=tierIndex(holder),tierEmoji=emoji[tier],tierTitle=tierName(tier).toUpperCase()+" HOLDER";
 const ink=brand||isUpload?"#fff":"#302219",muted=brand||isUpload?"rgba(255,255,255,.88)":"#60452f",accent=brand||isUpload?"#ffe0c8":"#85451f";
 const roundRect=(x,y,w,h,r,fill,stroke)=>{ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke();}};
 ctx.fillStyle=accent;ctx.font='800 22px Arial,sans-serif';ctx.textBaseline="alphabetic";ctx.fillText("PUNCH  ·  HOLDER CARD",62,67);
 ctx.fillStyle=ink;ctx.font='800 50px Arial,sans-serif';ctx.fillText(tierEmoji+"  "+tierTitle,62,132);
 ctx.fillStyle=muted;ctx.font='500 20px monospace';ctx.fillText(holder.wallet,64,169);
 const valueUsd=Number(holder.balance||0)*Number(DATA?.meta?.priceUsd||0);
 const usdLabel=valueUsd<.01&&valueUsd>0?"$"+valueUsd.toFixed(4):new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(valueUsd);
 const snapAt=typeof DATA!=="undefined"&&DATA.meta?dateCard(DATA.meta.updated):"";
 const stats=[["PUNCH BALANCE",fmtCard(holder.balance)],["VALUE (USD)",usdLabel],["HOLDER RANK","#"+fmtCard(holder.rank)],["TIME HELD",durationCard(holder.hours)],["FIRST HELD",dateCard(holder.firstHeld)],["TIER",tierName(tier)]];
 const xs=[62,448,834],ys=[204,365],w=354,h=132;
 stats.forEach((item,i)=>{const x=xs[i%3],y=ys[Math.floor(i/3)];roundRect(x,y,w,h,17,brand||isUpload?"rgba(20,15,12,.43)":"rgba(255,255,255,.94)",brand||isUpload?"rgba(255,255,255,.34)":"rgba(139,82,43,.32)");ctx.fillStyle=accent;ctx.font='800 17px Arial,sans-serif';ctx.fillText(item[0],x+20,y+39);ctx.fillStyle=ink;let size=32;ctx.font='800 '+size+'px Arial,sans-serif';while(ctx.measureText(String(item[1])).width>w-40&&size>21){size-=1;ctx.font='800 '+size+'px Arial,sans-serif';}ctx.fillText(String(item[1]),x+20,y+87);});
 ctx.fillStyle=muted;ctx.font='600 15px Arial,sans-serif';ctx.fillText("COMMUNITY SNAPSHOT  ·  PUNCH",62,550);
 ctx.textAlign="right";ctx.fillText(snapAt,1138,550);ctx.textAlign="left";
 ctx.restore();
 ctx.beginPath();ctx.roundRect(60,60,1200,630,24);ctx.strokeStyle=brand||isUpload?"rgba(255,255,255,.82)":"#d6b99f";ctx.lineWidth=5;ctx.stroke();
 ctx.beginPath();ctx.roundRect(52,52,1216,646,30);ctx.strokeStyle="rgba(105,66,39,.22)";ctx.lineWidth=2;ctx.stroke();
 return new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
}
function renderCard(holder){
 currentCard=holder;
 cardTemplates=buildTemplates();
 currentTemplateIndex=0;
 const tier=tierIndex(holder);
 const valueUsd=Number(holder.balance||0)*Number(DATA?.meta?.priceUsd||0);
 const usdLabel=valueUsd<.01&&valueUsd>0?"$"+valueUsd.toFixed(4):new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(valueUsd);
 const snapAt=typeof DATA!=="undefined"&&DATA.meta?dateCard(DATA.meta.updated):"";
 document.getElementById("communityCardMessage").textContent=tr("snapshot")+": "+snapAt;
 const stat=(label,value)=>'<div class="psc-stat"><small>'+label+'</small><strong>'+value+'</strong></div>';
 document.getElementById("communityCardResult").innerHTML=
 '<div class="punch-template-picker">'+
 '<button class="punch-template-arrow" type="button" id="punchTemplatePrev" aria-label="Previous template">‹</button>'+
 '<div class="punch-template-center"><div class="punch-template-count" id="punchTemplateCount">1 / '+cardTemplates.length+'</div><div class="punch-template-name" id="punchTemplateName">Banana</div></div>'+
 '<button class="punch-template-arrow" type="button" id="punchTemplateNext" aria-label="Next template">›</button>'+
 '<button class="punch-random" type="button" id="punchTemplateRandom">✦ Randomise</button>'+
 '<label class="punch-upload-button">＋ Upload background<input id="punchBackgroundUpload" type="file" accept="image/*"></label>'+
 '</div>'+
 '<div class="punch-share-card"><div class="psc-pattern" aria-hidden="true"></div><div class="psc-content"><div class="psc-top"><span>'+tr("cardBrand")+'</span><span>'+emoji[tier]+'</span></div><div class="psc-tier"><span class="psc-emoji">'+emoji[tier]+'</span><span>'+escCard(tierName(tier))+' HOLDER</span></div><div class="psc-wallet">'+escCard(holder.wallet)+'</div><div class="psc-stats">'+
 stat(tr("balance"),fmtCard(holder.balance))+stat(tr("valueUsd"),usdLabel)+stat(tr("rank"),"#"+fmtCard(holder.rank))+stat(tr("held"),durationCard(holder.hours))+stat(tr("first"),dateCard(holder.firstHeld))+stat(tr("tier"),escCard(tierName(tier)))+
 '</div><div class="psc-foot"><span>'+tr("cardFooter")+'</span><span>'+escCard(snapAt)+'</span></div></div></div>'+
 '<div class="community-actions"><button class="btn orange" type="button" id="communityDownload">'+tr("download")+'</button><button class="btn" type="button" id="communityShare">'+tr("share")+'</button><button class="btn ghost" type="button" id="communityX">'+tr("x")+'</button><button class="btn ghost" type="button" id="communityTelegram">'+tr("telegram")+'</button></div>';
 const result=document.getElementById("communityCardResult");
 const preview=result.querySelector(".punch-share-card");
 const pattern=preview.querySelector(".psc-pattern");
 const applyTemplate=()=>{
  const design=cardTemplates[currentTemplateIndex]||patternTemplates[0];
  const custom=design.kind==="upload",brand=design.kind==="brand",patternDesign=design.kind==="pattern";
  preview.classList.toggle("template-brand",brand);
  preview.classList.toggle("template-pattern",patternDesign);
  preview.classList.toggle("template-custom",custom);
  preview.style.backgroundColor=brand||custom?"#21170f":"#fff4e8";
  preview.style.backgroundImage=brand?"linear-gradient(125deg,#21170f 0%,#613014 58%,#f26a21 130%)":custom?"linear-gradient(rgba(20,15,12,.48),rgba(20,15,12,.48)),url('"+design.value+"')":"none";
  pattern.innerHTML=design.kind==="pattern"?Array.from({length:35},(_,i)=>'<span>'+escCard(design.emoji)+'</span>').join(""):"";
  document.getElementById("punchTemplateCount").textContent=(currentTemplateIndex+1)+" / "+cardTemplates.length;
  document.getElementById("punchTemplateName").textContent=design.label;
 };
 const moveTemplate=delta=>{currentTemplateIndex=(currentTemplateIndex+delta+cardTemplates.length)%cardTemplates.length;applyTemplate();};
 document.getElementById("punchTemplatePrev").addEventListener("click",()=>moveTemplate(-1));
 document.getElementById("punchTemplateNext").addEventListener("click",()=>moveTemplate(1));
 document.getElementById("punchTemplateRandom").addEventListener("click",()=>{
  if(cardTemplates.length<2)return;
  let next=currentTemplateIndex;
  while(next===currentTemplateIndex)next=Math.floor(Math.random()*cardTemplates.length);
  currentTemplateIndex=next;applyTemplate();
 });
 document.getElementById("punchBackgroundUpload").addEventListener("change",e=>{
  const file=e.target.files?.[0];if(!file)return;
  if(!file.type.startsWith("image/"))return;
  if(file.size>8*1024*1024){document.getElementById("communityCardMessage").textContent=tr("uploadTooLarge");return;}
  const reader=new FileReader();
  reader.onload=()=>{cardTemplates.push({kind:"upload",value:String(reader.result),label:file.name||"Your background"});currentTemplateIndex=cardTemplates.length-1;applyTemplate();};
  reader.readAsDataURL(file);
 });
 applyTemplate();
 document.getElementById("communityDownload").addEventListener("click",async()=>{const blob=await makeCardImage(holder);if(!blob)return;const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="punch-holder-"+holder.wallet.slice(0,6)+".png";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);});
 document.getElementById("communityShare").addEventListener("click",async()=>{
  const url=profileUrl(holder.wallet);
  try{const blob=await makeCardImage(holder);const file=blob?new File([blob],"punch-holder-card.png",{type:"image/png"}):null;
   if(file&&navigator.share&&navigator.canShare&&navigator.canShare({files:[file]}))await navigator.share({files:[file],title:"Punch Holder Card",text:words.en.shareText.replace("{tier}",tierName(tier))+" "+url});
   else if(navigator.share)await navigator.share({title:"Punch Holder Card",text:words.en.shareText.replace("{tier}",tierName(tier)),url});
   else{await navigator.clipboard.writeText(url);document.getElementById("communityCardMessage").textContent=tr("linkCopied");}
  }catch(e){if(e.name!=="AbortError")document.getElementById("communityCardMessage").textContent=tr("copyFailed");}
 });
 document.getElementById("communityX").addEventListener("click",async()=>{
  const txt=words.en.shareText.replace("{tier}",tierName(tier));
  const compose="https://twitter.com/intent/tweet?text="+encodeURIComponent(txt);
  // Use the native app share sheet on phones only. On desktop, go straight to X.
  const isMobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  let canShareFile=false;
  if(isMobile){
   try{const probe=new File([new Blob([""])],"probe.png",{type:"image/png"});canShareFile=!!navigator.share&&!!navigator.canShare&&navigator.canShare({files:[probe]});}catch(e){}
  }
  let xWindow=null;
  if(!canShareFile){xWindow=window.open(compose,"_blank");if(xWindow)xWindow.opener=null;}
  try{
   const blob=await makeCardImage(holder);
   if(!blob)throw new Error("Could not create card image");
   const file=new File([blob],"punch-holder-"+holder.wallet.slice(0,6)+".png",{type:"image/png"});
   if(canShareFile){
    await navigator.share({files:[file],title:"Punch Holder Card",text:txt});
    document.getElementById("communityCardMessage").textContent="Choose X in the share sheet to post the card image.";
   }else{
    const imageUrl=URL.createObjectURL(blob),download=document.createElement("a");
    download.href=imageUrl;download.download="punch-holder-"+holder.wallet.slice(0,6)+".png";document.body.appendChild(download);download.click();download.remove();
    setTimeout(()=>URL.revokeObjectURL(imageUrl),30000);
    document.getElementById("communityCardMessage").textContent=xWindow?"Card image downloaded. Attach it to the X post in the new tab.":"Card image downloaded. Allow pop-ups to open X, then attach the image.";
   }
  }catch(e){
   if(e.name!=="AbortError")document.getElementById("communityCardMessage").textContent="The card could not be shared automatically. Use Download image and attach it to your X post.";
  }
 });
 document.getElementById("communityTelegram").addEventListener("click",async()=>{
  const url=profileUrl(holder.wallet),txt=words.en.shareText.replace("{tier}",tierName(tier));
  const shareUrl="https://t.me/share/url?url="+encodeURIComponent(url)+"&text="+encodeURIComponent(txt);
  const isMobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  let canShareFile=false;
  if(isMobile){
   try{const probe=new File([new Blob([""])],"probe.png",{type:"image/png"});canShareFile=!!navigator.share&&!!navigator.canShare&&navigator.canShare({files:[probe]});}catch(e){}
  }
  let telegramWindow=null;
  if(!canShareFile){telegramWindow=window.open(shareUrl,"_blank");if(telegramWindow)telegramWindow.opener=null;}
  try{
   const blob=await makeCardImage(holder);
   if(!blob)throw new Error("Could not create card image");
   const file=new File([blob],"punch-holder-"+holder.wallet.slice(0,6)+".png",{type:"image/png"});
   if(canShareFile){
    await navigator.share({files:[file],title:"Punch Holder Card",text:txt+" "+url});
    document.getElementById("communityCardMessage").textContent="Choose Telegram in the share sheet to send the card image.";
   }else{
    const imageUrl=URL.createObjectURL(blob),download=document.createElement("a");
    download.href=imageUrl;download.download="punch-holder-"+holder.wallet.slice(0,6)+".png";document.body.appendChild(download);download.click();download.remove();
    setTimeout(()=>URL.revokeObjectURL(imageUrl),30000);
    document.getElementById("communityCardMessage").textContent=telegramWindow?"Card image downloaded. Attach it to your Telegram message in the new tab.":"Card image downloaded. Allow pop-ups to open Telegram, then attach the image.";
   }
  }catch(e){
   if(e.name!=="AbortError")document.getElementById("communityCardMessage").textContent="The card could not be shared automatically. Use Download image and attach it to your Telegram message.";
  }
 });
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
 const el=document.getElementById("communityFeed"),more=document.getElementById("communityFeedMore");if(!el)return;
 if(!activityData||activityData.meta?.initialized===false){el.innerHTML='<div class="community-empty">'+tr("starting")+'</div>';if(more)more.hidden=true;return;}
 const events=Array.isArray(activityData.events)?activityData.events:[];
 if(!events.length){const since=activityData.meta?.baselineAt&&Number.isFinite(Date.parse(activityData.meta.baselineAt))?new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(activityData.meta.baselineAt))+" GMT":"";el.innerHTML='<div class="community-empty">Tracking is live'+(since?" · started "+escCard(since):"")+'. No new milestones have been detected yet. New holders, returns, tier milestones and ranking entries will appear here after a qualifying change.</div>';if(more)more.hidden=true;return;}
 const icons={new_holder:"🌱",returned:"↩️",diamond:"💎",seven_day:"🗓️",top_100:"🏆",top_20:"🔥"};
 const timeLabel=iso=>iso&&Number.isFinite(Date.parse(iso))?new Intl.DateTimeFormat(typeof lang!=="undefined"&&lang==="ja"?"ja-JP":"en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(iso))+" GMT":"";
 el.innerHTML=events.slice(0,activityShown).map(event=>{
  const wallet=String(event.wallet||""),suffix=event.type==="top_100"||event.type==="top_20"?" · #"+event.rank:"";
  let milestoneAt=event.at;
  if(event.type==="new_holder"&&event.firstHeld)milestoneAt=event.firstHeld;
  if(event.type==="diamond"&&event.firstHeld){const heldAt=Date.parse(event.firstHeld);if(Number.isFinite(heldAt))milestoneAt=new Date(heldAt+72*60*60*1000).toISOString();}
  return '<div class="activity-item"><div class="activity-icon">'+(icons[event.type]||"✨")+'</div><div class="activity-copy"><a href="#" data-wallet-profile="'+escCard(wallet)+'">'+escCard(shortCard(wallet))+'</a> '+tr(event.type)+suffix+'</div><div class="activity-time">'+escCard(timeLabel(milestoneAt))+'</div></div>';
 }).join("");
 if(more){more.hidden=events.length<=activityShown;more.textContent="Show more";}
}
function renderCommunity(){
 if(typeof DATA==="undefined"||!DATA)return;
 if(currentCard){const fresh=DATA.holders.find(holder=>holder.wallet===currentCard.wallet);if(fresh)renderCard(fresh);}
 renderFeed();
 if(!activityRequest){activityRequest=true;fetch("activity.json?t="+Date.now(),{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>{activityData=d;}).catch(()=>{activityData=null;}).finally(()=>{activityRequest=false;renderFeed();});}
 if(!autoOpened){const wallet=new URLSearchParams(window.location.search).get("wallet");if(wallet){autoOpened=true;lookupCard(wallet);}}
}
document.getElementById("communityFeedMore")?.addEventListener("click",()=>{activityShown+=10;renderFeed();});
document.getElementById("communityFeed")?.addEventListener("click",e=>{const a=e.target.closest("[data-wallet-profile]");if(!a)return;e.preventDefault();const wallet=a.dataset.walletProfile;if(typeof window.openSheet==="function")window.openSheet(wallet);});
document.getElementById("sheetBody")?.addEventListener("click",e=>{const b=e.target.closest("[data-create-punch-card]");if(b&&typeof DATA!=="undefined"&&DATA)lookupCard(b.dataset.createPunchCard);});
if(typeof DATA!=="undefined"&&DATA)renderCommunity();
window.addEventListener("popstate",()=>{const wallet=new URLSearchParams(window.location.search).get("wallet");if(wallet)lookupCard(wallet);});
window.renderCommunity=renderCommunity;
})();