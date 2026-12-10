using System;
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
        public double startX;
        public double startY;
        public double targetX;
        public double targetY;
        public VerifyResult result = new VerifyResult();
    }

    /// <summary>
    /// Verifies an Eden Studio Unity project end to end, inside Unity: generates every scene listed in
    /// eden-autogenerate.json, checks the generated objects, regenerates and checks nothing was duplicated,
    /// builds the Unity NavMesh and runs the gameplay simulation on it, optionally builds a standalone player,
    /// then enters play mode and walks the character around while the collision check watches.
    ///
    /// Command line (what `npm run unity:verify` runs):
    ///   Unity -batchmode -projectPath &lt;project&gt; -executeMethod EdenStudio.Editor.EdenVerify.Run
    ///         [-edenVerifyOut &lt;file.json&gt;] [-edenBuildPlayer &lt;path&gt;] [-edenSkipPlayMode] [-edenPlaySeconds &lt;n&gt;]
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

        static VerifyState state;
        static bool hooked;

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
                Log("Verifying \"" + list.projectName + "\" in Unity " + r.unityVersion + " (" + r.platform + ", graphics " + r.graphics + "): " + list.scenes.Count + " scene(s).");
                foreach (var s in list.scenes) VerifyScene(s, batch);

                string buildPath = Arg("-edenBuildPlayer");
                if (!string.IsNullOrEmpty(buildPath)) BuildPlayer(list, buildPath);

                bool play = !HasArg("-edenSkipPlayMode") && r.checks.All(c => c.ok || c.name == "player build");
                if (!play)
                {
                    if (!HasArg("-edenSkipPlayMode")) Check("", "play mode", false, "Skipped because an earlier check failed.");
                    Finish();
                    return;
                }
                BeginPlay(list.scenes[0].scene);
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
                var footprint = BlockedFootprint.FromManifest(m);

                // walk: the controllable character crosses the map
                var sim = new Simulation(m, nav, 1);
                var pl = sim.Player;
                if (pl == null)
                {
                    Check(label, "character walks", false, "the map has no player spawn");
                    return;
                }
                var start = pl.pos;
                var target = WalkTarget(m, nav, pl, 40);
                if (target == null)
                {
                    Check(label, "character walks", false, "no reachable walk target found from the spawn at " + start);
                    return;
                }
                string moveError = sim.Move(target.Value.x, target.Value.y);
                long checks = 0;
                var violations = new List<string>();
                int maxMinions = 0;
                double minionTravel = 0;
                var minionStart = new Dictionary<string, Vec2>();
                for (int i = 0; i < 1200; i++) // 60 s of game time
                {
                    sim.Step();
                    foreach (var u in sim.Units)
                    {
                        if (!u.alive || u.kind == "turret" || u.kind == "structure") continue;
                        checks++;
                        var b = footprint.BlockerAt(u.pos);
                        if (b != null && violations.Count < 10) violations.Add(u.name + " inside " + b + " at " + u.pos + " (t=" + sim.Time.ToString("0.00") + ")");
                        if (u.kind == "minion")
                        {
                            Vec2 s0;
                            if (!minionStart.TryGetValue(u.id, out s0)) minionStart[u.id] = u.pos;
                            else minionTravel = Math.Max(minionTravel, Vec2.Distance(s0, u.pos));
                        }
                    }
                    maxMinions = Math.Max(maxMinions, sim.Units.Count(u => u.kind == "minion" && u.alive));
                }
                double dist = Vec2.Distance(start, target.Value);
                double moved = Vec2.Distance(start, sim.Player.pos);
                double left = Vec2.Distance(sim.Player.pos, target.Value);
                Check(label, "character walks", moveError == null && moved >= Math.Min(5, dist * 0.5),
                    (moveError ?? "walked from " + start + " towards " + target.Value + " (" + dist.ToString("0.0") + " m): moved " + moved.ToString("0.0") + " m, " + left.ToString("0.0") + " m left"));
                Check(label, "no unit inside walls or water", violations.Count == 0 && checks > 0, checks + " unit positions checked over 60 s" + (violations.Count > 0 ? "; " + string.Join("; ", violations.ToArray()) : ""));

                bool hasSpawners = m.entities.Any(e => e.typeId == "minion-spawner" && e.runtimeSupported);
                if (hasSpawners)
                    Check(label, "minions spawn and walk their lanes", maxMinions > 0 && minionTravel >= 5, "up to " + maxMinions + " minions at once, furthest walked " + minionTravel.ToString("0.0") + " m");

                // fight: the character attacks the nearest monster; the monster reacts
                var sim2 = new Simulation(m, nav, 2);
                var p2 = sim2.Player;
                var monster = sim2.Units.Where(u => (u.kind == "monster" || u.kind == "boss") && u.alive).OrderBy(u => Vec2.Distance(u.pos, p2.pos)).FirstOrDefault();
                if (monster != null)
                {
                    string attack = sim2.Attack(monster.id);
                    var states = new HashSet<string>();
                    double playerHp = p2.hp;
                    long checks2 = 0;
                    int violations2 = 0;
                    for (int i = 0; i < 1600 && monster.alive && p2.alive; i++) // up to 80 s
                    {
                        sim2.Step();
                        states.Add(monster.state);
                        foreach (var u in sim2.Units)
                        {
                            if (!u.alive || u.kind == "turret" || u.kind == "structure") continue;
                            checks2++;
                            if (footprint.BlockerAt(u.pos) != null) violations2++;
                        }
                    }
                    bool hit = !monster.alive || monster.hp < monster.maxHp;
                    Check(label, "monster fights back", attack == null && hit && violations2 == 0,
                        (attack != null ? "attack refused: " + attack + "; " : "") + monster.name + " " + (monster.alive ? "at " + monster.hp.ToString("0") + "/" + monster.maxHp.ToString("0") + " hp" : "defeated")
                        + ", states seen: " + string.Join(", ", states.ToArray()) + ", character hp " + playerHp.ToString("0") + " → " + p2.hp.ToString("0")
                        + ", " + checks2 + " positions checked, " + violations2 + " inside walls");
                }
                else if (m.entities.Any(e => (e.typeId == "monster" || e.typeId == "boss") && e.runtimeSupported))
                    Check(label, "monster fights back", false, "the map has monsters but none spawned in the simulation");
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

        /// <summary>A reachable walkable point roughly maxDistance away, kept out of enemy turret range.</summary>
        static Vec2? WalkTarget(BuildManifest m, INavigator nav, SimUnit player, double maxDistance)
        {
            var candidates = new List<Vec2>();
            foreach (var p in m.paths) foreach (var pt in p.points) candidates.Add(Coords.FromEngine(pt, m.mapHeight));
            foreach (var e in m.entities) if (!e.blocking) candidates.Add(Coords.FromEngine(e.position, m.mapHeight));
            int steps = 12;
            for (int i = 1; i < steps; i++)
                for (int j = 1; j < steps; j++)
                    candidates.Add(new Vec2(m.mapWidth * i / steps, m.mapHeight * j / steps));
            var turrets = m.entities.Where(e => (e.typeId == "turret" || e.typeId == "structure") && e.team != player.team).ToList();
            var ordered = candidates
                .Where(c => nav.IsWalkable(c))
                .Where(c => turrets.All(t => Vec2.Distance(c, Coords.FromEngine(t.position, m.mapHeight)) > t.radius + Props.Num(t.props, "attackRange", 8) + 3))
                .Select(c => new { c, d = Vec2.Distance(c, player.pos) })
                .Where(x => x.d >= 8 && x.d <= maxDistance)
                .OrderByDescending(x => x.d)
                .Take(40);
            foreach (var x in ordered)
                if (nav.FindPath(player.pos, x.c) != null) return x.c;
            return null;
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
            var target = WalkTarget(game.Manifest, game.Navigator, pl, 40);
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
            if (game.Sim.Time < state.playSeconds && elapsed < PlayTimeoutSeconds && game.Sim.Ended == null) return;

            var sim = game.Sim;
            var pl = sim.Player;
            var start = new Vec2(state.startX, state.startY);
            var target = new Vec2(state.targetX, state.targetY);
            double moved = pl != null ? Vec2.Distance(start, pl.pos) : 0;
            double left = pl != null ? Vec2.Distance(pl.pos, target) : state.startDistance;
            Check(state.scene, "play mode runs", sim.Time >= Math.Min(state.playSeconds, 5), sim.Time.ToString("0.0") + " s of game time in " + elapsed.ToString("0.0") + " s" + (sim.Ended != null ? "; match ended, winner " + sim.Ended.winner : ""));
            Check(state.scene, "character walks (play mode)", pl != null && moved >= Math.Min(5, state.startDistance * 0.5), "clicked " + target + ": moved " + moved.ToString("0.0") + " m, " + left.ToString("0.0") + " m left");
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
                EditorUtility.DisplayDialog("Eden Studio", summary + (failed.Length > 0 ? "\n\n" + string.Join("\n", failed) : ""), "OK");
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
