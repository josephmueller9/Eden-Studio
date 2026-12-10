var e=`using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using EdenStudio.Core;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using Debug = UnityEngine.Debug;
using Object = UnityEngine.Object;

namespace EdenStudio.Editor
{
    /// <summary>What a generation run did. Shown in the console, the bridge window and Eden Studio.</summary>
    [Serializable]
    public class GenerationReport
    {
        public string mapName = "";
        public string mapId = "";
        public string scenePath = "";
        public string manifestPath = "";
        public string contentHash = "";
        public int created;
        public int updated;
        public int unchanged;
        public int removed;
        public int orphaned;
        public int keptManual;
        public int locked;
        public int userObjects;
        public double seconds;
        public List<string> changes = new List<string>();
        public List<string> notes = new List<string>();

        public string Summary()
        {
            return mapName + ": " + created + " created, " + updated + " updated, " + unchanged + " unchanged, " + removed + " removed"
                + (orphaned > 0 ? ", " + orphaned + " kept because you added things to them" : "")
                + (keptManual > 0 ? ", " + keptManual + " kept where you moved them" : "")
                + (locked > 0 ? ", " + locked + " locked" : "")
                + " (" + userObjects + " objects of yours left untouched)";
        }

        internal void Change(string line)
        {
            if (changes.Count < 300) changes.Add(line);
        }
    }

    /// <summary>
    /// Builds or updates a Unity scene from an Eden build manifest. Regeneration is idempotent: every
    /// generated object carries the stable id of its blueprint element, so running it again updates objects
    /// in place (no duplicates). Your work is preserved: objects you added are never touched, objects you
    /// moved keep your position, locked objects are skipped, renderers with your own materials keep them,
    /// and generated objects you attached things to are kept (marked) instead of deleted.
    /// </summary>
    public static class EdenSceneGenerator
    {
        public const string DataFolder = "Assets/EdenStudio/Data";
        public const string SceneFolder = "Assets/EdenStudio/Scenes";
        public const string GeneratedFolder = "Assets/EdenStudio/Generated";
        public const string ReportPath = "Library/EdenStudio/last-generation.json";

        /// <summary>Generates (or regenerates) the scene for a manifest asset and saves it.</summary>
        /// <param name="interactive">When false, never shows dialogs: refuses instead if open scenes have unsaved changes.</param>
        public static GenerationReport Generate(string manifestPath, string scenePath, bool interactive)
        {
            var watch = Stopwatch.StartNew();
            if (EditorApplication.isPlayingOrWillChangePlaymode) throw new InvalidOperationException("Stop play mode before generating scenes.");
            if (!File.Exists(manifestPath)) throw new FileNotFoundException("Manifest not found: " + manifestPath);
            var manifest = EdenUnity.ParseManifest(File.ReadAllText(manifestPath));
            if (string.IsNullOrEmpty(scenePath)) scenePath = SceneFolder + "/" + EdenUnity.MapFileBase(manifest.mapName, manifest.mapId) + ".unity";

            AssetDatabase.ImportAsset(manifestPath);
            var manifestAsset = AssetDatabase.LoadAssetAtPath<TextAsset>(manifestPath);
            if (manifestAsset == null) throw new InvalidOperationException("Unity did not import " + manifestPath + " as a text asset.");

            // never discard unsaved work in open scenes
            for (int i = 0; i < SceneManager.sceneCount; i++)
            {
                var open = SceneManager.GetSceneAt(i);
                if (!open.isDirty) continue;
                if (open.path == scenePath) continue;
                if (!interactive) throw new InvalidOperationException("The open scene \\"" + open.name + "\\" has unsaved changes. Save it, then generate again.");
                if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) throw new OperationCanceledException("Generation cancelled.");
                break;
            }

            EnsureFolder(Path.GetDirectoryName(scenePath).Replace('\\\\', '/'));
            Scene scene;
            bool newScene = !File.Exists(scenePath);
            if (newScene) scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            else
            {
                scene = SceneManager.GetActiveScene();
                if (scene.path != scenePath) scene = EditorSceneManager.OpenScene(scenePath, OpenSceneMode.Single);
            }
            SceneManager.SetActiveScene(scene);

            var report = GenerateIntoScene(manifest, manifestAsset, scene);
            report.manifestPath = manifestPath;
            report.scenePath = scenePath;
            if (newScene) report.notes.Add("Created the scene " + scenePath + ".");
            EditorSceneManager.MarkSceneDirty(scene);
            if (!EditorSceneManager.SaveScene(scene, scenePath)) throw new IOException("Unity could not save " + scenePath + ".");
            AddToBuildSettings(scenePath);
            AssetDatabase.SaveAssets();
            report.seconds = Math.Round(watch.Elapsed.TotalSeconds, 2);
            WriteReport(report);
            Debug.Log("[Eden Studio] " + report.Summary() + "\\n" + string.Join("\\n", report.changes.Take(40).ToArray()));
            foreach (var n in report.notes) Debug.Log("[Eden Studio] " + n);
            return report;
        }

        sealed class Context
        {
            public BuildManifest m;
            public GenerationReport report;
            public string assetFolder;
            public Dictionary<string, EdenGenerated> index = new Dictionary<string, EdenGenerated>();
            public HashSet<string> visited = new HashSet<string>();
        }

        static string Key(string kind, string id)
        {
            return kind + ":" + id;
        }

        /// <summary>Generates into an open scene without saving (used by Generate and the tests).</summary>
        public static GenerationReport GenerateIntoScene(BuildManifest m, TextAsset manifestAsset, Scene scene)
        {
            var ctx = new Context
            {
                m = m,
                report = new GenerationReport { mapName = m.mapName, mapId = m.mapId, contentHash = m.contentHash },
                assetFolder = GeneratedFolder + "/" + EdenUnity.MapFileBase(m.mapName, m.mapId),
            };
            EnsureFolder(ctx.assetFolder + "/Meshes");
            EnsureFolder(ctx.assetFolder + "/Materials");

            var root = FindRoot(scene, m.mapId);
            if (root == null)
            {
                var go = new GameObject("Eden Map: " + m.mapName);
                SceneManager.MoveGameObjectToScene(go, scene);
                root = go.AddComponent<EdenGenerated>();
                root.kind = "root";
                root.stableId = m.mapId;
                root.RecordTransform();
                ctx.report.created++;
                ctx.report.Change("Created the map root.");
            }
            else if (!root.locked) root.gameObject.name = "Eden Map: " + m.mapName;
            root.contentHash = m.contentHash;
            BuildIndex(ctx, root);

            var terrain = Group(ctx, root.transform, "terrain", "Terrain");
            var entities = Group(ctx, root.transform, "entities", "Entities");
            var paths = Group(ctx, root.transform, "paths", "Paths");
            var zones = Group(ctx, root.transform, "zones", "Zones");
            var game = Group(ctx, root.transform, "game", "Game");

            foreach (var mesh in m.meshes) Mesh(ctx, terrain, mesh);
            foreach (var e in m.entities) Entity(ctx, entities, e);
            foreach (var p in m.paths) PathLine(ctx, paths, p);
            foreach (var z in m.zones) Zone(ctx, zones, z);
            GameObjects(ctx, game, root, manifestAsset);
            RemoveStale(ctx);

            // visual profile: materials saved as assets so the scene opens and builds without Eden Studio
            EdenVisuals.ClearCache();
            EdenVisuals.MaterialStore = (key, mat) => StoreMaterial(ctx.assetFolder + "/Materials", key, mat);
            try
            {
                EdenVisuals.Apply(m.visual, root.gameObject);
                foreach (var n in EdenVisuals.Notes) ctx.report.notes.Add(n);
            }
            finally
            {
                EdenVisuals.MaterialStore = null;
                EdenVisuals.ClearCache();
            }

            // everything under the root without an Eden marker (and not a placeholder part) is yours
            foreach (var t in root.GetComponentsInChildren<Transform>(true))
            {
                if (t.GetComponent<EdenGenerated>() != null || t.GetComponent<EdenPaint>() != null) continue;
                if (t.GetComponentInParent<EdenGenerated>() != null && IsPlaceholderPart(t)) continue;
                ctx.report.userObjects++;
            }
            foreach (var go in scene.GetRootGameObjects()) if (go != root.gameObject) ctx.report.userObjects++;
            foreach (var w in m.warnings) ctx.report.notes.Add("Blueprint warning: " + w);
            return ctx.report;
        }

        static bool IsPlaceholderPart(Transform t)
        {
            for (var p = t; p != null; p = p.parent)
            {
                var g = p.GetComponent<EdenGenerated>();
                if (g != null) return g.kind == "placeholder";
            }
            return false;
        }

        static EdenGenerated FindRoot(Scene scene, string mapId)
        {
            foreach (var go in scene.GetRootGameObjects())
            {
                var g = go.GetComponent<EdenGenerated>();
                if (g != null && g.kind == "root" && g.stableId == mapId) return g;
            }
            return null;
        }

        static void BuildIndex(Context ctx, EdenGenerated root)
        {
            foreach (var g in root.GetComponentsInChildren<EdenGenerated>(true))
            {
                if (g == root || g.kind == "placeholder" || g.kind == "orphan") continue;
                string key = Key(g.kind, g.stableId);
                if (ctx.index.ContainsKey(key))
                {
                    // a copy you made of a generated object (for example with Duplicate): it is yours now
                    ctx.report.notes.Add("\\"" + g.gameObject.name + "\\" is a copy of a generated object; it is now yours and regeneration will not change it.");
                    foreach (var ph in g.GetComponentsInChildren<EdenGenerated>(true)) Object.DestroyImmediate(ph);
                    continue;
                }
                ctx.index[key] = g;
            }
        }

        static Transform Group(Context ctx, Transform root, string id, string name)
        {
            EdenGenerated g;
            ctx.visited.Add(Key("group", id));
            if (ctx.index.TryGetValue(Key("group", id), out g)) return g.transform;
            var go = new GameObject(name);
            go.transform.SetParent(root, false);
            g = go.AddComponent<EdenGenerated>();
            g.kind = "group";
            g.stableId = id;
            g.RecordTransform();
            ctx.index[Key("group", id)] = g;
            return go.transform;
        }

        /// <summary>Finds or creates the object for a blueprint element. Returns null when it is locked.</summary>
        static EdenGenerated Element(Context ctx, Transform parent, string kind, string id, string name, out bool created)
        {
            created = false;
            string key = Key(kind, id);
            ctx.visited.Add(key);
            EdenGenerated g;
            if (ctx.index.TryGetValue(key, out g))
            {
                if (g.locked)
                {
                    ctx.report.locked++;
                    return null;
                }
                return g;
            }
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            g = go.AddComponent<EdenGenerated>();
            g.kind = kind;
            g.stableId = id;
            ctx.index[key] = g;
            created = true;
            return g;
        }

        /// <summary>Counts and logs the outcome; applies the generated transform unless you moved the object.</summary>
        static void Settle(Context ctx, EdenGenerated g, bool created, string hash, string label, Vector3 pos, Quaternion rot, Vector3 scale)
        {
            if (created)
            {
                g.transform.localPosition = pos;
                g.transform.localRotation = rot;
                g.transform.localScale = scale;
                g.RecordTransform();
                g.contentHash = hash;
                ctx.report.created++;
                ctx.report.Change("Created " + label + ".");
                return;
            }
            bool changed = g.contentHash != hash;
            if (g.MovedManually())
            {
                ctx.report.keptManual++;
                ctx.report.Change("Kept your position for " + label + ".");
            }
            else
            {
                g.transform.localPosition = pos;
                g.transform.localRotation = rot;
                g.transform.localScale = scale;
                g.RecordTransform();
            }
            g.contentHash = hash;
            if (changed)
            {
                ctx.report.updated++;
                ctx.report.Change("Updated " + label + ".");
            }
            else ctx.report.unchanged++;
        }

        /// <summary>The component, added if missing. Not \`GetComponent() ?? AddComponent()\`: in the editor a missing
        /// component is a "fake null" object that only Unity's == operator treats as null, so ?? would keep it.</summary>
        static T Need<T>(GameObject go) where T : Component
        {
            var c = go.GetComponent<T>();
            return c != null ? c : go.AddComponent<T>();
        }

        static void Mesh(Context ctx, Transform parent, BuildMesh src)
        {
            bool created;
            var g = Element(ctx, parent, "mesh", src.id, src.name, out created);
            if (g == null) return;
            var go = g.gameObject;
            go.name = src.name + " (" + src.kind + ")";
            string path = ctx.assetFolder + "/Meshes/" + EdenUnity.SafeFileName(src.kind + "-" + src.id) + ".asset";
            var mf = Need<MeshFilter>(go);
            var mr = Need<MeshRenderer>(go);
            var paint = Need<EdenPaint>(go);
            paint.role = src.kind;
            paint.color = src.color;
            paint.outline = src.kind == "wall";
            if (created || g.contentHash != src.hash || mf.sharedMesh == null) mf.sharedMesh = StoreMesh(path, EdenMeshes.Build(src));
            var col = go.GetComponent<MeshCollider>();
            if (src.collider)
            {
                if (col == null) col = go.AddComponent<MeshCollider>();
                col.sharedMesh = mf.sharedMesh;
            }
            else if (col != null) Object.DestroyImmediate(col);
            GameObjectUtility.SetStaticEditorFlags(go, StaticEditorFlags.BatchingStatic | StaticEditorFlags.NavigationStatic | StaticEditorFlags.OccluderStatic | StaticEditorFlags.OccludeeStatic);
            Settle(ctx, g, created, src.hash, src.kind + " \\"" + src.name + "\\"", Vector3.zero, Quaternion.identity, Vector3.one);
        }

        static void Entity(Context ctx, Transform parent, BuildEntity e)
        {
            bool created;
            var g = Element(ctx, parent, "entity", e.id, e.name, out created);
            if (g == null) return;
            var go = g.gameObject;
            go.name = e.name;
            var info = Need<EdenEntityInfo>(go);
            bool changed = created || g.contentHash != e.hash;
            info.Apply(e);
            var team = ctx.m.teams.FirstOrDefault(t => t.id == e.team);
            var visual = Props.Str(e.props, "visual", "");
            EdenGenerated placeholder = null;
            foreach (Transform c in go.transform)
            {
                var pg = c.GetComponent<EdenGenerated>();
                if (pg != null && pg.kind == "placeholder") placeholder = pg;
            }
            if (!created && placeholder == null && g.placeholderEnabled)
            {
                g.placeholderEnabled = false;
                ctx.report.Change("You removed the placeholder of \\"" + e.name + "\\"; it stays removed.");
            }
            if (g.placeholderEnabled && (placeholder == null || changed))
            {
                if (placeholder != null && (placeholder.locked || HasUserContent(placeholder.transform)))
                {
                    ctx.report.Change("Kept your changes to the model of \\"" + e.name + "\\".");
                }
                else
                {
                    if (placeholder != null) Object.DestroyImmediate(placeholder.gameObject);
                    var ph = EdenPlaceholders.Build(go.transform, e.typeId, (float)e.radius, EdenPlaceholders.TypeColor(e.typeId, ctx.m.visual.accent), team != null ? team.color : null, visual);
                    var pgen = ph.AddComponent<EdenGenerated>();
                    pgen.kind = "placeholder";
                    pgen.stableId = e.id + "/placeholder";
                    pgen.RecordTransform();
                }
            }
            Settle(ctx, g, created, e.hash, e.typeId + " \\"" + e.name + "\\"", EdenUnity.ToWorld(e.position), EdenUnity.Yaw(e.yaw), Vector3.one * (float)e.scale);
        }

        /// <summary>True when a generated object contains something you added (any object without an Eden marker or paint).</summary>
        static bool HasUserContent(Transform t)
        {
            foreach (var c in t.GetComponentsInChildren<Transform>(true))
            {
                if (c == t) continue;
                if (c.GetComponent<EdenGenerated>() != null || c.GetComponent<EdenPaint>() != null) continue;
                return true;
            }
            foreach (var r in t.GetComponentsInChildren<Renderer>(true))
            {
                if (!EdenVisuals.IsEdenMaterial(r.sharedMaterial)) return true;
            }
            return false;
        }

        static void PathLine(Context ctx, Transform parent, BuildPath p)
        {
            bool created;
            var g = Element(ctx, parent, "path", p.id, p.name, out created);
            if (g == null) return;
            var go = g.gameObject;
            go.name = p.name + " (" + p.kind + ")";
            var lr = Need<LineRenderer>(go);
            lr.useWorldSpace = false;
            lr.loop = p.loop;
            var pts = EdenMeshes.Points(p.points, 0.15f);
            lr.positionCount = pts.Length;
            lr.SetPositions(pts);
            lr.widthMultiplier = 0.35f;
            lr.alignment = LineAlignment.View;
            lr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            var paint = Need<EdenPaint>(go);
            var team = ctx.m.teams.FirstOrDefault(t => t.id == p.team);
            paint.role = "path";
            paint.color = team != null ? team.color : "#ffd43b";
            paint.alpha = 0.85f;
            paint.outline = false;
            Settle(ctx, g, created, p.hash, "path \\"" + p.name + "\\"", Vector3.zero, Quaternion.identity, Vector3.one);
        }

        static string ZoneColor(string zoneType)
        {
            switch (zoneType)
            {
                case "safe": return "#4dabf7";
                case "healing": return "#51cf66";
                case "restricted": return "#fa5252";
                case "pvp": return "#e64980";
                case "boss-arena": return "#862e9c";
                case "grove": return "#2b8a3e";
                default: return "#adb5bd";
            }
        }

        static void Zone(Context ctx, Transform parent, BuildZone z)
        {
            bool created;
            var g = Element(ctx, parent, "zone", z.id, z.name, out created);
            if (g == null) return;
            var go = g.gameObject;
            go.name = z.name + " (zone: " + z.zoneType + ")";
            var mf = Need<MeshFilter>(go);
            var mr = Need<MeshRenderer>(go);
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            mr.receiveShadows = false;
            if (z.triangles.Count > 0 && (created || g.contentHash != z.hash || mf.sharedMesh == null))
                mf.sharedMesh = StoreMesh(ctx.assetFolder + "/Meshes/" + EdenUnity.SafeFileName("zone-" + z.id) + ".asset", EdenMeshes.BuildZone(z));
            var paint = Need<EdenPaint>(go);
            paint.role = "zone";
            paint.color = ZoneColor(z.zoneType);
            paint.alpha = 0.22f;
            paint.outline = false;
            if (z.zoneType == "grove") Trees(ctx, go.transform, z, created || g.contentHash != z.hash);
            Settle(ctx, g, created, z.hash, "zone \\"" + z.name + "\\"", new Vector3(0f, 0.04f, 0f), Quaternion.identity, Vector3.one);
        }

        /// <summary>Brush drawn as dense trees (positions from BrushTrees, identical to the browser playtest).
        /// Rebuilt when the zone changes, unless you changed the trees yourself.</summary>
        static void Trees(Context ctx, Transform zone, BuildZone z, bool changed)
        {
            EdenGenerated group = null;
            foreach (Transform c in zone)
            {
                var pg = c.GetComponent<EdenGenerated>();
                if (pg != null && pg.kind == "brush-trees") group = pg;
            }
            if (group != null && !changed) return;
            if (group != null && (group.locked || HasUserContent(group.transform)))
            {
                ctx.report.Change("Kept your changes to the trees of \\"" + z.name + "\\".");
                return;
            }
            if (group != null) Object.DestroyImmediate(group.gameObject);
            var trees = BrushTrees.Place(ctx.m).Where(t => t.zoneId == z.id).ToList();
            if (trees.Count == 0) return;
            var go = new GameObject("Brush trees (" + trees.Count + ")");
            go.transform.SetParent(zone, false);
            go.transform.localPosition = new Vector3(0f, -0.04f, 0f);
            foreach (var t in trees)
            {
                var tree = EdenPlaceholders.Tree(go.transform, (float)t.scale);
                tree.transform.localPosition = new Vector3((float)t.x, 0f, (float)t.z);
                tree.transform.localRotation = Quaternion.Euler(0f, (float)((t.x * 37 + t.z * 11) % 360), 0f);
                var tg = tree.AddComponent<EdenGenerated>();
                tg.kind = "brush-tree";
                tg.stableId = z.id + "/tree/" + tree.transform.GetSiblingIndex();
            }
            GameObjectUtility.SetStaticEditorFlags(go, StaticEditorFlags.BatchingStatic);
            group = go.AddComponent<EdenGenerated>();
            group.kind = "brush-trees";
            group.stableId = z.id + "/trees";
            group.RecordTransform();
        }

        static void GameObjects(Context ctx, Transform parent, EdenGenerated root, TextAsset manifestAsset)
        {
            var m = ctx.m;
            bool created;
            var sun = Element(ctx, parent, "light", "sun", "Sun", out created);
            if (sun != null)
            {
                var light = Need<Light>(sun.gameObject);
                EdenVisuals.ApplySun(light, m.visual);
                if (created)
                {
                    sun.RecordTransform();
                    ctx.report.created++;
                    ctx.report.Change("Created the sun light.");
                }
                else
                {
                    sun.RecordTransform();
                    ctx.report.unchanged++;
                }
            }

            var camG = Element(ctx, parent, "camera", "camera", "Eden Camera", out created);
            Vector3 start = new Vector3((float)m.mapWidth / 2f, 0f, (float)m.mapHeight / 2f);
            var spawn = m.entities.FirstOrDefault(e => e.typeId == "player-spawn");
            if (spawn != null) start = EdenUnity.ToWorld(spawn.position);
            if (camG != null)
            {
                var cam = Need<Camera>(camG.gameObject);
                if (camG.GetComponent<AudioListener>() == null && Object.FindObjectsOfType<AudioListener>().Length == 0) camG.gameObject.AddComponent<AudioListener>();
                var rig = Need<EdenCameraRig>(camG.gameObject);
                rig.Configure(m.player, start);
                cam.nearClipPlane = 0.3f;
                cam.farClipPlane = Mathf.Max(500f, (float)Math.Max(m.mapWidth, m.mapHeight) * 4f);
                bool otherMain = Object.FindObjectsOfType<Camera>().Any(c => c != cam && c.CompareTag("MainCamera") && c.GetComponent<EdenGenerated>() == null);
                if (!otherMain) camG.gameObject.tag = "MainCamera";
                else ctx.report.notes.Add("Your own main camera is kept as the main camera; the Eden camera is not tagged MainCamera.");
                camG.RecordTransform();
                if (created)
                {
                    ctx.report.created++;
                    ctx.report.Change("Created the camera.");
                }
                else ctx.report.unchanged++;
            }

            var gameG = Element(ctx, parent, "game", "game", "Eden Game", out created);
            if (gameG != null)
            {
                var gameC = Need<EdenGame>(gameG.gameObject);
                if (gameG.GetComponent<EdenHud>() == null) gameG.gameObject.AddComponent<EdenHud>();
                gameC.manifestAsset = manifestAsset;
                gameC.mapRoot = root.gameObject;
                if (camG != null) gameC.cameraRig = camG.GetComponent<EdenCameraRig>();
                gameG.RecordTransform();
                if (created)
                {
                    ctx.report.created++;
                    ctx.report.Change("Created the game controller (press Play to walk around).");
                }
                else ctx.report.unchanged++;
            }
        }

        static void RemoveStale(Context ctx)
        {
            foreach (var kv in ctx.index.ToList())
            {
                if (ctx.visited.Contains(kv.Key)) continue;
                var g = kv.Value;
                if (g == null) continue;
                string label = g.kind + " \\"" + g.gameObject.name + "\\"";
                if (g.locked)
                {
                    ctx.report.locked++;
                    ctx.report.Change("Kept locked " + label + " although it was removed in Eden Studio.");
                    continue;
                }
                if (HasUserContent(g.transform))
                {
                    g.kind = "orphan";
                    if (!g.gameObject.name.StartsWith("[Removed in Eden] ", StringComparison.Ordinal)) g.gameObject.name = "[Removed in Eden] " + g.gameObject.name;
                    ctx.report.orphaned++;
                    ctx.report.Change("Kept " + label + " (removed in Eden Studio) because you added things to it. Delete it yourself if you no longer need it.");
                    continue;
                }
                Object.DestroyImmediate(g.gameObject);
                ctx.report.removed++;
                ctx.report.Change("Removed " + label + ".");
            }
        }

        // ------------------------------------------------------------------ assets

        public static void EnsureFolder(string folder)
        {
            folder = folder.Replace('\\\\', '/').TrimEnd('/');
            if (string.IsNullOrEmpty(folder) || AssetDatabase.IsValidFolder(folder)) return;
            string parent = Path.GetDirectoryName(folder).Replace('\\\\', '/');
            EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, Path.GetFileName(folder));
        }

        /// <summary>Saves a mesh as an asset, reusing the existing asset (and its GUID) when there is one.</summary>
        static UnityEngine.Mesh StoreMesh(string path, UnityEngine.Mesh mesh)
        {
            var existing = AssetDatabase.LoadAssetAtPath<UnityEngine.Mesh>(path);
            if (existing == null)
            {
                AssetDatabase.CreateAsset(mesh, path);
                return mesh;
            }
            existing.Clear();
            existing.indexFormat = mesh.indexFormat;
            existing.vertices = mesh.vertices;
            existing.triangles = mesh.triangles;
            existing.uv = mesh.uv;
            existing.normals = mesh.normals;
            existing.RecalculateBounds();
            EditorUtility.SetDirty(existing);
            Object.DestroyImmediate(mesh);
            return existing;
        }

        static Material StoreMaterial(string folder, string key, Material mat)
        {
            string path = folder + "/" + EdenVisuals.AssetPrefix + EdenUnity.SafeFileName(key) + ".mat";
            var existing = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (existing == null)
            {
                AssetDatabase.CreateAsset(mat, path);
                return AssetDatabase.LoadAssetAtPath<Material>(path);
            }
            existing.shader = mat.shader;
            existing.CopyPropertiesFromMaterial(mat);
            EditorUtility.SetDirty(existing);
            Object.DestroyImmediate(mat);
            return existing;
        }

        static void AddToBuildSettings(string scenePath)
        {
            var scenes = EditorBuildSettings.scenes.ToList();
            if (scenes.Any(s => s.path == scenePath)) return;
            scenes.Add(new EditorBuildSettingsScene(scenePath, true));
            EditorBuildSettings.scenes = scenes.ToArray();
        }

        static void WriteReport(GenerationReport report)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(ReportPath));
                File.WriteAllText(ReportPath, JsonUtility.ToJson(report, true));
            }
            catch (Exception ex)
            {
                Debug.LogWarning("[Eden Studio] Could not write the generation report: " + ex.Message);
            }
        }

        public static GenerationReport LastReport()
        {
            try
            {
                return File.Exists(ReportPath) ? JsonUtility.FromJson<GenerationReport>(File.ReadAllText(ReportPath)) : null;
            }
            catch (Exception)
            {
                return null;
            }
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenSceneGenerator-DUG1mF8S.js.map