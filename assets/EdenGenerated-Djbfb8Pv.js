var e=`using UnityEngine;

namespace EdenStudio
{
    /// <summary>
    /// Marks an object Eden Studio generated, with the stable blueprint id it came from. Regeneration finds
    /// objects by this id, so it updates them in place instead of duplicating them. Objects without this
    /// component are yours and are never touched.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class EdenGenerated : MonoBehaviour
    {
        [Tooltip("Stable id from the Eden Studio blueprint (entity, shape, path or zone id).")]
        public string stableId = "";
        [Tooltip("What this object is: root, group, mesh, entity, placeholder, path, zone, light, camera or game.")]
        public string kind = "";
        [Tooltip("Content hash of the blueprint element at the last generation.")]
        public string contentHash = "";
        [Tooltip("Locked objects are never changed or removed by regeneration.")]
        public bool locked;

        [Header("Last generated transform (used to detect your manual changes)")]
        public Vector3 generatedPosition;
        public Quaternion generatedRotation = Quaternion.identity;
        public Vector3 generatedScale = Vector3.one;

        [Tooltip("False after you delete the generated placeholder model, so regeneration does not bring it back.")]
        public bool placeholderEnabled = true;

        public void RecordTransform()
        {
            generatedPosition = transform.localPosition;
            generatedRotation = transform.localRotation;
            generatedScale = transform.localScale;
        }

        /// <summary>True when the object is no longer where generation last put it.</summary>
        public bool MovedManually()
        {
            return (transform.localPosition - generatedPosition).sqrMagnitude > 1e-6f
                || Quaternion.Angle(transform.localRotation, generatedRotation) > 0.01f
                || (transform.localScale - generatedScale).sqrMagnitude > 1e-6f;
        }
    }
}
`;export{e as default};
//# sourceMappingURL=EdenGenerated-Djbfb8Pv.js.map