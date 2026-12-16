import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 84px",
          backgroundColor: "#080B0A",
          color: "#FFFFFF",
          border: "2px solid #1E2B26",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "10px",
              border: "3px solid #28C76F",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#28C76F",
              fontSize: "22px",
              fontWeight: 700,
            }}
          >
            G
          </div>
          <span style={{ fontSize: "26px", fontWeight: 600, color: "#E5ECE8" }}>
            GENESIS RESEARCH LAB
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "960px" }}>
          <span style={{ fontSize: "62px", fontWeight: 700, lineHeight: 1.1 }}>
            Autonomous Scientific Research Platform
          </span>
          <span style={{ fontSize: "28px", color: "#9AA7A0", lineHeight: 1.4 }}>
            Multi-agent evidence synthesis, human-supervised planning, and isolated Daytona simulation execution.
          </span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "20px", color: "#28C76F" }}>
          <span>BOS Genesis • Human-in-the-Loop</span>
          <span>Local-first • SHA-256 Traceable</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
