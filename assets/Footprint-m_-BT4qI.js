var e=`// Footprint of everything a unit must never stand in: walls (and other blocking areas) and water.
// Used by the runtime collision self-check (HUD "Wall check") and by the headless tests.
using System;
using System.Collections.Generic;

namespace EdenStudio.Core
{
    public sealed class BlockedFootprint
    {
        readonly double bucket;
        readonly int cols;
        readonly int rows;
        readonly List<Vec2[]>[] buckets;
        readonly List<string>[] owners;
        public readonly int TriangleCount;

        BlockedFootprint(double width, double height, double bucket)
        {
            this.bucket = bucket;
            cols = Math.Max(1, (int)Math.Ceiling(width / bucket));
            rows = Math.Max(1, (int)Math.Ceiling(height / bucket));
            buckets = new List<Vec2[]>[cols * rows];
            owners = new List<string>[cols * rows];
        }

        /// <summary>
        /// Upward-facing triangles of wall and water meshes, projected to the map. Wall meshes are extruded
        /// polygons, so their top faces cover exactly the blocked area.
        /// </summary>
        public static BlockedFootprint FromManifest(BuildManifest m, double bucket = 2)
        {
            var f = new BlockedFootprint(m.mapWidth, m.mapHeight, bucket);
            int count = 0;
            foreach (var mesh in m.meshes)
            {
                if (mesh.kind != "wall" && mesh.kind != "water") continue;
                for (int i = 0; i + 2 < mesh.triangles.Count; i += 3)
                {
                    int a = mesh.triangles[i] * 3, b = mesh.triangles[i + 1] * 3, c = mesh.triangles[i + 2] * 3;
                    // normal y component of cross(b - a, c - a): only faces that look up (tops / water surface)
                    double ux = mesh.vertices[b] - mesh.vertices[a], uy = mesh.vertices[b + 1] - mesh.vertices[a + 1], uz = mesh.vertices[b + 2] - mesh.vertices[a + 2];
                    double vx = mesh.vertices[c] - mesh.vertices[a], vy = mesh.vertices[c + 1] - mesh.vertices[a + 1], vz = mesh.vertices[c + 2] - mesh.vertices[a + 2];
                    double nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                    double len = Math.Sqrt(nx * nx + ny * ny + nz * nz);
                    if (len < 1e-12 || ny / len < 0.5) continue;
                    var tri = new[]
                    {
                        Coords.FromEngine(mesh.vertices[a], mesh.vertices[a + 2], m.mapHeight),
                        Coords.FromEngine(mesh.vertices[b], mesh.vertices[b + 2], m.mapHeight),
                        Coords.FromEngine(mesh.vertices[c], mesh.vertices[c + 2], m.mapHeight),
                    };
                    f.Add(tri, mesh.name + " (" + mesh.kind + ")");
                    count++;
                }
            }
            return new BlockedFootprint(f, count);
        }

        BlockedFootprint(BlockedFootprint src, int count)
        {
            bucket = src.bucket;
            cols = src.cols;
            rows = src.rows;
            buckets = src.buckets;
            owners = src.owners;
            TriangleCount = count;
        }

        void Add(Vec2[] tri, string owner)
        {
            double minX = Math.Min(tri[0].x, Math.Min(tri[1].x, tri[2].x)), maxX = Math.Max(tri[0].x, Math.Max(tri[1].x, tri[2].x));
            double minY = Math.Min(tri[0].y, Math.Min(tri[1].y, tri[2].y)), maxY = Math.Max(tri[0].y, Math.Max(tri[1].y, tri[2].y));
            int x0 = Clamp((int)Math.Floor(minX / bucket), cols), x1 = Clamp((int)Math.Floor(maxX / bucket), cols);
            int y0 = Clamp((int)Math.Floor(minY / bucket), rows), y1 = Clamp((int)Math.Floor(maxY / bucket), rows);
            for (int y = y0; y <= y1; y++)
                for (int x = x0; x <= x1; x++)
                {
                    int i = y * cols + x;
                    if (buckets[i] == null)
                    {
                        buckets[i] = new List<Vec2[]>();
                        owners[i] = new List<string>();
                    }
                    buckets[i].Add(tri);
                    owners[i].Add(owner);
                }
        }

        static int Clamp(int v, int n)
        {
            return v < 0 ? 0 : v >= n ? n - 1 : v;
        }

        /// <summary>Name of the wall or water area containing p, or null when p is free.</summary>
        public string BlockerAt(Vec2 p)
        {
            int x = (int)Math.Floor(p.x / bucket), y = (int)Math.Floor(p.y / bucket);
            if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
            int i = y * cols + x;
            var list = buckets[i];
            if (list == null) return null;
            for (int k = 0; k < list.Count; k++)
            {
                var t = list[k];
                if (Geometry.InTriangle(p, t[0], t[1], t[2])) return owners[i][k];
            }
            return null;
        }
    }
}
`;export{e as default};
//# sourceMappingURL=Footprint-m_-BT4qI.js.map