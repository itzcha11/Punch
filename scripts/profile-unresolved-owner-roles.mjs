import fs from "node:fs";
const MINT="DYxN4rtm6pdVpW523M2Pn9Ero3Rm6Wu3ciN49BcRpump";
const d=JSON.parse(fs.readFileSync("trade-attribution-parsed-diagnostics.json","utf8"));
if(d.version!==1||d.mint!==MINT||!Array.isArray(d.transactions))throw new Error("Parsed diagnostics input mismatch");
const m=new Map(),pairs=new Map(),labels=new Map();let inspected=0,signerOverlapTx=0,ataOverlapTx=0;
const get=(map,key,make)=>{if(!map.has(key))map.set(key,make());return map.get(key)};
for(const tx of d.transactions){if(!tx.signature)continue;inspected++;
 const ds=(tx.ownerDeltas||[]).filter(x=>BigInt(x.deltaRaw)!==0n),signers=new Set(tx.signers||[]);
 const ix=[...(tx.instructions||[]),...(tx.innerInstructions||[]).flatMap(g=>g.instructions||[])];
 const atas=new Set(ix.filter(x=>x.program==="spl-associated-token-account"&&/^(create|createIdempotent)$/.test(x.parsed?.type||"")).map(x=>x.parsed?.info?.wallet).filter(Boolean));
 let sh=false,ah=false;
 for(const x of ds){const s=get(m,x.owner,()=>({owner:x.owner,transactions:0,positive:0,negative:0,signerOverlap:0,ataOverlap:0,labels:{},examples:[]}));
 s.transactions++;if(BigInt(x.deltaRaw)>0n)s.positive++;else s.negative++;if(signers.has(x.owner)){s.signerOverlap++;sh=true}if(atas.has(x.owner)){s.ataOverlap++;ah=true}
 for(const l of tx.swapInstructionLabels||[])s.labels[l]=(s.labels[l]||0)+1;if(s.examples.length<5)s.examples.push(tx.signature)}
 if(sh)signerOverlapTx++;if(ah)ataOverlapTx++;
 const os=ds.map(x=>x.owner).sort();if(os.length>1){const p=get(pairs,os.join("|"),()=>({owners:os,transactions:0,examples:[]}));p.transactions++;if(p.examples.length<5)p.examples.push(tx.signature)}
 for(const l of tx.swapInstructionLabels||[])labels.set(l,(labels.get(l)||0)+1);
}
const owners=[...m.values()].sort((a,b)=>b.transactions-a.transactions),ps=[...pairs.values()].sort((a,b)=>b.transactions-a.transactions);
const report={version:1,mint:MINT,createdAt:new Date().toISOString(),source:{diagnosticTransactions:d.source?.transactions,unresolved:d.source?.unresolved,selected:d.selected,found:d.found,missing:d.missing,inspected,signerOverlapTx,ataOverlapTx},summary:{uniqueChangedOwners:owners.length,ownerPairs:ps.length,labels:Object.fromEntries([...labels].sort((a,b)=>b[1]-a[1]))},topChangedOwners:owners.slice(0,250),topOwnerPairs:ps.slice(0,250)};
fs.writeFileSync("trade-attribution-owner-role-profile.json",JSON.stringify(report));
console.log(JSON.stringify({source:report.source,summary:report.summary,topOwners:owners.slice(0,20).map(x=>({owner:x.owner,transactions:x.transactions,positive:x.positive,negative:x.negative,signerOverlap:x.signerOverlap,ataOverlap:x.ataOverlap}))},null,2));
