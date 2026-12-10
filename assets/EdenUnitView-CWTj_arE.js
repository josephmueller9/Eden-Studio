var e=`using UnityEngine;

namespace EdenStudio
{
    /// <summary>A unit of the running game (character, monster, minion, turret or structure).</summary>
    [DisallowMultipleComponent]
    public sealed class EdenUnitView : MonoBehaviour
    {
        public string unitId = "";
        public string kind = "";
        public string team = "";
        public float height = 2f;
        [Tooltip("True when this view is the generated scene object itself (turrets and structures).")]
        public bool adopted;
    }
}
`;export{e as default};
//# sourceMappingURL=EdenUnitView-CWTj_arE.js.map