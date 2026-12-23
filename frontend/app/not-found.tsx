import Link from "next/link";

// Only reached for paths outside a locale prefix; localized 404s live in app/[locale]/not-found.tsx.
// No providers or stylesheet here, so the copy is static and trilingual with inline palette styles.
const ink = "#022450";
const muted = "#1F4478";

const linkStyle = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  padding: "0 20px",
  borderRadius: 999,
  background: "#fff",
  color: ink,
  fontWeight: 600,
  textDecoration: "none",
  boxShadow: "0 0 0 1px rgba(1,25,58,0.05), 0 1px 2px rgba(1,25,58,0.05), 0 2px 6px rgba(1,25,58,0.05)",
} as const;

export default function RootNotFound() {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          textAlign: "center",
          fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
          background: "#FDF9EE",
          color: ink,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/bladus-symbol.svg" alt="" width={88} height={88} style={{ display: "block", margin: "0 auto 20px" }} />
        <h1 style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontWeight: 400, fontSize: 32, margin: "0 0 10px" }}>
          404: Page not found
        </h1>
        <p lang="fr" style={{ margin: "0 0 4px", color: muted }}>
          Page introuvable
        </p>
        <p lang="ar" dir="rtl" style={{ margin: "0 0 28px", color: muted }}>
          الصفحة غير موجودة
        </p>
        <nav style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center" }}>
          <Link href="/en" style={linkStyle}>
            BLADUS (EN)
          </Link>
          <Link href="/fr" style={linkStyle}>
            BLADUS (FR)
          </Link>
          <Link href="/ar" style={linkStyle}>
            بلادوس (AR)
          </Link>
        </nav>
      </body>
    </html>
  );
}
