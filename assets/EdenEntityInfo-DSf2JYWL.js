var e=`using System.Collections.Generic;
using EdenStudio.Core;
using UnityEngine;

namespace EdenStudio
{
    /// <summary>Read-only view of a placed entity's configured properties, as compiled from the blueprint.</summary>
    [DisallowMultipleComponent]
    public sealed class EdenEntityInfo : MonoBehaviour
    {
        public string entityId = "";
        public string typeId = "";
        public string templateId = "";
        public string team = "";
        public float radius = 1f;
        public bool blocking;
        public bool runtimeSupported;
        public List<BuildProp> properties = new List<BuildProp>();

        public void Apply(BuildEntity e)
        {
            entityId = e.id;
            typeId = e.typeId;
            templateId = e.templateId;
            team = e.team;
            radius = (float)e.radius;
            blocking = e.blocking;
            runtimeSupported = e.runtimeSupported;
            properties = new List<BuildProp>(e.props);
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenEntityInfo-DSf2JYWL.js.map