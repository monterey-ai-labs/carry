import json,struct,sys
for p in sys.argv[1:]:
    b=open(p,'rb').read(); L=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+L])
    imgs=[(i.get('name'),i.get('mimeType'),j['bufferViews'][i['bufferView']]['byteLength']//1024) for i in j.get('images',[])]
    tri=0
    for m in j['meshes']:
        for pr in m['primitives']:
            tri+= j['accessors'][pr['indices']]['count']//3 if 'indices' in pr else 0
    mats=[(m.get('name'),list(k for k in m if k not in('name',)) ) for m in j.get('materials',[])]
    print(p.split('/')[-1], len(b)//1024,'KB tris',tri,'imgs',imgs,'mats',mats,'nodes',[n.get('name') for n in j['nodes']])
