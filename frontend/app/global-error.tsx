"use client";

/**
 * Last-resort boundary for errors thrown in the root/locale layouts, where the
 * next-intl provider and the stylesheet may not exist: static trilingual copy and
 * inline styles in the BLADUS palette (paper, ink, copper) with the logo symbol.
 */
const ink = "#022450";
const paper = "#FDF9EE";
const copper = "#A15A28";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
          background: paper,
          color: ink,
        }}
      >
        <div
          role="alert"
          style={{
            width: "100%",
            maxWidth: 480,
            padding: "40px 28px",
            textAlign: "center",
            background: "#fff",
            borderRadius: 28,
            boxShadow: "0 0 0 1px rgba(1,25,58,0.04), 0 4px 8px rgba(1,25,58,0.05), 0 16px 36px -8px rgba(1,25,58,0.16)",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/bladus-symbol.svg" alt="" width={88} height={88} style={{ display: "block", margin: "0 auto 20px" }} />
          <h1 style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontWeight: 400, fontSize: 30, lineHeight: 1.15, margin: "0 0 12px" }}>
            Something went wrong
          </h1>
          <p lang="fr" style={{ margin: "0 0 4px", color: "#1F4478" }}>
            Un problème est survenu.
          </p>
          <p lang="ar" dir="rtl" style={{ margin: "0 0 28px", color: "#1F4478" }}>
            حدث خطأ ما.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              minHeight: 48,
              padding: "0 28px",
              borderRadius: 999,
              background: `linear-gradient(135deg, #A15A28 0%, ${copper} 55%, #84481F 100%)`,
              color: "#fff",
              border: 0,
              fontWeight: 600,
              fontSize: 15,
              cursor: "pointer",
              boxShadow: "0 8px 24px -6px rgba(161,90,40,0.45)",
            }}
          >
            Try again · Réessayer · حاول مرة أخرى
          </button>
          <p style={{ margin: "20px 0 0", fontSize: 14 }}>
            {/* A full page load on purpose: the app shell itself failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/en" style={{ color: ink, textUnderlineOffset: 4 }}>
              BLADUS
            </a>
          </p>
        </div>
      </body>
    </html>
  );
}
