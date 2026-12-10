import { ImageResponse } from "next/og";

export const alt = "Youify — Transfer playlists between YouTube and Spotify";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#09090b",
          backgroundImage:
            "radial-gradient(circle at 50% 0%, rgba(255, 196, 44, 0.22), transparent 60%)",
          padding: "64px 72px",
          color: "#fafafa",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div
            style={{
              width: "52px",
              height: "52px",
              borderRadius: "14px",
              backgroundColor: "#FFC42C",
              color: "#09090b",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "28px",
              fontWeight: 800,
            }}
          >
            Y
          </div>
          <span
            style={{
              fontSize: "34px",
              fontWeight: 700,
              color: "#FFC42C",
              letterSpacing: "-0.02em",
            }}
          >
            Youify
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div
            style={{
              fontSize: "64px",
              fontWeight: 800,
              lineHeight: 1.1,
              letterSpacing: "-0.03em",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <span>Move playlists between</span>
            <span style={{ display: "flex", gap: "16px" }}>
              <span style={{ color: "#FF0033" }}>YouTube</span>
              <span>and</span>
              <span style={{ color: "#1DB954" }}>Spotify.</span>
            </span>
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#a1a1aa",
              maxWidth: "880px",
              lineHeight: 1.4,
            }}
          >
            Accurate matching for messy video titles and Bollywood songs. Review
            uncertain tracks before saving. Free to use.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #27272a",
            paddingTop: "24px",
            fontSize: "20px",
            color: "#71717a",
          }}
        >
          <span>youify.xyz</span>
          <span>Free · Review before saving · Background transfers</span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
