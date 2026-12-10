using System;
using System.Collections.Generic;
using System.Linq;
using EdenStudio.Core;
using UnityEngine;

namespace EdenStudio
{
    public enum EdenNavigationMode
    {
        [Tooltip("Unity's NavMesh, built from the generated ground when play starts.")]
        UnityNavMesh,
        [Tooltip("Eden's grid navigation (identical to the browser playtest).")]
        EdenGrid,
    }

    /// <summary>
    /// Runs the generated map as a playable prototype: the Eden runtime simulation (the same rules,
    /// monsters, minions and world rules as the studio playtest) drives the scene's units, with Unity
    /// navigation, input, camera, lighting and a HUD. Everything it changes at play time is temporary.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class EdenGame : MonoBehaviour
    {
        [Tooltip("The eden-build manifest this scene was generated from.")]
        public TextAsset manifestAsset;
        public EdenNavigationMode navigation = EdenNavigationMode.UnityNavMesh;
        [Tooltip("Random seed (loot rolls, random-chance conditions).")]
        public int seed = 1;
        [Tooltip("Team of the controlled character; empty = team of the first player spawn.")]
        public string playerTeam = "";
        [Tooltip("Optional model for the controlled character (replaces the capsule placeholder).")]
        public GameObject playerModel;
        [Tooltip("Optional model for minions (replaces the capsule placeholder).")]
        public GameObject minionModel;
        [Range(0.25f, 4f)] public float speed = 1f;
        public bool startOnPlay = true;
        public EdenCameraRig cameraRig;
        [Tooltip("Root of the generated map (visual settings apply below it). Defaults to this object's root.")]
        public GameObject mapRoot;

        public const double StepSeconds = 0.05;

        public BuildManifest Manifest { get; private set; }
        public Simulation Sim { get; private set; }
        public INavigator Navigator { get; private set; }
        public string NavigatorNote { get; private set; }
        public string LoadError { get; private set; }
        public BuildVisual LiveVisual { get; set; }
        public BlockedFootprint Footprint { get; private set; }
        public long WallChecks { get; private set; }
        public int WallViolations { get; private set; }
        public string LastViolation { get; private set; }
        public string SelectedUnitId { get; set; }
        public string OpenVendorId { get; set; }
        public string LastCommandResult { get; private set; }
        public float LastCommandAt { get; private set; }
        public bool Paused { get; set; }
        [Tooltip("Developer keys: S stop, P pause, Shift+R restart, +/- speed. Games with their own controls turn this off.")]
        public bool developerKeys = true;
        /// <summary>Raised after every simulation step (games add their own systems here, such as abilities).</summary>
        public event Action Stepped;
        /// <summary>Raised after Begin() created a new simulation.</summary>
        public event Action Started;
        public readonly List<string> ManualMoveWarnings = new List<string>();

        sealed class Binding
        {
            public SimUnit unit;
            public EdenUnitView view;
            public Vec2 prev;
            public float yaw;
        }

        readonly Dictionary<string, Binding> bindings = new Dictionary<string, Binding>();
        readonly List<GameObject> hiddenTemplates = new List<GameObject>();
        readonly HashSet<string> reportedViolations = new HashSet<string>();
        Transform unitsRoot;
        double accumulator;
        float keyTimer;
        string pendingInteract;
        EdenHud hud;

        void Start()
        {
            hud = GetComponent<EdenHud>();
            if (startOnPlay) Begin();
        }

        void OnDestroy()
        {
            Cleanup();
        }

        /// <summary>Loads the manifest and starts (or restarts) the game.</summary>
        public bool Begin()
        {
            Cleanup();
            LoadError = null;
            try
            {
                if (manifestAsset == null) throw new InvalidOperationException("No manifest assigned. Regenerate the scene with Eden Studio > Generate Scenes From Data.");
                Manifest = EdenUnity.ParseManifest(manifestAsset.text);
            }
            catch (Exception ex)
            {
                LoadError = ex.Message;
                Debug.LogError("[Eden Studio] " + ex.Message, this);
                return false;
            }
            if (mapRoot == null) mapRoot = transform.root.gameObject;
            Footprint = BlockedFootprint.FromManifest(Manifest);
            NavigatorNote = null;
            if (navigation == EdenNavigationMode.UnityNavMesh)
            {
                string problem;
                var nm = EdenNavMeshNavigator.Build(Manifest, out problem);
                if (nm != null) Navigator = nm;
                else
                {
                    NavigatorNote = "Unity NavMesh unavailable (" + problem + "); using Eden grid navigation.";
                    Debug.LogWarning("[Eden Studio] " + NavigatorNote, this);
                }
            }
            if (Navigator == null) Navigator = NavGrid.FromManifest(Manifest, 0.5);
            Sim = new Simulation(Manifest, Navigator, seed, string.IsNullOrEmpty(playerTeam) ? null : playerTeam);
            LiveVisual = EdenVisuals.Clone(Manifest.visual);
            EdenVisuals.MaterialStore = null; // play-time materials are temporary
            EdenVisuals.ClearCache();
            EdenVisuals.Apply(LiveVisual, mapRoot);
            var go = new GameObject("Eden Units (play mode)");
            unitsRoot = go.transform;
            WallChecks = 0;
            WallViolations = 0;
            LastViolation = null;
            reportedViolations.Clear();
            accumulator = 0;
            SyncViews(1f);
            if (cameraRig == null) cameraRig = FindObjectOfType<EdenCameraRig>();
            var pl = Sim.Player;
            if (cameraRig != null)
            {
                var start = pl != null ? EdenUnity.ToWorld(pl.pos, Manifest.mapHeight) : new Vector3((float)Manifest.mapWidth / 2f, 0f, (float)Manifest.mapHeight / 2f);
                cameraRig.Configure(Manifest.player, start);
                Binding b;
                cameraRig.target = pl != null && bindings.TryGetValue(pl.id, out b) ? b.view.transform : null;
            }
            CheckManualMoves();
            if (Started != null) Started();
            Debug.Log("[Eden Studio] Playing \"" + Manifest.mapName + "\" with " + Navigator.Name + " navigation (" + Sim.Units.Count + " units at start).", this);
            return true;
        }

        void Cleanup()
        {
            foreach (var b in bindings.Values)
            {
                if (b.view == null) continue;
                if (b.view.adopted) Destroy(b.view);
                else Destroy(b.view.gameObject);
            }
            bindings.Clear();
            foreach (var t in hiddenTemplates) if (t != null) t.SetActive(true);
            hiddenTemplates.Clear();
            if (unitsRoot != null) Destroy(unitsRoot.gameObject);
            var d = Navigator as IDisposable;
            if (d != null) d.Dispose();
            Navigator = null;
            Sim = null;
            pendingInteract = null;
            OpenVendorId = null;
            SelectedUnitId = null;
        }

        /// <summary>Applies LiveVisual (after a HUD change).</summary>
        public void ApplyVisual()
        {
            if (LiveVisual == null || mapRoot == null) return;
            EdenVisuals.Apply(LiveVisual, mapRoot);
            if (unitsRoot != null) EdenVisuals.Apply(LiveVisual, unitsRoot.gameObject);
        }

        void Update()
        {
            if (Sim == null) return;
            HandleInput();
            if (!Paused && Sim.Ended == null)
            {
                accumulator += Time.deltaTime * speed;
                int guard = 0;
                while (accumulator >= StepSeconds && guard++ < 40)
                {
                    foreach (var b in bindings.Values) b.prev = b.unit.pos;
                    Sim.Step(StepSeconds);
                    accumulator -= StepSeconds;
                    if (Stepped != null) Stepped();
                    CheckWalls();
                    TryPendingInteract();
                }
            }
            SyncViews(Sim.Ended != null || Paused ? 1f : (float)(accumulator / StepSeconds));
            SyncDrops();
            if (cameraRig != null && Sim.Player != null)
            {
                Binding b;
                if (bindings.TryGetValue(Sim.Player.id, out b)) cameraRig.characterYaw = b.yaw;
            }
        }

        // ------------------------------------------------------------------ views

        /// <summary>The scene object showing a simulation unit (null when it has none).</summary>
        public Transform ViewOf(string unitId)
        {
            Binding b;
            return unitId != null && bindings.TryGetValue(unitId, out b) && b.view != null ? b.view.transform : null;
        }

        GameObject GeneratedEntity(string entityId)
        {
            if (mapRoot == null || string.IsNullOrEmpty(entityId)) return null;
            foreach (var g in mapRoot.GetComponentsInChildren<EdenGenerated>(true))
                if (g.kind == "entity" && g.stableId == entityId) return g.gameObject;
            return null;
        }

        string TeamColor(string team)
        {
            var t = Manifest.teams.FirstOrDefault(x => x.id == team);
            return t != null ? t.color : "#dddddd";
        }

        Binding Bind(SimUnit u)
        {
            EdenUnitView view = null;
            if (u.kind == "turret" || u.kind == "structure" || u.kind == "capture")
            {
                var g = GeneratedEntity(u.entityId);
                if (g != null)
                {
                    view = g.AddComponent<EdenUnitView>();
                    view.adopted = true;
                }
            }
            else if (u.kind == "monster" || u.kind == "boss")
            {
                var g = GeneratedEntity(u.entityId);
                if (g != null)
                {
                    var copy = Instantiate(g, unitsRoot);
                    foreach (var c in copy.GetComponentsInChildren<EdenGenerated>(true)) Destroy(c);
                    foreach (var c in copy.GetComponentsInChildren<EdenEntityInfo>(true)) Destroy(c);
                    copy.SetActive(true);
                    view = copy.AddComponent<EdenUnitView>();
                    if (g.activeSelf)
                    {
                        g.SetActive(false); // the design-time object; the running unit replaces it
                        hiddenTemplates.Add(g);
                    }
                }
            }
            if (view == null)
            {
                GameObject model = u.kind == "player" ? playerModel : u.kind == "minion" ? minionModel : null;
                GameObject go;
                if (model != null) go = Instantiate(model, unitsRoot);
                else
                {
                    go = new GameObject();
                    go.transform.SetParent(unitsRoot, false);
                    EdenPlaceholders.Build(go.transform, u.kind, (float)u.radius, EdenPlaceholders.TypeColor(u.kind, "#adb5bd"), TeamColor(u.team), null);
                }
                view = go.AddComponent<EdenUnitView>();
            }
            view.gameObject.name = u.name + " [" + u.id + "]";
            view.unitId = u.id;
            view.kind = u.kind;
            view.team = u.team;
            view.height = EdenPlaceholders.Height(u.kind);
            if (!view.adopted) EdenVisuals.Apply(LiveVisual, view.gameObject);
            var b = new Binding { unit = u, view = view, prev = u.pos };
            bindings[u.id] = b;
            return b;
        }

        void SyncViews(float alpha)
        {
            alpha = Mathf.Clamp01(alpha);
            foreach (var u in Sim.Units)
            {
                Binding b;
                if (!bindings.TryGetValue(u.id, out b)) b = Bind(u);
                if (b.view == null) continue;
                // fog of war: enemies the player's team does not see are hidden
                bool show = u.alive && (Sim.Player == null || Sim.CanSee(Sim.Player.team, u));
                if (b.view.gameObject.activeSelf != show) b.view.gameObject.SetActive(show);
                if (!show) continue;
                if (u.kind == "capture") LanternRing(b, u);
                if (b.view.adopted) continue; // turrets and structures stay where you placed them
                var p = new Vec2(b.prev.x + (u.pos.x - b.prev.x) * alpha, b.prev.y + (u.pos.y - b.prev.y) * alpha);
                double dx = u.pos.x - b.prev.x, dy = u.pos.y - b.prev.y;
                if (dx * dx + dy * dy > 1e-6) b.yaw = Mathf.Atan2((float)dx, (float)-dy) * Mathf.Rad2Deg;
                b.view.transform.position = EdenUnity.ToWorld(p, Manifest.mapHeight);
                b.view.transform.rotation = Quaternion.Euler(0f, b.yaw, 0f);
            }
        }

        // ------------------------------------------------------------------ lanterns and dropped gold

        readonly Dictionary<string, Renderer> lanternRings = new Dictionary<string, Renderer>();
        readonly Dictionary<string, DropView> dropViews = new Dictionary<string, DropView>();

        sealed class DropView
        {
            public GameObject root;
            public TextMesh label;
            public string color;
        }

        /// <summary>Text over dropped gold: your team's (blue), the enemy's (red), anyone's (white). Same as the browser playtest.</summary>
        public const string DropAllyColor = "#4dabf7", DropEnemyColor = "#ff6b6b", DropAnyoneColor = "#ffffff";

        static void Tint(Renderer r, string hex)
        {
            Color c;
            if (!ColorUtility.TryParseHtmlString(hex, out c)) return;
            var block = new MaterialPropertyBlock();
            r.GetPropertyBlock(block);
            block.SetColor("_BaseColor", c);
            block.SetColor("_Color", c);
            r.SetPropertyBlock(block);
        }

        /// <summary>A ring under each lantern in the colour of the team that owns it (white = nobody).</summary>
        void LanternRing(Binding b, SimUnit u)
        {
            Renderer ring;
            if (!lanternRings.TryGetValue(u.id, out ring) || ring == null)
            {
                var go = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
                go.name = "Lantern owner";
                var col = go.GetComponent<Collider>();
                if (col != null) Destroy(col);
                go.transform.SetParent(unitsRoot, false);
                go.transform.position = EdenUnity.ToWorld(u.pos, Manifest.mapHeight, 0.03f);
                go.transform.localScale = new Vector3((float)u.radius * 2.6f, 0.02f, (float)u.radius * 2.6f);
                ring = go.GetComponent<Renderer>();
                lanternRings[u.id] = ring;
            }
            Tint(ring, string.IsNullOrEmpty(u.team) ? "#f8f9fa" : TeamColor(u.team));
        }

        void SyncDrops()
        {
            var me = Sim.Player;
            var live = new HashSet<string>();
            foreach (var d in Sim.Drops)
            {
                live.Add(d.id);
                bool locked = !string.IsNullOrEmpty(d.ownerTeam) && Sim.Time < d.lockedUntil;
                string color = !locked ? DropAnyoneColor : me != null && d.ownerTeam == me.team ? DropAllyColor : DropEnemyColor;
                DropView v;
                if (!dropViews.TryGetValue(d.id, out v))
                {
                    var root = new GameObject("Gold " + d.amount.ToString("0", System.Globalization.CultureInfo.InvariantCulture));
                    root.transform.SetParent(unitsRoot, false);
                    root.transform.position = EdenUnity.ToWorld(d.pos, Manifest.mapHeight);
                    var coins = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
                    var col = coins.GetComponent<Collider>();
                    if (col != null) Destroy(col);
                    coins.transform.SetParent(root.transform, false);
                    coins.transform.localPosition = new Vector3(0, 0.12f, 0);
                    coins.transform.localScale = new Vector3(0.8f, 0.12f, 0.8f);
                    Tint(coins.GetComponent<Renderer>(), "#fcc419");
                    var text = new GameObject("Amount");
                    text.transform.SetParent(root.transform, false);
                    text.transform.localPosition = new Vector3(0, 1.3f, 0);
                    var tm = text.AddComponent<TextMesh>();
                    tm.text = d.amount.ToString("0", System.Globalization.CultureInfo.InvariantCulture) + "g";
                    tm.anchor = TextAnchor.MiddleCenter;
                    tm.alignment = TextAlignment.Center;
                    tm.characterSize = 0.12f;
                    tm.fontSize = 48;
                    v = new DropView { root = root, label = tm };
                    dropViews[d.id] = v;
                }
                if (v.color != color)
                {
                    Color c;
                    if (ColorUtility.TryParseHtmlString(color, out c)) v.label.color = c;
                    v.color = color;
                }
                bool seen = me == null || Sim.SeesPoint(me.team, d.pos);
                if (v.root.activeSelf != seen) v.root.SetActive(seen);
                var cam = Camera.main;
                if (cam != null) v.label.transform.rotation = cam.transform.rotation;
            }
            foreach (var id in dropViews.Keys.Where(k => !live.Contains(k)).ToList())
            {
                if (dropViews[id].root != null) Destroy(dropViews[id].root);
                dropViews.Remove(id);
            }
        }

        void CheckWalls()
        {
            foreach (var u in Sim.Units)
            {
                if (!u.alive || u.kind == "turret" || u.kind == "structure") continue;
                WallChecks++;
                var blocker = Footprint.BlockerAt(u.pos);
                if (blocker == null) continue;
                WallViolations++;
                LastViolation = u.name + " entered " + blocker + " at " + u.pos;
                if (reportedViolations.Add(u.id)) Debug.LogError("[Eden Studio] Collision check failed: " + LastViolation + " (t=" + Sim.Time.ToString("0.00") + " s).", this);
            }
        }

        void CheckManualMoves()
        {
            ManualMoveWarnings.Clear();
            if (mapRoot == null) return;
            foreach (var g in mapRoot.GetComponentsInChildren<EdenGenerated>(true))
            {
                if (g.kind != "entity" || !g.MovedManually()) continue;
                ManualMoveWarnings.Add(g.gameObject.name + " was moved in Unity; gameplay uses its blueprint position. Move it in Eden Studio to change gameplay.");
            }
            foreach (var w in ManualMoveWarnings) Debug.LogWarning("[Eden Studio] " + w, this);
        }

        // ------------------------------------------------------------------ input

        public SimUnit UnitNear(Vec2 p, bool includePlayer)
        {
            SimUnit best = null;
            double bd = double.PositiveInfinity;
            foreach (var u in Sim.Units)
            {
                if (!u.alive || (!includePlayer && u.id == Sim.PlayerId)) continue;
                double d = Vec2.Distance(u.pos, p);
                if (d <= u.radius + 0.6 && d < bd)
                {
                    bd = d;
                    best = u;
                }
            }
            return best;
        }

        public BuildEntity InteractableNear(Vec2 p)
        {
            BuildEntity best = null;
            double bd = double.PositiveInfinity;
            foreach (var e in Manifest.entities)
            {
                if (e.typeId != "vendor" && e.typeId != "npc" && e.typeId != "treasure-chest" && e.typeId != "portal" && e.typeId != "interaction-point") continue;
                double d = Vec2.Distance(Coords.FromEngine(e.position, Manifest.mapHeight), p);
                if (d <= Math.Max(1.2, e.radius + 0.6) && d < bd)
                {
                    bd = d;
                    best = e;
                }
            }
            return best;
        }

        bool IsEnemy(SimUnit u)
        {
            var pl = Sim.Player;
            if (pl == null) return false;
            if (u.kind == "monster" || u.kind == "boss") return true;
            return !string.IsNullOrEmpty(u.team) && u.team != pl.team;
        }

        void Report(string result)
        {
            if (string.IsNullOrEmpty(result)) return;
            LastCommandResult = result;
            LastCommandAt = Time.unscaledTime;
        }

        /// <summary>Command at a map point: attack an enemy, use an object, or walk there.</summary>
        public void CommandAt(Vec2 p)
        {
            var pl = Sim.Player;
            if (pl == null) return;
            pendingInteract = null;
            var u = UnitNear(p, false);
            if (u != null && IsEnemy(u))
            {
                SelectedUnitId = u.id;
                Report(Sim.Attack(u.id));
                return;
            }
            var e = InteractableNear(p);
            if (e != null)
            {
                Interact(e);
                return;
            }
            OpenVendorId = null;
            Report(Sim.Move(p.x, p.y));
        }

        void Interact(BuildEntity e)
        {
            string r = Sim.Interact(e.id);
            if (r != null && r.StartsWith("Too far", StringComparison.Ordinal))
            {
                pendingInteract = e.id;
                Report(Sim.Move(e.position.x, Manifest.mapHeight - e.position.z));
                return;
            }
            Report(r);
            if (r == null && e.typeId == "vendor") OpenVendorId = e.id;
        }

        void TryPendingInteract()
        {
            if (pendingInteract == null) return;
            var pl = Sim.Player;
            var e = Manifest.Entity(pendingInteract);
            if (pl == null || e == null)
            {
                pendingInteract = null;
                return;
            }
            double range = Props.Num(e.props, "interactionRange", 2);
            if (Vec2.Distance(pl.pos, Coords.FromEngine(e.position, Manifest.mapHeight)) <= range + 0.4 || pl.state == "idle")
            {
                pendingInteract = null;
                Interact(e);
            }
        }

        public string Buy(string itemId)
        {
            if (OpenVendorId == null) return "No vendor open.";
            string r = Sim.Buy(OpenVendorId, itemId);
            Report(r ?? "Bought.");
            return r;
        }

        /// <summary>Use an item from the bag (for example a potion).</summary>
        public string Use(string itemId)
        {
            string r = Sim.Use(itemId);
            if (r != null) Report(r);
            return r;
        }

        void HandleInput()
        {
#if ENABLE_LEGACY_INPUT_MANAGER
            var pl = Sim.Player;
            bool overHud = hud != null && hud.PointerOverHud(Input.mousePosition);
            int moveButton = Manifest.player.moveButton == "left" ? 0 : 1;
            if (!overHud && cameraRig != null)
            {
                Vec2 p;
                Vector3 w;
                if (Input.GetMouseButtonDown(moveButton) && cameraRig.GroundPoint(Input.mousePosition, Manifest.mapHeight, out p, out w)) CommandAt(p);
                else if (moveButton == 1 && Input.GetMouseButtonDown(0) && cameraRig.GroundPoint(Input.mousePosition, Manifest.mapHeight, out p, out w))
                {
                    var u = UnitNear(p, true);
                    SelectedUnitId = u != null ? u.id : null;
                }
            }
            if (Manifest.player.movement == "keyboard" && pl != null && pl.alive)
            {
                keyTimer -= Time.deltaTime;
                float dx = 0f, dy = 0f;
                if (Input.GetKey(KeyCode.W) || Input.GetKey(KeyCode.UpArrow)) dy -= 1f;
                if (Input.GetKey(KeyCode.S) || Input.GetKey(KeyCode.DownArrow)) dy += 1f;
                if (Input.GetKey(KeyCode.A) || Input.GetKey(KeyCode.LeftArrow)) dx -= 1f;
                if (Input.GetKey(KeyCode.D) || Input.GetKey(KeyCode.RightArrow)) dx += 1f;
                if ((dx != 0f || dy != 0f) && keyTimer <= 0f)
                {
                    keyTimer = 0.2f;
                    float yaw = (cameraRig != null ? cameraRig.yaw : (float)Manifest.player.cameraYaw) * Mathf.Deg2Rad;
                    float rx = dx * Mathf.Cos(yaw) - dy * Mathf.Sin(yaw);
                    float ry = dx * Mathf.Sin(yaw) + dy * Mathf.Cos(yaw);
                    float len = Mathf.Sqrt(rx * rx + ry * ry);
                    Sim.Move(pl.pos.x + rx / len * 1.5, pl.pos.y + ry / len * 1.5);
                }
            }
            if (!developerKeys) return;
            if (Manifest.player.movement != "keyboard" && Input.GetKeyDown(KeyCode.S)) Report(Sim.Stop());
            if (Input.GetKeyDown(KeyCode.P)) Paused = !Paused;
            if (Input.GetKeyDown(KeyCode.R) && (Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift))) Begin();
            if (Input.GetKeyDown(KeyCode.Equals) || Input.GetKeyDown(KeyCode.KeypadPlus)) speed = Mathf.Min(4f, speed * 2f);
            if (Input.GetKeyDown(KeyCode.Minus) || Input.GetKeyDown(KeyCode.KeypadMinus)) speed = Mathf.Max(0.25f, speed / 2f);
#endif
        }

        /// <summary>Screen position of a unit's health bar anchor, if visible.</summary>
        public bool BarAnchor(SimUnit u, Camera cam, out Vector3 screen)
        {
            screen = Vector3.zero;
            Binding b;
            if (!bindings.TryGetValue(u.id, out b) || b.view == null || !b.view.gameObject.activeInHierarchy) return false;
            screen = cam.WorldToScreenPoint(b.view.transform.position + Vector3.up * (b.view.height + 0.4f));
            return screen.z > 0f;
        }
    }
}
