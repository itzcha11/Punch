import json,glob,collections,re
ev=json.load(open('trade-attribution-wallet-candidate-evaluation.json'))
high={x['signature']:x for x in ev['transactions'] if x['confidence']=='high'}
parsed={}
for f in sorted(glob.glob('trade-attribution-parsed-batch-*.json'))+['trade-attribution-parsed-diagnostics.json']:
    d=json.load(open(f))
    for tx in d.get('transactions',[]):
        s=tx.get('signature')
        if s in high and s not in parsed: parsed[s]=tx
print('high',len(high),'with raw evidence',len(parsed))
res=collections.Counter(); fam=collections.Counter(); bad=[]; wal=collections.Counter(); role=collections.Counter()
for s,h in high.items():
    tx=parsed.get(s)
    if not tx: res['no-raw']+=1; continue
    w=h['suggestedWallet']; dirn=h['direction']
    pre=collections.Counter(); post=collections.Counter()
    for b in tx['prePunchBalances']: pre[b['owner']]+=int(b['amount'])
    for b in tx['postPunchBalances']: post[b['owner']]+=int(b['amount'])
    delta={o:post[o]-pre[o] for o in set(pre)|set(post) if post[o]!=pre[o]}
    d=delta.get(w,0)
    ok_sign=(d>0 and dirn=='buy') or (d<0 and dirn=='sell')
    labels=tx.get('swapInstructionLabels') or []
    lab_dir=set()
    for l in labels:
        if re.search(r'Buy',l): lab_dir.add('buy')
        if re.search(r'Sell',l): lab_dir.add('sell')
    lab_ok = (not lab_dir) or lab_dir=={dirn}
    others=[o for o,v in delta.items() if o!=w]
    # transfer amount match
    amt=abs(d)
    tr=[int(t['amountRaw']) for t in h['punchTransfers']]
    amt_ok = amt in tr or amt==sum(tr)
    res['sign_ok' if ok_sign else 'SIGN_MISMATCH']+=1
    res['label_ok' if lab_ok else 'LABEL_MISMATCH']+=1
    res['label_none' if not lab_dir else 'label_present']+=1
    res['amount_ok' if amt_ok else 'AMOUNT_MISMATCH']+=1
    if not (ok_sign and lab_ok and amt_ok): bad.append((s,w,dirn,d,labels))
    fam[tuple(sorted(l for l in labels))]+=1
    wal[w]+=1
    r=[]
    if w in h['signers']: r.append('signer')
    if w in h['ataWallets']: r.append('ata')
    if w in h['transferAuthorities']: r.append('authority')
    role[tuple(r) or ('owner-only',)]+=1
    res['only_one_nonpool_change' if all(o in [c['address'] for c in h['programOrPdaCounterparties']] for o in others) else 'OTHER_OWNER_CHANGED']+=1
print(dict(res))
print('wallet roles',dict(role))
print('distinct wallets',len(wal),'top',wal.most_common(6))
print('top families'); [print(v,k) for k,v in fam.most_common(12)]
print('mismatches',len(bad)); [print(b) for b in bad[:8]]
json.dump({'mismatch':[b[0] for b in bad]},open('/home/claude/high_mismatch.json','w'))
