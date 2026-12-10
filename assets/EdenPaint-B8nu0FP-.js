var e=`using UnityEngine;

namespace EdenStudio
{
    /// <summary>
    /// Tells the visual system which palette role a renderer uses. Renderers whose material you replaced
    /// with your own (any material whose name does not start with "Eden/") are left alone.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class EdenPaint : MonoBehaviour
    {
        [Tooltip("ground, wall, water, decor, entity, accent, zone or path")]
        public string role = "entity";
        [Tooltip("Base color before the visual profile (hex). Ignored for ground/wall/water, which use the palette.")]
        public string color = "#888888";
        [Tooltip("Receives the outline pass when the visual profile enables outlines.")]
        public bool outline = true;
        [Range(0f, 1f)] public float alpha = 1f;
    }
}
`;export{e as default};
//# sourceMappingURL=EdenPaint-B8nu0FP-.js.map