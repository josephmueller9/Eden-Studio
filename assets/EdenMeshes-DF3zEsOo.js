var e=`using System.Collections.Generic;
using EdenStudio.Core;
using UnityEngine;
using UnityEngine.Rendering;

namespace EdenStudio
{
    /// <summary>Turns manifest meshes (engine space, Unity winding) into Unity meshes.</summary>
    public static class EdenMeshes
    {
        public static Mesh Build(BuildMesh src)
        {
            var mesh = new Mesh { name = "Eden " + src.kind + " " + src.id };
            int n = src.vertices.Count / 3;
            if (n > 65000) mesh.indexFormat = IndexFormat.UInt32;
            var verts = new Vector3[n];
            for (int i = 0; i < n; i++) verts[i] = new Vector3((float)src.vertices[i * 3], (float)src.vertices[i * 3 + 1], (float)src.vertices[i * 3 + 2]);
            mesh.vertices = verts;
            mesh.triangles = src.triangles.ToArray();
            // planar UVs (1 unit = 1 meter) so tiling textures work on generated ground and walls
            var uv = new Vector2[n];
            for (int i = 0; i < n; i++) uv[i] = new Vector2(verts[i].x, verts[i].z);
            mesh.uv = uv;
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>Flat mesh of a zone (for its translucent overlay).</summary>
        public static Mesh BuildZone(BuildZone z)
        {
            var mesh = new Mesh { name = "Eden zone " + z.id };
            int n = z.vertices.Count / 3;
            var verts = new Vector3[n];
            for (int i = 0; i < n; i++) verts[i] = new Vector3((float)z.vertices[i * 3], (float)z.vertices[i * 3 + 1], (float)z.vertices[i * 3 + 2]);
            mesh.vertices = verts;
            mesh.triangles = z.triangles.ToArray();
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Vector3[] Points(List<BuildPoint> pts, float lift)
        {
            var o = new Vector3[pts.Count];
            for (int i = 0; i < pts.Count; i++) o[i] = new Vector3((float)pts[i].x, (float)pts[i].y + lift, (float)pts[i].z);
            return o;
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenMeshes-DF3zEsOo.js.map