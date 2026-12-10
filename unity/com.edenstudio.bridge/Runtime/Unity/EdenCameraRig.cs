using EdenStudio.Core;
using UnityEngine;

namespace EdenStudio
{
    /// <summary>
    /// Camera from the player experience settings: top-down, isometric or third-person, with follow,
    /// edge panning and zoom limits. Mouse wheel zooms, Q/E rotate, Space re-centres on the character.
    /// </summary>
    [RequireComponent(typeof(Camera))]
    public sealed class EdenCameraRig : MonoBehaviour
    {
        public Transform target;
        public string style = "top-down";
        public float pitch = 56f;
        public float yaw;
        public float distance = 22f;
        public float fieldOfView = 45f;
        public bool follow = true;
        public bool edgePan;
        public float zoomMin = 10f;
        public float zoomMax = 40f;
        [Tooltip("Where the camera looks when it does not follow a target.")]
        public Vector3 focus;

        /// <summary>Set by the game for third-person cameras: direction the character faces (degrees).</summary>
        [HideInInspector] public float characterYaw;

        public void Configure(BuildPlayer p, Vector3 start)
        {
            style = p.cameraStyle;
            pitch = (float)p.cameraPitch;
            yaw = (float)p.cameraYaw;
            distance = (float)p.cameraDistance;
            fieldOfView = (float)p.cameraFov;
            follow = p.cameraFollow;
            edgePan = p.cameraEdgePan;
            zoomMin = (float)p.zoomMin;
            zoomMax = (float)Mathf.Max((float)p.zoomMin, (float)p.zoomMax);
            focus = start;
            Place(1f);
        }

        [Tooltip("Q / E rotate the camera. Games that use those keys turn this off.")]
        public bool keyRotate = true;

        void LateUpdate()
        {
            float dt = Time.unscaledDeltaTime;
#if ENABLE_LEGACY_INPUT_MANAGER
            float wheel = Input.mouseScrollDelta.y;
            if (Mathf.Abs(wheel) > 0.01f) distance = Mathf.Clamp(distance * (1f - wheel * 0.1f), zoomMin, zoomMax);
            if (keyRotate && Input.GetKey(KeyCode.Q)) yaw -= 90f * dt;
            if (keyRotate && Input.GetKey(KeyCode.E)) yaw += 90f * dt;
            if (Input.GetKeyDown(KeyCode.Space) && target != null) focus = target.position;
            if (edgePan && !(follow && target != null))
            {
                var m = Input.mousePosition;
                const float edge = 24f;
                float dx = m.x < edge ? -1f : m.x > Screen.width - edge ? 1f : 0f;
                float dz = m.y < edge ? -1f : m.y > Screen.height - edge ? 1f : 0f;
                var rot = Quaternion.Euler(0f, yaw, 0f);
                focus += rot * new Vector3(dx, 0f, dz) * distance * dt;
            }
#endif
            Place(Mathf.Min(1f, dt * 8f));
        }

        public void Place(float blend)
        {
            if (target != null && (follow || style == "third-person")) focus = Vector3.Lerp(focus, target.position, blend);
            float p = pitch, y = yaw;
            if (style == "isometric")
            {
                p = Mathf.Min(pitch, 40f);
                y = Mathf.Approximately(yaw, 0f) ? 45f : yaw;
            }
            else if (style == "third-person")
            {
                p = Mathf.Min(pitch, 35f);
                y = characterYaw;
            }
            var rot = Quaternion.Euler(p, y, 0f);
            var look = focus + (style == "third-person" ? Vector3.up * 1.8f : Vector3.zero);
            transform.position = look - rot * Vector3.forward * distance;
            transform.rotation = rot;
            var cam = GetComponent<Camera>();
            if (cam != null && !Mathf.Approximately(cam.fieldOfView, fieldOfView)) cam.fieldOfView = fieldOfView;
        }

        /// <summary>Point on the ground plane (y = 0) under a screen position, in map coordinates.</summary>
        public bool GroundPoint(Vector3 screen, double mapHeight, out Vec2 map, out Vector3 world)
        {
            var cam = GetComponent<Camera>();
            var ray = cam.ScreenPointToRay(screen);
            var plane = new Plane(Vector3.up, Vector3.zero);
            float t;
            if (plane.Raycast(ray, out t))
            {
                world = ray.GetPoint(t);
                map = EdenUnity.ToMap(world, mapHeight);
                return true;
            }
            world = Vector3.zero;
            map = new Vec2();
            return false;
        }
    }
}
