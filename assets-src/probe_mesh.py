import bpy, sys, bmesh
from mathutils import Vector
argv=sys.argv[sys.argv.index('--')+1:]
for path in argv:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    for o in bpy.context.scene.objects:
        if o.type!='MESH': continue
        bm=bmesh.new(); bm.from_mesh(o.data)
        tris=sum(len(f.verts)-2 for f in bm.faces)
        # loose parts
        bm.verts.ensure_lookup_table()
        seen=set(); parts=[]
        for v in bm.verts:
            if v.index in seen: continue
            stack=[v]; seen.add(v.index); vs=[]
            while stack:
                x=stack.pop(); vs.append(x)
                for e in x.link_edges:
                    y=e.other_vert(x)
                    if y.index not in seen: seen.add(y.index); stack.append(y)
            co=[o.matrix_world@x.co for x in vs]
            mn=Vector([min(c[i] for c in co) for i in range(3)]); mx=Vector([max(c[i] for c in co) for i in range(3)])
            parts.append((len(vs),tuple(round(a,2) for a in mn),tuple(round(a,2) for a in (mx-mn))))
        parts.sort(reverse=True)
        print('OBJ',path.split('/')[-1],o.name,'tris',tris,'parts',len(parts))
        for p in parts[:12]: print('   ',p)
