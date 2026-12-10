var e=`// EditMode tests (Window > General > Test Runner > EditMode). The manifests in Data/ are produced by the
// real Eden Studio core (tools/unity-compile-check.mjs writes them), so these tests check the Unity side
// against exactly what the studio exports.
using System.Collections.Generic;
using System.Linq;
using EdenStudio.Core;
using NUnit.Framework;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace EdenStudio.Editor.Tests
{
    public class EdenGenerationTests
    {
        const string DataFolder = "Packages/com.edenstudio.bridge/Tests/Editor/Data/";
        readonly List<string> createdFolders = new List<string>();

        static TextAsset Asset(string name)
        {
            var a = AssetDatabase.LoadAssetAtPath<TextAsset>(DataFolder + name + ".eden-build.json");
            Assert.IsNotNull(a, "test manifest " + name + " is missing");
            return a;
        }

        static BuildManifest Load(string name)
        {
            return EdenUnity.ParseManifest(Asset(name).text);
        }

        Scene NewScene(BuildManifest m)
        {
            string folder = EdenSceneGenerator.GeneratedFolder + "/" + EdenUnity.MapFileBase(m.mapName, m.mapId);
            if (!AssetDatabase.IsValidFolder(folder)) createdFolders.Add(folder);
            return EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        }

        [TearDown]
        public void TearDown()
        {
            foreach (var f in createdFolders) AssetDatabase.DeleteAsset(f);
            createdFolders.Clear();
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        }

        static EdenGenerated Find(string kind, string id)
        {
            return Object.FindObjectsOfType<EdenGenerated>(true).FirstOrDefault(g => g.kind == kind && g.stableId == id);
        }

        static int CountObjects()
        {
            return Object.FindObjectsOfType<Transform>(true).Length;
        }

        [Test]
        public void ManifestReadsWithJsonUtility()
        {
            var m = Load("monsters-rules");
            Assert.AreEqual("eden-build", m.format);
            Assert.Greater(m.entities.Count, 0);
            Assert.Greater(m.navigable.Count, 0, "navigable rings");
            Assert.IsTrue(m.rules.SelectMany(r => r.conditions).All(c => c.label.Length > 0), "condition labels");
            Assert.IsTrue(m.entities.SelectMany(e => e.props).Any(p => p.type == "number"), "numeric properties");
        }

        [Test]
        public void RegenerationIsIdempotent()
        {
            var m = Load("art-playground-idle");
            var scene = NewScene(m);
            var first = EdenSceneGenerator.GenerateIntoScene(m, Asset("art-playground-idle"), scene);
            Assert.Greater(first.created, m.entities.Count);
            int objects = CountObjects();
            int markers = Object.FindObjectsOfType<EdenGenerated>(true).Length;

            var second = EdenSceneGenerator.GenerateIntoScene(m, Asset("art-playground-idle"), scene);
            Assert.AreEqual(0, second.created, "nothing new on the second run");
            Assert.AreEqual(0, second.updated, "nothing changed on the second run");
            Assert.AreEqual(0, second.removed);
            Assert.AreEqual(objects, CountObjects(), "no duplicated objects");
            Assert.AreEqual(markers, Object.FindObjectsOfType<EdenGenerated>(true).Length);
            Assert.IsNotNull(Object.FindObjectOfType<EdenGame>(), "game controller");
            Assert.IsNotNull(Object.FindObjectOfType<EdenCameraRig>(), "camera");
        }

        [Test]
        public void RegenerationPreservesManualWork()
        {
            var m = Load("art-playground-idle");
            var scene = NewScene(m);
            EdenSceneGenerator.GenerateIntoScene(m, Asset("art-playground-idle"), scene);

            var turret = m.entities.First(e => e.typeId == "turret");
            var monster = m.entities.First(e => e.typeId == "monster");
            var trees = m.entities.Where(e => e.typeId == "environment-object").ToList();
            var npc = m.entities.First(e => e.typeId == "npc");
            var wall = m.meshes.First(x => x.kind == "wall");

            // your changes in Unity
            var turretGo = Find("entity", turret.id).gameObject;
            turretGo.transform.position += new Vector3(2f, 0f, 1f);
            Vector3 movedTo = turretGo.transform.position;
            var entitiesGroup = Find("group", "entities").transform;
            var mine = new GameObject("My decoration");
            mine.transform.SetParent(entitiesGroup, false);
            var effect = new GameObject("My particle effect");
            effect.transform.SetParent(Find("entity", monster.id).transform, false);
            var wallRenderer = Find("mesh", wall.id).GetComponent<MeshRenderer>();
            var shader = Shader.Find("Standard");
            if (shader == null) shader = Shader.Find("Unlit/Color");
            var myMaterial = new Material(shader) { name = "My stone" };
            wallRenderer.sharedMaterial = myMaterial;
            Object.DestroyImmediate(Find("entity", npc.id).transform.Find("Placeholder").gameObject);
            var userTop = new GameObject("My scene object");

            // the blueprint changes in Eden Studio: the turret and one tree move, the monster and another tree are removed
            m.entities.Find(e => e.id == turret.id).position.x += 5;
            m.entities.Find(e => e.id == turret.id).hash = "changed-turret";
            m.entities.Find(e => e.id == trees[0].id).position.x += 3;
            m.entities.Find(e => e.id == trees[0].id).hash = "changed-tree";
            m.entities.Find(e => e.id == npc.id).hash = "changed-npc";
            m.entities.RemoveAll(e => e.id == monster.id || e.id == trees[1].id);

            var r = EdenSceneGenerator.GenerateIntoScene(m, Asset("art-playground-idle"), scene);

            Assert.AreEqual(movedTo, Find("entity", turret.id).transform.position, "your turret position is kept");
            Assert.GreaterOrEqual(r.keptManual, 1);
            Assert.AreEqual((float)m.entities.Find(e => e.id == trees[0].id).position.x, Find("entity", trees[0].id).transform.position.x, 1e-3, "untouched objects follow the blueprint");
            Assert.IsTrue(mine != null && mine.transform.parent == entitiesGroup, "your object is untouched");
            Assert.IsTrue(userTop != null, "your scene object is untouched");
            Assert.IsNull(Find("entity", trees[1].id), "a removed element without your changes is deleted");
            var orphan = Object.FindObjectsOfType<EdenGenerated>(true).FirstOrDefault(g => g.stableId == monster.id);
            Assert.IsNotNull(orphan, "a removed element you added things to is kept");
            Assert.AreEqual("orphan", orphan.kind);
            Assert.IsTrue(effect != null, "your child object survives");
            Assert.AreEqual(1, r.removed);
            Assert.AreEqual(1, r.orphaned);
            Assert.AreSame(myMaterial, wallRenderer.sharedMaterial, "your material is kept");
            Assert.IsNull(Find("entity", npc.id).transform.Find("Placeholder"), "a placeholder you deleted stays deleted");
            Assert.IsFalse(Find("entity", npc.id).placeholderEnabled);

            // a locked object is left alone even when the blueprint changes it
            var lockedTree = Find("entity", trees[0].id);
            lockedTree.locked = true;
            var before = lockedTree.transform.position;
            m.entities.Find(e => e.id == trees[0].id).position.x += 4;
            m.entities.Find(e => e.id == trees[0].id).hash = "changed-again";
            var r2 = EdenSceneGenerator.GenerateIntoScene(m, Asset("art-playground-idle"), scene);
            Assert.AreEqual(before, lockedTree.transform.position);
            Assert.GreaterOrEqual(r2.locked, 1);
        }

        [Test]
        public void NavMeshPathGoesThroughTheGapNotTheWall()
        {
            var m = Load("navigation-gap");
            string problem;
            var nav = EdenNavMeshNavigator.Build(m, out problem);
            Assert.IsNotNull(nav, problem);
            try
            {
                var footprint = BlockedFootprint.FromManifest(m);
                var path = nav.FindPath(new Vec2(6, 6), new Vec2(6, 34));
                Assert.IsNotNull(path, "a route exists through the gap");
                var pts = new List<Vec2> { new Vec2(6, 6) };
                pts.AddRange(path);
                bool throughGap = false;
                for (int i = 1; i < pts.Count; i++)
                {
                    double d = Vec2.Distance(pts[i - 1], pts[i]);
                    int n = (int)System.Math.Ceiling(d / 0.2) + 1;
                    for (int k = 0; k <= n; k++)
                    {
                        var p = new Vec2(pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k / n, pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k / n);
                        Assert.IsNull(footprint.BlockerAt(p), "path point " + p + " is inside " + footprint.BlockerAt(p));
                        if (p.y > 18 && p.y < 20 && p.x > 17 && p.x < 19) throughGap = true;
                    }
                }
                Assert.IsTrue(throughGap, "the path uses the gap in the wall");
                Assert.IsFalse(nav.IsWalkable(new Vec2(8, 19)), "the wall is not walkable");
            }
            finally
            {
                nav.Dispose();
            }
        }

        [Test]
        public void SimulationOnUnityNavMeshReachesTheTargetWithoutEnteringWalls()
        {
            var m = Load("navigation-gap");
            string problem;
            var nav = EdenNavMeshNavigator.Build(m, out problem);
            Assert.IsNotNull(nav, problem);
            try
            {
                var sim = new Simulation(m, nav, 1);
                var footprint = BlockedFootprint.FromManifest(m);
                Assert.IsNull(sim.Move(6, 34));
                for (int i = 0; i < 600; i++)
                {
                    sim.Step();
                    Assert.IsNull(footprint.BlockerAt(sim.Player.pos), "the character entered a wall at " + sim.Player.pos);
                }
                Assert.Less(Vec2.Distance(sim.Player.pos, new Vec2(6, 34)), 1.5);
            }
            finally
            {
                nav.Dispose();
            }
        }

        [Test]
        public void MinionsAndMonstersBehaveOnUnityNavMesh()
        {
            var m = Load("minions-lane");
            string problem;
            var nav = EdenNavMeshNavigator.Build(m, out problem);
            Assert.IsNotNull(nav, problem);
            try
            {
                var sim = new Simulation(m, nav, 2);
                sim.Run(8);
                Assert.GreaterOrEqual(sim.Units.Count(u => u.kind == "minion" && u.alive), 6);
                Assert.IsTrue(sim.Units.Any(u => u.kind == "minion" && u.team == "blue" && u.pos.x > 12), "blue minions walk their lane");
            }
            finally
            {
                nav.Dispose();
            }
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenGenerationTests-DwRvnR9M.js.map