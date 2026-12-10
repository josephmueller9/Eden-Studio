var e=`using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using EdenStudio.Core;
using UnityEngine;

namespace EdenStudio
{
    /// <summary>
    /// On-screen information for the prototype: character status, rewards, messages, the event log,
    /// why a unit did what it did (rule explanations), vendors, health bars, a collision self-check, and
    /// a live visual-settings panel for trying lighting and style changes in the test scene.
    /// Keys: F1 help, L log, V visual settings, P pause, -/+ speed, Shift+R restart.
    /// </summary>
    [RequireComponent(typeof(EdenGame))]
    public sealed class EdenHud : MonoBehaviour
    {
        public bool showHelp = true;
        public bool showLog;
        public bool showVisual;
        public bool showHealthBars = true;

        EdenGame game;
        readonly List<Rect> panels = new List<Rect>();
        int panelFrame = -1;
        Vector2 logScroll;
        GUIStyle box;
        GUIStyle small;
        GUIStyle title;
        GUIStyle center;

        void Awake()
        {
            game = GetComponent<EdenGame>();
        }

        /// <summary>True when the mouse (screen coordinates, origin bottom-left) is over a HUD panel.</summary>
        public bool PointerOverHud(Vector3 mouse)
        {
            var p = new Vector2(mouse.x, Screen.height - mouse.y);
            foreach (var r in panels) if (r.Contains(p)) return true;
            return false;
        }

        void Update()
        {
#if ENABLE_LEGACY_INPUT_MANAGER
            if (Input.GetKeyDown(KeyCode.F1)) showHelp = !showHelp;
            if (Input.GetKeyDown(KeyCode.L)) showLog = !showLog;
            if (Input.GetKeyDown(KeyCode.V)) showVisual = !showVisual;
            if (Input.GetKeyDown(KeyCode.H)) showHealthBars = !showHealthBars;
#endif
        }

        void Styles()
        {
            if (box != null) return;
            box = new GUIStyle(GUI.skin.box) { alignment = TextAnchor.UpperLeft, padding = new RectOffset(8, 8, 6, 6), richText = true, wordWrap = true };
            small = new GUIStyle(GUI.skin.label) { fontSize = 11, richText = true, wordWrap = true };
            title = new GUIStyle(GUI.skin.label) { fontStyle = FontStyle.Bold, richText = true };
            center = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.MiddleCenter, fontSize = 16, fontStyle = FontStyle.Bold, richText = true, wordWrap = true };
        }

        /// <summary>Registers a HUD rectangle (clicks there do not reach the game); draws a background if asked.</summary>
        Rect Panel(Rect r, bool background = false)
        {
            if (Event.current.type == EventType.Repaint) panels.Add(r);
            if (background) GUI.Box(r, GUIContent.none);
            return r;
        }

        static string F(double v, string fmt = "0")
        {
            return v.ToString(fmt, CultureInfo.InvariantCulture);
        }

        void OnGUI()
        {
            if (game == null) return;
            Styles();
            if (Event.current.type == EventType.Layout && Time.frameCount != panelFrame)
            {
                panelFrame = Time.frameCount;
                panels.Clear();
            }
            if (game.LoadError != null)
            {
                GUI.Label(Panel(new Rect(10, 10, 520, 70)), "<b>Eden Studio could not start the game</b>\\n" + game.LoadError, box);
                return;
            }
            var sim = game.Sim;
            if (sim == null) return;
            if (showHealthBars) HealthBars(sim);
            Status(sim);
            PlayerPanel(sim);
            Messages(sim);
            Selected(sim);
            Vendor(sim);
            if (showLog) Log(sim);
            if (showVisual) VisualPanel();
            if (showHelp) Help();
            if (sim.Ended != null)
            {
                GUI.Label(Panel(new Rect(Screen.width / 2f - 200, Screen.height / 2f - 40, 400, 80), true), "Match over: " + sim.Ended.winner + " wins\\n<size=12>Shift+R to play again</size>", center);
            }
        }

        void HealthBars(Simulation sim)
        {
            var cam = Camera.main;
            if (cam == null) return;
            foreach (var u in sim.Units)
            {
                if (!u.alive || u.maxHp <= 0) continue;
                bool show = u.kind == "player" || u.hp < u.maxHp || u.id == game.SelectedUnitId;
                if (!show) continue;
                Vector3 s;
                if (!game.BarAnchor(u, cam, out s)) continue;
                float w = u.kind == "turret" || u.kind == "structure" || u.kind == "boss" ? 70f : 44f;
                var r = new Rect(s.x - w / 2f, Screen.height - s.y, w, 6f);
                var old = GUI.color;
                GUI.color = new Color(0f, 0f, 0f, 0.6f);
                GUI.DrawTexture(r, Texture2D.whiteTexture);
                var t = game.Manifest.teams.FirstOrDefault(x => x.id == u.team);
                GUI.color = u.kind == "player" ? new Color(0.3f, 0.85f, 0.35f) : t != null ? EdenUnity.ParseColor(t.color) : new Color(0.85f, 0.25f, 0.25f);
                GUI.DrawTexture(new Rect(r.x + 1, r.y + 1, (r.width - 2) * Mathf.Clamp01((float)(u.hp / u.maxHp)), r.height - 2), Texture2D.whiteTexture);
                GUI.color = old;
            }
        }

        void Status(Simulation sim)
        {
            int min = (int)(sim.Time / 60), sec = (int)(sim.Time % 60);
            string text = "<b>" + game.Manifest.mapName + "</b>   " + min + ":" + sec.ToString("00") + (game.Paused ? "  <color=#ffd43b>PAUSED</color>" : "") + "   speed x" + F(game.speed, "0.##")
                + "\\nNavigation: " + game.Navigator.Name;
            if (game.NavigatorNote != null) text += "\\n<color=#ffd43b>" + game.NavigatorNote + "</color>";
            text += game.WallViolations == 0
                ? "\\nCollision check: <color=#8ce99a>OK</color> (" + game.WallChecks + " unit positions, none inside walls or water)"
                : "\\nCollision check: <color=#ff8787>" + game.WallViolations + " violations</color> — " + game.LastViolation;
            foreach (var n in EdenVisuals.Notes) text += "\\n<color=#ffd43b>" + n + "</color>";
            foreach (var w in game.ManualMoveWarnings.Take(3)) text += "\\n<color=#ffd43b>" + w + "</color>";
            var unsupported = game.Manifest.rules.Where(r => !r.supported).ToList();
            if (unsupported.Count > 0) text += "\\n<color=#ffd43b>" + unsupported.Count + " rule(s) not executable yet: " + string.Join(", ", unsupported.Select(r => r.name).Take(3).ToArray()) + "</color>";
            float h = box.CalcHeight(new GUIContent(text), 460);
            GUI.Label(Panel(new Rect(10, 10, 460, h)), text, box);
        }

        void PlayerPanel(Simulation sim)
        {
            var pl = sim.Player;
            if (pl == null)
            {
                GUI.Label(Panel(new Rect(10, Screen.height - 50, 360, 40)), "This map has no player spawn, so there is no character to control.", box);
                return;
            }
            string text = "<b>" + pl.name + "</b> (" + pl.team + ")   HP " + F(pl.hp) + " / " + F(pl.maxHp);
            if (!pl.alive) text += "   <color=#ff8787>defeated — respawning</color>";
            var cur = game.Manifest.currencies.Select(c => c.name + " " + F(pl.Currency(c.id))).ToList();
            if (cur.Count == 0) cur.Add("Gold " + F(pl.gold));
            text += "\\n" + string.Join("   ", cur.ToArray()) + "   XP " + F(pl.xp);
            if (pl.buffs.Count > 0) text += "\\nBuffs: " + string.Join(", ", pl.buffs.Select(b => BuffName(b.buffId) + " (" + F(b.until - sim.Time, "0") + " s)").ToArray());
            text += "   Level " + sim.Level(pl);
            if (pl.shield > 0) text += "   <color=#a5d8ff>Shield " + F(pl.shield) + "</color>";
            if (pl.equipped.Count > 0) text += "\\nWearing: " + string.Join(", ", pl.equipped.Select(ItemName).ToArray());
            if (pl.inventory.Count > 0) text += "\\nBag: " + string.Join(", ", pl.inventory.Select(ItemName).ToArray());
            if (game.LastCommandResult != null && Time.unscaledTime - game.LastCommandAt < 4f) text += "\\n<color=#ffd43b>" + game.LastCommandResult + "</color>";
            float h = box.CalcHeight(new GUIContent(text), 420);
            GUI.Label(Panel(new Rect(10, Screen.height - h - 10, 420, h)), text, box);
            // potions and other usable items
            var usable = pl.inventory.Distinct().Select(id => game.Manifest.items.FirstOrDefault(i => i.id == id)).Where(it => it != null && it.heal > 0).ToList();
            float x = 10;
            foreach (var it in usable)
            {
                int count = pl.inventory.Count(id => id == it.id);
                if (GUI.Button(new Rect(x, Screen.height - h - 44, 150, 30), "Use " + it.name + " ×" + count)) game.Use(it.id);
                x += 156;
            }
        }

        string ItemName(string id)
        {
            var it = game.Manifest.items.FirstOrDefault(i => i.id == id);
            return it != null ? it.name : id;
        }

        string BuffName(string id)
        {
            var b = game.Manifest.buffs.FirstOrDefault(x => x.id == id);
            return b != null ? b.name : id;
        }

        void Messages(Simulation sim)
        {
            var recent = sim.Messages.Where(m => m.t > sim.Time - 6).Skip(System.Math.Max(0, sim.Messages.Count(m => m.t > sim.Time - 6) - 4)).ToList();
            float y = 60;
            foreach (var m in recent)
            {
                GUI.Label(new Rect(Screen.width / 2f - 260, y, 520, 28), m.text, center);
                y += 28;
            }
        }

        void Selected(Simulation sim)
        {
            var u = sim.Unit(game.SelectedUnitId);
            if (u == null) return;
            var target = sim.Unit(u.targetId);
            string text = "<b>" + u.name + "</b>  " + u.kind + (string.IsNullOrEmpty(u.team) ? "" : " · team " + u.team)
                + "\\nHP " + F(u.hp) + " / " + F(u.maxHp) + " · " + (u.alive ? u.state : "dead") + (target != null ? " · target " + target.name : "")
                + "\\n<i>Why it did what it did:</i>";
            foreach (var e in sim.Explain(u.id).Skip(System.Math.Max(0, sim.Explain(u.id).Count - 6))) text += "\\n<size=11>" + F(e.t, "0.0") + " s  " + e.text + "</size>";
            float h = box.CalcHeight(new GUIContent(text), 360);
            GUI.Label(Panel(new Rect(Screen.width - 370, 10, 360, h)), text, box);
        }

        Vector2 vendorScroll;

        void Vendor(Simulation sim)
        {
            if (game.OpenVendorId == null) return;
            var v = game.Manifest.Entity(game.OpenVendorId);
            if (v == null) return;
            var items = Props.List(v.props, "inventory");
            float h = Mathf.Min(60 + items.Count * 26, Screen.height * 0.7f);
            var r = Panel(new Rect(Screen.width / 2f - 190, Screen.height - h - 10, 380, h), true);
            GUILayout.BeginArea(new Rect(r.x + 8, r.y + 6, r.width - 16, r.height - 12));
            GUILayout.Label("<b>" + v.name + "</b>", title);
            vendorScroll = GUILayout.BeginScrollView(vendorScroll);
            double mult = Props.Num(v.props, "priceMultiplier", 1);
            foreach (var id in items)
            {
                var it = game.Manifest.items.FirstOrDefault(i => i.id == id);
                GUILayout.BeginHorizontal();
                string note = it == null ? "" : (it.requiredLevel > 0 ? "  · level " + F(it.requiredLevel) : "") + (it.heal > 0 ? "  · +" + F(it.heal) + " HP" : "") + (!string.IsNullOrEmpty(it.passive) ? "  · " + it.passive.Replace('-', ' ') : "");
                GUILayout.Label((it != null ? it.name : id) + "  " + F(System.Math.Floor((it != null ? it.price : 0) * mult + 0.5)) + " gold<size=10>" + note + "</size>");
                if (GUILayout.Button("Buy", GUILayout.Width(60))) game.Buy(id);
                GUILayout.EndHorizontal();
            }
            if (items.Count == 0) GUILayout.Label("Nothing for sale.");
            GUILayout.EndScrollView();
            if (GUILayout.Button("Close")) game.OpenVendorId = null;
            GUILayout.EndArea();
        }

        void Log(Simulation sim)
        {
            var r = Panel(new Rect(Screen.width - 430, Screen.height - 270, 420, 260), true);
            GUILayout.BeginArea(new Rect(r.x + 6, r.y + 4, r.width - 12, r.height - 8));
            GUILayout.Label("<b>Event log</b> (L to close)", title);
            logScroll = GUILayout.BeginScrollView(logScroll);
            foreach (var e in sim.Log.Skip(System.Math.Max(0, sim.Log.Count - 60)).Reverse()) GUILayout.Label(F(e.t, "0.0") + " s  " + e.text, small);
            GUILayout.EndScrollView();
            GUILayout.EndArea();
        }

        void VisualPanel()
        {
            var v = game.LiveVisual;
            if (v == null) return;
            var r = Panel(new Rect(Screen.width - 330, 60, 320, 640), true);
            GUILayout.BeginArea(new Rect(r.x + 8, r.y + 6, r.width - 16, r.height - 12));
            GUILayout.Label("<b>Visual settings</b> (V to close)", title);
            GUILayout.Label("Changes here are for trying things out. Make them permanent in Eden Studio (Art direction) and regenerate.", small);
            bool changed = false;
            GUILayout.BeginHorizontal();
            foreach (var style in new[] { "realistic", "cel", "flat", "painterly" })
            {
                bool on = v.style == style;
                if (GUILayout.Toggle(on, style, "Button") && !on)
                {
                    v.style = style;
                    v.styleSupported = true;
                    changed = true;
                }
            }
            GUILayout.EndHorizontal();
            changed |= Slider("Sun height", ref v.sunPitch, 5, 90);
            changed |= Slider("Sun direction", ref v.sunYaw, 0, 360);
            changed |= Slider("Sun intensity", ref v.sunIntensity, 0, 3);
            changed |= Slider("Ambient light", ref v.ambientIntensity, 0, 2);
            changed |= Slider("Saturation", ref v.saturation, 0, 2);
            changed |= Toggle("Shadows", ref v.shadowsEnabled);
            if (v.shadowsEnabled) changed |= Slider("Shadow strength", ref v.shadowStrength, 0, 1);
            changed |= Toggle("Outlines", ref v.outlineEnabled);
            if (v.outlineEnabled) changed |= Slider("Outline width", ref v.outlineWidth, 0.005, 0.15);
            if (v.style == "cel" || v.style == "toon" || v.style == "painterly") changed |= Slider("Light bands", ref v.toonSteps, 1, 6, true);
            if (v.style == "painterly")
            {
                changed |= Slider("Soft band edges", ref v.bandSoftness, 0, 1);
                changed |= Slider("Rim light", ref v.rimStrength, 0, 1);
                changed |= Slider("Brush strokes", ref v.brushStrength, 0, 0.6);
                changed |= Slider("Stroke size (m)", ref v.brushScale, 0.5, 10);
            }
            changed |= Toggle("Fog", ref v.fogEnabled);
            if (v.fogEnabled) changed |= Slider("Fog density", ref v.fogDensity, 0, 0.08);
            if (GUILayout.Button("Reset to the blueprint's settings"))
            {
                game.LiveVisual = EdenVisuals.Clone(game.Manifest.visual);
                changed = true;
            }
            GUILayout.EndArea();
            if (changed) game.ApplyVisual();
        }

        bool Slider(string label, ref double value, double min, double max, bool whole = false)
        {
            GUILayout.Label(label + ": " + F(value, whole ? "0" : "0.###"), small);
            float nv = GUILayout.HorizontalSlider((float)value, (float)min, (float)max);
            if (whole) nv = Mathf.Round(nv);
            if (Mathf.Abs(nv - (float)value) < 1e-5f) return false;
            value = nv;
            return true;
        }

        bool Toggle(string label, ref bool value)
        {
            bool nv = GUILayout.Toggle(value, label);
            if (nv == value) return false;
            value = nv;
            return true;
        }

        void Help()
        {
            var m = game.Manifest.player;
            string move = m.movement == "keyboard" ? "WASD / arrow keys: move" : (m.moveButton == "left" ? "Left" : "Right") + "-click: move / attack / use";
            string text = move + (m.moveButton == "right" && m.movement != "keyboard" ? " · Left-click: inspect a unit" : "")
                + "\\nWheel: zoom · Q/E: rotate · Space: centre · P: pause · -/+: speed · L: log · V: visual settings · H: health bars · F1: hide help · Shift+R: restart";
            float w = 640;
            float h = small.CalcHeight(new GUIContent(text), w - 16) + 12;
            GUI.Label(Panel(new Rect(Screen.width / 2f - w / 2f, Screen.height - h - 8, w, h)), "<size=11>" + text + "</size>", box);
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenHud-BhAD9IoI.js.map