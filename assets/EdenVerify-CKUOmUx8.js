var e=`using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using EdenStudio.Core;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;
using Object = UnityEngine.Object;

namespace EdenStudio.Editor
{
    [Serializable]
    public class VerifyCheck
    {
        public string scene = "";
        public string name = "";
        public bool ok;
        public string detail = "";
    }

    [Serializable]
    public class VerifyResult
    {
        public string format = "eden-verify";
        public int version = 1;
        public string unityVersion = "";
        public string platform = "";
        public string graphics = "";
        public string projectName = "";
        public string startedAt = "";
        public string finishedAt = "";
        public bool finished;
        public bool passed;
        public int failures;
        public List<VerifyCheck> checks = new List<VerifyCheck>();
        public List<GenerationReport> reports = new List<GenerationReport>();
    }

    /// <summary>What the live-connection check expects (written by \`npm run unity:verify\`).</summary>
    [Serializable]
    class LiveExpectation
    {
        public string link = "";
        public string projectId = "";
        public string mapId = "";
        public string mapName = "";
        public int revision;
        public string entityId = "";
        public string entityName = "";
        public double x;
        public double y;
        public double z;
    }

    [Serializable]
    class VerifyState
    {
        public string phase = "";
        public string outPath = "";
        public bool batch;
        public double playSeconds = 45;
        public string scene = "";
        public double phaseStartedAt;
        public double startDistance;
        public double closest;
        public double startX;
        public double startY;
        public double targetX;
        public double targetY;
        public string playScene = "";
        public bool playAfterLive;
        public VerifyResult result = new VerifyResult();
    }

    /// <summary>
    /// Verifies an Eden Studio Unity project end to end, inside Unity: generates every scene listed in
    /// eden-autogenerate.json, checks the generated objects, regenerates and checks nothing was duplicated,
    /// makes the manual edits of TESTING.md step E in a copy of the first scene (saved, reopened, regenerated from a
    /// changed blueprint, then thrown away), builds the Unity NavMesh and runs the gameplay simulation on it, optionally builds a standalone player,
    /// then enters play mode and walks the character around while the collision check watches.
    ///
    /// Command line (what \`npm run unity:verify\` runs):
    ///   Unity -batchmode -projectPath &lt;project&gt; -executeMethod EdenStudio.Editor.EdenVerify.Run
    ///         [-edenVerifyOut &lt;file.json&gt;] [-edenBuildPlayer &lt;path&gt;] [-edenSkipPlayMode] [-edenPlaySeconds &lt;n&gt;]
    ///         [-edenLive &lt;expectation.json&gt;]
    /// With -edenLive, the live connection is checked before play mode: Unity connects to the sync server named in the
    /// file (for this session only), runs the generate command that waited there while Unity was closed, and the
    /// scene must then show the newest synced revision.
    /// Exit code 0 when every check passed, 1 when a check failed, 2 when verification itself crashed.
    /// Also available as the menu item Eden Studio &gt; Verify Project.
    /// </summary>
    [InitializeOnLoad]
    public static class EdenVerify
    {
        const string ActiveKey = "EdenStudio.Verify.Active";
        const string StatePath = "Library/EdenStudio/verify-state.json";
        public const string DefaultOutPath = "Library/EdenStudio/verify.json";
        const double StartTimeoutSeconds = 60;
        const double PlayTimeoutSeconds = 240;
        const double LiveTimeoutSeconds = 90;

        static VerifyState state;
        static bool hooked;
        static LiveExpectation live;
        static bool liveDone, liveOk, liveReported;
        static string liveMessage = "";

        static EdenVerify()
        {
            // play mode reloads scripts; pick the run up again where it was
            if (!SessionState.GetBool(ActiveKey, false)) return;
            state = LoadState();
            if (state == null)
            {
                SessionState.EraseBool(ActiveKey);
                return;
            }
            Hook();
        }

        /// <summary>Entry point for -executeMethod.</summary>
        public static void Run()
        {
            Start(true);
        }

        [MenuItem("Eden Studio/Verify Project (generate, regenerate, play)", false, 60)]
        public static void RunFromMenu()
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode)
            {
                EditorUtility.DisplayDialog("Eden Studio", "Stop play mode first.", "OK");
                return;
            }
            Start(false);
        }

        static void Start(bool batch)
        {
            state = new VerifyState
            {
                batch = batch,
                outPath = Arg("-edenVerifyOut") ?? DefaultOutPath,
                playSeconds = ParseDouble(Arg("-edenPlaySeconds"), 45),
            };
            var r = state.result;
            r.unityVersion = Application.unityVersion;
            r.platform = Application.platform.ToString();
            r.graphics = SystemInfo.graphicsDeviceType.ToString();
            r.startedAt = DateTime.UtcNow.ToString("o");
            try
            {
                var list = EdenAutoSetup.ReadList();
                if (list == null || list.scenes.Count == 0)
                {
                    Check("", "project data", false, "There is no " + EdenAutoSetup.ListPath + " listing scenes. Export the project from Eden Studio.");
                    Finish();
                    return;
                }
                r.projectName = list.projectName;
                Log("Verifying \\"" + list.projectName + "\\" in Unity " + r.unityVersion + " (" + r.platform + ", graphics " + r.graphics + "): " + list.scenes.Count + " scene(s).");
                foreach (var s in list.scenes) VerifyScene(s, batch);
                if (r.checks.All(c => c.ok)) VerifyManualWork(list.scenes[0], batch);

                string buildPath = Arg("-edenBuildPlayer");
                if (!string.IsNullOrEmpty(buildPath)) BuildPlayer(list, buildPath);

                bool play = !HasArg("-edenSkipPlayMode") && r.checks.All(c => c.ok || c.name == "player build");
                if (!play && !HasArg("-edenSkipPlayMode")) Check("", "play mode", false, "Skipped because an earlier check failed.");
                state.playScene = list.scenes[0].scene;
                state.playAfterLive = play;
                string liveFile = Arg("-edenLive");
                if (!string.IsNullOrEmpty(liveFile))
                {
                    BeginLive(liveFile);
                    return;
                }
                if (play) BeginPlay(state.playScene);
                else Finish();
            }
            catch (Exception ex)
            {
                Crash(ex);
            }
        }

        // ------------------------------------------------------------------ edit-mode checks

        static void VerifyScene(AutoGenerateScene s, bool batch)
        {
            string label = string.IsNullOrEmpty(s.mapName) ? s.scene : s.mapName;
            BuildManifest m;
            try
            {
                m = EdenUnity.ParseManifest(File.ReadAllText(s.manifest));
                Check(label, "manifest", m.contentHash == s.contentHash, "format " + m.format + " v" + m.formatVersion + ", " + m.entities.Count + " entities, " + m.meshes.Count + " meshes, " + m.navigable.Count + " walkable rings" + (m.contentHash == s.contentHash ? "" : "; content hash differs from eden-autogenerate.json"));
            }
            catch (Exception ex)
            {
                Check(label, "manifest", false, ex.Message);
                return;
            }

            GenerationReport first;
            try
            {
                first = EdenSceneGenerator.Generate(s.manifest, s.scene, !batch);
                state.result.reports.Add(first);
                Check(label, "generate", true, first.Summary() + " in " + first.seconds + " s");
            }
            catch (Exception ex)
            {
                Check(label, "generate", false, ex.GetType().Name + ": " + ex.Message);
                return;
            }

            var scene = SceneManager.GetActiveScene();
            CheckStructure(label, m, scene);
            int objects = CountObjects(scene);
            int generated = Generated(scene).Count;

            // regenerate: must change nothing and duplicate nothing
            try
            {
                var second = EdenSceneGenerator.Generate(s.manifest, s.scene, !batch);
                state.result.reports.Add(second);
                scene = SceneManager.GetActiveScene();
                int objects2 = CountObjects(scene), generated2 = Generated(scene).Count;
                bool same = second.created == 0 && second.updated == 0 && second.removed == 0 && second.orphaned == 0 && objects2 == objects && generated2 == generated;
                Check(label, "regenerate without duplicates", same, second.Summary() + "; objects " + objects + " → " + objects2 + ", generated markers " + generated + " → " + generated2);
            }
            catch (Exception ex)
            {
                Check(label, "regenerate without duplicates", false, ex.Message);
            }

            // the saved scene reopens with the same content
            try
            {
                scene = EditorSceneManager.OpenScene(s.scene, OpenSceneMode.Single);
                int objects3 = CountObjects(scene);
                Check(label, "saved scene reopens", objects3 == objects && Generated(scene).Any(g => g.kind == "root"), objects3 + " objects after reopening " + s.scene);
            }
            catch (Exception ex)
            {
                Check(label, "saved scene reopens", false, ex.Message);
            }

            bool inBuild = EditorBuildSettings.scenes.Any(b => b.path == s.scene && b.enabled);
            Check(label, "scene in build settings", inBuild, inBuild ? "listed and enabled" : s.scene + " is missing from File > Build Settings");

            SimulateOnNavMesh(label, m);
        }

        // ------------------------------------------------------------------ your work survives regeneration (step E)

        const string ManualFolder = "Assets/EdenStudio/_VerifyManualWork";

        /// <summary>
        /// TESTING.md step E without the hands: in a copy of the scene, move a turret, add a cube of your own under
        /// Entities and give a wall a material asset of your own, then save. The blueprint then changes the way Eden
        /// Studio would change it (a monster camp moves, the vendor is deleted) and the scene is regenerated through
        /// the same path as Eden Studio › Generate Scenes From Data, from the saved file. The copy, its manifest and the
        /// material are deleted afterwards and the copy never stays in the build settings.
        /// </summary>
        static void VerifyManualWork(AutoGenerateScene s, bool batch)
        {
            string label = (string.IsNullOrEmpty(s.mapName) ? s.scene : s.mapName) + " (copy with your edits)";
            string scenePath = ManualFolder + "/ManualWork.unity";
            string manifestPath = ManualFolder + "/ManualWork.eden-build.json";
            // the copy must not become the "last generation" the bridge window and Eden Studio show
            string lastReport = File.Exists(EdenSceneGenerator.ReportPath) ? File.ReadAllText(EdenSceneGenerator.ReportPath) : null;
            try
            {
                if (AssetDatabase.IsValidFolder(ManualFolder)) AssetDatabase.DeleteAsset(ManualFolder);
                EdenSceneGenerator.EnsureFolder(ManualFolder);
                var m = EdenUnity.ParseManifest(File.ReadAllText(s.manifest));
                var turret = m.entities.FirstOrDefault(e => e.typeId == "turret");
                var camp = m.entities.FirstOrDefault(e => e.typeId == "monster");
                var gone = m.entities.FirstOrDefault(e => e.typeId == "vendor") ?? m.entities.LastOrDefault(e => e.typeId == "minion-spawner");
                var wall = m.meshes.FirstOrDefault(x => x.kind == "wall" && x.collider);
                if (turret == null || camp == null || gone == null || wall == null)
                {
                    Check(label, "your edits survive regeneration", false, "the map needs a turret, a monster camp, a vendor or spawner and a wall for this check");
                    return;
                }
                File.WriteAllText(manifestPath, File.ReadAllText(s.manifest));
                AssetDatabase.ImportAsset(manifestPath);
                EdenSceneGenerator.Generate(manifestPath, scenePath, !batch);

                // your edits in Unity, saved like you would save them
                var scene = SceneManager.GetActiveScene();
                var turretGo = FindGenerated(scene, "entity", turret.id);
                turretGo.transform.position += new Vector3(2f, 0f, 1f);
                Vector3 movedTo = turretGo.transform.localPosition;
                var cube = GameObject.CreatePrimitive(PrimitiveType.Cube);
                cube.name = "My cube";
                cube.transform.SetParent(FindGenerated(scene, "group", "entities").transform, false);
                cube.transform.localPosition = new Vector3((float)m.mapWidth / 2f, 3f, (float)m.mapHeight / 2f);
                var wallRenderer = FindGenerated(scene, "mesh", wall.id).GetComponent<MeshRenderer>();
                var myMaterial = new Material(wallRenderer.sharedMaterial) { name = "My stone", color = new Color(0.55f, 0.35f, 0.25f) };
                AssetDatabase.CreateAsset(myMaterial, ManualFolder + "/My stone.mat");
                wallRenderer.sharedMaterial = myMaterial;
                EditorSceneManager.MarkSceneDirty(scene);
                if (!EditorSceneManager.SaveScene(scene, scenePath)) throw new IOException("Unity could not save " + scenePath);

                // the blueprint changes in Eden Studio: a monster camp moves, the vendor (or a spawner) is deleted
                var campNow = m.entities.First(e => e.id == camp.id);
                campNow.position.x += 3;
                campNow.hash = campNow.hash + "-moved";
                m.entities.RemoveAll(e => e.id == gone.id);
                m.contentHash = m.contentHash + "-edited";
                File.WriteAllText(manifestPath, JsonUtility.ToJson(m, true));
                AssetDatabase.ImportAsset(manifestPath);

                // regenerate from the saved scene file
                scene = EditorSceneManager.OpenScene(scenePath, OpenSceneMode.Single);
                var second = EdenSceneGenerator.Generate(manifestPath, scenePath, !batch);
                state.result.reports.Add(second);
                scene = EditorSceneManager.OpenScene(scenePath, OpenSceneMode.Single);

                var problems = new List<string>();
                if (second.created != 0) problems.Add(second.created + " created (expected 0)");
                if (second.updated != 1) problems.Add(second.updated + " updated (expected 1, the camp)");
                if (second.removed != 1) problems.Add(second.removed + " removed (expected 1, the " + gone.typeId + ")");
                if (second.keptManual < 1) problems.Add("your moved turret was not reported as kept");
                var turretAfter = FindGenerated(scene, "entity", turret.id);
                if (turretAfter == null || (turretAfter.transform.localPosition - movedTo).magnitude > 1e-3f) problems.Add("your turret position was not kept");
                var campAfter = FindGenerated(scene, "entity", camp.id);
                if (campAfter == null || (campAfter.transform.localPosition - EdenUnity.ToWorld(campNow.position)).magnitude > 1e-3f) problems.Add("the moved camp did not follow the blueprint");
                if (FindGenerated(scene, "entity", gone.id) != null) problems.Add("the deleted " + gone.typeId + " is still there");
                var cubes = FindInScene<Transform>(scene).Where(t => t.name == "My cube").ToList();
                if (cubes.Count != 1 || cubes[0].parent == null || cubes[0].parent.GetComponent<EdenGenerated>() == null || cubes[0].parent.GetComponent<EdenGenerated>().stableId != "entities")
                    problems.Add(cubes.Count + " of your cubes under Entities (expected 1)");
                var wallAfter = FindGenerated(scene, "mesh", wall.id);
                string matPath = wallAfter == null ? "" : AssetDatabase.GetAssetPath(wallAfter.GetComponent<MeshRenderer>().sharedMaterial);
                if (matPath != ManualFolder + "/My stone.mat") problems.Add("the wall's material is " + (matPath == "" ? "not yours" : matPath));
                var dupes = Generated(scene).GroupBy(g => g.kind + ":" + g.stableId).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
                if (dupes.Count > 0) problems.Add("duplicated: " + string.Join(", ", dupes.Take(5).ToArray()));
                Check(label, "your edits survive regeneration", problems.Count == 0,
                    problems.Count == 0 ? second.Summary() + "; your turret position, your cube and your material kept; each id once" : string.Join("; ", problems.ToArray()));

                var third = EdenSceneGenerator.Generate(manifestPath, scenePath, !batch);
                Check(label, "regenerate again: nothing to do", third.created == 0 && third.updated == 0 && third.removed == 0 && third.orphaned == 0, third.Summary());
            }
            catch (Exception ex)
            {
                Check(label, "your edits survive regeneration", false, ex.GetType().Name + ": " + ex.Message);
            }
            finally
            {
                try
                {
                    EditorBuildSettings.scenes = EditorBuildSettings.scenes.Where(b => b.path != scenePath).ToArray();
                    EditorSceneManager.OpenScene(s.scene, OpenSceneMode.Single);
                    AssetDatabase.DeleteAsset(ManualFolder);
                    if (lastReport != null) File.WriteAllText(EdenSceneGenerator.ReportPath, lastReport);
                }
                catch (Exception ex)
                {
                    Log("Could not clean up " + ManualFolder + ": " + ex.Message);
                }
            }
        }

        static EdenGenerated FindGenerated(Scene scene, string kind, string id)
        {
            return Generated(scene).FirstOrDefault(g => g.kind == kind && g.stableId == id);
        }

        static void CheckStructure(string label, BuildManifest m, Scene scene)
        {
            var gens = Generated(scene);

            var roots = gens.Where(g => g.kind == "root").ToList();
            Check(label, "map root", roots.Count == 1 && roots[0].stableId == m.mapId, roots.Count + " root object(s)" + (roots.Count == 1 ? " for map id " + roots[0].stableId : ""));

            var dupes = gens.Where(g => g.kind != "orphan").GroupBy(g => g.kind + ":" + g.stableId).Where(x => x.Count() > 1).Select(x => x.Key + " ×" + x.Count()).ToList();
            Check(label, "stable ids are unique", dupes.Count == 0, dupes.Count == 0 ? gens.Count + " generated objects, no duplicated id" : string.Join(", ", dupes.Take(10).ToArray()));

            var missing = new List<string>();
            var twice = new List<string>();
            foreach (var e in m.entities)
            {
                int n = gens.Count(g => g.kind == "entity" && g.stableId == e.id);
                if (n == 0) missing.Add(e.name + " (" + e.typeId + ")");
                else if (n > 1) twice.Add(e.name + " ×" + n);
            }
            Check(label, "every entity generated once", missing.Count == 0 && twice.Count == 0,
                m.entities.Count + " entities" + (missing.Count > 0 ? "; missing: " + string.Join(", ", missing.Take(10).ToArray()) : "") + (twice.Count > 0 ? "; duplicated: " + string.Join(", ", twice.Take(10).ToArray()) : ""));

            var meshProblems = new List<string>();
            int colliders = 0;
            foreach (var src in m.meshes)
            {
                var g = gens.Where(x => x.kind == "mesh" && x.stableId == src.id).ToList();
                if (g.Count != 1)
                {
                    meshProblems.Add(src.name + ": " + g.Count + " objects");
                    continue;
                }
                var mf = g[0].GetComponent<MeshFilter>();
                if (mf == null || mf.sharedMesh == null || mf.sharedMesh.vertexCount == 0) meshProblems.Add(src.name + ": no mesh");
                var col = g[0].GetComponent<MeshCollider>();
                if (src.collider)
                {
                    if (col == null || col.sharedMesh == null) meshProblems.Add(src.name + " (" + src.kind + "): no collider");
                    else colliders++;
                }
            }
            Check(label, "meshes and colliders", meshProblems.Count == 0, m.meshes.Count + " meshes, " + colliders + " with colliders" + (meshProblems.Count > 0 ? "; " + string.Join("; ", meshProblems.Take(10).ToArray()) : ""));

            var games = FindInScene<EdenGame>(scene);
            string gameDetail;
            bool gameOk = games.Count == 1;
            if (!gameOk) gameDetail = games.Count + " Eden Game objects";
            else if (games[0].manifestAsset == null)
            {
                gameOk = false;
                gameDetail = "Eden Game has no manifest assigned";
            }
            else
            {
                var parsed = EdenUnity.ParseManifest(games[0].manifestAsset.text);
                gameOk = parsed.contentHash == m.contentHash;
                gameDetail = "Eden Game uses " + AssetDatabase.GetAssetPath(games[0].manifestAsset) + (gameOk ? "" : " (a different manifest version)") + ", navigation " + games[0].navigation;
            }
            Check(label, "game controller", gameOk, gameDetail);

            var rigs = FindInScene<EdenCameraRig>(scene);
            var cams = FindInScene<Camera>(scene);
            var hud = FindInScene<EdenHud>(scene);
            Check(label, "camera and HUD", rigs.Count == 1 && cams.Count >= 1 && hud.Count == 1, rigs.Count + " camera rig(s), " + cams.Count + " camera(s), " + hud.Count + " HUD(s)");

            var lights = Generated(scene).Where(g => g.kind == "light").Select(g => g.GetComponent<Light>()).Where(l => l != null).ToList();
            Check(label, "sun light", lights.Count == 1 && lights[0].type == LightType.Directional, lights.Count + " generated light(s)");

            bool noGraphics = SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null;
            var matProblems = new List<string>();
            int renderers = 0;
            foreach (var r in FindInScene<Renderer>(scene))
            {
                renderers++;
                foreach (var mat in r.sharedMaterials)
                {
                    if (mat == null) matProblems.Add(r.gameObject.name + ": missing material");
                    else if (mat.shader == null || mat.shader.name == "Hidden/InternalErrorShader") matProblems.Add(r.gameObject.name + ": broken shader on " + mat.name);
                    else if (!noGraphics && !mat.shader.isSupported) matProblems.Add(r.gameObject.name + ": shader " + mat.shader.name + " is not supported here");
                }
            }
            Check(label, "materials and shaders", matProblems.Count == 0,
                renderers + " renderers" + (noGraphics ? " (no graphics device: shader support not testable)" : "") + (matProblems.Count > 0 ? "; " + string.Join("; ", matProblems.Distinct().Take(10).ToArray()) : ""));
        }

        // ------------------------------------------------------------------ simulation on the Unity NavMesh

        static void SimulateOnNavMesh(string label, BuildManifest m)
        {
            string problem;
            EdenNavMeshNavigator nav;
            try
            {
                nav = EdenNavMeshNavigator.Build(m, out problem);
            }
            catch (Exception ex)
            {
                nav = null;
                problem = ex.Message;
            }
            Check(label, "Unity NavMesh", nav != null, nav != null ? "built from " + m.navigable.Count + " walkable rings" : "could not be built: " + problem);
            if (nav == null) return;
            try
            {
                foreach (var c in SmokeTest.Run(m, nav)) Check(label, c.name, c.ok, c.detail + " (Unity NavMesh)");
            }
            catch (Exception ex)
            {
                Check(label, "simulation", false, ex.GetType().Name + ": " + ex.Message);
            }
            finally
            {
                nav.Dispose();
            }
        }

        // ------------------------------------------------------------------ player build

        static void BuildPlayer(AutoGenerateFile list, string path)
        {
            try
            {
                var target = EditorUserBuildSettings.activeBuildTarget;
                string ext = target == BuildTarget.StandaloneWindows || target == BuildTarget.StandaloneWindows64 ? ".exe"
                    : target == BuildTarget.StandaloneOSX ? ".app"
                    : target == BuildTarget.StandaloneLinux64 ? ".x86_64" : "";
                if (ext.Length > 0 && !path.EndsWith(ext, StringComparison.OrdinalIgnoreCase)) path += ext;
                var options = new BuildPlayerOptions
                {
                    scenes = list.scenes.Select(s => s.scene).ToArray(),
                    locationPathName = path,
                    target = target,
                    options = BuildOptions.None,
                };
                var report = BuildPipeline.BuildPlayer(options);
                var sum = report.summary;
                Check("", "player build", sum.result == BuildResult.Succeeded,
                    sum.result + " for " + target + ": " + path + ", " + (sum.totalSize / (1024.0 * 1024.0)).ToString("0.0") + " MB, " + sum.totalErrors + " errors, " + sum.totalWarnings + " warnings, " + sum.totalTime.TotalSeconds.ToString("0") + " s");
            }
            catch (Exception ex)
            {
                Check("", "player build", false, ex.GetType().Name + ": " + ex.Message);
            }
        }

        // ------------------------------------------------------------------ live connection

        static void BeginLive(string file)
        {
            try
            {
                live = JsonUtility.FromJson<LiveExpectation>(File.ReadAllText(file));
            }
            catch (Exception ex)
            {
                live = null;
                Check("", "live connection", false, "cannot read " + file + ": " + ex.Message);
            }
            if (live == null || !EdenBridgeConnection.ConnectForSession(live.link))
            {
                if (live != null) Check(LiveLabel(), "live connection", false, "not a connect link: " + live.link);
                EndLive();
                return;
            }
            liveDone = liveOk = liveReported = false;
            liveMessage = "";
            EdenBridgeConnection.CommandCompleted -= OnLiveCommand;
            EdenBridgeConnection.CommandCompleted += OnLiveCommand;
            string url, token;
            EdenBridgeConnection.ParseConnectLink(live.link, out url, out token);
            Log("Live connection: connecting to " + url + " for this session; a generate command for revision " + live.revision + " waits there.");
            state.phase = "live";
            state.phaseStartedAt = EditorApplication.timeSinceStartup;
            Hook();
        }

        static string LiveLabel()
        {
            return live != null && !string.IsNullOrEmpty(live.mapName) ? live.mapName : "live";
        }

        static void OnLiveCommand(RemoteCommand c, bool ok, string message, bool reported)
        {
            if (live == null || c.type != "generate" || c.mapId != live.mapId) return;
            liveDone = true;
            liveOk = ok;
            liveReported = reported;
            liveMessage = message ?? "";
        }

        static void TickLive(double elapsed)
        {
            string label = LiveLabel();
            if (!liveDone)
            {
                if (elapsed < LiveTimeoutSeconds) return;
                bool contact = EdenBridgeConnection.LastContact != default(DateTime);
                Check(label, "live connection", contact, EdenBridgeConnection.Status);
                Check(label, "waiting command runs on connect", false, "no generate command arrived within " + LiveTimeoutSeconds + " s");
                EndLive();
                return;
            }
            Check(label, "live connection", true, EdenBridgeConnection.Status + " (bridge " + EdenUnity.BridgeVersion + ", this session only)");
            Check(label, "waiting command runs on connect", liveOk && liveReported, liveMessage + (liveReported ? "; result reported to the server" : "; the result could not be reported to the server"));
            if (liveOk) CheckLiveScene(label);
            EndLive();
        }

        static void CheckLiveScene(string label)
        {
            var scene = EditorSceneManager.OpenScene(state.playScene, OpenSceneMode.Single);
            var game = FindInScene<EdenGame>(scene).FirstOrDefault();
            if (game == null || game.manifestAsset == null)
            {
                Check(label, "scene shows the newest revision", false, "no Eden Game with a manifest in " + state.playScene);
                return;
            }
            var m = EdenUnity.ParseManifest(game.manifestAsset.text);
            Check(label, "scene shows the newest revision", m.projectRevision == live.revision && m.mapId == live.mapId,
                "the scene's manifest is revision " + m.projectRevision + " of map " + m.mapId + "; the server's newest is revision " + live.revision);
            var gens = Generated(scene);
            var moved = gens.Where(g => g.kind == "entity" && g.stableId == live.entityId).ToList();
            var want = new Vector3((float)live.x, (float)live.y, (float)live.z);
            if (moved.Count != 1) Check(label, "edit made while Unity was closed arrives", false, moved.Count + " objects for " + live.entityName);
            else
            {
                var at = moved[0].transform.localPosition;
                float off = Vector3.Distance(at, want);
                Check(label, "edit made while Unity was closed arrives", off < 0.05f, live.entityName + " at " + at.ToString("F2") + ", expected " + want.ToString("F2"));
            }
            var dupes = gens.Where(g => g.kind != "orphan").GroupBy(g => g.kind + ":" + g.stableId).Where(x => x.Count() > 1).Select(x => x.Key + " ×" + x.Count()).ToList();
            Check(label, "no duplicates after the live update", dupes.Count == 0, dupes.Count == 0 ? gens.Count + " generated objects, each id once" : string.Join(", ", dupes.Take(10).ToArray()));
        }

        static void EndLive()
        {
            EdenBridgeConnection.CommandCompleted -= OnLiveCommand;
            EdenBridgeConnection.EndSession();
            live = null;
            if (state.playAfterLive) BeginPlay(state.playScene);
            else Finish();
        }

        // ------------------------------------------------------------------ play mode

        static void BeginPlay(string scenePath)
        {
            EditorSceneManager.OpenScene(scenePath, OpenSceneMode.Single);
            state.scene = scenePath;
            state.phase = "starting";
            state.phaseStartedAt = EditorApplication.timeSinceStartup;
            SaveState();
            SessionState.SetBool(ActiveKey, true);
            Hook();
            Log("Entering play mode in " + scenePath + ".");
            EditorApplication.EnterPlaymode();
        }

        static void Hook()
        {
            if (hooked) return;
            hooked = true;
            EditorApplication.update += Tick;
        }

        static void Unhook()
        {
            if (!hooked) return;
            hooked = false;
            EditorApplication.update -= Tick;
        }

        static void Tick()
        {
            if (state == null)
            {
                Unhook();
                return;
            }
            try
            {
                double elapsed = EditorApplication.timeSinceStartup - state.phaseStartedAt;
                if (elapsed < 0) elapsed = 0; // a restarted editor counts from zero again
                switch (state.phase)
                {
                    case "live":
                        TickLive(elapsed);
                        break;
                    case "starting":
                        TickStarting(elapsed);
                        break;
                    case "playing":
                        TickPlaying(elapsed);
                        break;
                    case "stopping":
                        if (!EditorApplication.isPlaying && !EditorApplication.isPlayingOrWillChangePlaymode) Finish();
                        else if (elapsed > 60) Finish();
                        break;
                    default:
                        Unhook();
                        break;
                }
            }
            catch (Exception ex)
            {
                if (state.phase == "live")
                {
                    Check(LiveLabel(), "live connection", false, ex.GetType().Name + ": " + ex.Message);
                    EndLive();
                    return;
                }
                Check(state.scene, "play mode", false, ex.GetType().Name + ": " + ex.Message);
                Stop();
            }
        }

        static void SetPhase(string phase)
        {
            state.phase = phase;
            state.phaseStartedAt = EditorApplication.timeSinceStartup;
            SaveState();
        }

        static void TickStarting(double elapsed)
        {
            if (!EditorApplication.isPlaying)
            {
                if (elapsed > StartTimeoutSeconds)
                {
                    Check(state.scene, "play mode starts", false, "Unity did not enter play mode within " + StartTimeoutSeconds + " s (compile errors?)");
                    Stop();
                }
                return;
            }
            var game = Object.FindObjectOfType<EdenGame>();
            if (game == null)
            {
                if (elapsed > StartTimeoutSeconds)
                {
                    Check(state.scene, "play mode starts", false, "no Eden Game in the scene");
                    Stop();
                }
                return;
            }
            if (game.LoadError != null)
            {
                Check(state.scene, "play mode starts", false, game.LoadError);
                Stop();
                return;
            }
            if (game.Sim == null)
            {
                if (elapsed > StartTimeoutSeconds)
                {
                    Check(state.scene, "play mode starts", false, "the game did not start");
                    Stop();
                }
                return;
            }
            var pl = game.Sim.Player;
            Check(state.scene, "play mode starts", pl != null, game.Navigator.Name + " navigation" + (game.NavigatorNote != null ? " (" + game.NavigatorNote + ")" : "") + ", " + game.Sim.Units.Count + " units, character " + (pl != null ? "at " + pl.pos : "missing"));
            Check(state.scene, "Unity NavMesh in play mode", game.NavigatorNote == null && game.Navigator is EdenNavMeshNavigator, game.NavigatorNote ?? "the character walks on the Unity NavMesh");
            if (pl == null)
            {
                Stop();
                return;
            }
            var target = SmokeTest.WalkTarget(game.Sim, 40);
            if (target == null)
            {
                Check(state.scene, "character walks (play mode)", false, "no reachable walk target");
                Stop();
                return;
            }
            game.speed = 4f;
            game.CommandAt(target.Value);
            state.startX = pl.pos.x;
            state.startY = pl.pos.y;
            state.targetX = target.Value.x;
            state.targetY = target.Value.y;
            state.startDistance = Vec2.Distance(pl.pos, target.Value);
            state.closest = state.startDistance;
            Log("Play mode: walking to " + target.Value + " (" + state.startDistance.ToString("0.0") + " m) at 4× speed.");
            SetPhase("playing");
        }

        static void TickPlaying(double elapsed)
        {
            var game = Object.FindObjectOfType<EdenGame>();
            if (!EditorApplication.isPlaying || game == null || game.Sim == null)
            {
                Check(state.scene, "play mode runs", false, "play mode stopped unexpectedly");
                Stop();
                return;
            }
            var current = game.Sim.Player;
            if (current != null && current.alive) state.closest = Math.Min(state.closest, Vec2.Distance(current.pos, new Vec2(state.targetX, state.targetY)));
            if (game.Sim.Time < state.playSeconds && elapsed < PlayTimeoutSeconds && game.Sim.Ended == null) return;

            var sim = game.Sim;
            var pl = sim.Player;
            var start = new Vec2(state.startX, state.startY);
            var target = new Vec2(state.targetX, state.targetY);
            double moved = pl != null ? Vec2.Distance(start, pl.pos) : 0;
            double left = pl != null ? Vec2.Distance(pl.pos, target) : state.startDistance;
            Check(state.scene, "play mode runs", sim.Time >= Math.Min(state.playSeconds, 5), sim.Time.ToString("0.0") + " s of game time in " + elapsed.ToString("0.0") + " s" + (sim.Ended != null ? "; match ended, winner " + sim.Ended.winner : ""));
            Check(state.scene, "character walks (play mode)", state.closest <= 1.5, "clicked " + target + " (" + state.startDistance.ToString("0.0") + " m away): came within " + state.closest.ToString("0.0") + " m; now " + moved.ToString("0.0") + " m from the start, " + left.ToString("0.0") + " m from the target");
            Check(state.scene, "collision check (play mode)", game.WallChecks > 0 && game.WallViolations == 0, game.WallChecks + " unit positions checked, " + game.WallViolations + " inside walls or water" + (game.LastViolation != null ? " (" + game.LastViolation + ")" : ""));

            var views = Object.FindObjectsOfType<EdenUnitView>();
            int alive = sim.Units.Count(u => u.alive);
            Check(state.scene, "units are visible", views.Length >= alive, views.Length + " unit views for " + alive + " living units (" + sim.Units.Count(u => u.kind == "minion" && u.alive) + " minions, " + sim.Units.Count(u => (u.kind == "monster" || u.kind == "boss") && u.alive) + " monsters)");

            var rig = game.cameraRig;
            Check(state.scene, "camera follows the character", rig != null && rig.target != null, rig == null ? "no camera rig" : rig.target != null ? "following " + rig.target.name : "no target");

            // visual settings change live (the HUD's art controls do the same)
            var light = Object.FindObjectsOfType<Light>().FirstOrDefault(l => l.type == LightType.Directional);
            if (light != null && game.LiveVisual != null)
            {
                float before = light.intensity;
                double wanted = Math.Abs(game.LiveVisual.sunIntensity - 0.3) < 0.05 ? 1.4 : 0.3;
                game.LiveVisual.sunIntensity = wanted;
                game.LiveVisual.shadowsEnabled = !game.LiveVisual.shadowsEnabled;
                game.ApplyVisual();
                bool changed = Math.Abs(light.intensity - wanted) < 1e-3 && (light.shadows != LightShadows.None) == game.LiveVisual.shadowsEnabled;
                Check(state.scene, "visual settings apply live", changed, "sun intensity " + before.ToString("0.00") + " → " + light.intensity.ToString("0.00") + ", shadows " + light.shadows);
            }
            else Check(state.scene, "visual settings apply live", false, light == null ? "no directional light" : "no live visual profile");
            Stop();
        }

        static void Stop()
        {
            SetPhase("stopping");
            if (EditorApplication.isPlaying) EditorApplication.ExitPlaymode();
            else Finish();
        }

        // ------------------------------------------------------------------ results

        static void Check(string scene, string name, bool ok, string detail)
        {
            state.result.checks.Add(new VerifyCheck { scene = scene ?? "", name = name, ok = ok, detail = detail ?? "" });
            string line = "[Eden Verify] " + (ok ? "PASS " : "FAIL ") + (string.IsNullOrEmpty(scene) ? "" : scene + " › ") + name + ": " + detail;
            if (ok) Debug.Log(line);
            else Debug.LogError(line);
            if (state.phase == "starting" || state.phase == "playing" || state.phase == "stopping") SaveState();
        }

        static void Log(string message)
        {
            Debug.Log("[Eden Verify] " + message);
        }

        static void Crash(Exception ex)
        {
            Debug.LogException(ex);
            if (state != null)
            {
                Check("", "verification", false, "crashed: " + ex.GetType().Name + ": " + ex.Message);
                Finish(2);
            }
            else if (Application.isBatchMode) EditorApplication.Exit(2);
        }

        static void Finish(int crashCode = 0)
        {
            Unhook();
            SessionState.EraseBool(ActiveKey);
            var r = state.result;
            r.finished = true;
            r.finishedAt = DateTime.UtcNow.ToString("o");
            r.failures = r.checks.Count(c => !c.ok);
            r.passed = r.failures == 0 && r.checks.Count > 0;
            string outPath = state.outPath;
            bool batch = state.batch;
            try
            {
                string dir = Path.GetDirectoryName(Path.GetFullPath(outPath));
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                File.WriteAllText(outPath, JsonUtility.ToJson(r, true));
            }
            catch (Exception ex)
            {
                Debug.LogError("[Eden Verify] Could not write " + outPath + ": " + ex.Message);
            }
            try
            {
                if (File.Exists(StatePath)) File.Delete(StatePath);
            }
            catch (Exception)
            {
                // only a leftover file
            }
            string summary = (r.passed ? "PASSED" : "FAILED") + ": " + (r.checks.Count - r.failures) + " of " + r.checks.Count + " checks passed. Results: " + Path.GetFullPath(outPath);
            if (r.passed) Debug.Log("[Eden Verify] " + summary);
            else Debug.LogError("[Eden Verify] " + summary);
            state = null;
            if (batch) EditorApplication.Exit(crashCode != 0 ? crashCode : r.passed ? 0 : 1);
            else
            {
                var failed = r.checks.Where(c => !c.ok).Take(8).Select(c => "• " + c.name + ": " + c.detail).ToArray();
                EditorUtility.DisplayDialog("Eden Studio", summary + (failed.Length > 0 ? "\\n\\n" + string.Join("\\n", failed) : ""), "OK");
            }
        }

        static void SaveState()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(StatePath));
            File.WriteAllText(StatePath, JsonUtility.ToJson(state));
        }

        static VerifyState LoadState()
        {
            try
            {
                if (!File.Exists(StatePath)) return null;
                return JsonUtility.FromJson<VerifyState>(File.ReadAllText(StatePath));
            }
            catch (Exception)
            {
                return null;
            }
        }

        // ------------------------------------------------------------------ helpers

        static List<EdenGenerated> Generated(Scene scene)
        {
            return FindInScene<EdenGenerated>(scene);
        }

        static List<T> FindInScene<T>(Scene scene) where T : Component
        {
            var list = new List<T>();
            foreach (var root in scene.GetRootGameObjects()) list.AddRange(root.GetComponentsInChildren<T>(true));
            return list;
        }

        static int CountObjects(Scene scene)
        {
            return FindInScene<Transform>(scene).Count;
        }

        static string Arg(string name)
        {
            var args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return args[i + 1];
            return null;
        }

        static bool HasArg(string name)
        {
            return Environment.GetCommandLineArgs().Any(a => string.Equals(a, name, StringComparison.OrdinalIgnoreCase));
        }

        static double ParseDouble(string s, double fallback)
        {
            double v;
            return s != null && double.TryParse(s, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out v) && v > 0 ? v : fallback;
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenVerify-CKUOmUx8.js.map