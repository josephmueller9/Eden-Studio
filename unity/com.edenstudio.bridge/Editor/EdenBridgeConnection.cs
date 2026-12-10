using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using UnityEditor;
using UnityEngine;
using UnityEngine.Networking;

namespace EdenStudio.Editor
{
    [Serializable]
    public class RemoteCommand
    {
        public string id = "";
        public string type = "";
        public string projectId = "";
        public string mapId = "";
    }

    [Serializable]
    class HeartbeatBody
    {
        public string bridgeVersion = EdenUnity.BridgeVersion;
        public string unityVersion = "";
        public string projectPath = "";
        public bool busy;
    }

    [Serializable]
    class HeartbeatReply
    {
        public List<RemoteCommand> commands = new List<RemoteCommand>();
    }

    [Serializable]
    class CommandResult
    {
        public bool ok;
        public string message = "";
        public GenerationReport report;
    }

    /// <summary>
    /// Keeps the Unity editor connected to an Eden sync server (the one Eden Studio syncs with). Unity polls
    /// the server every two seconds; Eden Studio can then ask it to regenerate a map, start play mode or stop
    /// it. Only these three fixed commands exist: the server can never make Unity run code or open files
    /// other than the generated manifests and scenes.
    /// </summary>
    [InitializeOnLoad]
    public static class EdenBridgeConnection
    {
        const string UrlKey = "EdenStudio.ServerUrl";
        const string TokenKey = "EdenStudio.Token";
        const string EnabledKey = "EdenStudio.Connected";
        const double Interval = 2.0;

        public static string Status { get; private set; }
        public static string LastError { get; private set; }
        public static DateTime LastContact { get; private set; }
        public static GenerationReport LastReport { get; private set; }
        public static string LastCommand { get; private set; }
        public static bool Busy { get; private set; }

        static double nextBeat;
        static UnityWebRequest inFlight;
        static readonly Queue<RemoteCommand> queue = new Queue<RemoteCommand>();

        public static string ServerUrl
        {
            get { return EditorPrefs.GetString(UrlKey, "http://localhost:8787"); }
            set { EditorPrefs.SetString(UrlKey, (value ?? "").Trim().TrimEnd('/')); }
        }

        public static string Token
        {
            get { return EditorPrefs.GetString(TokenKey, ""); }
            set { EditorPrefs.SetString(TokenKey, (value ?? "").Trim()); }
        }

        public static bool Enabled
        {
            get { return EditorPrefs.GetBool(EnabledKey, false); }
            set
            {
                EditorPrefs.SetBool(EnabledKey, value);
                Status = value ? "Connecting…" : "Disconnected";
                nextBeat = 0;
            }
        }

        static EdenBridgeConnection()
        {
            Status = Enabled ? "Connecting…" : "Disconnected";
            EditorApplication.update += Tick;
        }

        /// <summary>Reads a "#/connect/&lt;token&gt;" link or a plain server address.</summary>
        public static bool ApplyConnectLink(string link)
        {
            if (string.IsNullOrEmpty(link)) return false;
            link = link.Trim();
            int i = link.IndexOf("#/connect/", StringComparison.Ordinal);
            if (i < 0) return false;
            ServerUrl = link.Substring(0, i).TrimEnd('/');
            Token = Uri.UnescapeDataString(link.Substring(i + "#/connect/".Length));
            return true;
        }

        static void Tick()
        {
            if (!Enabled || inFlight != null) return;
            if (queue.Count > 0 && !Busy)
            {
                Execute(queue.Dequeue());
                return;
            }
            if (EditorApplication.timeSinceStartup < nextBeat) return;
            nextBeat = EditorApplication.timeSinceStartup + Interval;
            var body = new HeartbeatBody { unityVersion = Application.unityVersion, projectPath = Path.GetDirectoryName(Application.dataPath), busy = Busy };
            Send("POST", "/api/unity/heartbeat", JsonUtility.ToJson(body), (ok, text) =>
            {
                if (!ok) return;
                LastContact = DateTime.Now;
                Status = "Connected to " + ServerUrl;
                var reply = JsonUtility.FromJson<HeartbeatReply>(text);
                if (reply != null && reply.commands != null) foreach (var c in reply.commands) queue.Enqueue(c);
            });
        }

        static void Send(string method, string path, string json, Action<bool, string> done)
        {
            var req = new UnityWebRequest(ServerUrl + path, method);
            req.downloadHandler = new DownloadHandlerBuffer();
            if (json != null)
            {
                req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json));
                req.SetRequestHeader("Content-Type", "application/json");
            }
            if (!string.IsNullOrEmpty(Token)) req.SetRequestHeader("Authorization", "Bearer " + Token);
            req.timeout = 30;
            inFlight = req;
            var op = req.SendWebRequest();
            op.completed += _ =>
            {
                inFlight = null;
                bool ok = req.result == UnityWebRequest.Result.Success;
                string text = req.downloadHandler != null ? req.downloadHandler.text : "";
                if (!ok)
                {
                    LastError = req.responseCode == 401 ? "The server refused the access token. Copy the connect link from Eden Studio again." : req.error + (string.IsNullOrEmpty(text) ? "" : " — " + text);
                    Status = "Not connected (" + LastError + ")";
                }
                else LastError = null;
                req.Dispose();
                done(ok, text);
            };
        }

        static void Execute(RemoteCommand c)
        {
            LastCommand = c.type + " " + c.mapId;
            if (c.type == "stop")
            {
                bool wasPlaying = EditorApplication.isPlaying;
                EditorApplication.isPlaying = false;
                Reply(c, true, wasPlaying ? "Stopped play mode." : "Unity was not playing.", null, null);
                return;
            }
            if (c.type != "generate" && c.type != "play")
            {
                Reply(c, false, "Unknown command \"" + c.type + "\".", null, null);
                return;
            }
            if (EditorApplication.isPlaying)
            {
                Reply(c, false, "Unity is in play mode. Stop it before regenerating.", null, null);
                return;
            }
            Busy = true;
            Send("GET", "/api/projects/" + Uri.EscapeDataString(c.projectId) + "/manifest?map=" + Uri.EscapeDataString(c.mapId), null, (ok, text) =>
            {
                if (!ok)
                {
                    Busy = false;
                    Reply(c, false, "Could not download the map: " + LastError, null, null);
                    return;
                }
                GenerationReport report = null;
                try
                {
                    var m = EdenUnity.ParseManifest(text);
                    string baseName = EdenUnity.MapFileBase(m.mapName, m.mapId);
                    EdenSceneGenerator.EnsureFolder(EdenSceneGenerator.DataFolder);
                    string manifestPath = EdenSceneGenerator.DataFolder + "/" + baseName + ".eden-build.json";
                    File.WriteAllText(manifestPath, text);
                    AssetDatabase.ImportAsset(manifestPath, ImportAssetOptions.ForceUpdate);
                    report = EdenSceneGenerator.Generate(manifestPath, EdenSceneGenerator.SceneFolder + "/" + baseName + ".unity", false);
                    LastReport = report;
                }
                catch (Exception ex)
                {
                    Busy = false;
                    Reply(c, false, ex.Message, null, null);
                    return;
                }
                Busy = false;
                bool play = c.type == "play";
                Reply(c, true, report.Summary() + (play ? " Starting play mode." : ""), report, play ? (Action)(() => EditorApplication.isPlaying = true) : null);
            });
        }

        static void Reply(RemoteCommand c, bool ok, string message, GenerationReport report, Action after)
        {
            if (!ok) Debug.LogWarning("[Eden Studio] " + c.type + " failed: " + message);
            var body = JsonUtility.ToJson(new CommandResult { ok = ok, message = message, report = report });
            Send("POST", "/api/unity/commands/" + Uri.EscapeDataString(c.id) + "/result", body, (sent, _) =>
            {
                if (after != null) after();
            });
        }
    }
}
