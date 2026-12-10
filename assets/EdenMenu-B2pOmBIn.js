var e=`using System;
using System.IO;
using UnityEditor;
using UnityEngine;

namespace EdenStudio.Editor
{
    public static class EdenMenu
    {
        [MenuItem("Eden Studio/Generate Scenes From Data", false, 20)]
        public static void GenerateAll()
        {
            var reports = EdenAutoSetup.Run(true);
            if (reports.Count == 0 && EdenAutoSetup.ReadList() == null)
                EditorUtility.DisplayDialog("Eden Studio", "There is no " + EdenAutoSetup.ListPath + " in this project. Use Eden Studio > Load a manifest file…, or export the project from Eden Studio.", "OK");
        }

        [MenuItem("Eden Studio/Load Manifest File…", false, 21)]
        public static void LoadManifestFile()
        {
            string src = EditorUtility.OpenFilePanel("Eden build manifest", "", "json");
            if (string.IsNullOrEmpty(src)) return;
            try
            {
                string text = File.ReadAllText(src);
                var m = EdenUnity.ParseManifest(text);
                string baseName = EdenUnity.MapFileBase(m.mapName, m.mapId);
                EdenSceneGenerator.EnsureFolder(EdenSceneGenerator.DataFolder);
                string dest = EdenSceneGenerator.DataFolder + "/" + baseName + ".eden-build.json";
                File.WriteAllText(dest, text);
                AssetDatabase.ImportAsset(dest, ImportAssetOptions.ForceUpdate);
                EdenSceneGenerator.Generate(dest, EdenSceneGenerator.SceneFolder + "/" + baseName + ".unity", true);
            }
            catch (OperationCanceledException)
            {
            }
            catch (Exception ex)
            {
                EditorUtility.DisplayDialog("Eden Studio", "Could not load the manifest: " + ex.Message, "OK");
            }
        }

        [MenuItem("Eden Studio/Lock Selected (regeneration leaves it alone)", false, 40)]
        public static void LockSelected()
        {
            SetLocked(true);
        }

        [MenuItem("Eden Studio/Unlock Selected", false, 41)]
        public static void UnlockSelected()
        {
            SetLocked(false);
        }

        static void SetLocked(bool value)
        {
            int n = 0;
            foreach (var go in Selection.gameObjects)
            {
                var g = go.GetComponent<EdenGenerated>();
                if (g == null) continue;
                Undo.RecordObject(g, value ? "Lock Eden object" : "Unlock Eden object");
                g.locked = value;
                EditorUtility.SetDirty(g);
                n++;
            }
            Debug.Log("[Eden Studio] " + (value ? "Locked " : "Unlocked ") + n + " generated object(s).");
        }

        [MenuItem("Eden Studio/Lock Selected (regeneration leaves it alone)", true)]
        [MenuItem("Eden Studio/Unlock Selected", true)]
        static bool HasGeneratedSelection()
        {
            foreach (var go in Selection.gameObjects) if (go.GetComponent<EdenGenerated>() != null) return true;
            return false;
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenMenu-B2pOmBIn.js.map