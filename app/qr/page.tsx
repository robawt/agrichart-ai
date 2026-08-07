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

export const dynamic = 'force-dynamic';

// Hosts that are reached over plain http in practice (loopback + RFC1918 LAN).
const LOCAL_HOST = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/;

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
      color: { dark: '#171310', light: '#ffffff' },
    });
  } catch {
    qrSvg = null;
  }

  return (
    <main className="qr-page">
      <h1 className="qr-title font-display">🌾 AgriChart AI</h1>

      {/* Scannable card — white surround is deliberate (quiet zone). */}
      {qrSvg !== null ? (
        <div
          className="qr-surround"
          // QRCode.toString emits pure SVG path data for the matrix — the URL
          // itself never appears as markup, so this is safe to inline.
          dangerouslySetInnerHTML={{ __html: qrSvg }}
        />
      ) : (
        <div className="qr-fallback">
          QR could not be generated for this address — open this page via the Network URL.
          <br />
          इस पते के लिए QR नहीं बन सका — कृपया Network URL से यह पेज खोलें।
        </div>
      )}

      <div className="qr-url">{appUrl}</div>

      {/* APMC operator instructions */}
      <section className="card qr-instructions">
        <h2 className="qr-instructions-title">🏪 APMC ऑपरेटर / Operator</h2>
        <ol className="qr-steps">
          <li className="qr-step">
            मंडी के कंप्यूटर पर यह ऐप चलाएँ (उसी Wi-Fi पर जिस पर किसान हैं)।
            <span className="qr-step-en">Run this app on the market computer, on the same Wi-Fi farmers use.</span>
          </li>
          <li className="qr-step">
            टर्मिनल में दिखा <b>Network</b> पता (जैसे http://192.168…:3100) ब्राउज़र में खोलें, फिर /qr पर आएँ।
            <span className="qr-step-en">Open the Network address shown in the terminal, then visit /qr.</span>
          </li>
          <li className="qr-step">
            यह पेज प्रिंट करें या स्क्रीन पर दिखाएँ।
            <span className="qr-step-en">Print this page or keep it on a screen at the gate.</span>
          </li>
        </ol>
      </section>

      {/* Farmer instructions */}
      <section className="card qr-instructions">
        <h2 className="qr-instructions-title">🧑‍🌾 किसान / Farmer</h2>
        <ol className="qr-steps">
          <li className="qr-step">
            फोन का कैमरा खोलें और QR कोड की ओर करें।
            <span className="qr-step-en">Open your phone camera and point it at the QR code.</span>
          </li>
          <li className="qr-step">
            स्क्रीन पर आया लिंक छुएँ — ऐप खुल जाएगा।
            <span className="qr-step-en">Tap the link that appears — the app opens instantly.</span>
          </li>
          <li className="qr-step">
            "होम स्क्रीन पर जोड़ें" दबाएँ — फिर यह असली ऐप की तरह चलेगा।
            <span className="qr-step-en">Choose "Add to Home Screen" — it then works like an installed app.</span>
          </li>
          <li className="qr-step">
            माइक 🎤 दबाकर अपनी भाषा में भाव पूछें।
            <span className="qr-step-en">Tap the mic and ask prices in your own language.</span>
          </li>
        </ol>
      </section>
    </main>
  );
}
