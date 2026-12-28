"""
Prepara ModernApartment.blend (modelo completo) para la web y lo exporta a GLB.

- NO modifica el .blend y NO reduce triángulos: de eso se encarga
  `pnpm chunk-maps`, con un límite de error en mm (`simplifyMm`). El Decimate
  por porcentaje que había aquí borraba hojas, macetas y jarrones enteros.
- Alfombras: estaban a 5 mm del suelo y, con el snapping de vértices PS1, el
  suelo las atravesaba. Se levantan RUG_LIFT.
- Cuadros: llevaban un cristal opaco delante (se veían negros). Se quita.
- Texturas a 1024 px como máximo.

Uso (desde la raíz del proyecto, ~20 s):
  blender -b RUTA/ModernApartment.blend --python-exit-code 1 \
    -P scripts/blender/optimize_apartment.py -- assets-src/models/apartment/ModernApartment.glb
  pnpm chunk-maps ModernApartment
"""
import sys

import bmesh
import bpy

OUT_GLB = sys.argv[sys.argv.index("--") + 1]
MAX_TEX = 1024
RUG_LIFT = 0.025       # m
PAINTING_LIFT = 0.012  # m, lámina respecto al fondo del marco

visual = [o for o in bpy.data.collections["ModernApartment"].all_objects if o.type == 'MESH']
colliders = [o for o in bpy.data.collections["_COLLISION"].all_objects if o.type == 'MESH']


def edit(ob, fn):
    """Aplica fn(bmesh, nombres de material) en coordenadas de mundo."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.transform(ob.matrix_world)
    names = [m.name if m else "" for m in ob.data.materials]
    fn(bm, lambda f: names[f.material_index] if names else "")
    bm.transform(ob.matrix_world.inverted())
    bm.to_mesh(ob.data)
    bm.free()


def lift_rug(match):
    def fn(bm, mat):
        verts = {v for f in bm.faces if match(mat(f)) for v in f.verts}
        assert verts, "alfombra no encontrada"
        for v in verts:
            v.co.z += RUG_LIFT
    return fn


def fix_paintings(bm, mat):
    glass = [f for f in bm.faces if mat(f) == "Glass"]
    assert glass, "cristal de los cuadros no encontrado"
    bmesh.ops.delete(bm, geom=glass, context='FACES')
    for f in [f for f in bm.faces if mat(f).startswith("Painting")]:
        n = f.normal.copy()
        for v in f.verts:
            v.co += n * PAINTING_LIFT / max(1, sum(mat(g).startswith("Painting") for g in v.link_faces))


O = bpy.data.objects
edit(O["OficeDecors_Black_0"], lift_rug(lambda m: m == "Carpet"))
edit(O["CouchSet_Black_0"], lift_rug(lambda m: m.startswith("texturatapete")))
edit(O["BedroomRug_Fabrics0070.001_0"], lift_rug(lambda m: True))
edit(O["Paintings_Black_0"], fix_paintings)

for img in bpy.data.images:
    w, h = img.size[:]
    if max(w, h) <= MAX_TEX or w == 0:
        continue
    k = MAX_TEX / max(w, h)
    img.scale(max(1, int(w * k)), max(1, int(h * k)))
    if img.packed_file is not None:
        img.pack()

# Las colecciones ocultas no se pueden seleccionar: mostrarlas todas.
def show(lc):
    lc.exclude = False
    lc.hide_viewport = False
    for c in lc.children:
        show(c)


show(bpy.context.view_layer.layer_collection)
bpy.ops.object.select_all(action='DESELECT')
for ob in visual + colliders:
    ob.hide_viewport = False
    ob.hide_set(False)
    ob.select_set(True)

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_image_format='AUTO',
    export_animations=False,
    export_cameras=False,
    export_lights=False,
)
print(f"=== visibles={len(visual)} colliders={len(colliders)} → {OUT_GLB}")
