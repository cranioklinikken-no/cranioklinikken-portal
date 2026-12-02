# Cranioklinikken · Terapeutportal

Felles, innlogget plattform for terapeutene på Cranioklinikken: praktisk info og koder,
møter, dokumentlenker, oppslagstavle, terapeutliste og lenke til romkalenderen
(Maxilla og Mandibula).

## Teknikk

- **Netlify**: statisk side i `public/` + én Netlify-funksjon, ingen byggesteg.
- **Supabase** (prosjekt `tjzxtgslprmxmrvvegpu`): innlogging med e-postlenke/kode og databasen.
  Tabellene heter `cranio_*` og ligger side om side med andre apper i samme prosjekt.
- Tilgang styres av tabellen `cranio_members`. Bare aktive medlemmer kan lese noe;
  bare administratorer kan endre info, møter, lenker og medlemmer. Alle medlemmer kan skrive oppslag.

## Filer

| Fil | Innhold |
|---|---|
| `public/index.html` | Skall som laster appen |
| `public/app.js` | All logikk: innlogging, sider, skjemaer |
| `public/styles.css` | Utseende (bronse/gull, Cormorant Garamond + Inter) |
| `public/config.js` | Supabase-adresse og offentlig nøkkel, klinikkens navn |
| `public/sw.js`, `public/manifest.webmanifest`, `public/icons/` | App på hjemskjermen |
| `netlify/functions/rooms-today.mjs` | «Rom i dag»: sjekker medlemskap, henter fra romkalenderen |
| `netlify.toml` | Sikkerhetshoder (CSP m.m.) og noindex |

«Rom i dag» bruker miljøvariabelen `PORTAL_FEED_TOKEN`, som må være lik i Netlify for
både `cranioklinikken-portal` og `cranioklinikken-romkalender`.

## Engangsoppsett i Supabase

Authentication → URL Configuration → **Redirect URLs**: legg til
`https://cranioklinikken-portal.netlify.app/**`. Ellers sender innloggingslenken folk til feil side.

## Legge til en terapeut

Logg inn som administrator → **Innstillinger** → «+ Ny terapeut».
