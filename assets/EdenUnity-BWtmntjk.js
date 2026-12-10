var e=`using System;
using EdenStudio.Core;
using UnityEngine;

namespace EdenStudio
{
    /// <summary>Conversions between Eden map space, manifest engine space and Unity.</summary>
    public static class EdenUnity
    {
        public const string BridgeVersion = "0.1.0";

        /// <summary>Map point (meters, y down) to a Unity world position: (x, height, mapHeight - y).</summary>
        public static Vector3 ToWorld(Vec2 p, double mapHeight, float height = 0f)
        {
            return new Vector3((float)p.x, height, (float)(mapHeight - p.y));
        }

        public static Vector3 ToWorld(BuildPoint p)
        {
            return new Vector3((float)p.x, (float)p.y, (float)p.z);
        }

        /// <summary>Unity world position to map point.</summary>
        public static Vec2 ToMap(Vector3 w, double mapHeight)
        {
            return new Vec2(w.x, mapHeight - w.z);
        }

        /// <summary>Entity yaw (degrees clockwise from +Z, seen from above) to a Unity rotation.</summary>
        public static Quaternion Yaw(double degrees)
        {
            return Quaternion.Euler(0f, (float)degrees, 0f);
        }

        public static Color ParseColor(string hex, Color fallback)
        {
            Color c;
            if (!string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex.StartsWith("#", StringComparison.Ordinal) ? hex : "#" + hex, out c)) return c;
            return fallback;
        }

        public static Color ParseColor(string hex)
        {
            return ParseColor(hex, new Color(0.55f, 0.55f, 0.55f));
        }

        /// <summary>Scales a color's saturation (1 = unchanged), like the studio's art playground.</summary>
        public static Color Saturate(Color c, double saturation)
        {
            if (Math.Abs(saturation - 1) < 1e-6) return c;
            float h, s, v;
            Color.RGBToHSV(c, out h, out s, out v);
            var o = Color.HSVToRGB(h, Mathf.Clamp01(s * (float)saturation), v);
            o.a = c.a;
            return o;
        }

        /// <summary>Reads and validates an "eden-build" manifest with Unity's JsonUtility.</summary>
        public static BuildManifest ParseManifest(string json)
        {
            if (string.IsNullOrEmpty(json)) throw new FormatException("The manifest file is empty.");
            var m = JsonUtility.FromJson<BuildManifest>(json);
            if (m == null) throw new FormatException("The manifest could not be read.");
            m.Validate();
            return m;
        }

        /// <summary>Same file-name rule as the studio (lowercase, letters/digits/-/_ only).</summary>
        public static string SafeFileName(string name)
        {
            if (string.IsNullOrEmpty(name)) return "project";
            var sb = new System.Text.StringBuilder();
            bool dash = false;
            foreach (char ch in name)
            {
                bool ok = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_';
                if (ok)
                {
                    sb.Append(ch);
                    dash = false;
                }
                else if (!dash)
                {
                    sb.Append('-');
                    dash = true;
                }
            }
            string s = sb.ToString().Trim('-').ToLowerInvariant();
            return s.Length == 0 ? "project" : s;
        }

        /// <summary>File base name for a map, identical to the studio export: safe(map name)-last6(map id).</summary>
        public static string MapFileBase(string mapName, string mapId)
        {
            string id = mapId ?? "";
            return SafeFileName(string.IsNullOrEmpty(mapName) ? id : mapName) + "-" + (id.Length > 6 ? id.Substring(id.Length - 6) : id);
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenUnity-BWtmntjk.js.map