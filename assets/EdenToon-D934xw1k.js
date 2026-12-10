var e=`// Eden Studio toon shading (built-in render pipeline): banded diffuse light with shadows and fog.
Shader "EdenStudio/Toon"
{
    Properties
    {
        _Color ("Color", Color) = (1, 1, 1, 1)
        _Steps ("Light steps", Range(1, 8)) = 3
        _ShadowTint ("Shadow tint", Color) = (0.55, 0.6, 0.75, 1)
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
            fixed4 _ShadowTint;

            struct v2f
            {
                float4 pos : SV_POSITION;
                float3 normal : TEXCOORD0;
                SHADOW_COORDS(1)
                UNITY_FOG_COORDS(2)
            };

            v2f vert(appdata_base v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.normal = UnityObjectToWorldNormal(v.normal);
                TRANSFER_SHADOW(o);
                UNITY_TRANSFER_FOG(o, o.pos);
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float ndl = saturate(dot(normalize(i.normal), normalize(_WorldSpaceLightPos0.xyz)));
                float lit = ndl * SHADOW_ATTENUATION(i);
                float steps = max(1.0, _Steps);
                float band = floor(lit * steps + 0.5) / steps;
                fixed3 shade = lerp(_ShadowTint.rgb, fixed3(1, 1, 1), band);
                fixed3 col = _Color.rgb * (shade * _LightColor0.rgb + UNITY_LIGHTMODEL_AMBIENT.rgb * 0.5);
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
//# sourceMappingURL=EdenToon-D934xw1k.js.map