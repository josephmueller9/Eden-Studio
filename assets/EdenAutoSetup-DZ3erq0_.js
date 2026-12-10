var e=`using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace EdenStudio.Editor
{
    [Serializable]
    public class AutoGenerateScene
    {
        public string manifest = "";
        public string scene = "";
        public string mapName = "";
        public string contentHash = "";
    }

    [Serializable]
    public class AutoGenerateFile
    {
        public string format = "";
        public int version;
        public string projectId = "";
        public string projectName = "";
        public List<AutoGenerateScene> scenes = new List<AutoGenerateScene>();
    }

    [Serializable]
    class AutoGenerateState
    {
        public List<AutoGenerateScene> done = new List<AutoGenerateScene>();
    }

    /// <summary>
    /// When a project exported by Eden Studio is opened for the first time (or its data changed), generates
    /// the scenes listed in Assets/EdenStudio/Data/eden-autogenerate.json and opens the first one.
    /// Generation is idempotent, so running it again never duplicates objects.
    /// </summary>
    [InitializeOnLoad]
    public static class EdenAutoSetup
    {
        public const string ListPath = EdenSceneGenerator.DataFolder + "/eden-autogenerate.json";
        const string StatePath = "Library/EdenStudio/autogenerate-state.json";

        static EdenAutoSetup()
        {
            if (Application.isBatchMode) return;
            Schedule(0);
        }

        /// <summary>Runs once Unity has finished importing and compiling (on first open it may still be busy).</summary>
        static void Schedule(int attempt)
        {
            EditorApplication.delayCall += () =>
            {
                if ((EditorApplication.isCompiling || EditorApplication.isUpdating) && attempt < 600)
                {
                    Schedule(attempt + 1);
                    return;
                }
                Run(false);
            };
        }

        public static AutoGenerateFile ReadList()
        {
            if (!File.Exists(ListPath)) return null;
            var f = JsonUtility.FromJson<AutoGenerateFile>(File.ReadAllText(ListPath));
            return f != null && f.format == "eden-autogenerate" ? f : null;
        }

        /// <summary>Generates every listed scene that is missing or out of date (or all of them when forced).</summary>
        public static List<GenerationReport> Run(bool force)
        {
            var reports = new List<GenerationReport>();
            if (EditorApplication.isPlayingOrWillChangePlaymode || EditorApplication.isCompiling) return reports;
            AutoGenerateFile list;
            try
            {
                list = ReadList();
            }
            catch (Exception ex)
            {
                Debug.LogError("[Eden Studio] Could not read " + ListPath + ": " + ex.Message);
                return reports;
            }
            if (list == null || list.scenes.Count == 0) return reports;
            var state = ReadState();
            string firstScene = null;
            foreach (var s in list.scenes)
            {
                var prev = state.done.FirstOrDefault(d => d.scene == s.scene);
                bool upToDate = prev != null && prev.contentHash == s.contentHash && File.Exists(s.scene);
                if (upToDate && !force) continue;
                try
                {
                    var report = EdenSceneGenerator.Generate(s.manifest, s.scene, force);
                    reports.Add(report);
                    state.done.RemoveAll(d => d.scene == s.scene);
                    state.done.Add(s);
                    if (firstScene == null) firstScene = s.scene;
                }
                catch (Exception ex)
                {
                    Debug.LogError("[Eden Studio] Could not generate " + s.scene + ": " + ex.Message);
                    if (!force) break; // e.g. unsaved changes in an open scene: try again next time
                }
            }
            WriteState(state);
            if (firstScene != null && SceneManagerPath() != firstScene && File.Exists(firstScene)) EditorSceneManager.OpenScene(firstScene);
            if (reports.Count > 0) Debug.Log("[Eden Studio] Generated " + reports.Count + " scene(s) from Eden Studio data. Press Play to try the map.");
            return reports;
        }

        static string SceneManagerPath()
        {
            return UnityEngine.SceneManagement.SceneManager.GetActiveScene().path;
        }

        static AutoGenerateState ReadState()
        {
            try
            {
                if (File.Exists(StatePath)) return JsonUtility.FromJson<AutoGenerateState>(File.ReadAllText(StatePath)) ?? new AutoGenerateState();
            }
            catch (Exception)
            {
                // a damaged state file only means scenes are regenerated (which is safe)
            }
            return new AutoGenerateState();
        }

        static void WriteState(AutoGenerateState s)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(StatePath));
            File.WriteAllText(StatePath, JsonUtility.ToJson(s, true));
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenAutoSetup-DZ3erq0_.js.map