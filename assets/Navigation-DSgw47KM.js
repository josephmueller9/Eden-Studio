var e=`// Navigation used by the Eden runtime simulation. Two implementations:
//  - NavGrid (this file): pure C# grid A*, identical in spirit to packages/core/src/sim/nav.ts.
//    Used by the headless tests and as a fallback.
//  - EdenNavMeshNavigator (Runtime/Unity): Unity's NavMesh, built at play time from the generated
//    ground, so Unity's own navigation decides where units can walk.
using System;
using System.Collections.Generic;

namespace EdenStudio.Core
{
    public interface INavigator
    {
        bool IsWalkable(Vec2 p);
        /// <summary>Nearest walkable point within roughly maxRadius meters, or null.</summary>
        Vec2? NearestWalkable(Vec2 p, double maxRadius);
        /// <summary>Waypoints from a to b (excluding a), or null when unreachable.</summary>
        List<Vec2> FindPath(Vec2 a, Vec2 b);
        string Name { get; }
    }

    public sealed class NavGrid : INavigator
    {
        public readonly double Width;
        public readonly double Height;
        public readonly double Cell;
        public readonly int Cols;
        public readonly int Rows;
        public readonly byte[] Walkable;

        public string Name { get { return "grid"; } }

        public NavGrid(double width, double height, double cell)
        {
            Width = width;
            Height = height;
            Cell = cell;
            Cols = Math.Max(1, (int)Math.Ceiling(width / cell));
            Rows = Math.Max(1, (int)Math.Ceiling(height / cell));
            Walkable = new byte[Cols * Rows];
        }

        /// <summary>
        /// Builds the grid from the manifest's navigable rings (ground shrunk by the agent radius), exactly
        /// like the TypeScript reference, then removes blocking entity footprints. Manifests without rings
        /// fall back to rasterizing the ground mesh and eroding it by the agent radius.
        /// </summary>
        public static NavGrid FromManifest(BuildManifest m, double cell = 0.5)
        {
            var g = new NavGrid(m.mapWidth, m.mapHeight, cell);
            if (m.navigable != null && m.navigable.Count > 0)
            {
                var rings = new List<Vec2[]>();
                foreach (var ring in m.navigable)
                {
                    var pts = new Vec2[ring.points.Count];
                    for (int i = 0; i < pts.Length; i++) pts[i] = Coords.FromEngine(ring.points[i], m.mapHeight);
                    rings.Add(pts);
                }
                g.FillRings(rings, 1);
            }
            else
            {
                g.FillGroundEroded(m);
            }
            foreach (var e in m.entities)
            {
                if (!e.blocking) continue;
                g.FillCircle(Coords.FromEngine(e.position, m.mapHeight), e.radius + m.agentRadius * 0.5, 0);
            }
            return g;
        }

        /// <summary>Scanline fill (even-odd over all rings) of cell centers.</summary>
        public void FillRings(List<Vec2[]> rings, byte value)
        {
            var xs = new List<double>();
            for (int cy = 0; cy < Rows; cy++)
            {
                double y = (cy + 0.5) * Cell;
                xs.Clear();
                foreach (var ring in rings)
                {
                    for (int i = 0, j = ring.Length - 1; i < ring.Length; j = i++)
                    {
                        var a = ring[i];
                        var b = ring[j];
                        if ((a.y > y) != (b.y > y)) xs.Add(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
                    }
                }
                xs.Sort();
                for (int k = 0; k + 1 < xs.Count; k += 2)
                {
                    int c0 = Math.Max(0, (int)Math.Ceiling(xs[k] / Cell - 0.5));
                    int c1 = Math.Min(Cols - 1, (int)Math.Floor(xs[k + 1] / Cell - 0.5));
                    for (int cx = c0; cx <= c1; cx++) Walkable[Index(cx, cy)] = value;
                }
            }
        }

        void FillGroundEroded(BuildManifest m)
        {
            var raw = new byte[Cols * Rows];
            foreach (var mesh in m.meshes)
            {
                if (mesh.kind != "ground") continue;
                for (int i = 0; i + 2 < mesh.triangles.Count; i += 3)
                {
                    var a = V(mesh, mesh.triangles[i], m.mapHeight);
                    var b = V(mesh, mesh.triangles[i + 1], m.mapHeight);
                    var c = V(mesh, mesh.triangles[i + 2], m.mapHeight);
                    FillTriangle(raw, a, b, c);
                }
            }
            // erosion by the agent radius: a cell stays walkable only if every cell center within the radius is ground
            double r = m.agentRadius;
            int rc = (int)Math.Ceiling(r / Cell);
            var offsets = new List<int[]>();
            for (int dy = -rc; dy <= rc; dy++)
                for (int dx = -rc; dx <= rc; dx++)
                    if (Math.Sqrt(dx * dx + dy * dy) * Cell <= r + 1e-9) offsets.Add(new[] { dx, dy });
            for (int cy = 0; cy < Rows; cy++)
            {
                for (int cx = 0; cx < Cols; cx++)
                {
                    if (raw[cy * Cols + cx] == 0) continue;
                    bool ok = true;
                    foreach (var o in offsets)
                    {
                        int nx = cx + o[0], ny = cy + o[1];
                        if (nx < 0 || ny < 0 || nx >= Cols || ny >= Rows || raw[ny * Cols + nx] == 0)
                        {
                            ok = false;
                            break;
                        }
                    }
                    if (ok) Walkable[cy * Cols + cx] = 1;
                }
            }
        }

        static Vec2 V(BuildMesh mesh, int index, double mapHeight)
        {
            return Coords.FromEngine(mesh.vertices[index * 3], mesh.vertices[index * 3 + 2], mapHeight);
        }

        void FillTriangle(byte[] target, Vec2 a, Vec2 b, Vec2 c)
        {
            double minX = Math.Min(a.x, Math.Min(b.x, c.x)), maxX = Math.Max(a.x, Math.Max(b.x, c.x));
            double minY = Math.Min(a.y, Math.Min(b.y, c.y)), maxY = Math.Max(a.y, Math.Max(b.y, c.y));
            int x0 = Math.Max(0, (int)Math.Floor(minX / Cell)), x1 = Math.Min(Cols - 1, (int)Math.Floor(maxX / Cell));
            int y0 = Math.Max(0, (int)Math.Floor(minY / Cell)), y1 = Math.Min(Rows - 1, (int)Math.Floor(maxY / Cell));
            for (int cy = y0; cy <= y1; cy++)
                for (int cx = x0; cx <= x1; cx++)
                    if (Geometry.InTriangle(Center(cx, cy), a, b, c)) target[cy * Cols + cx] = 1;
        }

        public int Index(int cx, int cy) { return cy * Cols + cx; }

        public Vec2 Center(int cx, int cy) { return new Vec2((cx + 0.5) * Cell, (cy + 0.5) * Cell); }

        public bool InBounds(int cx, int cy) { return cx >= 0 && cy >= 0 && cx < Cols && cy < Rows; }

        public bool IsCellWalkable(int cx, int cy) { return InBounds(cx, cy) && Walkable[Index(cx, cy)] == 1; }

        void CellOf(Vec2 p, out int cx, out int cy)
        {
            cx = (int)Math.Floor(p.x / Cell);
            cy = (int)Math.Floor(p.y / Cell);
        }

        public bool IsWalkable(Vec2 p)
        {
            int cx, cy;
            CellOf(p, out cx, out cy);
            return IsCellWalkable(cx, cy);
        }

        public int WalkableCount()
        {
            int n = 0;
            foreach (var b in Walkable) n += b;
            return n;
        }

        public void FillCircle(Vec2 c, double r, byte value)
        {
            int x0, y0, x1, y1;
            CellOf(new Vec2(c.x - r, c.y - r), out x0, out y0);
            CellOf(new Vec2(c.x + r, c.y + r), out x1, out y1);
            for (int cy = Math.Max(0, y0); cy <= Math.Min(Rows - 1, y1); cy++)
                for (int cx = Math.Max(0, x0); cx <= Math.Min(Cols - 1, x1); cx++)
                    if (Vec2.Distance(Center(cx, cy), c) <= r) Walkable[Index(cx, cy)] = value;
        }

        public Vec2? NearestWalkable(Vec2 p, double maxRadius)
        {
            return NearestWalkableCells(p, Math.Max(1, (int)Math.Ceiling(maxRadius / Cell)));
        }

        public Vec2? NearestWalkableCells(Vec2 p, int maxRadiusCells)
        {
            int cx, cy;
            CellOf(p, out cx, out cy);
            if (IsCellWalkable(cx, cy)) return p;
            for (int r = 1; r <= maxRadiusCells; r++)
            {
                Vec2? best = null;
                double bestD = double.PositiveInfinity;
                for (int dy = -r; dy <= r; dy++)
                    for (int dx = -r; dx <= r; dx++)
                    {
                        if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != r) continue;
                        if (!IsCellWalkable(cx + dx, cy + dy)) continue;
                        var c = Center(cx + dx, cy + dy);
                        double d = Vec2.Distance(c, p);
                        if (d < bestD)
                        {
                            bestD = d;
                            best = c;
                        }
                    }
                if (best.HasValue) return best;
            }
            return null;
        }

        /// <summary>
        /// Exact grid line of sight (Amanatides-Woo traversal), identical to NavGrid.lineOfSight in
        /// packages/core/src/sim/nav.ts: every cell the segment passes through must be walkable, and passing
        /// exactly through a corner needs both side cells walkable.
        /// </summary>
        public bool LineOfSight(Vec2 a, Vec2 b)
        {
            double cell = Cell;
            int cx = (int)Math.Floor(a.x / cell);
            int cy = (int)Math.Floor(a.y / cell);
            if (!IsCellWalkable(cx, cy)) return false;
            double dx = b.x - a.x, dy = b.y - a.y;
            int stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
            int stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
            double tDeltaX = stepX != 0 ? cell / Math.Abs(dx) : double.PositiveInfinity;
            double tDeltaY = stepY != 0 ? cell / Math.Abs(dy) : double.PositiveInfinity;
            double tMaxX = stepX > 0 ? ((cx + 1) * cell - a.x) / dx : stepX < 0 ? (cx * cell - a.x) / dx : double.PositiveInfinity;
            double tMaxY = stepY > 0 ? ((cy + 1) * cell - a.y) / dy : stepY < 0 ? (cy * cell - a.y) / dy : double.PositiveInfinity;
            for (int guard = 0; guard < 1000000; guard++)
            {
                double t = Math.Min(tMaxX, tMaxY);
                if (t >= 1) break;
                if (Math.Abs(tMaxX - tMaxY) < 1e-12)
                {
                    if (!IsCellWalkable(cx + stepX, cy) || !IsCellWalkable(cx, cy + stepY)) return false;
                    cx += stepX;
                    cy += stepY;
                    tMaxX += tDeltaX;
                    tMaxY += tDeltaY;
                }
                else if (tMaxX < tMaxY)
                {
                    cx += stepX;
                    tMaxX += tDeltaX;
                }
                else
                {
                    cy += stepY;
                    tMaxY += tDeltaY;
                }
                if (!IsCellWalkable(cx, cy)) return false;
            }
            return IsWalkable(b);
        }

        public List<Vec2> FindPath(Vec2 a, Vec2 b)
        {
            var start = NearestWalkableCells(a, 6);
            var goal = NearestWalkableCells(b, 40);
            if (!start.HasValue || !goal.HasValue) return null;
            if (LineOfSight(start.Value, goal.Value)) return new List<Vec2> { goal.Value };
            int sx, sy, gx, gy;
            CellOf(start.Value, out sx, out sy);
            CellOf(goal.Value, out gx, out gy);
            int n = Cols * Rows;
            var gScore = new double[n];
            for (int i = 0; i < n; i++) gScore[i] = double.PositiveInfinity;
            var came = new int[n];
            for (int i = 0; i < n; i++) came[i] = -1;
            var closed = new byte[n];
            var heap = new MinHeap();
            int si = Index(sx, sy), gi = Index(gx, gy);
            gScore[si] = 0;
            Func<int, int, double> h = (cx, cy) =>
            {
                int ddx = Math.Abs(cx - gx), ddy = Math.Abs(cy - gy);
                return Math.Max(ddx, ddy) + (Math.Sqrt(2) - 1) * Math.Min(ddx, ddy);
            };
            heap.Push(si, h(sx, sy));
            bool found = false;
            int expanded = 0;
            while (heap.Count > 0)
            {
                int cur = heap.Pop();
                if (closed[cur] == 1) continue;
                closed[cur] = 1;
                if (cur == gi)
                {
                    found = true;
                    break;
                }
                if (++expanded > n) break;
                int ccx = cur % Cols, ccy = cur / Cols;
                for (int dy = -1; dy <= 1; dy++)
                    for (int dx = -1; dx <= 1; dx++)
                    {
                        if (dx == 0 && dy == 0) continue;
                        int nx = ccx + dx, ny = ccy + dy;
                        if (!IsCellWalkable(nx, ny)) continue;
                        if (dx != 0 && dy != 0 && (!IsCellWalkable(ccx + dx, ccy) || !IsCellWalkable(ccx, ccy + dy))) continue;
                        int ni = Index(nx, ny);
                        if (closed[ni] == 1) continue;
                        double cost = gScore[cur] + (dx != 0 && dy != 0 ? Math.Sqrt(2) : 1);
                        if (cost < gScore[ni])
                        {
                            gScore[ni] = cost;
                            came[ni] = cur;
                            heap.Push(ni, cost + h(nx, ny));
                        }
                    }
            }
            if (!found) return null;
            var cells = new List<Vec2>();
            for (int c = gi; c != -1 && c != si; c = came[c]) cells.Add(Center(c % Cols, c / Cols));
            cells.Reverse();
            if (cells.Count == 0) return new List<Vec2> { goal.Value };
            cells[cells.Count - 1] = goal.Value;
            var output = new List<Vec2>();
            var from = start.Value;
            int k = 0;
            while (k < cells.Count)
            {
                int j = cells.Count - 1;
                while (j > k && !LineOfSight(from, cells[j])) j--;
                output.Add(cells[j]);
                from = cells[j];
                k = j + 1;
            }
            return output;
        }

        sealed class MinHeap
        {
            readonly List<int> items = new List<int>();
            readonly List<double> prio = new List<double>();
            public int Count { get { return items.Count; } }

            public void Push(int item, double p)
            {
                items.Add(item);
                prio.Add(p);
                int i = items.Count - 1;
                while (i > 0)
                {
                    int parent = (i - 1) >> 1;
                    if (prio[parent] <= prio[i]) break;
                    Swap(i, parent);
                    i = parent;
                }
            }

            public int Pop()
            {
                int top = items[0];
                int last = items.Count - 1;
                items[0] = items[last];
                prio[0] = prio[last];
                items.RemoveAt(last);
                prio.RemoveAt(last);
                int i = 0;
                while (true)
                {
                    int l = i * 2 + 1, r = l + 1, m = i;
                    if (l < items.Count && prio[l] < prio[m]) m = l;
                    if (r < items.Count && prio[r] < prio[m]) m = r;
                    if (m == i) break;
                    Swap(i, m);
                    i = m;
                }
                return top;
            }

            void Swap(int a, int b)
            {
                int t = items[a];
                items[a] = items[b];
                items[b] = t;
                double tp = prio[a];
                prio[a] = prio[b];
                prio[b] = tp;
            }
        }
    }

    /// <summary>
    /// Line-of-sight grid for fog of war (port of SightGrid in packages/core/src/sim/nav.ts). A cell is clear (0),
    /// a wall (-1) or part of a sight-blocking brush zone (zone number + 1). Walls always block sight; brush blocks it
    /// unless the viewer stands in that same brush.
    /// </summary>
    public sealed class SightGrid
    {
        public readonly double Cell;
        public readonly int Cols;
        public readonly int Rows;
        public readonly short[] Cells;

        public SightGrid(double width, double height, double cell)
        {
            Cell = cell;
            Cols = Math.Max(1, (int)Math.Ceiling(width / cell));
            Rows = Math.Max(1, (int)Math.Ceiling(height / cell));
            Cells = new short[Cols * Rows];
        }

        public static SightGrid FromManifest(BuildManifest m, double cell = 0.5)
        {
            var g = new SightGrid(m.mapWidth, m.mapHeight, cell);
            for (int zi = 0; zi < m.zones.Count; zi++)
            {
                var z = m.zones[zi];
                if (z.zoneType != "grove") continue;
                var p = Props.Find(z.props, "blocksSight");
                if (p != null && p.type == "bool" && !p.@bool) continue;
                g.FillTriangles(z.vertices, z.triangles, m.mapHeight, (short)(zi + 1));
            }
            foreach (var mesh in m.meshes) if (mesh.kind == "wall") g.FillTriangles(mesh.vertices, mesh.triangles, m.mapHeight, -1);
            return g;
        }

        void FillTriangles(List<double> vertices, List<int> triangles, double mapHeight, short value)
        {
            for (int i = 0; i + 2 < triangles.Count; i += 3)
            {
                var a = Coords.FromEngine(vertices[triangles[i] * 3], vertices[triangles[i] * 3 + 2], mapHeight);
                var b = Coords.FromEngine(vertices[triangles[i + 1] * 3], vertices[triangles[i + 1] * 3 + 2], mapHeight);
                var c = Coords.FromEngine(vertices[triangles[i + 2] * 3], vertices[triangles[i + 2] * 3 + 2], mapHeight);
                double area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
                if (Math.Abs(area) < 1e-9) continue;
                int x0 = Math.Max(0, (int)Math.Floor(Math.Min(a.x, Math.Min(b.x, c.x)) / Cell));
                int x1 = Math.Min(Cols - 1, (int)Math.Floor(Math.Max(a.x, Math.Max(b.x, c.x)) / Cell));
                int y0 = Math.Max(0, (int)Math.Floor(Math.Min(a.y, Math.Min(b.y, c.y)) / Cell));
                int y1 = Math.Min(Rows - 1, (int)Math.Floor(Math.Max(a.y, Math.Max(b.y, c.y)) / Cell));
                for (int cy = y0; cy <= y1; cy++)
                    for (int cx = x0; cx <= x1; cx++)
                    {
                        var pc = new Vec2((cx + 0.5) * Cell, (cy + 0.5) * Cell);
                        if (!Geometry.InTriangle(pc, a, b, c)) continue;
                        int k = cy * Cols + cx;
                        if (value == -1 || Cells[k] == 0) Cells[k] = value;
                    }
            }
        }

        public int ValueAt(Vec2 p)
        {
            int cx = (int)Math.Floor(p.x / Cell);
            int cy = (int)Math.Floor(p.y / Cell);
            if (cx < 0 || cy < 0 || cx >= Cols || cy >= Rows) return -1;
            return Cells[cy * Cols + cx];
        }

        public int BrushAt(Vec2 p)
        {
            int v = ValueAt(p);
            return v > 0 ? v : 0;
        }

        bool Blocks(int cx, int cy, int viewerBrush)
        {
            if (cx < 0 || cy < 0 || cx >= Cols || cy >= Rows) return true;
            int v = Cells[cy * Cols + cx];
            return v == -1 || (v > 0 && v != viewerBrush);
        }

        /// <summary>True when nothing blocks sight from a to b (the viewer's own cell never blocks).</summary>
        public bool Clear(Vec2 a, Vec2 b)
        {
            double cell = Cell;
            int viewerBrush = BrushAt(a);
            int cx = (int)Math.Floor(a.x / cell);
            int cy = (int)Math.Floor(a.y / cell);
            int ex = (int)Math.Floor(b.x / cell);
            int ey = (int)Math.Floor(b.y / cell);
            double dx = b.x - a.x, dy = b.y - a.y;
            int stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
            int stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
            double tDeltaX = stepX != 0 ? cell / Math.Abs(dx) : double.PositiveInfinity;
            double tDeltaY = stepY != 0 ? cell / Math.Abs(dy) : double.PositiveInfinity;
            double tMaxX = stepX > 0 ? ((cx + 1) * cell - a.x) / dx : stepX < 0 ? (cx * cell - a.x) / dx : double.PositiveInfinity;
            double tMaxY = stepY > 0 ? ((cy + 1) * cell - a.y) / dy : stepY < 0 ? (cy * cell - a.y) / dy : double.PositiveInfinity;
            for (int guard = 0; guard < 100000; guard++)
            {
                if (cx == ex && cy == ey) return true;
                if (Math.Min(tMaxX, tMaxY) >= 1) return true;
                if (tMaxX < tMaxY)
                {
                    cx += stepX;
                    tMaxX += tDeltaX;
                }
                else
                {
                    cy += stepY;
                    tMaxY += tDeltaY;
                }
                if (Blocks(cx, cy, viewerBrush)) return false;
            }
            return true;
        }
    }

    public static class Geometry
    {
        public static bool InTriangle(Vec2 p, Vec2 a, Vec2 b, Vec2 c)
        {
            double d1 = (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
            double d2 = (p.x - c.x) * (b.y - c.y) - (b.x - c.x) * (p.y - c.y);
            double d3 = (p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y);
            bool neg = d1 < 0 || d2 < 0 || d3 < 0;
            bool pos = d1 > 0 || d2 > 0 || d3 > 0;
            return !(neg && pos);
        }
    }

    /// <summary>Seeded random numbers (mulberry32, same sequence as the browser simulation).</summary>
    public sealed class Rng
    {
        uint a;

        public Rng(uint seed)
        {
            a = seed;
        }

        public double Next()
        {
            unchecked
            {
                a = a + 0x6d2b79f5u;
                uint t = a;
                t = (uint)((int)(t ^ (t >> 15)) * (int)(t | 1u));
                t ^= t + (uint)((int)(t ^ (t >> 7)) * (int)(t | 61u));
                return (t ^ (t >> 14)) / 4294967296.0;
            }
        }
    }
}
`;export{e as default};
//# sourceMappingURL=Navigation-DSgw47KM.js.map