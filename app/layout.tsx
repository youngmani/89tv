import type { Metadata, Viewport } from "next";
import { Footer } from "@/components/Footer";
import { Providers } from "@/components/Providers";
import { nunito } from "@/lib/fonts";
import { SITE_URL } from "@/lib/site";
import "./preflight.css";
import "./globals.css";

// Tells the browser the page is dark before any CSS loads (its default background, form controls, scrollbars).
export const viewport: Viewport = { colorScheme: "dark" };

const description = "Make Halloween and Christmas versions of your 7TV emote set.";
/** Every title ends with the words people search for: "89TV · …" at home, "Demo · 89TV · …" on other pages. */
const tagline = "Halloween and Christmas 7TV emote set generator";
const title = `89TV · ${tagline}`;

// Social previews (Open Graph, X/Twitter) use app/opengraph-image.png; Next adds its tags and absolute URL.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: title, template: `%s · ${title}` },
  description,
  applicationName: "89TV",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "89TV",
    title,
    description,
    url: "/",
    locale: "en_US",
  },
  twitter: { card: "summary_large_image", title, description },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="neutral" className={nunito.variable} suppressHydrationWarning>
      <head>
        {/* Pick the palette before first paint (no flash): Halloween on /demo (its pre-selected set, see
            lib/demo.ts; it ignores saved data), else the in-progress mapping's theme if there is one, else the
            season. Keep in sync with themeForDate() in lib/mapping.ts. Also note whether there's a saved login, and
            the user's name, so the header can hold their place from the start. Quoted as JSON, the name is
            also a CSS string. The keys are from lib/login.ts and lib/mapping.ts. React 19 doesn't escape script children. */}
        <script>{`try{var demo=location.pathname.indexOf("/demo")===0,saved=demo?null:JSON.parse(localStorage.getItem("89tv:mapping")||"null"),theme=demo?"halloween":saved&&saved.theme;if(!theme){var d=new Date(),m=d.getMonth();theme=m===2||(m===3&&d.getDate()<=2)?"aprilfools":m===8||m===9?"halloween":m>=10||(m===0&&d.getDate()<=7)?"christmas":"custom"}document.documentElement.dataset.theme=theme==="christmas"?"winter":theme==="custom"?"neutral":theme==="aprilfools"?"aprilfools":"halloween";var login=JSON.parse(localStorage.getItem("89tv:login")||"null"),user=login&&login.username;if(login||localStorage.getItem("89tv:token"))document.documentElement.dataset.signedIn="";if(user)document.documentElement.style.setProperty("--username",JSON.stringify(user))}catch(e){}`}</script>
        {/* Open connections early so the first API call and emote images skip DNS/TLS setup (~0.5s). The
            API is called with fetch (CORS), hence crossOrigin; images are plain requests. */}
        <link rel="preconnect" href="https://api.7tv.app" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://cdn.7tv.app" />
      </head>
      <body>
        <Providers>
          {children}
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
