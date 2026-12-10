var e=`using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;

namespace EdenStudio.Editor
{
    /// <summary>Eden Studio window: connect to the sync server, generate scenes, see what changed.</summary>
    public sealed class EdenBridgeWindow : EditorWindow
    {
        string link = "";
        Vector2 scroll;

        [MenuItem("Eden Studio/Open Eden Studio Window", false, 0)]
        [MenuItem("Window/Eden Studio")]
        public static void Open()
        {
            GetWindow<EdenBridgeWindow>("Eden Studio").Show();
        }

        void OnEnable()
        {
            EditorApplication.update += Repaint;
        }

        void OnDisable()
        {
            EditorApplication.update -= Repaint;
        }

        void OnGUI()
        {
            scroll = EditorGUILayout.BeginScrollView(scroll);
            EditorGUILayout.LabelField("Eden Studio Bridge " + EdenUnity.BridgeVersion, EditorStyles.boldLabel);

            EditorGUILayout.Space();
            EditorGUILayout.LabelField("Live connection", EditorStyles.boldLabel);
            EditorGUILayout.HelpBox("Run the Eden sync server (npm start in the Eden Studio folder), then paste the connect link it prints or the one from Eden Studio > Settings > Sync. Unity checks the server every 2 seconds; Eden Studio can then regenerate the map and start or stop play mode here.", MessageType.None);
            EditorGUILayout.BeginHorizontal();
            link = EditorGUILayout.TextField("Connect link", link);
            if (GUILayout.Button("Use", GUILayout.Width(50)))
            {
                if (EdenBridgeConnection.ApplyConnectLink(link))
                {
                    link = "";
                    EdenBridgeConnection.Enabled = true;
                }
                else ShowNotification(new GUIContent("Paste a link that contains #/connect/"));
            }
            EditorGUILayout.EndHorizontal();
            EdenBridgeConnection.ServerUrl = EditorGUILayout.TextField("Server", EdenBridgeConnection.ServerUrl);
            EdenBridgeConnection.Token = EditorGUILayout.PasswordField("Access token", EdenBridgeConnection.Token);
            EditorGUILayout.BeginHorizontal();
            if (!EdenBridgeConnection.Enabled)
            {
                if (GUILayout.Button("Connect")) EdenBridgeConnection.Enabled = true;
            }
            else if (GUILayout.Button("Disconnect")) EdenBridgeConnection.Enabled = false;
            EditorGUILayout.EndHorizontal();
            EditorGUILayout.LabelField("Status", EdenBridgeConnection.Status ?? "");
            if (EdenBridgeConnection.LastContact != default(DateTime)) EditorGUILayout.LabelField("Last contact", EdenBridgeConnection.LastContact.ToString("HH:mm:ss"));
            if (!string.IsNullOrEmpty(EdenBridgeConnection.LastCommand)) EditorGUILayout.LabelField("Last command", EdenBridgeConnection.LastCommand);
            if (!string.IsNullOrEmpty(EdenBridgeConnection.LastError)) EditorGUILayout.HelpBox(EdenBridgeConnection.LastError, MessageType.Warning);

            EditorGUILayout.Space();
            EditorGUILayout.LabelField("Maps in this project", EditorStyles.boldLabel);
            var manifests = Directory.Exists(EdenSceneGenerator.DataFolder)
                ? Directory.GetFiles(EdenSceneGenerator.DataFolder, "*.eden-build.json").Select(p => p.Replace('\\\\', '/')).OrderBy(p => p).ToArray()
                : new string[0];
            if (manifests.Length == 0) EditorGUILayout.HelpBox("No Eden build manifests in " + EdenSceneGenerator.DataFolder + " yet. Export the project from Eden Studio (Unity page), connect above, or load a manifest file.", MessageType.Info);
            foreach (var path in manifests)
            {
                string baseName = Path.GetFileName(path).Replace(".eden-build.json", "");
                string scene = EdenSceneGenerator.SceneFolder + "/" + baseName + ".unity";
                EditorGUILayout.BeginHorizontal();
                EditorGUILayout.LabelField(baseName, File.Exists(scene) ? "scene ready" : "not generated yet");
                if (GUILayout.Button(File.Exists(scene) ? "Regenerate" : "Generate", GUILayout.Width(90))) Run(path, scene);
                GUI.enabled = File.Exists(scene);
                if (GUILayout.Button("Open", GUILayout.Width(50))) UnityEditor.SceneManagement.EditorSceneManager.OpenScene(scene);
                GUI.enabled = true;
                EditorGUILayout.EndHorizontal();
            }
            if (GUILayout.Button("Load a manifest file…")) EdenMenu.LoadManifestFile();

            var report = EdenBridgeConnection.LastReport ?? EdenSceneGenerator.LastReport();
            if (report != null)
            {
                EditorGUILayout.Space();
                EditorGUILayout.LabelField("Last generation", EditorStyles.boldLabel);
                EditorGUILayout.HelpBox(report.Summary(), MessageType.Info);
                foreach (var n in report.notes) EditorGUILayout.HelpBox(n, MessageType.None);
                foreach (var c in report.changes.Take(60)) EditorGUILayout.LabelField(c, EditorStyles.wordWrappedMiniLabel);
            }
            EditorGUILayout.EndScrollView();
        }

        static void Run(string manifest, string scene)
        {
            try
            {
                EdenSceneGenerator.Generate(manifest, scene, true);
            }
            catch (OperationCanceledException)
            {
            }
            catch (Exception ex)
            {
                EditorUtility.DisplayDialog("Eden Studio", "Generation failed: " + ex.Message, "OK");
            }
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenBridgeWindow-tNQxlqXV.js.map