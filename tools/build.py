import json,re,collections
d=json.load(open('/tmp/ev/data/raw.json'))
REG=d['regions']
MANILA={'Binondo','Ermita','Malate','Intramuros','Santa Cruz','Sampaloc','Tondo','Quiapo','Paco','Pandacan','San Miguel','Santa Ana','Port Area','San Nicolas'}
KEEP={'Quezon City'}
def town(t,reg=''):
    t=re.sub(r'^City Of ','',t or '',flags=re.I).strip()
    t=re.sub(r'\s*\(.*?\)$','',t)
    if t not in KEEP: t=re.sub(r' City$','',t)
    if reg=='Metro Manila' and t in MANILA: t='Manila'
    if reg=='Metro Manila' and t=='Santa Cruz': t='Manila'
    t={'Baliuag':'Baliwag','Cagayan De Oro':'Cagayan de Oro','San Jose Del Monte':'San Jose del Monte'}.get(t,t)
    t=re.sub(r'ñ([A-Z])',lambda m:'ñ'+m.group(1).lower(),t)
    return (t.title() if t.isupper() else t) or 'Unlisted town'
def conn(c):
    c=re.sub(r'\s*x\d+$','',c.strip())
    if c in('Unknown',''):return None
    if c.startswith('CCS (Type 2)') or c=='CCS2':return 'CCS Combo 2'
    if c.startswith('Type 2'):return 'Type 2'
    if c.startswith('GB-T AC') or c in('GBT','GB/T'):return 'GB/T AC'
    if c.startswith('GB-T DC'):return 'GB/T DC'
    if c.startswith('Tesla'):return 'Tesla'
    if c in('AC Outlet','AC Standard Outlet'):return 'Standard outlet'
    if c.startswith('Mode 3'):return 'Type 2'
    return c
SRC={0:('DOE EVCS Locator','https://evindustry.ph/evcs-locations'),1:('Open Charge Map',None),2:('Voltai locator','https://www.voltai.ph/'),3:('Expressway.ph community listing','https://www.expressway.ph/ev-charging')}
AC_NEW={'Metro Manila':(31,37.5),'Central Luzon':(35,39.5),'Bicol Region':(30,37)}
out=[];seen=set();swap=0
for r in d['rows']:
    name,addr,tw,ri,lat,lon,op,p,cost,cav,conn_s,kw,dc,pts,si,ocm,sw=r
    if sw: swap+=1; continue
    if len(name.strip())<4: continue
    if not(4<lat<22 and 116<lon<127): continue
    key=(name.lower(),round(lat,4),round(lon,4))
    if key in seen: continue
    seen.add(key)
    reg=REG[ri]; op=op if op and op!='(Unknown Operator)' else ''
    cost=(cost or '').strip()
    if re.fullmatch(r'₱?0(\.0+)?\s*/\s*kwh',cost,re.I): cost=''
    if cost and re.fullmatch(r'[\d.]+\s*/\s*kwh',cost,re.I): cost='₱'+cost.replace('KWH','kWh').replace('kwh','kWh')
    tag={'f':'free','p':'paid','u':'unconfirmed'}[p]
    note=cav or ''; pay=False
    if cost and not re.search(r'\d',cost):
        if tag=='paid' and cost.lower().startswith('free'): note='The listing says free, but this is not confirmed.'
        elif tag=='paid': note=(note+' ' if note else '')+cost+'. Rate not listed.'; pay=True
        cost=''
    if tag=='free': cost=''
    if tag=='paid' and not cost and not pay: tag='unconfirmed'
    if op=='SM Supermalls' and tag=='free':
        note='Free for up to 3 hours during mall hours. Parking fees may apply.'
    if op=='V-Green':
        note='VinFast owners charge free until Mar 31, 2029.'+(' The listed rate is for other EVs.' if cost else '')
    if name.startswith('ACMobility') and reg in AC_NEW and tag=='paid':
        a,b=AC_NEW[reg]
        old=cost
        hasac=any(c in conn_s for c in ('Type 2','GB/T AC','Type 1'))
        parts=[]
        if hasac or not dc: parts.append(f'₱{a:g}/kWh AC')
        if dc: parts.append(f'₱{b:g}/kWh DC')
        cost=' · '.join(parts)
        note=f'ACMobility raised rates here on Oct 16, 2026. The DOE listing still shows {old}.'
    conns=list(dict.fromkeys(x for x in (conn(c.split('@')[0]) for c in conn_s.split('|')) if x))
    s=SRC[si]; url=s[1] or (f'https://openchargemap.org/site/poi/details/{ocm}' if ocm else 'https://openchargemap.org')
    out.append(dict(n=name.strip(),a=(addr or '').strip(),c=town(tw,reg),r=reg,y=lat,x=lon,o=op,t=tag,pr=cost,no=note,k=conns,dc=bool(dc),kw=kw or 0,np=pts,s=s[0],u=url))
print(len(out),'kept; swap removed',swap)
print(collections.Counter(o['t'] for o in out))
with open('/home/claude/evapp/stations.json','w') as f:
    f.write('[\n'+',\n'.join(json.dumps(o,ensure_ascii=False,separators=(',',':')) for o in out)+'\n]\n')
