var e=`// Brush as trees: deterministic tree positions inside every grove zone that blocks sight.
// C# port of packages/core/src/sim/brush.ts; the parity check compares the two.
using System;
using System.Collections.Generic;

namespace EdenStudio.Core
{
    public struct BrushTree
    {
        public string zoneId;
        /// <summary>Engine coordinates (x, z), like build-manifest vertices.</summary>
        public double x;
        public double z;
        /// <summary>Size multiplier (0.8 to 1.3).</summary>
        public double scale;
    }

    public static class BrushTrees
    {
        /// <summary>Grid spacing between tree centres (m).</summary>
        public const double Spacing = 1.8;

        static uint Hash(int a, int b, int c)
        {
            unchecked
            {
                uint h = (uint)(a * 73856093) ^ (uint)(b * 19349663) ^ (uint)(c * 83492791);
                h = (h ^ (h >> 16)) * 0x45d9f3bu;
                h = (h ^ (h >> 16)) * 0x45d9f3bu;
                return h ^ (h >> 16);
            }
        }

        static bool InTri(double px, double pz, double ax, double az, double bx, double bz, double cx, double cz)
        {
            double d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
            double d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz);
            double d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az);
            bool neg = d1 < 0 || d2 < 0 || d3 < 0;
            bool pos = d1 > 0 || d2 > 0 || d3 > 0;
            return !(neg && pos);
        }

        public static List<BrushTree> Place(BuildManifest manifest, double spacing = Spacing)
        {
            var output = new List<BrushTree>();
            for (int zi = 0; zi < manifest.zones.Count; zi++)
            {
                var zone = manifest.zones[zi];
                if (zone.zoneType != "grove") continue;
                var blocks = zone.props.Find(p => p.key == "blocksSight");
                if (blocks != null && blocks.type == "bool" && !blocks.@bool) continue;
                var v = zone.vertices;
                if (zone.triangles.Count == 0) continue;
                double minX = double.PositiveInfinity, maxX = double.NegativeInfinity, minZ = double.PositiveInfinity, maxZ = double.NegativeInfinity;
                for (int i = 0; i < v.Count; i += 3)
                {
                    minX = Math.Min(minX, v[i]);
                    maxX = Math.Max(maxX, v[i]);
                    minZ = Math.Min(minZ, v[i + 2]);
                    maxZ = Math.Max(maxZ, v[i + 2]);
                }
                int gx0 = (int)Math.Floor(minX / spacing), gx1 = (int)Math.Floor(maxX / spacing);
                int gz0 = (int)Math.Floor(minZ / spacing), gz1 = (int)Math.Floor(maxZ / spacing);
                for (int gz = gz0; gz <= gz1; gz++)
                {
                    for (int gx = gx0; gx <= gx1; gx++)
                    {
                        uint h = Hash(gx, gz, zi + 1);
                        double x = (gx + 0.5) * spacing + ((h & 0xffff) / 65535.0 - 0.5) * spacing * 0.6;
                        double z = (gz + 0.5) * spacing + (((h >> 16) & 0xffff) / 65535.0 - 0.5) * spacing * 0.6;
                        bool inside = false;
                        for (int t = 0; t < zone.triangles.Count && !inside; t += 3)
                        {
                            int a = zone.triangles[t] * 3, b = zone.triangles[t + 1] * 3, c = zone.triangles[t + 2] * 3;
                            inside = InTri(x, z, v[a], v[a + 2], v[b], v[b + 2], v[c], v[c + 2]);
                        }
                        if (inside) output.Add(new BrushTree { zoneId = zone.id, x = x, z = z, scale = 0.8 + ((h >> 8) & 0xff) / 255.0 * 0.5 });
                    }
                }
            }
            return output;
        }
    }
}
`;export{e as default};
//# sourceMappingURL=BrushTrees-_xcfZxPQ.js.map