var e=`// Eden Studio painterly anime shading (built-in render pipeline): light bands with soft edges, a coloured
// shadow side, rim light, and world-space brush-stroke colour variation. Same model as the browser preview.
Shader "EdenStudio/Painterly"
{
    Properties
    {
        _Color ("Color", Color) = (1, 1, 1, 1)
        _Steps ("Light steps", Range(1, 8)) = 3
        _Softness ("Band softness", Range(0, 1)) = 0.25
        _ShadowTint ("Shadow tint", Color) = (0.48, 0.52, 0.79, 1)
        _RimColor ("Rim color", Color) = (1, 0.96, 0.88, 1)
        _RimStrength ("Rim strength", Range(0, 1)) = 0.35
        _BrushStrength ("Brush strength", Range(0, 1)) = 0.22
        _BrushScale ("Brush scale (m)", Float) = 2.5
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "Queue" = "Geometry" }
        Pass
        {
            Tags { "LightMode" = "ForwardBase" }
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_fwdbase
            #pragma multi_compile_fog
            #include "UnityCG.cginc"
            #include "Lighting.cginc"
            #include "AutoLight.cginc"

            fixed4 _Color;
            float _Steps;
            float _Softness;
            fixed4 _ShadowTint;
            fixed4 _RimColor;
            float _RimStrength;
            float _BrushStrength;
            float _BrushScale;

            struct v2f
            {
                float4 pos : SV_POSITION;
                float3 normal : TEXCOORD0;
                float3 world : TEXCOORD1;
                SHADOW_COORDS(2)
                UNITY_FOG_COORDS(3)
            };

            v2f vert(appdata_base v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.normal = UnityObjectToWorldNormal(v.normal);
                o.world = mul(unity_ObjectToWorld, v.vertex).xyz;
                TRANSFER_SHADOW(o);
                UNITY_TRANSFER_FOG(o, o.pos);
                return o;
            }

            float hash21(float2 p)
            {
                return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453);
            }

            float noise2(float2 p)
            {
                float2 i = floor(p);
                float2 f = frac(p);
                float2 u = f * f * (3.0 - 2.0 * f);
                return lerp(lerp(hash21(i), hash21(i + float2(1, 0)), u.x), lerp(hash21(i + float2(0, 1)), hash21(i + float2(1, 1)), u.x), u.y);
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float3 n = normalize(i.normal);
                float ndl = saturate(dot(n, normalize(_WorldSpaceLightPos0.xyz)));
                float lit = ndl * SHADOW_ATTENUATION(i);
                float steps = max(1.0, _Steps);
                float pos = lit * steps;
                float k = floor(pos);
                float soft = max(0.001, _Softness);
                float band = min(1.0, (k + smoothstep(1.0 - soft, 1.0, pos - k)) / steps);
                fixed3 shade = lerp(_ShadowTint.rgb, fixed3(1, 1, 1), 0.25 + 0.75 * band);
                fixed3 col = _Color.rgb * (shade * _LightColor0.rgb + UNITY_LIGHTMODEL_AMBIENT.rgb * 0.5);

                // brush strokes: two octaves of noise stretched along one direction, plus height for walls.
                // Unity z runs opposite to the browser's, so it is negated to match the preview's pattern.
                float2 bp = float2(i.world.x + i.world.y * 0.6, -i.world.z * 2.2 - i.world.y * 0.4) / max(0.1, _BrushScale);
                float stroke = noise2(bp) * 0.65 + noise2(bp * 2.7 + 13.1) * 0.35;
                col *= 1.0 + _BrushStrength * (stroke - 0.5) * 1.4;

                float3 viewDir = normalize(_WorldSpaceCameraPos - i.world);
                float rim = pow(1.0 - saturate(dot(n, viewDir)), 3.0);
                col += _RimColor.rgb * rim * _RimStrength * 0.8;

                fixed4 c = fixed4(col, 1);
                UNITY_APPLY_FOG(i.fogCoord, c);
                return c;
            }
            ENDCG
        }
        UsePass "Legacy Shaders/VertexLit/SHADOWCASTER"
    }
    Fallback "Diffuse"
}
`;export{e as default};
//# sourceMappingURL=EdenPainterly-CL0I7f98.js.map