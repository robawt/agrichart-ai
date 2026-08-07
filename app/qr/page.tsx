/**
 * AgriChart AI — /qr : instant-access QR poster page.
 *
 * Server-rendered: the QR encodes the URL of THIS deployment, derived from
 * the incoming request's host header — so the code always points at the
 * address the operator actually used (LAN IP in the mandi, domain in prod),
 * never a hardcoded localhost. Regenerated per request (force-dynamic).
 *
 * Intended use: the APMC operator opens this page on the market computer,
 * prints it or leaves it on a screen; farmers scan with any camera app.
 */

import { headers } from 'next/headers';
import QRCode from 'qrcode';
import type { CSSProperties } from 'react';

export const dynamic = 'force-dynamic';

// Hosts that are reached over plain http in practice (loopback + RFC1918 LAN).
const LOCAL_HOST = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/;

const SECTION_TITLE: CSSProperties = {
  fontSize: 24,
  fontWeight: 900,
  color: '#facc15',
  marginBottom: 8,
};

const STEP: CSSProperties = {
  fontSize: 20,
  lineHeight: 1.5,
  fontWeight: 600,
};

export default async function QrPage() {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  // Trust x-forwarded-proto only when it is a real scheme; otherwise infer
  // from the host (loopback/LAN -> http, anything else -> https).
  const fwdProto = h.get('x-forwarded-proto');
  const proto =
    fwdProto === 'http' || fwdProto === 'https'
      ? fwdProto
      : LOCAL_HOST.test(host)
        ? 'http'
        : 'https';
  const appUrl = `${proto}://${host}/`;

  // A pathological host header can make QR generation reject — degrade to a
  // readable message instead of an unhandled 500.
  let qrSvg: string | null = null;
  try {
    qrSvg = await QRCode.toString(appUrl, {
      type: 'svg',
      margin: 1,
      width: 640,
      errorCorrectionLevel: 'M',
      color: { dark: '#111111', light: '#ffffff' },
    });
  } catch {
    qrSvg = null;
  }

  return (
    <main
      style={{
        maxWidth: 720,
        margin: '0 auto',
        padding: '24px 16px 48px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 24,
      }}
    >
      <h1 style={{ fontSize: 32, fontWeight: 900, color: '#facc15', textAlign: 'center' }}>
        🌾 AgriChart AI
      </h1>

      {/* Scannable card — white surround is deliberate (quiet zone). */}
      {qrSvg !== null ? (
        <div
          style={{
            background: '#ffffff',
            borderRadius: 24,
            padding: 20,
            width: 'min(80vw, 420px)',
            aspectRatio: '1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
          }}
          // QRCode.toString emits pure SVG path data for the matrix — the URL
          // itself never appears as markup, so this is safe to inline.
          dangerouslySetInnerHTML={{ __html: qrSvg }}
        />
      ) : (
        <div style={{ fontSize: 22, fontWeight: 700, color: '#ef4444', textAlign: 'center' }}>
          QR could not be generated for this address — open this page via the Network URL.
          <br />
          इस पते के लिए QR नहीं बन सका — कृपया Network URL से यह पेज खोलें।
        </div>
      )}

      <div
        style={{
          fontSize: 20,
          fontWeight: 800,
          color: '#22c55e',
          wordBreak: 'break-all',
          textAlign: 'center',
        }}
      >
        {appUrl}
      </div>

      {/* APMC operator instructions */}
      <section style={{ alignSelf: 'stretch', background: '#111814', border: '3px solid #2c3a33', borderRadius: 20, padding: '20px 16px' }}>
        <h2 style={SECTION_TITLE}>🏪 APMC ऑपरेटर / Operator</h2>
        <ol style={{ ...STEP, paddingLeft: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <li>मंडी के कंप्यूटर पर यह ऐप चलाएँ (उसी Wi-Fi पर जिस पर किसान हैं)।<br />
            <span style={{ color: '#9fb3a8' }}>Run this app on the market computer, on the same Wi-Fi farmers use.</span></li>
          <li>टर्मिनल में दिखा <b>Network</b> पता (जैसे http://192.168…:3100) ब्राउज़र में खोलें, फिर /qr पर आएँ।<br />
            <span style={{ color: '#9fb3a8' }}>Open the Network address shown in the terminal, then visit /qr.</span></li>
          <li>यह पेज प्रिंट करें या स्क्रीन पर दिखाएँ।<br />
            <span style={{ color: '#9fb3a8' }}>Print this page or keep it on a screen at the gate.</span></li>
        </ol>
      </section>

      {/* Farmer instructions */}
      <section style={{ alignSelf: 'stretch', background: '#111814', border: '3px solid #2c3a33', borderRadius: 20, padding: '20px 16px' }}>
        <h2 style={SECTION_TITLE}>🧑‍🌾 किसान / Farmer</h2>
        <ol style={{ ...STEP, paddingLeft: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <li>फोन का कैमरा खोलें और QR कोड की ओर करें।<br />
            <span style={{ color: '#9fb3a8' }}>Open your phone camera and point it at the QR code.</span></li>
          <li>स्क्रीन पर आया लिंक छुएँ — ऐप खुल जाएगा।<br />
            <span style={{ color: '#9fb3a8' }}>Tap the link that appears — the app opens instantly.</span></li>
          <li>“होम स्क्रीन पर जोड़ें” दबाएँ — फिर यह असली ऐप की तरह चलेगा।<br />
            <span style={{ color: '#9fb3a8' }}>Choose “Add to Home Screen” — it then works like an installed app.</span></li>
          <li>माइक 🎤 दबाकर अपनी भाषा में भाव पूछें।<br />
            <span style={{ color: '#9fb3a8' }}>Tap the mic and ask prices in your own language.</span></li>
        </ol>
      </section>
    </main>
  );
}
