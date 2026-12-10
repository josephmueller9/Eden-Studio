var e=`using System;
using System.Collections.Generic;
using System.Globalization;
using EdenStudio.Core;
using UnityEngine;
using UnityEngine.Rendering;

namespace EdenStudio
{
    /// <summary>
    /// Applies a visual profile (style, palette, lighting, shadows, fog, outlines, saturation) to generated
    /// objects. Used by the scene generator (materials saved as assets) and at play time (live changes from
    /// the HUD use temporary materials and never modify your assets).
    /// </summary>
    public static class EdenVisuals
    {
        public const string MaterialPrefix = "Eden/";
        /// <summary>Prefix of generated material assets (file names cannot contain "/").</summary>
        public const string AssetPrefix = "Eden_";

        /// <summary>
        /// Set by the editor generator so new materials are saved as assets (scenes then reference them and
        /// the generated project opens without Eden Studio). Null at play time: materials stay in memory.
        /// </summary>
        public static Func<string, Material, Material> MaterialStore;

        static readonly Dictionary<string, Material> cache = new Dictionary<string, Material>();

        public static void ClearCache()
        {
            cache.Clear();
        }

        /// <summary>Notes about parts of the profile this Unity setup cannot show (shown in the HUD/report).</summary>
        public static readonly List<string> Notes = new List<string>();

        static bool ScriptableRenderPipeline
        {
            get { return GraphicsSettings.currentRenderPipeline != null; }
        }

        static Shader LitShader(string style)
        {
            if (ScriptableRenderPipeline)
            {
                var d = GraphicsSettings.currentRenderPipeline.defaultMaterial;
                if (d != null) return d.shader;
            }
            Shader s = null;
            // Eden Studio calls cel shading "cel"; older manifests and the HUD used "toon"
            if (style == "cel" || style == "toon") s = Shader.Find("EdenStudio/Toon");
            else if (style == "painterly") s = Shader.Find("EdenStudio/Painterly");
            else if (style == "flat") s = Shader.Find("EdenStudio/Flat");
            if (s == null) s = Shader.Find("Standard");
            if (s == null) s = Shader.Find("Unlit/Color");
            return s;
        }

        static Shader OverlayShader()
        {
            var s = Shader.Find("Sprites/Default");
            return s != null ? s : LitShader("flat");
        }

        static string Hex(Color c)
        {
            return ColorUtility.ToHtmlStringRGBA(c);
        }

        static string Num(double v)
        {
            return v.ToString("0.###", CultureInfo.InvariantCulture);
        }

        public static Material Surface(Color color, BuildVisual v)
        {
            string style = v.styleSupported ? v.style : "realistic";
            var c = EdenUnity.Saturate(color, v.saturation);
            bool banded = style == "cel" || style == "toon" || style == "painterly";
            string key = "surface/" + style + "/" + Hex(c) + (banded ? "/s" + Num(v.toonSteps) : "")
                + (style == "painterly" ? "/" + Num(v.bandSoftness) + "/" + v.shadowTint + "/" + Num(v.rimStrength) + v.rimColor + "/" + Num(v.brushStrength) + "/" + Num(v.brushScale) : "");
            return Get(key, () =>
            {
                var m = new Material(LitShader(style));
                SetColor(m, c);
                if (m.HasProperty("_Steps")) m.SetFloat("_Steps", (float)Math.Max(1, v.toonSteps));
                if (style == "painterly")
                {
                    m.SetFloat("_Softness", (float)v.bandSoftness);
                    m.SetColor("_ShadowTint", EdenUnity.ParseColor(v.shadowTint, new Color(0.48f, 0.52f, 0.79f)));
                    m.SetColor("_RimColor", EdenUnity.ParseColor(v.rimColor, Color.white));
                    m.SetFloat("_RimStrength", (float)v.rimStrength);
                    m.SetFloat("_BrushStrength", (float)v.brushStrength);
                    m.SetFloat("_BrushScale", (float)v.brushScale);
                }
                if (m.HasProperty("_Glossiness")) m.SetFloat("_Glossiness", style == "realistic" ? 0.2f : 0f);
                if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", style == "realistic" ? 0.2f : 0f);
                return m;
            });
        }

        public static Material Overlay(Color color, float alpha)
        {
            color.a = alpha;
            return Get("overlay/" + Hex(color), () =>
            {
                var m = new Material(OverlayShader());
                SetColor(m, color);
                return m;
            });
        }

        /// <summary>Gradient sky for the painterly style, or null when the shader is missing.</summary>
        public static Material Sky(BuildVisual v)
        {
            var top = EdenUnity.ParseColor(v.skyTop, new Color(0.31f, 0.61f, 0.9f));
            var horizon = EdenUnity.ParseColor(v.skyHorizon, new Color(0.98f, 0.91f, 0.78f));
            return Get("sky/" + Hex(top) + "/" + Hex(horizon), () =>
            {
                var s = Shader.Find("EdenStudio/GradientSky");
                if (s == null) return null;
                var m = new Material(s);
                m.SetColor("_SkyTop", top);
                m.SetColor("_SkyHorizon", horizon);
                return m;
            });
        }

        public static Material Outline(BuildVisual v)
        {
            var c = EdenUnity.ParseColor(v.outlineColor, Color.black);
            return Get("outline/" + Hex(c) + "/" + Num(v.outlineWidth), () =>
            {
                var s = Shader.Find("EdenStudio/Outline");
                if (s == null) return null;
                var m = new Material(s);
                m.SetColor("_OutlineColor", c);
                m.SetFloat("_OutlineWidth", (float)v.outlineWidth);
                return m;
            });
        }

        static Material Get(string key, Func<Material> create)
        {
            Material m;
            if (cache.TryGetValue(key, out m) && m != null) return m;
            m = create();
            if (m == null) return null;
            m.name = MaterialPrefix + key;
            if (MaterialStore != null) m = MaterialStore(key, m);
            cache[key] = m;
            return m;
        }

        static void SetColor(Material m, Color c)
        {
            if (m.HasProperty("_Color")) m.SetColor("_Color", c);
            if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", c);
        }

        public static bool IsEdenMaterial(Material m)
        {
            return m == null || m.name.StartsWith(MaterialPrefix, StringComparison.Ordinal) || m.name.StartsWith(AssetPrefix, StringComparison.Ordinal);
        }

        /// <summary>Base color of a paint role under the visual profile.</summary>
        public static Color RoleColor(EdenPaint p, BuildVisual v)
        {
            switch (p.role)
            {
                case "ground": return EdenUnity.ParseColor(v.ground);
                case "wall": return EdenUnity.ParseColor(p.color, EdenUnity.ParseColor(v.wall));
                case "water": return EdenUnity.ParseColor(v.water);
                case "accent": return EdenUnity.ParseColor(v.accent);
                default: return EdenUnity.ParseColor(p.color);
            }
        }

        /// <summary>Applies the profile to every EdenPaint renderer under root and to lighting, fog and camera.</summary>
        public static void Apply(BuildVisual v, GameObject root)
        {
            Notes.Clear();
            if (!v.styleSupported) Notes.Add("Style \\"" + v.style + "\\" is not available in Unity yet; realistic shading is used.");
            if (ScriptableRenderPipeline && v.style != "realistic") Notes.Add("Cel, painterly and flat shading need the built-in render pipeline; this project uses a scriptable pipeline, so its default lit shader is used.");
            var outline = v.outlineEnabled && !ScriptableRenderPipeline ? Outline(v) : null;
            if (v.outlineEnabled && outline == null) Notes.Add("Outlines need the EdenStudio/Outline shader and the built-in render pipeline.");

            foreach (var p in root.GetComponentsInChildren<EdenPaint>(true))
            {
                var r = p.GetComponent<Renderer>();
                if (r == null) continue;
                if (!IsEdenMaterial(r.sharedMaterial)) continue; // your own material: keep it
                Material baseMat;
                if (r is LineRenderer || p.role == "zone" || p.role == "path") baseMat = Overlay(EdenUnity.ParseColor(p.color), p.alpha);
                else baseMat = Surface(RoleColor(p, v), v);
                if (outline != null && p.outline && !(r is LineRenderer)) r.sharedMaterials = new[] { baseMat, outline };
                else r.sharedMaterials = new[] { baseMat };
                bool overlay = r is LineRenderer || p.role == "zone" || p.role == "path";
                r.shadowCastingMode = v.shadowsEnabled && !overlay && p.role != "ground" && p.role != "water" ? ShadowCastingMode.On : ShadowCastingMode.Off;
                r.receiveShadows = v.shadowsEnabled && !overlay;
            }

            foreach (var g in root.GetComponentsInChildren<EdenGenerated>(true))
            {
                if (g.kind == "light")
                {
                    var light = g.GetComponent<Light>();
                    if (light != null) ApplySun(light, v);
                }
                else if (g.kind == "camera")
                {
                    var cam = g.GetComponent<Camera>();
                    if (cam != null)
                    {
                        var sky = v.styleSupported && v.style == "painterly" && !ScriptableRenderPipeline ? Sky(v) : null;
                        if (sky != null)
                        {
                            RenderSettings.skybox = sky;
                            cam.clearFlags = CameraClearFlags.Skybox;
                        }
                        else
                        {
                            cam.clearFlags = CameraClearFlags.SolidColor;
                            cam.backgroundColor = v.fogEnabled ? EdenUnity.ParseColor(v.fogColor) : new Color(0.61f, 0.76f, 0.89f);
                        }
                    }
                }
            }

            RenderSettings.ambientMode = AmbientMode.Flat;
            RenderSettings.ambientLight = EdenUnity.ParseColor(v.ambientColor) * (float)v.ambientIntensity;
            RenderSettings.fog = v.fogEnabled;
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogColor = EdenUnity.ParseColor(v.fogColor);
            RenderSettings.fogDensity = (float)v.fogDensity;
        }

        public static void ApplySun(Light light, BuildVisual v)
        {
            light.type = LightType.Directional;
            light.transform.rotation = Quaternion.Euler((float)v.sunPitch, (float)v.sunYaw, 0f);
            light.intensity = (float)v.sunIntensity;
            light.color = EdenUnity.ParseColor(v.sunColor, Color.white);
            light.shadows = v.shadowsEnabled ? LightShadows.Soft : LightShadows.None;
            light.shadowStrength = (float)v.shadowStrength;
        }

        /// <summary>Copy of a profile, for live edits that must not change the manifest.</summary>
        public static BuildVisual Clone(BuildVisual v)
        {
            return JsonUtility.FromJson<BuildVisual>(JsonUtility.ToJson(v));
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenVisuals-C7eQcdtj.js.map