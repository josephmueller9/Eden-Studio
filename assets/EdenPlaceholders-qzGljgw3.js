var e=`using System.Collections.Generic;
using UnityEngine;

namespace EdenStudio
{
    /// <summary>
    /// Simple placeholder models built from Unity primitives (no external assets), matching the studio's
    /// 3D preview. Replace them with your own models: delete the "Placeholder" child and add yours under
    /// the entity object; regeneration will not bring the placeholder back.
    /// </summary>
    public static class EdenPlaceholders
    {
        static readonly Dictionary<string, string> TypeColors = new Dictionary<string, string>
        {
            { "player-spawn", "#2f9e44" },
            { "monster", "#c92a2a" },
            { "boss", "#862e9c" },
            { "minion-spawner", "#f08c00" },
            { "turret", "#495057" },
            { "structure", "#868e96" },
            { "vendor", "#e8a33d" },
            { "npc", "#1c7ed6" },
            { "objective", "#fab005" },
            { "treasure-chest", "#8d5a2b" },
            { "portal", "#7048e8" },
            { "interaction-point", "#15aabf" },
            { "environment-object", "#5c940d" },
        };

        public static string TypeColor(string typeId, string fallback)
        {
            string c;
            return TypeColors.TryGetValue(typeId, out c) ? c : fallback;
        }

        /// <summary>Approximate height of the placeholder (for health bars and labels).</summary>
        public static float Height(string typeId)
        {
            switch (typeId)
            {
                case "turret": return 6f;
                case "structure": return 4f;
                case "boss": return 3.2f;
                case "monster": return 1.6f;
                case "vendor": return 2.2f;
                case "npc": return 1.8f;
                case "player": return 2f;
                case "minion": return 1.3f;
                case "objective": return 2f;
                case "portal": return 2.6f;
                case "environment-object": return 3f;
                default: return 1.5f;
            }
        }

        /// <summary>Builds a "Placeholder" child under parent for an entity type.</summary>
        public static GameObject Build(Transform parent, string typeId, float radius, string color, string teamColor, string visual)
        {
            var root = new GameObject("Placeholder");
            root.transform.SetParent(parent, false);
            float r = Mathf.Max(0.3f, radius);
            string accent = string.IsNullOrEmpty(teamColor) ? "#dddddd" : teamColor;
            switch (typeId)
            {
                case "player-spawn":
                    Part(root, PrimitiveType.Cylinder, new Vector3(0, 0.075f, 0), new Vector3(r * 2, 0.075f, r * 2), accent, false);
                    Part(root, PrimitiveType.Cylinder, new Vector3(0, 0.18f, 0), new Vector3(r * 1.2f, 0.04f, r * 1.2f), color, false);
                    break;
                case "minion-spawner":
                    Part(root, PrimitiveType.Cylinder, new Vector3(0, 0.15f, 0), new Vector3(r * 2, 0.15f, r * 2), accent, true);
                    Part(root, PrimitiveType.Cylinder, new Vector3(0, 1.2f, 0), new Vector3(0.1f, 1.2f, 0.1f), "#555555", false);
                    Part(root, PrimitiveType.Cube, new Vector3(0.4f, 2.1f, 0), new Vector3(0.8f, 0.5f, 0.05f), accent, false);
                    break;
                case "turret":
                    Part(root, PrimitiveType.Cylinder, new Vector3(0, 2.5f, 0), new Vector3(r * 1.4f, 2.5f, r * 1.4f), color, true);
                    Part(root, PrimitiveType.Cylinder, new Vector3(0, 5.5f, 0), new Vector3(r * 1.6f, 0.5f, r * 1.6f), accent, true);
                    break;
                case "structure":
                    Part(root, PrimitiveType.Cube, new Vector3(0, 1.75f, 0), new Vector3(r * 1.6f, 3.5f, r * 1.6f), color, true);
                    Part(root, PrimitiveType.Cube, new Vector3(0, 3.9f, 0), new Vector3(r * 1.1f, 0.8f, r * 1.1f), accent, true).transform.localRotation = Quaternion.Euler(0, 45, 0);
                    break;
                case "monster":
                case "boss":
                    {
                        float s = typeId == "boss" ? 1.8f : 1f;
                        Part(root, PrimitiveType.Capsule, new Vector3(0, 0.75f * s, 0), new Vector3(0.9f * s, 0.75f * s, 0.9f * s), color, true);
                        Part(root, PrimitiveType.Cube, new Vector3(0, 1.1f * s, 0.4f * s), new Vector3(0.5f * s, 0.12f * s, 0.12f * s), "#eeeeee", false);
                        break;
                    }
                case "vendor":
                    Part(root, PrimitiveType.Cube, new Vector3(0, 0.5f, 0), new Vector3(1.6f, 1f, 1f), color, true);
                    Part(root, PrimitiveType.Cube, new Vector3(0, 1.4f, 0), new Vector3(1.4f, 0.6f, 1.2f), accent, true).transform.localRotation = Quaternion.Euler(0, 45, 0);
                    break;
                case "npc":
                    Part(root, PrimitiveType.Capsule, new Vector3(0, 0.9f, 0), new Vector3(0.7f, 0.9f, 0.7f), color, true);
                    break;
                case "objective":
                    Part(root, PrimitiveType.Cube, new Vector3(0, 1.6f, 0), new Vector3(1f, 1f, 1f), color, true).transform.localRotation = Quaternion.Euler(45, 0, 45);
                    break;
                case "treasure-chest":
                    Part(root, PrimitiveType.Cube, new Vector3(0, 0.35f, 0), new Vector3(1f, 0.7f, 0.7f), "#8d5a2b", true);
                    break;
                case "portal":
                    Part(root, PrimitiveType.Cylinder, new Vector3(0, 1.3f, 0), new Vector3(2.2f, 0.08f, 2.2f), color, true).transform.localRotation = Quaternion.Euler(90, 0, 0);
                    break;
                case "interaction-point":
                    Part(root, PrimitiveType.Sphere, new Vector3(0, 1f, 0), new Vector3(0.7f, 0.7f, 0.7f), color, false);
                    break;
                case "environment-object":
                    if (visual == "rock")
                    {
                        Part(root, PrimitiveType.Sphere, new Vector3(0, r * 0.5f, 0), new Vector3(r * 1.6f, r * 1.1f, r * 1.4f), "#8a8a80", true);
                    }
                    else
                    {
                        Part(root, PrimitiveType.Cylinder, new Vector3(0, 0.8f, 0), new Vector3(0.5f, 0.8f, 0.5f), "#6b4a2b", true);
                        Part(root, PrimitiveType.Sphere, new Vector3(0, 2.6f, 0), new Vector3(r * 2f, 2.6f, r * 2f), "#3f7f3a", true);
                    }
                    break;
                case "player":
                    Part(root, PrimitiveType.Capsule, new Vector3(0, 0.9f, 0), new Vector3(0.8f, 0.9f, 0.8f), accent, true);
                    Part(root, PrimitiveType.Cube, new Vector3(0, 1.4f, 0.35f), new Vector3(0.3f, 0.15f, 0.3f), "#f1f3f5", false);
                    break;
                case "minion":
                    Part(root, PrimitiveType.Capsule, new Vector3(0, 0.6f, 0), new Vector3(0.6f, 0.6f, 0.6f), accent, true);
                    break;
                default:
                    Part(root, PrimitiveType.Cube, new Vector3(0, r / 2, 0), new Vector3(r, r, r), color, true);
                    break;
            }
            return root;
        }

        /// <summary>One brush tree: a thin trunk you can walk past and a wide canopy that hides what is inside.
        /// No colliders: brush blocks sight, not movement.</summary>
        public static GameObject Tree(Transform parent, float scale)
        {
            var root = new GameObject("Brush tree");
            root.transform.SetParent(parent, false);
            Part(root, PrimitiveType.Cylinder, new Vector3(0, 0.9f * scale, 0), new Vector3(0.22f, 0.9f * scale, 0.22f), "#6b4a2b", false);
            Part(root, PrimitiveType.Sphere, new Vector3(0, 2.5f * scale, 0), new Vector3(2.3f * scale, 1.9f * scale, 2.3f * scale), "#2f6b2f", true);
            return root;
        }

        static GameObject Part(GameObject parent, PrimitiveType type, Vector3 pos, Vector3 scale, string color, bool outline)
        {
            var go = GameObject.CreatePrimitive(type);
            go.name = type.ToString();
            var col = go.GetComponent<Collider>();
            if (col != null) Object.DestroyImmediate(col);
            // no material until the visual profile is applied (the primitive's default material would
            // otherwise look like one you chose yourself and be left alone)
            go.GetComponent<Renderer>().sharedMaterial = null;
            go.transform.SetParent(parent.transform, false);
            go.transform.localPosition = pos;
            go.transform.localScale = scale;
            var paint = go.AddComponent<EdenPaint>();
            paint.role = "entity";
            paint.color = color;
            paint.outline = outline;
            return go;
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenPlaceholders-qzGljgw3.js.map