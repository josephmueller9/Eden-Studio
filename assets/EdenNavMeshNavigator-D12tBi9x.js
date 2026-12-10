var e=`using System;
using System.Collections.Generic;
using EdenStudio.Core;
using UnityEngine;
using UnityEngine.AI;

namespace EdenStudio
{
    /// <summary>
    /// Navigation through Unity's NavMesh. The NavMesh is built at play time from the manifest's ground
    /// mesh (walls and water are already cut out of it); blocking entities are carved out as not-walkable
    /// areas. The agent radius and height come from the player settings in Eden Studio.
    /// </summary>
    public sealed class EdenNavMeshNavigator : INavigator, IDisposable
    {
        readonly double mapHeight;
        readonly NavMeshPath path = new NavMeshPath();
        NavMeshDataInstance instance;
        Mesh groundMesh;

        public string Name { get { return "Unity NavMesh"; } }
        public int TriangleCount { get; private set; }

        EdenNavMeshNavigator(double mapHeight)
        {
            this.mapHeight = mapHeight;
        }

        /// <summary>Builds the NavMesh. Returns null (with a reason) when Unity could not build one.</summary>
        public static EdenNavMeshNavigator Build(BuildManifest m, out string problem)
        {
            problem = null;
            BuildMesh ground = null;
            foreach (var mesh in m.meshes) if (mesh.kind == "ground") ground = mesh;
            if (ground == null || ground.triangles.Count == 0)
            {
                problem = "the map has no walkable ground";
                return null;
            }
            var nav = new EdenNavMeshNavigator(m.mapHeight);
            nav.groundMesh = EdenMeshes.Build(ground);
            var sources = new List<NavMeshBuildSource>
            {
                new NavMeshBuildSource
                {
                    shape = NavMeshBuildSourceShape.Mesh,
                    sourceObject = nav.groundMesh,
                    transform = Matrix4x4.identity,
                    area = 0,
                },
            };
            foreach (var e in m.entities)
            {
                if (!e.blocking) continue;
                float size = (float)(e.radius * 2);
                sources.Add(new NavMeshBuildSource
                {
                    shape = NavMeshBuildSourceShape.ModifierBox,
                    size = new Vector3(size, 6f, size),
                    transform = Matrix4x4.TRS(EdenUnity.ToWorld(e.position) + Vector3.up * 2f, EdenUnity.Yaw(e.yaw), Vector3.one),
                    area = 1, // built-in "Not Walkable"
                });
            }
            var settings = NavMesh.GetSettingsByID(0);
            settings.agentRadius = (float)m.agentRadius;
            settings.agentHeight = (float)m.agentHeight;
            settings.agentClimb = 0.3f;
            settings.agentSlope = 45f;
            settings.overrideVoxelSize = true;
            settings.voxelSize = Mathf.Max(0.05f, (float)m.agentRadius / 3f);
            var bounds = new Bounds(new Vector3((float)m.mapWidth / 2f, 0f, (float)m.mapHeight / 2f), new Vector3((float)m.mapWidth + 2f, 10f, (float)m.mapHeight + 2f));
            var data = NavMeshBuilder.BuildNavMeshData(settings, sources, bounds, Vector3.zero, Quaternion.identity);
            if (data == null)
            {
                problem = "Unity could not build a NavMesh from the ground";
                return null;
            }
            nav.instance = NavMesh.AddNavMeshData(data);
            var tri = NavMesh.CalculateTriangulation();
            nav.TriangleCount = tri.indices.Length / 3;
            if (nav.TriangleCount == 0)
            {
                nav.Dispose();
                problem = "the NavMesh is empty (the walkable area may be narrower than the character)";
                return null;
            }
            return nav;
        }

        Vector3 W(Vec2 p)
        {
            return EdenUnity.ToWorld(p, mapHeight);
        }

        public bool IsWalkable(Vec2 p)
        {
            NavMeshHit hit;
            if (!NavMesh.SamplePosition(W(p), out hit, 0.3f, NavMesh.AllAreas)) return false;
            var d = hit.position - W(p);
            d.y = 0;
            return d.magnitude < 0.05f;
        }

        public Vec2? NearestWalkable(Vec2 p, double maxRadius)
        {
            NavMeshHit hit;
            if (!NavMesh.SamplePosition(W(p), out hit, (float)Math.Max(0.1, maxRadius), NavMesh.AllAreas)) return null;
            return EdenUnity.ToMap(hit.position, mapHeight);
        }

        public List<Vec2> FindPath(Vec2 a, Vec2 b)
        {
            NavMeshHit from, to;
            if (!NavMesh.SamplePosition(W(a), out from, 3f, NavMesh.AllAreas)) return null;
            if (!NavMesh.SamplePosition(W(b), out to, 20f, NavMesh.AllAreas)) return null;
            if (!NavMesh.CalculatePath(from.position, to.position, NavMesh.AllAreas, path)) return null;
            if (path.status != NavMeshPathStatus.PathComplete) return null;
            var corners = path.corners;
            var o = new List<Vec2>(corners.Length);
            for (int i = 1; i < corners.Length; i++) o.Add(EdenUnity.ToMap(corners[i], mapHeight));
            if (o.Count == 0) o.Add(EdenUnity.ToMap(to.position, mapHeight));
            return o;
        }

        public void Dispose()
        {
            if (instance.valid) instance.Remove();
            // Destroy is play-mode only; the editor (EditMode tests, Eden Verify) needs DestroyImmediate
            if (groundMesh != null)
            {
                if (Application.isPlaying) UnityEngine.Object.Destroy(groundMesh);
                else UnityEngine.Object.DestroyImmediate(groundMesh);
            }
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenNavMeshNavigator-D12tBi9x.js.map