var e=`using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using EdenStudio.Core;
using UnityEngine;
using UnityEngine.SceneManagement;
using Object = UnityEngine.Object;

namespace EdenStudio
{
    [Serializable]
    public class PlayerCheckItem
    {
        public string name = "";
        public bool ok;
        public string detail = "";
    }

    [Serializable]
    public class PlayerCheckResult
    {
        public string format = "eden-player-check";
        public int version = 1;
        public string unityVersion = "";
        public string platform = "";
        public string scene = "";
        public bool finished;
        public bool passed;
        public List<PlayerCheckItem> checks = new List<PlayerCheckItem>();
    }

    /// <summary>
    /// Self-check of a built standalone player, for \`npm run unity:verify\`: started with
    /// <c>-edenPlayerCheck &lt;result.json&gt;</c>, the player plays its first scene on its own (no editor, no Eden
    /// Studio), walks the character to a reachable point, watches the collision check, writes the result and quits
    /// (exit code 0 when everything passed). Without that argument this does nothing.
    /// </summary>
    [AddComponentMenu("")]
    public sealed class EdenPlayerCheck : MonoBehaviour
    {
        const double PlaySeconds = 30;
        const float StartTimeout = 60f;
        const float RunTimeout = 180f;

        string outPath = "";
        readonly PlayerCheckResult result = new PlayerCheckResult();
        float startedAt;
        bool walking;
        Vec2 start, target;
        double startDistance, closest;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Boot()
        {
            if (Application.isEditor) return;
            string path = Arg("-edenPlayerCheck");
            if (string.IsNullOrEmpty(path)) return;
            var go = new GameObject("Eden Player Check");
            DontDestroyOnLoad(go);
            go.AddComponent<EdenPlayerCheck>().outPath = path;
        }

        void Start()
        {
            startedAt = Time.realtimeSinceStartup;
            result.unityVersion = Application.unityVersion;
            result.platform = Application.platform.ToString();
            result.scene = SceneManager.GetActiveScene().path;
            Debug.Log("[Eden Player Check] " + result.platform + ", Unity " + result.unityVersion + ", scene " + result.scene);
        }

        void Update()
        {
            try
            {
                Step(Time.realtimeSinceStartup - startedAt);
            }
            catch (Exception ex)
            {
                Add("player check", false, ex.GetType().Name + ": " + ex.Message);
                Done();
            }
        }

        void Step(float elapsed)
        {
            var game = Object.FindObjectOfType<EdenGame>();
            if (!walking)
            {
                if (game == null || game.Sim == null || game.Sim.Player == null)
                {
                    if (elapsed < StartTimeout && (game == null || game.LoadError == null)) return;
                    Add("game starts", false, game == null ? "no Eden Game in " + result.scene : game.LoadError ?? "the simulation did not start");
                    Done();
                    return;
                }
                var sim = game.Sim;
                Add("game starts", true, sim.Units.Count + " units, " + game.Navigator.Name + " navigation" + (game.NavigatorNote != null ? " (" + game.NavigatorNote + ")" : "") + ", scene " + result.scene);
                Add("Unity NavMesh in the player", game.NavigatorNote == null && game.Navigator is EdenNavMeshNavigator, game.NavigatorNote ?? "the character walks on the Unity NavMesh");
                var t = SmokeTest.WalkTarget(sim, 40);
                if (t == null)
                {
                    Add("character walks", false, "no reachable walk target");
                    Done();
                    return;
                }
                target = t.Value;
                start = sim.Player.pos;
                startDistance = closest = Vec2.Distance(start, target);
                game.speed = 4f;
                game.CommandAt(target);
                walking = true;
                return;
            }
            if (game == null || game.Sim == null)
            {
                Add("game runs", false, "the game stopped");
                Done();
                return;
            }
            var pl = game.Sim.Player;
            if (pl != null && pl.alive) closest = Math.Min(closest, Vec2.Distance(pl.pos, target));
            if (game.Sim.Time < PlaySeconds && elapsed < RunTimeout && game.Sim.Ended == null) return;
            Add("game runs", game.Sim.Time >= 5, game.Sim.Time.ToString("0.0") + " s of game time in " + elapsed.ToString("0.0") + " s");
            Add("character walks", closest <= 1.5, "from " + start + " to " + target + " (" + startDistance.ToString("0.0") + " m): came within " + closest.ToString("0.0") + " m");
            Add("collision check", game.WallChecks > 0 && game.WallViolations == 0, game.WallChecks + " unit positions, " + game.WallViolations + " inside walls or water" + (game.LastViolation != null ? " (" + game.LastViolation + ")" : ""));
            int minions = game.Sim.Units.Count(u => u.kind == "minion");
            bool spawners = game.Manifest.entities.Any(e => e.typeId == "minion-spawner");
            Add("minions and monsters", !spawners || minions > 0, minions + " minions spawned, " + game.Sim.Units.Count(u => (u.kind == "monster" || u.kind == "boss") && u.alive) + " monsters alive");
            Done();
        }

        void Add(string name, bool ok, string detail)
        {
            result.checks.Add(new PlayerCheckItem { name = name, ok = ok, detail = detail ?? "" });
            string line = "[Eden Player Check] " + (ok ? "PASS " : "FAIL ") + name + ": " + detail;
            if (ok) Debug.Log(line);
            else Debug.LogError(line);
        }

        void Done()
        {
            enabled = false;
            result.finished = true;
            result.passed = result.checks.Count > 0 && result.checks.All(c => c.ok);
            try
            {
                string dir = Path.GetDirectoryName(Path.GetFullPath(outPath));
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                File.WriteAllText(outPath, JsonUtility.ToJson(result, true));
            }
            catch (Exception ex)
            {
                Debug.LogError("[Eden Player Check] Could not write " + outPath + ": " + ex.Message);
            }
            Application.Quit(result.passed ? 0 : 1);
        }

        static string Arg(string name)
        {
            var args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return args[i + 1];
            return null;
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenPlayerCheck-BZf6-Lfv.js.map