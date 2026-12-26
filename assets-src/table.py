import json,struct,glob,os
rows=[]
for p in sorted(glob.glob('public/assets/glb/*.glb')):
    b=open(p,'rb').read(); L=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+L])
    tri=0; mn=[1e9]*3; mx=[-1e9]*3
    for ni,n in enumerate(j['nodes']):
        if 'mesh' not in n: continue
        t=n.get('translation',[0,0,0])
        for pr in j['meshes'][n['mesh']]['primitives']:
            tri+=j['accessors'][pr['indices']]['count']//3
            a=j['accessors'][pr['attributes']['POSITION']]
            for i in range(3): mn[i]=min(mn[i],a['min'][i]+t[i]); mx[i]=max(mx[i],a['max'][i]+t[i])
    size=[round(mx[i]-mn[i],3) for i in range(3)]
    rows.append((os.path.basename(p),tri,size,[round(v,3) for v in mn],len(b)/1048576,[n.get('name') for n in j['nodes']]))
for r in rows: print(f"{r[0]:36s} {r[1]:6d} tris  WxHxD {r[2][0]}x{r[2][1]}x{r[2][2]} m  minY {r[3][1]}  {r[4]:.2f} MB  {r[5]}")
