import json,glob,collections,re,statistics
ev=json.load(open('trade-attribution-wallet-candidate-evaluation.json'))
high={x['signature']:x for x in ev['transactions'] if x['confidence']=='high'}
mm=set(json.load(open('/home/claude/high_mismatch.json'))['mismatch'])
parsed={}
for f in sorted(glob.glob('trade-attribution-parsed-batch-*.json'))+['trade-attribution-parsed-diagnostics.json']:
    for tx in json.load(open(f)).get('transactions',[]):
        if tx['signature'] in high and tx['signature'] not in parsed: parsed[tx['signature']]=tx
K='4K3a2ucXiGvuMJMPNneRDyzmNp6i4RdzXJmBdWwGwPEh'
mw=collections.Counter(high[s]['suggestedWallet'] for s in mm); print('mismatch by wallet',mw.most_common(5))
k=[s for s,h in high.items() if h['suggestedWallet']==K]
ratios=[]; labs=collections.Counter()
for s in k:
    h=high[s]; tx=parsed[s]
    tot=max(int(t['amountRaw']) for t in h['punchTransfers'])
    mine=int(next(p['deltaRaw'] for p in h['participantEvidence'] if p['wallet']==K))
    ratios.append(mine/tot if tot else 0)
    labs[tuple(tx['swapInstructionLabels'])]+=1
print('K ratio of its delta to largest transfer: median %.5f max %.5f min %.5f'%(statistics.median(ratios),max(ratios),min(ratios)))
print(labs.most_common(5))
print('K roles', collections.Counter(tuple(r for r,c in (('signer',K in high[s]['signers']),('ata',K in high[s]['ataWallets']),('auth',K in high[s]['transferAuthorities'])) if c) for s in k))
# is K ever a signer anywhere / sample K's transfers
s=k[0]; print(json.dumps(high[s]['punchTransfers'],indent=0)[:900])
# agreement for rest
rest=[s for s in high if high[s]['suggestedWallet']!=K]
r=collections.Counter()
for s in rest:
    labs=parsed[s]['swapInstructionLabels']; d=high[s]['direction']
    ld={('buy' if 'Buy' in l else 'sell') for l in labs if 'Buy' in l or 'Sell' in l}
    r['none' if not ld else ('agree' if ld=={d} else 'DISAGREE')]+=1
print('excluding K:',dict(r), 'n',len(rest),'wallets',len({high[s]['suggestedWallet'] for s in rest}))
dis=[s for s in rest if (lambda ld:ld and ld!={high[s]['direction']})({('buy' if 'Buy' in l else 'sell') for l in parsed[s]['swapInstructionLabels'] if 'Buy' in l or 'Sell' in l})]
for s in dis[:5]: print(s[:20],high[s]['suggestedWallet'],high[s]['direction'],parsed[s]['swapInstructionLabels'],[ (c['programName']) for c in high[s]['programOrPdaCounterparties']])
# sells
for s,h in high.items():
    if h['direction']=='sell': print('SELL',s[:16],h['suggestedWallet'][:10],parsed[s]['swapInstructionLabels'],h['programOrPdaCounterparties'][0]['programName'])
