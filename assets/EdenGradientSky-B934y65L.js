var e=`// Eden Studio gradient sky (built-in render pipeline): horizon colour below, sky colour overhead.
Shader "EdenStudio/GradientSky"
{
    Properties
    {
        _SkyTop ("Sky", Color) = (0.31, 0.61, 0.9, 1)
        _SkyHorizon ("Horizon", Color) = (0.98, 0.91, 0.78, 1)
    }
    SubShader
    {
        Tags { "Queue" = "Background" "RenderType" = "Background" "PreviewType" = "Skybox" }
        Cull Off
        ZWrite Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            fixed4 _SkyTop;
            fixed4 _SkyHorizon;

            struct v2f
            {
                float4 pos : SV_POSITION;
                float3 dir : TEXCOORD0;
            };

            v2f vert(appdata_base v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.dir = v.vertex.xyz;
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float up = normalize(i.dir).y;
                float t = smoothstep(0.0, 0.55, up);
                return fixed4(lerp(_SkyHorizon.rgb, _SkyTop.rgb, t), 1);
            }
            ENDCG
        }
    }
    Fallback Off
}
`;export{e as default};
//# sourceMappingURL=EdenGradientSky-B934y65L.js.map